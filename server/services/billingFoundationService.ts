import { createHash, randomBytes, randomUUID } from 'crypto';
import path from 'path';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { TRPCError } from '@trpc/server';
import {
  agencies,
  agents,
  billingAuditEvents,
  billingInvoices,
  billingPaymentDocuments,
  billingPayments,
  billableAccounts,
  coupons,
  locationBillboardAdvertisers,
  locationBillboardCampaigns,
  developerOrganisationMemberships,
  developerOrganisations,
  notifications,
  plans,
  subscriptions,
  users,
} from '../../drizzle/schema';
import { getDb } from '../db';
import { SUPPORT_EMAIL } from '../../shared/supportContact';
import { paidLegalAcceptanceSchema } from './legalAcceptancePolicy';
import {
  RegistrationLegalError,
  validateCurrentLegalAcceptanceInTransaction,
} from './registrationLegalAcceptanceService';
import {
  BillingProofStorageConfigurationError,
  getBillingProofStorageStatus,
  readBillingProofDocument,
  storeBillingProofDocument,
} from './billingProofStorage';
import { deliverPendingAgencyInvitations } from './agencyInvitationDeliveryService';
import { resolveCurrentAgencyMembershipForAgent } from './agencyMembershipService';
import { resolveDeveloperActorForUser } from './developerActorResolution';
import { userCanActForAdvertiser } from './advertisingOwnerAccess';
import { activatePaidLaunchAccessForOwner, type SubscriptionOwnerType } from './planAccessService';
import {
  isCommercialActivationAvailable,
  requireAnyPaidMvpLaunchAccessActivation,
  requireCommercialActivation,
  requirePaidMvpSalesOpen,
  requirePaidMvpOwnerAdmission,
  requirePaidMvpOwnerAdmissionForSettlement,
  isLocationBillboardEnabled,
  requireLocationBillboardSalesOpen,
} from './commercialActivationPolicy';
import {
  getCommercialProductKey,
  getConfiguredLaunchFeeMinor,
  getPaidMvpLaunchAccessProductKey,
  isPaidCommercialTermExpired,
  parseCanonicalCommercialTimestamp,
  resolveCommercialTerm,
} from './commercialTerm';
import type { PaidMvpLaunchAccessProductKey } from '../../shared/commercialActivation';
import { fromLocationBillboardDbUtc } from '../../shared/locationBillboardPolicy';
import { withInvoiceDescriptions } from './billingInvoiceDescriptions';

/**
 * The only billing owner identities admitted by the current foundation.
 *
 * This remains a temporary application-level allow-list until billable_accounts
 * provides database-enforced ownership; widening it would silently reintroduce
 * an unregistered polymorphic owner.
 */
export type BillingOwnerType = 'agent' | 'agency' | 'developer';

function toBillingOwnerType(value: string): BillingOwnerType {
  if (value === 'agent' || value === 'agency' || value === 'developer') return value;
  throw new TRPCError({
    code: 'PRECONDITION_FAILED',
    message: `Unregistered billing owner type: ${value}`,
  });
}

/**
 * Resolve the bounded activation gate from the persisted commercial plan.
 * Approved Launch Access terms get their exact product key. Legacy and
 * deferred terms fall through to the product-less guard, which a paid release
 * rejects even when another Launch Access product is enabled.
 */
function requireSubscriptionCommercialActivation(
  operation: string,
  plan: typeof plans.$inferSelect | null | undefined,
  ownerType: BillingOwnerType,
): void {
  const productKey = plan ? getPaidMvpLaunchAccessProductKey(plan, ownerType) : null;
  if (productKey) {
    requireCommercialActivation(operation, productKey);
    return;
  }
  requireCommercialActivation(operation);
}
export type BillingCycle = 'monthly' | 'annual';
export type CanonicalSubscriptionStatus =
  | 'trial'
  | 'pending_payment'
  | 'payment_under_review'
  | 'active'
  | 'past_due'
  | 'grace_period'
  | 'suspended'
  | 'cancelled'
  | 'expired';
export type InvoiceStatus =
  | 'draft'
  | 'issued'
  | 'submitted'
  | 'paid'
  | 'partially_paid'
  | 'overdue'
  | 'void';
export type PaymentState =
  | 'submitted'
  | 'under_review'
  | 'verified'
  | 'rejected'
  | 'reversed'
  | 'refunded';

type DbHandle = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type BillingTx = any;
type DbOrTx = DbHandle | BillingTx;
type PlanRow = typeof plans.$inferSelect;
type SubscriptionRow = typeof subscriptions.$inferSelect;
type InvoiceRow = typeof billingInvoices.$inferSelect;
type PaymentRow = typeof billingPayments.$inferSelect;
type BillingUser = {
  id: number;
  role?: string | null;
  agencyId?: number | null;
  email?: string | null;
  name?: string | null;
};

export const MAX_PROOF_BYTES = 10 * 1024 * 1024;
export const MAX_PROOF_BASE64_CHARS = Math.ceil(MAX_PROOF_BYTES / 3) * 4;
const ALLOWED_PROOF_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);
const ACTIVE_SUBSCRIPTION_STATUSES = new Set<CanonicalSubscriptionStatus>([
  'active',
  'grace_period',
]);
const BLOCKED_REVIEW_DECISIONS = new Set([
  'reject',
  'request_correction',
  'duplicate',
  'unmatched',
]);
const BILLING_FINANCE_ROLES = new Set(['super_admin']);

function nowDb() {
  return toDbTimestamp(new Date());
}

function toDbTimestamp(value: Date | string | null | undefined) {
  const timestamp = value == null ? Date.now() : parseCanonicalCommercialTimestamp(value);
  if (timestamp === null) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid commercial timestamp.' });
  }
  return new Date(timestamp).toISOString().slice(0, 19).replace('T', ' ');
}

function addMonths(value: Date, months: number) {
  const next = new Date(value);
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
}

function addDays(value: Date, days: number) {
  const next = new Date(value);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function parseJsonRecord(value: unknown): Record<string, any> {
  if (!value) return {};
  if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, any>;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function parseJsonArray(value: unknown): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      return value
        .split(',')
        .map(item => item.trim())
        .filter(Boolean);
    }
  }
  return [];
}

function centsToRand(amount: number) {
  return new Intl.NumberFormat('en-ZA', {
    style: 'currency',
    currency: 'ZAR',
    maximumFractionDigits: 0,
  }).format(amount / 100);
}

function safeFileExtension(filename: string, mimeType: string) {
  const ext = path
    .extname(filename)
    .replace(/[^a-zA-Z0-9.]/g, '')
    .toLowerCase();
  if (ext && ext.length <= 12) return ext;
  if (mimeType === 'application/pdf') return '.pdf';
  if (mimeType === 'image/png') return '.png';
  if (mimeType === 'image/webp') return '.webp';
  return '.jpg';
}

function isProductionRuntime() {
  return process.env.NODE_ENV === 'production';
}

function isBillingFinanceAdmin(user: BillingUser) {
  return Boolean(user.role && BILLING_FINANCE_ROLES.has(user.role));
}

function ownerPrefix(ownerType: BillingOwnerType) {
  const normalized = ownerType.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalized === 'AGENCY') return 'AG';
  if (normalized === 'AGENT') return 'AN';
  if (normalized === 'DEVELOPER') return 'DV';
  return normalized.slice(0, 2) || 'AC';
}

function referenceDatePart(date = new Date()) {
  return date.toISOString().slice(2, 10).replace(/-/g, '');
}

function randomReferencePart(bytes = 3) {
  return randomBytes(bytes).toString('hex').toUpperCase();
}

function buildInvoiceNumber(ownerType: BillingOwnerType, ownerId: number) {
  return `PLI-${referenceDatePart()}-${ownerPrefix(ownerType)}${ownerId}-${randomReferencePart(3)}`;
}

function buildPaymentReference(ownerType: BillingOwnerType, ownerId: number) {
  return `PL${ownerPrefix(ownerType)}${ownerId}-${randomReferencePart(3)}`;
}

function getPlanMonthlyPrice(plan: PlanRow) {
  const metadata = parseJsonRecord(plan.metadata);
  const earlyAccessPrice = Number(
    metadata.early_access_price_monthly ?? metadata.earlyAccessPriceMonthly,
  );
  if (Number.isFinite(earlyAccessPrice) && earlyAccessPrice > 0)
    return Math.round(earlyAccessPrice);
  return Number(plan.priceMonthly || plan.price || 0);
}

function getPlanAnnualPrice(plan: PlanRow) {
  const metadata = parseJsonRecord(plan.metadata);
  const explicitAnnual = Number(metadata.annual_price ?? metadata.annualPrice);
  if (Number.isFinite(explicitAnnual) && explicitAnnual > 0) return Math.round(explicitAnnual);

  const monthly = getPlanMonthlyPrice(plan);
  const discountPercent = Number(
    metadata.annual_discount_percent ?? metadata.annualDiscountPercent ?? 0,
  );
  const boundedDiscount = Number.isFinite(discountPercent)
    ? Math.max(0, Math.min(100, discountPercent))
    : 0;
  return Math.round(monthly * 12 * (1 - boundedDiscount / 100));
}

export function getManualEftBillingAmount(plan: PlanRow, billingCycle: BillingCycle) {
  return billingCycle === 'annual' ? getPlanAnnualPrice(plan) : getPlanMonthlyPrice(plan);
}

function getBillingCycleMonths(billingCycle: BillingCycle) {
  return billingCycle === 'annual' ? 12 : 1;
}

function parseDbDate(value?: string | Date | null) {
  const timestamp = parseCanonicalCommercialTimestamp(value);
  return timestamp === null ? null : new Date(timestamp);
}

function resolveInvoicePeriod(input: {
  subscription?: SubscriptionRow | null;
  requestedPlanId: number;
  billingCycle: BillingCycle;
  now?: Date;
}) {
  const now = input.now || new Date();
  const currentEnd = parseDbDate(input.subscription?.currentPeriodEnd);
  const graceEnd = parseDbDate(input.subscription?.graceEndsAt);
  const status = input.subscription?.status as CanonicalSubscriptionStatus | undefined;
  const samePlan = Number(input.subscription?.planId || 0) === input.requestedPlanId;
  const activeRenewal =
    samePlan && status === 'active' && currentEnd && currentEnd.getTime() > now.getTime();
  const graceRenewal =
    samePlan &&
    status === 'grace_period' &&
    currentEnd &&
    (!graceEnd || graceEnd.getTime() >= now.getTime());
  const periodStart = activeRenewal || graceRenewal ? currentEnd! : now;
  const periodEnd = addMonths(periodStart, getBillingCycleMonths(input.billingCycle));

  return {
    periodStart,
    periodEnd,
    reason: activeRenewal
      ? 'active_early_renewal'
      : graceRenewal
        ? 'grace_period_renewal'
        : status && ACTIVE_SUBSCRIPTION_STATUSES.has(status) && !samePlan
          ? 'verified_upgrade'
          : status === 'expired' || status === 'cancelled'
            ? 'late_reactivation'
            : 'first_activation',
  };
}

function buildInvoicePriceSnapshot(input: {
  plan: PlanRow;
  billingCycle: BillingCycle;
  commercialTermKind?: string | null;
  baseAmount: number;
  discountAmount: number;
  amountDue: number;
  couponCode?: string | null;
}) {
  const metadata = parseJsonRecord(input.plan.metadata);
  return {
    planId: input.plan.id,
    planName: input.plan.name,
    planDisplayName: input.plan.displayName,
    segment: input.plan.segment,
    billingCycle: input.billingCycle,
    commercialTermKind: input.commercialTermKind || 'recurring_subscription',
    currency: input.plan.currency || 'ZAR',
    baseAmount: input.baseAmount,
    discountAmount: input.discountAmount,
    couponCode: input.couponCode || null,
    taxAmount: 0,
    taxTreatment: metadata.tax_treatment || metadata.taxTreatment || 'not_configured',
    totalDue: input.amountDue,
    lockedAt: nowDb(),
  };
}

function resolveActivationPeriod(input: {
  invoice: InvoiceRow;
  subscription?: SubscriptionRow | null;
  activatedAt?: Date;
}) {
  const metadata = parseJsonRecord(input.invoice.metadata);
  const requestedPlanId = Number(metadata.requested_plan_id || input.invoice.planId || 0);
  const billingCycle = input.invoice.billingCycle as BillingCycle;
  return resolveInvoicePeriod({
    subscription: input.subscription,
    requestedPlanId,
    billingCycle,
    now: input.activatedAt || new Date(),
  });
}

async function resolveCouponDiscount(
  db: DbOrTx,
  input: { couponCode?: string; planId: number; amount: number },
) {
  const code = input.couponCode?.trim().toUpperCase();
  if (!code) return { coupon: null, discountAmount: 0 };

  const [coupon] = await db.select().from(coupons).where(eq(coupons.code, code)).limit(1);
  if (!coupon || !coupon.isActive) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Coupon is invalid or inactive.' });
  }

  const now = Date.now();
  if (coupon.validFrom) {
    const validFrom = parseDbDate(coupon.validFrom);
    if (validFrom && validFrom.getTime() > now) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'Coupon is not active yet.' });
    }
  }
  if (coupon.validUntil) {
    const validUntil = parseDbDate(coupon.validUntil);
    if (validUntil && validUntil.getTime() < now) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'Coupon has expired.' });
    }
  }

  const appliesToPlans = parseJsonArray(coupon.appliesToPlans);
  if (appliesToPlans.length && !appliesToPlans.includes(String(input.planId))) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Coupon does not apply to this plan.' });
  }

  const rawDiscount =
    coupon.discountType === 'amount'
      ? Number(coupon.discountAmount || 0)
      : Math.round(input.amount * (Number(coupon.discountAmount || 0) / 100));
  const discountAmount = Math.max(0, Math.min(input.amount, rawDiscount));

  return { coupon, discountAmount };
}

function assertAgencyAdmin(user: BillingUser) {
  if (!user.agencyId) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'User must belong to an agency.' });
  }
  return Number(user.agencyId);
}

async function getAgencyOrThrow(db: DbOrTx, agencyId: number) {
  const [agency] = await db.select().from(agencies).where(eq(agencies.id, agencyId)).limit(1);
  if (!agency) throw new TRPCError({ code: 'NOT_FOUND', message: 'Agency not found.' });
  return agency;
}

/** Resolve the typed billing principal; polymorphic owner keys are display-only during cutover. */
async function resolveBillableAccountId(
  db: DbOrTx,
  ownerType: BillingOwnerType,
  ownerId: number,
) {
  const predicate =
    ownerType === 'agent'
      ? eq(billableAccounts.userId, ownerId)
      : ownerType === 'agency'
        ? eq(billableAccounts.agencyId, ownerId)
        : eq(billableAccounts.developerOrganisationId, ownerId);
  const [account] = await db
    .select({ id: billableAccounts.id })
    .from(billableAccounts)
    .where(and(eq(billableAccounts.accountKind, ownerType), predicate))
    .limit(1);
  if (account) return Number(account.id);

  // New principals are admitted at the same transaction boundary as their
  // first billing fact. Typed foreign keys reject unknown owners; the unique
  // owner constraint makes concurrent admission idempotent.
  try {
    await db
      .insert(billableAccounts)
      .values(
        ownerType === 'agent'
          ? { accountKind: ownerType, userId: ownerId }
          : ownerType === 'agency'
            ? { accountKind: ownerType, agencyId: ownerId }
            : { accountKind: ownerType, developerOrganisationId: ownerId },
      )
      .onDuplicateKeyUpdate({ set: { accountKind: ownerType } });
  } catch {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: `No billable account exists for ${ownerType}:${ownerId}.`,
    });
  }
  const [created] = await db
    .select({ id: billableAccounts.id })
    .from(billableAccounts)
    .where(and(eq(billableAccounts.accountKind, ownerType), predicate))
    .limit(1);
  if (!created) {
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: `Billable account admission did not produce ${ownerType}:${ownerId}.`,
    });
  }
  return Number(created.id);
}

/**
 * Agency billing mutations share this lock order: agency, subscription, then
 * invoice/payment. Keeping the agency row first prevents checkout and finance
 * review from taking the same records in opposite orders.
 */
async function lockAgencyBillingState(tx: BillingTx, agencyId: number) {
  // Resolve the billing principal only after the owner lock: its ordinary
  // SELECT would otherwise establish a pre-lock REPEATABLE READ snapshot.
  await tx.execute(sql`SELECT id FROM agencies WHERE id = ${agencyId} FOR UPDATE`);
  const billableAccountId = await resolveBillableAccountId(tx, 'agency', agencyId);
  const agency = await getAgencyOrThrow(tx, agencyId);
  await tx.execute(sql`
    SELECT id
    FROM subscriptions
    WHERE billable_account_id = ${billableAccountId}
    FOR UPDATE
  `);
  const [subscription] = await tx
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.billableAccountId, billableAccountId))
    .limit(1);
  return { agency, subscription: subscription || null };
}

async function lockAgencyInvoice(tx: BillingTx, input: { invoiceId: number; agencyId: number }) {
  const billableAccountId = await resolveBillableAccountId(tx, 'agency', input.agencyId);
  await tx.execute(sql`
    SELECT id
    FROM billing_invoices
    WHERE id = ${input.invoiceId}
      AND billable_account_id = ${billableAccountId}
    FOR UPDATE
  `);
  return getInvoiceForOwnerOrThrow(tx, input.invoiceId, 'agency', input.agencyId);
}

async function lockInvoicePayment(tx: BillingTx, input: { paymentId: number; invoiceId: number }) {
  await tx.execute(sql`
    SELECT id
    FROM billing_payments
    WHERE id = ${input.paymentId} AND invoice_id = ${input.invoiceId}
    FOR UPDATE
  `);
  const [payment] = await tx
    .select()
    .from(billingPayments)
    .where(
      and(eq(billingPayments.id, input.paymentId), eq(billingPayments.invoiceId, input.invoiceId)),
    )
    .limit(1);
  if (!payment) throw new TRPCError({ code: 'NOT_FOUND', message: 'Payment not found.' });
  return payment;
}

async function getInvoiceForOwnerOrThrow(
  db: DbOrTx,
  invoiceId: number,
  ownerType: BillingOwnerType,
  ownerId: number,
) {
  const billableAccountId = await resolveBillableAccountId(db, ownerType, ownerId);
  const [invoice] = await db
    .select()
    .from(billingInvoices)
    .where(
      and(
        eq(billingInvoices.id, invoiceId),
        eq(billingInvoices.billableAccountId, billableAccountId),
      ),
    )
    .limit(1);

  if (!invoice) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Invoice not found.' });
  }
  return invoice;
}

async function getLatestInvoicePaymentTotal(db: DbOrTx, invoiceId: number) {
  const [row] = await db
    .select({ total: sql<number>`COALESCE(SUM(${billingPayments.amount}), 0)` })
    .from(billingPayments)
    .where(and(eq(billingPayments.invoiceId, invoiceId), eq(billingPayments.state, 'verified')));
  return Number(row?.total || 0);
}

async function logBillingEvent(
  db: DbOrTx,
  input: {
    ownerType: BillingOwnerType;
    ownerId: number;
    subscriptionId?: number | null;
    invoiceId?: number | null;
    paymentId?: number | null;
    actorUserId?: number | null;
    eventType: string;
    message?: string;
    beforeData?: Record<string, any> | null;
    afterData?: Record<string, any> | null;
    metadata?: Record<string, any> | null;
  },
) {
  const billableAccountId = await resolveBillableAccountId(db, input.ownerType, input.ownerId);
  await db.insert(billingAuditEvents).values({
    ownerType: input.ownerType,
    ownerId: input.ownerId,
    billableAccountId,
    subscriptionId: input.subscriptionId || null,
    invoiceId: input.invoiceId || null,
    paymentId: input.paymentId || null,
    actorUserId: input.actorUserId || null,
    eventType: input.eventType,
    message: input.message || null,
    beforeData: input.beforeData || null,
    afterData: input.afterData || null,
    metadata: input.metadata || null,
  });
}

async function notifyAgencyUsers(
  db: DbOrTx,
  input: {
    agencyId: number;
    type: string;
    title: string;
    content: string;
    data?: Record<string, any>;
  },
) {
  try {
    const agencyUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.agencyId, input.agencyId));
    if (!agencyUsers.length) return;

    await db.insert(notifications).values(
      agencyUsers.map(user => ({
        userId: user.id,
        type: 'system_alert' as const,
        title: input.title,
        content: input.content,
        data: JSON.stringify({ notificationType: input.type, ...(input.data || {}) }),
        isRead: 0,
      })),
    );
  } catch (error) {
    console.warn('[BillingFoundation] Notification insert skipped', {
      agencyId: input.agencyId,
      message: (error as any)?.message,
    });
  }
}

/**
 * Billing milestones must reach a paying agent in-product, not only as page
 * toasts. Solo owners have exactly one notification target: their own user.
 */
async function notifyAgentOwner(
  db: DbOrTx,
  input: {
    ownerId: number;
    type: string;
    title: string;
    content: string;
    actionUrl?: string;
    data?: Record<string, any>;
  },
) {
  try {
    await db.insert(notifications).values({
      userId: input.ownerId,
      type: 'system_alert' as const,
      title: input.title,
      content: input.content,
      data: JSON.stringify({
        notificationType: input.type,
        ...(input.actionUrl ? { actionUrl: input.actionUrl } : {}),
        ...(input.data || {}),
      }),
      isRead: 0,
    });
  } catch (error) {
    console.warn('[BillingFoundation] Notification insert skipped', {
      ownerId: input.ownerId,
      message: (error as any)?.message,
    });
  }
}

/**
 * Developer Launch Access is owned by the organisation, not by the user row
 * whose id happens to appear in a request. Keep billing milestones addressed
 * to the canonical active organisation owner so identity survives term expiry.
 */
async function notifyDeveloperOrganisationOwners(
  db: DbOrTx,
  input: {
    organisationId: number;
    type: string;
    title: string;
    content: string;
    actionUrl?: string;
    data?: Record<string, any>;
  },
) {
  try {
    const owners = await db
      .select({ id: users.id })
      .from(developerOrganisationMemberships)
      .innerJoin(users, eq(developerOrganisationMemberships.userId, users.id))
      .where(
        and(
          eq(developerOrganisationMemberships.organisationId, input.organisationId),
          eq(developerOrganisationMemberships.status, 'active'),
          eq(developerOrganisationMemberships.role, 'owner'),
        ),
      );
    if (!owners.length) return;

    await db.insert(notifications).values(
      owners.map(owner => ({
        userId: owner.id,
        type: 'system_alert' as const,
        title: input.title,
        content: input.content,
        data: JSON.stringify({
          notificationType: input.type,
          ...(input.actionUrl ? { actionUrl: input.actionUrl } : {}),
          ...(input.data || {}),
        }),
        isRead: 0,
      })),
    );
  } catch (error) {
    console.warn('[BillingFoundation] Developer notification insert skipped', {
      organisationId: input.organisationId,
      message: (error as any)?.message,
    });
  }
}

async function syncAgencyBillingShadow(
  db: DbOrTx,
  input: {
    agencyId: number;
    planId?: number | null;
    status: CanonicalSubscriptionStatus;
    periodEnd?: string | null;
  },
) {
  const legacyStatus =
    input.status === 'active' || input.status === 'grace_period'
      ? 'active'
      : input.status === 'past_due'
        ? 'past_due'
        : input.status === 'cancelled'
          ? 'canceled'
          : input.status === 'suspended'
            ? 'unpaid'
            : 'incomplete';

  await db
    .update(agencies)
    .set({
      subscriptionPlan: input.planId ? String(input.planId) : 'manual_eft',
      subscriptionStatus: input.status,
      subscriptionExpiry: input.periodEnd || null,
    })
    .where(eq(agencies.id, input.agencyId));

  // The historical agency_subscriptions table was retired before launch. These agency columns
  // are display snapshots only; canonical access remains in subscriptions.
  return legacyStatus;
}

async function upsertPendingSubscription(
  db: DbOrTx,
  input: {
    ownerType: 'agent' | 'agency' | 'developer';
    ownerId: number;
    requestedPlanId: number;
    actorUserId: number;
    metadata: Record<string, any>;
  },
) {
  const billableAccountId = await resolveBillableAccountId(db, input.ownerType, input.ownerId);
  const [existing] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.billableAccountId, billableAccountId))
    .limit(1);

  if (
    existing &&
    ACTIVE_SUBSCRIPTION_STATUSES.has(existing.status as CanonicalSubscriptionStatus)
  ) {
    return {
      subscription: existing,
      pendingPlanId: input.requestedPlanId,
      accessChangeDeferred: existing.planId !== input.requestedPlanId,
    };
  }

  await db
    .insert(subscriptions)
    .values({
      ownerType: input.ownerType,
      ownerId: input.ownerId,
      billableAccountId,
      planId: input.requestedPlanId,
      status: 'pending_payment',
      metadata: input.metadata,
      createdBy: input.actorUserId,
      updatedBy: input.actorUserId,
    })
    .onDuplicateKeyUpdate({
      set: {
        planId: input.requestedPlanId,
        status: 'pending_payment',
        metadata: input.metadata,
        updatedBy: input.actorUserId,
        billableAccountId,
      },
    });

  const [subscription] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.billableAccountId, billableAccountId))
    .limit(1);

  if (!subscription) {
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Subscription could not be created.',
    });
  }

  return { subscription, pendingPlanId: input.requestedPlanId, accessChangeDeferred: false };
}

export function getManualEftBankDetails(
  productKey?: PaidMvpLaunchAccessProductKey | 'location_billboard',
) {
  const available =
    productKey === 'location_billboard'
      ? isLocationBillboardEnabled()
      : isCommercialActivationAvailable(process.env, productKey);
  if (!available) {
    return {
      configured: false,
      canIssueInvoices: false,
      localFixture: false,
      accountName: 'Commercial activation unavailable',
      bankName: 'Commercial activation unavailable',
      branchCode: '',
      accountNumber: '',
      maskedAccountNumber: '',
      accountType: '',
      supportEmail: '',
      configurationMessage:
        'Commercial activation is unavailable during preparation-only onboarding.',
    };
  }
  const required = {
    accountName: process.env.BILLING_EFT_ACCOUNT_NAME,
    bankName: process.env.BILLING_EFT_BANK_NAME,
    branchCode: process.env.BILLING_EFT_BRANCH_CODE,
    accountNumber: process.env.BILLING_EFT_ACCOUNT_NUMBER,
    accountType: process.env.BILLING_EFT_ACCOUNT_TYPE,
    supportEmail: process.env.BILLING_SUPPORT_EMAIL,
  };
  const missing = Object.entries(required)
    .filter(([, value]) => !String(value || '').trim())
    .map(([key]) => key);
  const configured = missing.length === 0;
  const localFixture = !configured && !isProductionRuntime();
  const accountNumber = configured ? required.accountNumber! : '0000000000';

  return {
    configured,
    canIssueInvoices: configured || !isProductionRuntime(),
    localFixture,
    accountName: configured ? required.accountName! : 'LOCAL TEST EFT ACCOUNT - NOT PAYABLE',
    bankName: configured ? required.bankName! : 'Local test bank',
    branchCode: configured ? required.branchCode! : '000000',
    accountNumber,
    maskedAccountNumber:
      accountNumber.length > 4
        ? `${'*'.repeat(accountNumber.length - 4)}${accountNumber.slice(-4)}`
        : accountNumber,
    accountType: configured ? required.accountType! : 'Local test account',
    supportEmail: required.supportEmail || SUPPORT_EMAIL,
    missingConfiguration: missing,
    configurationMessage: configured
      ? null
      : isProductionRuntime()
        ? 'Manual EFT bank details are not configured for production.'
        : 'Local EFT fixture only. Do not treat these values as payable bank instructions.',
  };
}

export async function listBillingPlans(segment: 'agency' | 'agent' | 'developer' = 'agency') {
  // Developer products are served through billing.commercialCatalog. Do not
  // expose the historical raw-plan shape, whose non-null price columns cannot
  // represent an unconfigured once-off Launch Access fee safely.
  if (segment === 'developer') return [];

  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });

  const availablePlans = await db
    .select()
    .from(plans)
    .where(and(eq(plans.segment, segment), eq(plans.isActive, 1)))
    .orderBy(plans.sortOrder);

  // Free-trial plans are not a launch-path product. Keep the generic term
  // available to future internal products, but do not expose old automatic
  // trial choices through the active billing-plan surface.
  return availablePlans.filter(plan => Boolean(getPaidMvpLaunchAccessProductKey(plan, segment)));
}

async function assertDeveloperOwner(db: DbOrTx, user: BillingUser): Promise<number> {
  if (user.role !== 'property_developer') {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'Developer Launch Access billing is restricted to the owning developer account.',
    });
  }

  const actor = await resolveDeveloperActorForUser(db, user.id);
  if (!actor) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Developer profile not found.' });
  }
  if (actor.organisation.status !== 'approved') {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: 'Developer organisation approval is required before Launch Access billing.',
    });
  }
  return actor.organisationId;
}

type LaunchBillingOwnerType = 'agent' | 'agency' | 'developer';

type LaunchBillingOwner = {
  ownerType: LaunchBillingOwnerType;
  ownerId: number;
  displayName: string;
};

function isLaunchBillingOwnerType(value: string): value is LaunchBillingOwnerType {
  return value === 'agent' || value === 'agency' || value === 'developer';
}

async function resolveLaunchBillingOwner(
  db: DbOrTx,
  user: BillingUser,
): Promise<LaunchBillingOwner> {
  if (user.role === 'agent') {
    const [agentUser] = await db
      .select({ id: users.id, name: users.name, email: users.email, role: users.role })
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1);
    if (!agentUser || agentUser.role !== 'agent') {
      throw new TRPCError({
        code: 'FORBIDDEN',
        message: 'Agent billing requires an agent account.',
      });
    }

    const [agentProfile] = await db
      .select({ id: agents.id })
      .from(agents)
      .where(eq(agents.userId, agentUser.id))
      .limit(1);
    const membership = agentProfile
      ? await resolveCurrentAgencyMembershipForAgent(db, Number(agentProfile.id))
      : null;
    if (membership) {
      // An affiliated agent operates under the agency's commercial owner.
      // Do not create a second individual billing account, invoice, or proof
      // path while that membership is current.
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message:
          'Your agency manages Launch Access for your current agency membership. Ask the agency owner about commercial activation.',
      });
    }

    return {
      ownerType: 'agent',
      ownerId: Number(agentUser.id),
      displayName: agentUser.name || agentUser.email || `Agent ${agentUser.id}`,
    };
  }

  if (user.role === 'agency_admin') {
    const agencyId = assertAgencyAdmin(user);
    const agency = await getAgencyOrThrow(db, agencyId);
    return { ownerType: 'agency', ownerId: agencyId, displayName: agency.name };
  }

  if (user.role === 'property_developer') {
    const developerId = await assertDeveloperOwner(db, user);
    return {
      ownerType: 'developer',
      ownerId: developerId,
      displayName: user.name || user.email || `Developer ${developerId}`,
    };
  }

  throw new TRPCError({
    code: 'FORBIDDEN',
    message: 'Launch Access billing is restricted to an owning agent, agency or developer account.',
  });
}

async function lockLaunchBillingState(tx: BillingTx, owner: LaunchBillingOwner) {
  if (owner.ownerType === 'agency') {
    return lockAgencyBillingState(tx, owner.ownerId);
  }

  if (owner.ownerType === 'agent') {
    await tx.execute(sql`SELECT id FROM users WHERE id = ${owner.ownerId} FOR UPDATE`);
  } else {
    await tx.execute(
      sql`SELECT id FROM developer_organisations WHERE id = ${owner.ownerId} FOR UPDATE`,
    );
  }
  const billableAccountId = await resolveBillableAccountId(tx, owner.ownerType, owner.ownerId);
  await tx.execute(sql`
    SELECT id
    FROM subscriptions
    WHERE billable_account_id = ${billableAccountId}
    FOR UPDATE
  `);
  const [subscription] = await tx
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.billableAccountId, billableAccountId))
    .limit(1);
  return { subscription: subscription || null };
}

async function lockLaunchInvoice(
  tx: BillingTx,
  input: { invoiceId: number; owner: LaunchBillingOwner },
) {
  await tx.execute(sql`
    SELECT id
    FROM billing_invoices
    WHERE id = ${input.invoiceId}
      AND owner_type = ${input.owner.ownerType}
      AND owner_id = ${input.owner.ownerId}
    FOR UPDATE
  `);
  return getInvoiceForOwnerOrThrow(tx, input.invoiceId, input.owner.ownerType, input.owner.ownerId);
}

async function getLaunchPlanForOwner(
  db: DbOrTx,
  ownerType: LaunchBillingOwnerType,
  requestedPlanId?: number,
): Promise<PlanRow> {
  const segment = ownerType === 'agency' ? 'agency' : ownerType;
  const candidates = requestedPlanId
    ? await db.select().from(plans).where(eq(plans.id, requestedPlanId)).limit(1)
    : await db
        .select()
        .from(plans)
        .where(and(eq(plans.segment, segment), eq(plans.isActive, 1)))
        .orderBy(plans.sortOrder, plans.id);
  const plan = candidates.find(candidate => {
    return (
      Boolean(getPaidMvpLaunchAccessProductKey(candidate, ownerType)) &&
      candidate.segment === segment
    );
  });
  if (!plan) {
    throw new TRPCError({
      code: 'NOT_FOUND',
      message: `${ownerType[0].toUpperCase()}${ownerType.slice(1)} Launch Access is not configured in the canonical commercial catalog.`,
    });
  }
  const term = resolveCommercialTerm(plan);
  const launchFee = getConfiguredLaunchFeeMinor(plan);
  if (term.durationDays !== 90 || term.autoRenews || launchFee === null || launchFee <= 0) {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: `${plan.displayName} is not configured with its approved 90-day once-off terms.`,
    });
  }
  return plan;
}

/**
 * Issue a canonical once-off Launch Access invoice for any supported supply
 * owner. The function creates pending commercial state only; verified finance
 * review is the only activation boundary.
 */
export async function requestPaidLaunchAccessInvoice(input: {
  user: BillingUser;
  planId?: number;
  legalAcceptance?: unknown;
}) {
  requireAnyPaidMvpLaunchAccessActivation('Invoice requests');
  requirePaidMvpSalesOpen('Invoice requests');
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });

  const owner = await resolveLaunchBillingOwner(db, input.user);
  requirePaidMvpOwnerAdmission('Invoice requests', owner);
  const ownerProductKey = `${owner.ownerType}_launch_access` as PaidMvpLaunchAccessProductKey;
  requireCommercialActivation('Invoice requests', ownerProductKey);
  const bankDetails = getManualEftBankDetails(ownerProductKey);
  if (!bankDetails.canIssueInvoices) {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: bankDetails.configurationMessage || 'Manual EFT bank details are not configured.',
    });
  }

  return db.transaction(async tx => {
    // Lock the owner state before the first transaction-consistent plan and
    // subscription reads. A concurrent retry may otherwise establish an old
    // REPEATABLE READ snapshot before waiting on the owner lock and then miss
    // the invoice committed by the first checkout.
    const lockedState = await lockLaunchBillingState(tx, owner);
    const choice = paidLegalAcceptanceSchema.safeParse(input.legalAcceptance);
    if (!choice.success) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message:
          'Review the Terms and Privacy Notice, and explicitly confirm the once-off purchase before requesting an invoice.',
      });
    }
    const acceptance = await validateCurrentLegalAcceptanceInTransaction(tx, {
      bundleId: choice.data.bundleId,
      termsAccepted: choice.data.termsAccepted,
    }).catch(error => {
      if (!(error instanceof RegistrationLegalError)) throw error;
      throw new TRPCError({
        code: error.code === 'LEGAL_VERSION_STALE' ? 'CONFLICT' : 'PRECONDITION_FAILED',
        message:
          error.code === 'LEGAL_RELEASE_UNAVAILABLE'
            ? 'Invoice requests are temporarily unavailable because the released legal documents are unavailable.'
            : error.message,
      });
    });
    const plan = await getLaunchPlanForOwner(
      tx,
      owner.ownerType,
      input.planId ?? choice.data.quote.planId,
    );
    const term = resolveCommercialTerm(plan);
    const launchFee = getConfiguredLaunchFeeMinor(plan)!;
    if (
      choice.data.quote.planId !== plan.id ||
      choice.data.quote.amountDue !== launchFee ||
      choice.data.quote.currency !== (plan.currency || 'ZAR')
    ) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'The product or price has changed. Review the current price and choose again.',
      });
    }
    // Existing accounts make a new, explicit purchase commitment here. Never
    // backfill or mislabel it as historical registration consent.
    const { source: _registrationSource, ...releasedDocuments } = acceptance;
    const commitment = {
      ...releasedDocuments,
      source: 'paid_access_invoice_request',
      termsAccepted: true,
      purchaseAccepted: true,
      planId: plan.id,
      commercialProductKey: getCommercialProductKey(plan),
      amountDue: launchFee,
      currency: plan.currency || 'ZAR',
      commercialTermKind: 'paid_launch_access',
      durationDays: term.durationDays,
      autoRenews: false,
      paymentMethod: 'manual_eft',
      entitlementStartsOnVerifiedActivation: true,
    };
    const recordCommitment = (invoiceId: number, subscriptionId: number) =>
      logBillingEvent(tx, {
        ownerType: owner.ownerType,
        ownerId: owner.ownerId,
        invoiceId,
        subscriptionId,
        actorUserId: input.user.id,
        eventType: 'invoice_commitment_accepted',
        message: 'Released Terms and once-off Launch Access purchase explicitly accepted.',
        afterData: commitment,
      });
    const lockedSubscription = lockedState.subscription;

    if (
      lockedSubscription &&
      ACTIVE_SUBSCRIPTION_STATUSES.has(lockedSubscription.status as CanonicalSubscriptionStatus) &&
      isPaidCommercialTermExpired(
        term,
        lockedSubscription.status,
        lockedSubscription.currentPeriodEnd,
      )
    ) {
      await tx
        .update(subscriptions)
        .set({ status: 'expired', updatedBy: input.user.id })
        .where(eq(subscriptions.id, lockedSubscription.id));
    }

    // One Launch Access order at a time: while finance is reviewing a submitted
    // payment notice no second order may be created, and the subscription must
    // not be rolled back from payment_under_review to pending_payment.
    if (lockedSubscription) {
      const [underReview] = await tx
        .select()
        .from(billingInvoices)
        .where(
          and(
            eq(billingInvoices.subscriptionId, lockedSubscription.id),
            eq(billingInvoices.status, 'submitted'),
          ),
        )
        .limit(1);
      if (underReview) {
        // Idempotent: hand back the order already under review so the client
        // shows Finance review. No second order, no subscription rewrite.
        return {
          ownerType: owner.ownerType,
          ownerId: owner.ownerId,
          plan,
          subscription: lockedSubscription,
          invoice: underReview,
          bankDetails,
          paymentReference: underReview.paymentReference,
          reused: true,
        };
      }
    }

    const productKey = getCommercialProductKey(plan);
    const subscriptionResult = await upsertPendingSubscription(tx, {
      ownerType: owner.ownerType,
      ownerId: owner.ownerId,
      requestedPlanId: plan.id,
      actorUserId: input.user.id,
      metadata: {
        billing_provider: 'manual_eft',
        requested_plan_id: plan.id,
        commercial_product_key: productKey,
        commercial_term_kind: 'paid_launch_access',
        commercial_term_duration_days: term.durationDays,
        commercial_auto_renews: false,
        requested_billing_cycle: 'once_off',
      },
    });

    const outstandingInvoices = await tx
      .select()
      .from(billingInvoices)
      .where(
        and(
          eq(billingInvoices.billableAccountId, subscriptionResult.subscription.billableAccountId),
          eq(billingInvoices.subscriptionId, subscriptionResult.subscription.id),
          inArray(billingInvoices.status, ['issued', 'submitted', 'partially_paid', 'overdue']),
        ),
      )
      .orderBy(desc(billingInvoices.createdAt))
      .for('update');
    const outstandingInvoice = outstandingInvoices[0];
    if (outstandingInvoice) {
      const sameTerms =
        outstandingInvoice.planId === plan.id &&
        outstandingInvoice.commercialTermKind === 'paid_launch_access' &&
        Number(outstandingInvoice.amountDue) === launchFee &&
        String(outstandingInvoice.currency || '') === String(plan.currency || 'ZAR');
      if (!sameTerms) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: `An outstanding ${plan.displayName} invoice already exists with different commercial terms.`,
        });
      }
      await recordCommitment(outstandingInvoice.id, subscriptionResult.subscription.id);
      return {
        ownerType: owner.ownerType,
        ownerId: owner.ownerId,
        plan,
        subscription: subscriptionResult.subscription,
        invoice: outstandingInvoice,
        bankDetails,
        paymentReference: outstandingInvoice.paymentReference,
        reused: true,
      };
    }

    // Only new invoices require professional approval. Existing orders above
    // keep their reference and settlement path even if the profile changes.
    // Lock the current decision through issuance. A refusal rolls back any
    // pending account/subscription writes in this transaction.
    if (owner.ownerType === 'agent') {
      const profiles = await tx
        .select({ status: agents.status, emailVerified: users.emailVerified, role: users.role })
        .from(agents)
        .innerJoin(users, eq(users.id, agents.userId))
        .where(eq(agents.userId, owner.ownerId))
        .limit(2)
        .for('update');
      const [profile] = profiles;
      if (profiles.length !== 1 || profile?.role !== 'agent' || profile.emailVerified !== 1 ||
          profile.status !== 'approved') {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message: 'Professional approval is required before a new Launch Access invoice. Check your profile status on the dashboard.',
        });
      }
    }

    const billableAccountId = await resolveBillableAccountId(tx, owner.ownerType, owner.ownerId);
    const invoiceNumber = buildInvoiceNumber(owner.ownerType, owner.ownerId);
    const paymentReference = buildPaymentReference(owner.ownerType, owner.ownerId);
    const priceSnapshot = buildInvoicePriceSnapshot({
      plan,
      billingCycle: 'monthly',
      commercialTermKind: 'paid_launch_access',
      baseAmount: launchFee,
      discountAmount: 0,
      amountDue: launchFee,
    });
    const [invoiceInsert] = await tx
      .insert(billingInvoices)
      .values({
        ownerType: owner.ownerType,
        ownerId: owner.ownerId,
        billableAccountId,
        subscriptionId: subscriptionResult.subscription.id,
        planId: plan.id,
        invoiceNumber,
        paymentReference,
        status: 'issued',
        // The legacy column only supports recurring cycles. The authoritative
        // commercialTermKind and once-off metadata below make this a fixed
        // Launch Access invoice, never a monthly recurring charge.
        billingCycle: 'monthly',
        commercialTermKind: 'paid_launch_access',
        amountDue: launchFee,
        amountPaid: 0,
        discountAmount: 0,
        currency: plan.currency || 'ZAR',
        issuedAt: nowDb(),
        dueAt: toDbTimestamp(addDays(new Date(), 7)),
        periodStart: null,
        periodEnd: null,
        lineItems: [
          {
            description: `${plan.displayName} · 90 days · once-off`,
            planId: plan.id,
            planName: plan.name,
            planDisplayName: plan.displayName,
            segment: plan.segment,
            commercialProductKey: productKey,
            commercialTermKind: 'paid_launch_access',
            commercialTermDurationDays: term.durationDays,
            billingCycle: 'once_off',
            billingInterval: 'once_off',
            currency: plan.currency || 'ZAR',
            amount: launchFee,
            discountAmount: 0,
            taxAmount: 0,
            total: launchFee,
          },
        ],
        metadata: {
          billing_provider: 'manual_eft',
          payment_adapter: 'manual_eft',
          price_locked_at_invoice: true,
          eft_bank_details: {
            accountName: bankDetails.accountName,
            bankName: bankDetails.bankName,
            accountNumber: bankDetails.accountNumber,
            accountType: bankDetails.accountType,
            branchCode: bankDetails.branchCode,
          },
          price_snapshot: { ...priceSnapshot, billingInterval: 'once_off' },
          requested_plan_id: plan.id,
          requested_billing_cycle: 'once_off',
          commercial_product_key: productKey,
          commercial_term_kind: 'paid_launch_access',
          commercial_term_duration_days: term.durationDays,
          commercial_auto_renews: false,
          entitlement_starts_on_verified_activation: true,
          dedicated_advertising_budget_included: false,
          legal_bundle_id: acceptance.bundleId,
        },
        createdBy: input.user.id,
        updatedBy: input.user.id,
      })
      .$returningId();
    const invoiceId = Number(invoiceInsert.id);
    await recordCommitment(invoiceId, subscriptionResult.subscription.id);

    await logBillingEvent(tx, {
      ownerType: owner.ownerType,
      ownerId: owner.ownerId,
      subscriptionId: subscriptionResult.subscription.id,
      invoiceId,
      actorUserId: input.user.id,
      eventType: 'invoice_issued',
      message: `Manual EFT invoice ${invoiceNumber} issued for ${plan.displayName}.`,
      afterData: {
        planId: plan.id,
        invoiceNumber,
        paymentReference,
        amountDue: launchFee,
        billingInterval: 'once_off',
        commercialTermKind: 'paid_launch_access',
        commercialTermDurationDays: term.durationDays,
      },
    });

    if (owner.ownerType === 'agency') {
      await syncAgencyBillingShadow(tx, {
        agencyId: owner.ownerId,
        planId: plan.id,
        status: subscriptionResult.subscription.status as CanonicalSubscriptionStatus,
        periodEnd: subscriptionResult.subscription.currentPeriodEnd || null,
      });
      await notifyAgencyUsers(tx, {
        agencyId: owner.ownerId,
        type: 'invoice_issued',
        title: 'Launch Access invoice issued',
        content: `Invoice ${invoiceNumber} has been issued for ${centsToRand(launchFee)} once-off Launch Access.`,
        data: { invoiceId, invoiceNumber, paymentReference },
      });
    }

    if (owner.ownerType === 'agent') {
      await notifyAgentOwner(tx, {
        ownerId: owner.ownerId,
        type: 'invoice_issued',
        title: 'Launch Access invoice issued',
        content: `Invoice ${invoiceNumber} has been issued for ${centsToRand(launchFee)} once-off Launch Access. Pay by EFT and submit your proof to continue.`,
        actionUrl: '/agent/select-package',
        data: { invoiceId, invoiceNumber, paymentReference },
      });
    }

    if (owner.ownerType === 'developer') {
      await notifyDeveloperOrganisationOwners(tx, {
        organisationId: owner.ownerId,
        type: 'invoice_issued',
        title: 'Launch Access invoice issued',
        content: `Invoice ${invoiceNumber} has been issued for ${centsToRand(launchFee)} once-off Launch Access. Pay by EFT and submit your proof to continue.`,
        actionUrl: '/developer/plans',
        data: { invoiceId, invoiceNumber, paymentReference },
      });
    }

    const [invoice] = await tx
      .select()
      .from(billingInvoices)
      .where(eq(billingInvoices.id, invoiceId))
      .limit(1);
    return {
      ownerType: owner.ownerType,
      ownerId: owner.ownerId,
      plan,
      subscription: subscriptionResult.subscription,
      invoice,
      bankDetails,
      paymentReference,
      reused: false,
    };
  });
}

/** Compatibility wrapper retained for the existing Developer billing surface. */
export async function requestDeveloperLaunchAccessInvoice(input: {
  user: BillingUser;
  legalAcceptance?: unknown;
}) {
  const result = await requestPaidLaunchAccessInvoice(input);
  return { ...result, developerId: result.ownerId };
}

export async function startAgencyManualCheckout(input: {
  user: BillingUser;
  planId: number;
  billingCycle: BillingCycle;
  couponCode?: string;
  legalAcceptance?: unknown;
}) {
  requireAnyPaidMvpLaunchAccessActivation('Manual-EFT checkout');
  requirePaidMvpSalesOpen('Manual-EFT checkout');
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });

  const agencyId = assertAgencyAdmin(input.user);
  requirePaidMvpOwnerAdmission('Manual-EFT checkout', { ownerType: 'agency', ownerId: agencyId });
  const [selectedAgencyPlan] = await db
    .select()
    .from(plans)
    .where(eq(plans.id, input.planId))
    .limit(1);
  if (
    selectedAgencyPlan &&
    selectedAgencyPlan.segment === 'agency' &&
    getPaidMvpLaunchAccessProductKey(selectedAgencyPlan, 'agency')
  ) {
    return requestPaidLaunchAccessInvoice({
      user: input.user,
      planId: input.planId,
      legalAcceptance: input.legalAcceptance,
    });
  }

  requireCommercialActivation('Manual-EFT checkout');
  const bankDetails = getManualEftBankDetails();
  if (!bankDetails.canIssueInvoices) {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: bankDetails.configurationMessage || 'Manual EFT bank details are not configured.',
    });
  }

  const proofStorage = getBillingProofStorageStatus();
  if (!proofStorage.configured) {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: proofStorage.message || 'Private proof-of-payment storage is not configured.',
    });
  }

  // This is an observation only, outside the checkout transaction. It lets a
  // stale retry return the invoice it originally observed when finance settles
  // it while the checkout is waiting for the agency lock. It is revalidated
  // under lock and never authorizes a general reuse of terminal invoices.
  const observedBillableAccountId = await resolveBillableAccountId(db, 'agency', agencyId);
  const [observedOutstandingInvoice] = await db
    .select()
    .from(billingInvoices)
    .where(
      and(
        eq(billingInvoices.billableAccountId, observedBillableAccountId),
        inArray(billingInvoices.status, ['issued', 'submitted', 'partially_paid', 'overdue']),
      ),
    )
    .orderBy(desc(billingInvoices.createdAt))
    .limit(1);

  return db.transaction(async tx => {
    // Establish a per-agency current-read boundary before any consistent reads.
    // A second checkout must wait here, then observe an invoice committed by the
    // first checkout instead of retaining a pre-lock REPEATABLE READ snapshot.
    const { agency, subscription: lockedSubscription } = await lockAgencyBillingState(tx, agencyId);
    const [plan] = await tx.select().from(plans).where(eq(plans.id, input.planId)).limit(1);
    if (!plan || plan.isActive !== 1 || plan.segment !== 'agency') {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Agency plan not found.' });
    }

    const baseAmount = getManualEftBillingAmount(plan, input.billingCycle);
    if (!Number.isFinite(baseAmount) || baseAmount <= 0) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: 'The selected agency plan does not have a valid payable manual-EFT price.',
      });
    }
    const { coupon, discountAmount } = await resolveCouponDiscount(tx, {
      couponCode: input.couponCode,
      planId: plan.id,
      amount: baseAmount,
    });
    const amountDue = Math.max(0, baseAmount - discountAmount);
    if (amountDue <= 0) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: 'Manual EFT checkout requires a positive payable amount.',
      });
    }

    const outstandingStatuses: InvoiceStatus[] = [
      'issued',
      'submitted',
      'partially_paid',
      'overdue',
    ];
    if (lockedSubscription) {
      await tx.execute(sql`
        SELECT id
        FROM billing_invoices
        WHERE billable_account_id = ${lockedSubscription.billableAccountId}
          AND subscription_id = ${lockedSubscription.id}
          AND status IN ('issued', 'submitted', 'partially_paid', 'overdue')
        FOR UPDATE
      `);

      const outstandingInvoices = await tx
        .select()
        .from(billingInvoices)
        .where(
          and(
            eq(billingInvoices.billableAccountId, lockedSubscription.billableAccountId),
            eq(billingInvoices.subscriptionId, lockedSubscription.id),
            inArray(billingInvoices.status, outstandingStatuses),
          ),
        )
        .orderBy(desc(billingInvoices.createdAt))
        .for('update');
      const outstandingInvoice = outstandingInvoices[0];

      if (outstandingInvoice) {
        const sameTerms =
          Number(outstandingInvoice.planId || 0) === Number(plan.id) &&
          outstandingInvoice.billingCycle === input.billingCycle &&
          Number(outstandingInvoice.amountDue) === amountDue &&
          String(outstandingInvoice.currency || '') === String(plan.currency || 'ZAR');
        if (!sameTerms) {
          throw new TRPCError({
            code: 'CONFLICT',
            message:
              'An outstanding manual-EFT invoice exists with different commercial terms. Resolve it before changing plan or billing cycle.',
          });
        }

        return {
          agency,
          plan,
          subscription: lockedSubscription,
          invoice: outstandingInvoice,
          bankDetails,
          paymentReference: outstandingInvoice.paymentReference,
          reused: true,
        };
      }

      if (observedOutstandingInvoice) {
        const [settledObservedInvoice] = await tx
          .select()
          .from(billingInvoices)
          .where(eq(billingInvoices.id, observedOutstandingInvoice.id))
          .for('update')
          .limit(1);
        const isSettledRetry =
          settledObservedInvoice?.status === 'paid' &&
          Number(settledObservedInvoice.subscriptionId || 0) === Number(lockedSubscription.id) &&
          Number(settledObservedInvoice.planId || 0) === Number(plan.id) &&
          settledObservedInvoice.billingCycle === input.billingCycle &&
          Number(settledObservedInvoice.amountDue) === amountDue &&
          String(settledObservedInvoice.currency || '') === String(plan.currency || 'ZAR');
        if (isSettledRetry) {
          return {
            agency,
            plan,
            subscription: lockedSubscription,
            invoice: settledObservedInvoice,
            bankDetails,
            paymentReference: settledObservedInvoice.paymentReference,
            reused: true,
            alreadyActivated: true,
          };
        }
      }
    }

    const invoiceNumber = buildInvoiceNumber('agency', agencyId);
    const paymentReference = buildPaymentReference('agency', agencyId);

    const subscriptionResult = await upsertPendingSubscription(tx, {
      ownerType: 'agency',
      ownerId: agencyId,
      requestedPlanId: plan.id,
      actorUserId: input.user.id,
      metadata: {
        billing_provider: 'manual_eft',
        requested_plan_id: plan.id,
        requested_billing_cycle: input.billingCycle,
        agency_name_snapshot: agency.name,
      },
    });
    const invoicePeriod = resolveInvoicePeriod({
      subscription: subscriptionResult.subscription,
      requestedPlanId: plan.id,
      billingCycle: input.billingCycle,
    });
    const priceSnapshot = buildInvoicePriceSnapshot({
      plan,
      billingCycle: input.billingCycle,
      baseAmount,
      discountAmount,
      amountDue,
      couponCode: coupon?.code || null,
    });

    const billableAccountId = await resolveBillableAccountId(tx, 'agency', agencyId);
    const [invoiceInsert] = await tx
      .insert(billingInvoices)
      .values({
        ownerType: 'agency',
        ownerId: agencyId,
        billableAccountId,
        subscriptionId: subscriptionResult.subscription.id,
        planId: plan.id,
        invoiceNumber,
        paymentReference,
        status: 'issued',
        billingCycle: input.billingCycle,
        amountDue,
        amountPaid: 0,
        discountAmount,
        currency: plan.currency || 'ZAR',
        issuedAt: nowDb(),
        dueAt: toDbTimestamp(addDays(new Date(), 7)),
        periodStart: toDbTimestamp(invoicePeriod.periodStart),
        periodEnd: toDbTimestamp(invoicePeriod.periodEnd),
        lineItems: [
          {
            description: `${plan.displayName} ${input.billingCycle === 'annual' ? 'annual' : 'monthly'} subscription`,
            planId: plan.id,
            planName: plan.name,
            planDisplayName: plan.displayName,
            segment: plan.segment,
            billingCycle: input.billingCycle,
            currency: plan.currency || 'ZAR',
            amount: baseAmount,
            discountAmount,
            taxAmount: 0,
            total: amountDue,
          },
        ],
        metadata: {
          billing_provider: 'manual_eft',
          payment_adapter: 'manual_eft',
          price_locked_at_invoice: true,
          price_snapshot: priceSnapshot,
          period_policy: invoicePeriod.reason,
          requested_plan_id: plan.id,
          requested_billing_cycle: input.billingCycle,
          existing_subscription_status: subscriptionResult.subscription.status,
          access_change_deferred: subscriptionResult.accessChangeDeferred,
          coupon_code: coupon?.code || null,
        },
        createdBy: input.user.id,
        updatedBy: input.user.id,
      })
      .$returningId();

    const invoiceId = Number(invoiceInsert.id);

    await syncAgencyBillingShadow(tx, {
      agencyId,
      planId: subscriptionResult.subscription.planId,
      status: subscriptionResult.subscription.status as CanonicalSubscriptionStatus,
      periodEnd: subscriptionResult.subscription.currentPeriodEnd || null,
    });

    await logBillingEvent(tx, {
      ownerType: 'agency',
      ownerId: agencyId,
      subscriptionId: subscriptionResult.subscription.id,
      invoiceId,
      actorUserId: input.user.id,
      eventType: 'invoice_issued',
      message: `Manual EFT invoice ${invoiceNumber} issued for ${agency.name}.`,
      afterData: {
        planId: plan.id,
        invoiceNumber,
        paymentReference,
        amountDue,
        billingCycle: input.billingCycle,
      },
    });

    await notifyAgencyUsers(tx, {
      agencyId,
      type: 'invoice_issued',
      title: 'Invoice issued',
      content: `Invoice ${invoiceNumber} has been issued for ${centsToRand(amountDue)}.`,
      data: { invoiceId, invoiceNumber, paymentReference },
    });

    const [invoice] = await tx
      .select()
      .from(billingInvoices)
      .where(eq(billingInvoices.id, invoiceId))
      .limit(1);

    return {
      agency,
      plan,
      subscription: subscriptionResult.subscription,
      invoice,
      bankDetails,
      paymentReference,
      reused: false,
    };
  });
}

function customerPaymentProjection(payment: PaymentRow): PaymentRow {
  if (parseJsonRecord(payment.metadata).submission_kind !== 'payment_notice') return payment;
  return {
    ...payment,
    reviewNote: null,
    rejectionReason:
      payment.state === 'rejected'
        ? 'Payment could not be approved. Check the invoice reference and contact support.'
        : null,
  };
}

export async function getAgencyBillingWorkspace(user: BillingUser) {
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });

  const agencyId = assertAgencyAdmin(user);
  const agency = await getAgencyOrThrow(db, agencyId);
  const billableAccountId = await resolveBillableAccountId(db, 'agency', agencyId);
  const planRows = await listBillingPlans('agency');

  const [subscriptionWithPlan] = await db
    .select({ subscription: subscriptions, plan: plans })
    .from(subscriptions)
    .leftJoin(plans, eq(subscriptions.planId, plans.id))
    .where(eq(subscriptions.billableAccountId, billableAccountId))
    .limit(1);

  const invoiceRows = await db
    .select()
    .from(billingInvoices)
    .where(eq(billingInvoices.billableAccountId, billableAccountId))
    .orderBy(desc(billingInvoices.createdAt))
    .limit(25);

  const invoiceIds = invoiceRows.map(invoice => invoice.id);
  const paymentRows = invoiceIds.length
    ? await db
        .select()
        .from(billingPayments)
        .where(inArray(billingPayments.invoiceId, invoiceIds))
        .orderBy(desc(billingPayments.createdAt))
        .limit(50)
    : [];

  const activeInvoice =
    invoiceRows.find(invoice =>
      ['issued', 'submitted', 'partially_paid', 'overdue'].includes(invoice.status),
    ) || null;

  return {
    agency,
    plans: planRows,
    subscription: subscriptionWithPlan?.subscription || null,
    currentPlan: subscriptionWithPlan?.plan || null,
    activeInvoice,
    invoices: await withInvoiceDescriptions(db, invoiceRows),
    payments: paymentRows.map(customerPaymentProjection),
    bankDetails: getManualEftBankDetails('agency_launch_access'),
    proofStorage: getBillingProofStorageStatus(),
  };
}

export async function getAgentBillingWorkspace(user: BillingUser) {
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });

  const owner = await resolveLaunchBillingOwner(db, user);
  if (owner.ownerType !== 'agent') {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Agent billing workspace is agent-only.' });
  }
  const billableAccountId = await resolveBillableAccountId(db, 'agent', owner.ownerId);
  const [subscriptionWithPlan] = await db
    .select({ subscription: subscriptions, plan: plans })
    .from(subscriptions)
    .leftJoin(plans, eq(subscriptions.planId, plans.id))
    .where(eq(subscriptions.billableAccountId, billableAccountId))
    .limit(1);
  const invoiceRows = await db
    .select()
    .from(billingInvoices)
    .where(eq(billingInvoices.billableAccountId, billableAccountId))
    .orderBy(desc(billingInvoices.createdAt))
    .limit(25);
  const invoiceIds = invoiceRows.map(invoice => invoice.id);
  const paymentRows = invoiceIds.length
    ? await db
        .select()
        .from(billingPayments)
        .where(inArray(billingPayments.invoiceId, invoiceIds))
        .orderBy(desc(billingPayments.createdAt))
        .limit(50)
    : [];

  return {
    agentId: owner.ownerId,
    plans: await listBillingPlans('agent'),
    subscription: subscriptionWithPlan?.subscription || null,
    currentPlan: subscriptionWithPlan?.plan || null,
    activeInvoice:
      invoiceRows.find(invoice =>
        ['issued', 'submitted', 'partially_paid', 'overdue'].includes(invoice.status),
      ) || null,
    invoices: await withInvoiceDescriptions(db, invoiceRows),
    payments: paymentRows.map(customerPaymentProjection),
    bankDetails: getManualEftBankDetails('agent_launch_access'),
    proofStorage: getBillingProofStorageStatus(),
  };
}

type ProofFileInput = {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentBase64: string;
};

/**
 * One validation for every manual-EFT proof upload: allowed type, size bounds
 * and declared-vs-decoded size agreement. Returns the decoded bytes.
 */
function decodeProofFile(file: ProofFileInput): { mimeType: string; buffer: Buffer } {
  const mimeType = file.mimeType.trim().toLowerCase();
  if (!ALLOWED_PROOF_MIME_TYPES.has(mimeType)) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Unsupported proof-of-payment file type.' });
  }
  if (file.sizeBytes <= 0 || file.sizeBytes > MAX_PROOF_BYTES) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Proof-of-payment file is too large.' });
  }
  if (file.contentBase64.length > MAX_PROOF_BASE64_CHARS) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Proof-of-payment file is too large.' });
  }
  const buffer = Buffer.from(file.contentBase64, 'base64');
  if (buffer.length !== file.sizeBytes || buffer.length > MAX_PROOF_BYTES) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Proof-of-payment file size mismatch.' });
  }
  return { mimeType, buffer };
}

/** Stores the proof object and records its billing_payment_documents row. */
async function storeAndRecordProofDocument(
  tx: BillingTx,
  input: {
    ownerType: BillingOwnerType;
    ownerId: number;
    paymentId: number;
    invoice: InvoiceRow;
    file: ProofFileInput;
    mimeType: string;
    buffer: Buffer;
    uploadedBy: number;
  },
): Promise<number> {
  const sha256Hash = createHash('sha256').update(input.buffer).digest('hex');
  const extension = safeFileExtension(input.file.filename, input.mimeType);
  const storageKey = path.join(
    input.ownerType,
    String(input.ownerId),
    `${input.paymentId}-${randomReferencePart(4)}${extension}`,
  );
  let storedDocument: Awaited<ReturnType<typeof storeBillingProofDocument>>;
  try {
    storedDocument = await storeBillingProofDocument({
      storageKey,
      buffer: input.buffer,
      mimeType: input.mimeType,
      originalFileName: input.file.filename,
    });
  } catch (error) {
    if (error instanceof BillingProofStorageConfigurationError) {
      throw new TRPCError({ code: 'PRECONDITION_FAILED', message: error.message });
    }
    throw error;
  }
  const [documentInsert] = await tx
    .insert(billingPaymentDocuments)
    .values({
      paymentId: input.paymentId,
      invoiceId: input.invoice.id,
      ownerType: toBillingOwnerType(input.invoice.ownerType),
      ownerId: input.invoice.ownerId,
      billableAccountId: input.invoice.billableAccountId,
      storageKey: storedDocument.storageKey,
      originalFileName: input.file.filename,
      mimeType: input.mimeType,
      fileSizeBytes: input.buffer.length,
      sha256Hash,
      visibility: 'private',
      status: 'active',
      uploadedBy: input.uploadedBy,
      metadata: {
        source: 'manual_eft_upload',
        excluded_from_public_media: true,
        ...storedDocument.metadata,
      },
    })
    .$returningId();
  return Number(documentInsert.id);
}

type LaunchPaymentProofInput = {
  user: BillingUser;
  invoiceId: number;
  amount: number;
  bankReference?: string;
  payerName?: string;
  paymentDate?: string;
  notes?: string;
  file: {
    filename: string;
    mimeType: string;
    sizeBytes: number;
    contentBase64: string;
  };
};

/**
 * Shared owner-scoped manual-EFT proof workflow for fixed-term Launch Access.
 * The owner lock and invoice predicate are deliberately resolved together so
 * an agent, agency or developer cannot submit proof against another owner's
 * invoice.
 */
type LaunchPaymentNoticeInput = Omit<
  LaunchPaymentProofInput,
  'file' | 'amount' | 'bankReference' | 'notes'
> & {
  requestId: string;
  payerName: string;
  paymentDate: string;
};

export async function submitPaidLaunchAccessPaymentProof(input: LaunchPaymentProofInput) {
  return submitPaidLaunchAccessPayment(input);
}

/** A customer notification is unverified: only finance can match bank funds. */
export async function submitPaidLaunchAccessPaymentNotice(input: LaunchPaymentNoticeInput) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      input.requestId,
    ) ||
    !input.payerName.trim() ||
    !/^\d{4}-\d{2}-\d{2}$/.test(input.paymentDate) ||
    !Number.isFinite(new Date(input.paymentDate).getTime()) ||
    new Date(input.paymentDate).toISOString().slice(0, 10) !== input.paymentDate
  ) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Provide a valid request, payment date and payer name.',
    });
  }
  return submitPaidLaunchAccessPayment({
    user: input.user,
    invoiceId: input.invoiceId,
    requestId: input.requestId,
    payerName: input.payerName.trim(),
    paymentDate: input.paymentDate,
  });
}

async function submitPaidLaunchAccessPayment(
  input: LaunchPaymentProofInput | LaunchPaymentNoticeInput,
) {
  const isNotice = 'requestId' in input;
  const file = 'file' in input ? input.file : null;
  requireAnyPaidMvpLaunchAccessActivation('Payment-proof submission');
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });

  const owner = await resolveLaunchBillingOwner(db, input.user);
  const decodedFile = file ? decodeProofFile(file) : null;
  const mimeType = decodedFile?.mimeType ?? '';
  const fileBuffer: Buffer | null = decodedFile?.buffer ?? null;
  if ('amount' in input && (!Number.isSafeInteger(input.amount) || input.amount <= 0)) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Payment amount must be a positive integer minor-unit value.',
    });
  }

  return db.transaction(async tx => {
    const { subscription: lockedSubscription } = await lockLaunchBillingState(tx, owner);
    const invoice = await lockLaunchInvoice(tx, { invoiceId: input.invoiceId, owner });
    const [invoicePlan] = await tx
      .select()
      .from(plans)
      .where(eq(plans.id, invoice.planId))
      .limit(1);
    const invoiceProductKey = invoicePlan
      ? getPaidMvpLaunchAccessProductKey(invoicePlan, owner.ownerType)
      : null;
    if (!invoiceProductKey) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'Payment proof requires an approved paid-MVP Launch Access invoice.',
      });
    }
    requireCommercialActivation('Payment-proof submission', invoiceProductKey);
    if (
      invoice.subscriptionId &&
      lockedSubscription &&
      invoice.subscriptionId !== lockedSubscription.id
    ) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'Invoice subscription no longer matches the billing owner.',
      });
    }
    if (invoice.commercialTermKind !== 'paid_launch_access') {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'Launch Access requires a once-off canonical invoice.',
      });
    }
    // Reference and claimed balance come from the locked invoice, never the client.
    const amount =
      'amount' in input ? input.amount : Math.max(0, invoice.amountDue - invoice.amountPaid);
    const bankReference = 'bankReference' in input ? input.bankReference : null;
    const notes = 'notes' in input ? input.notes : undefined;
    const noticeDigest = isNotice
      ? createHash('sha256')
          .update(
            JSON.stringify({
              paymentDate: input.paymentDate,
              payerName: input.payerName,
            }),
          )
          .digest('hex')
      : null;
    const idempotencyKey = isNotice
      ? `manual_eft_notice:${invoice.id}:${input.user.id}:${input.requestId}`
      : `manual_eft:${invoice.id}:${randomUUID()}`;
    if (isNotice) {
      const [previous] = await tx
        .select()
        .from(billingPayments)
        .where(eq(billingPayments.idempotencyKey, idempotencyKey))
        .limit(1);
      if (previous) {
        if (parseJsonRecord(previous.metadata).notice_digest !== noticeDigest) {
          throw new TRPCError({
            code: 'CONFLICT',
            message: 'This payment notification request was already used with different details.',
          });
        }
        return { success: true, paymentId: previous.id, documentId: null, idempotent: true };
      }
    }
    if (isNotice) {
      const pending = await tx
        .select()
        .from(billingPayments)
        .where(and(eq(billingPayments.invoiceId, invoice.id)));
      const existing = pending.find(
        row =>
          parseJsonRecord(row.metadata).submission_kind === 'payment_notice' &&
          (['submitted', 'under_review'].includes(row.state) ||
            (row.state === 'verified' &&
              invoice.status === 'paid' &&
              parseJsonRecord(row.metadata).notice_digest === noticeDigest)),
      );
      if (existing) {
        if (parseJsonRecord(existing.metadata).notice_digest !== noticeDigest) {
          throw new TRPCError({
            code: 'CONFLICT',
            message:
              'A payment notification is already awaiting review. Contact support to correct its details.',
          });
        }
        return { success: true, paymentId: existing.id, documentId: null, idempotent: true };
      }
    }
    if (!['issued', 'submitted', 'partially_paid', 'overdue'].includes(invoice.status)) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Invoice cannot accept payment proof while ${invoice.status}.`,
      });
    }

    const billableAccountId = invoice.billableAccountId;
    const [paymentInsert] = await tx
      .insert(billingPayments)
      .values({
        invoiceId: invoice.id,
        subscriptionId: invoice.subscriptionId || null,
        ownerType: toBillingOwnerType(invoice.ownerType),
        ownerId: invoice.ownerId,
        billableAccountId,
        paymentMethod: 'manual_eft',
        state: 'under_review',
        amount: Math.round(amount),
        currency: invoice.currency,
        paymentReference: invoice.paymentReference,
        bankReference: bankReference || null,
        payerName: input.payerName || null,
        paymentDate: input.paymentDate ? toDbTimestamp(input.paymentDate) : nowDb(),
        submittedBy: input.user.id,
        idempotencyKey,
        metadata: {
          notes: notes || null,
          submission_kind: isNotice ? 'payment_notice' : 'payment_proof',
          ...(isNotice ? { notice_digest: noticeDigest } : {}),
          upload_source: `${owner.ownerType}_billing_workspace`,
          commercial_product_key: getCommercialProductKeyFromInvoice(invoice),
        },
      })
      .$returningId();

    const paymentId = Number(paymentInsert.id);
    let documentId: number | null = null;
    if (file && fileBuffer) {
      documentId = await storeAndRecordProofDocument(tx, {
        ownerType: owner.ownerType,
        ownerId: owner.ownerId,
        paymentId,
        invoice,
        file,
        mimeType,
        buffer: fileBuffer,
        uploadedBy: input.user.id,
      });
    }

    await tx
      .update(billingInvoices)
      .set({
        status: 'submitted',
        updatedBy: input.user.id,
      })
      .where(eq(billingInvoices.id, invoice.id));

    let nextSubscriptionStatus: CanonicalSubscriptionStatus = 'payment_under_review';
    let nextSubscriptionPeriodEnd: string | null = null;
    if (invoice.subscriptionId) {
      const [currentSubscription] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, invoice.subscriptionId))
        .limit(1);
      const currentStatus = currentSubscription?.status as CanonicalSubscriptionStatus | undefined;
      const shouldPreserveAccess = currentStatus
        ? ACTIVE_SUBSCRIPTION_STATUSES.has(currentStatus)
        : false;
      nextSubscriptionStatus = shouldPreserveAccess ? currentStatus! : 'payment_under_review';
      nextSubscriptionPeriodEnd = currentSubscription?.currentPeriodEnd || null;

      if (!shouldPreserveAccess) {
        await tx
          .update(subscriptions)
          .set({
            status: 'payment_under_review',
            updatedBy: input.user.id,
          })
          .where(eq(subscriptions.id, invoice.subscriptionId));
      }
    }

    if (owner.ownerType === 'agency') {
      await syncAgencyBillingShadow(tx, {
        agencyId: owner.ownerId,
        planId: invoice.planId,
        status: nextSubscriptionStatus,
        periodEnd: nextSubscriptionPeriodEnd,
      });
    }

    await logBillingEvent(tx, {
      ownerType: toBillingOwnerType(invoice.ownerType),
      ownerId: invoice.ownerId,
      subscriptionId: invoice.subscriptionId,
      invoiceId: invoice.id,
      paymentId,
      actorUserId: input.user.id,
      eventType: isNotice ? 'payment_notice_received' : 'payment_proof_received',
      message: `${isNotice ? 'Unverified payment notification' : 'Proof of payment'} received for ${invoice.invoiceNumber}.`,
      afterData: {
        paymentId,
        documentId,
        amount,
        state: 'under_review',
        subscriptionStatus: nextSubscriptionStatus,
      },
    });

    if (owner.ownerType === 'agency') {
      await notifyAgencyUsers(tx, {
        agencyId: owner.ownerId,
        type: isNotice ? 'payment_notice_received' : 'proof_received',
        title: isNotice ? 'Payment notification received' : 'Proof received',
        content: isNotice
          ? 'Your payment notification is with finance. Paid access starts only after received bank funds are matched.'
          : `Proof of payment for ${invoice.invoiceNumber} has been submitted for review.`,
        data: { invoiceId: invoice.id, paymentId },
      });
    }

    if (owner.ownerType === 'agent') {
      await notifyAgentOwner(tx, {
        ownerId: owner.ownerId,
        type: isNotice ? 'payment_notice_received' : 'proof_received',
        title: isNotice ? 'Payment notification received' : 'Payment proof received',
        content: isNotice
          ? 'Your payment notification is with finance. Paid access starts only after received bank funds are matched.'
          : `Your proof of payment for ${invoice.invoiceNumber} is with finance for review. We will notify you when verification completes.`,
        actionUrl: '/agent/dashboard',
        data: { invoiceId: invoice.id, paymentId },
      });
    }

    if (owner.ownerType === 'developer') {
      await notifyDeveloperOrganisationOwners(tx, {
        organisationId: owner.ownerId,
        type: isNotice ? 'payment_notice_received' : 'proof_received',
        title: isNotice ? 'Payment notification received' : 'Payment proof received',
        content: isNotice
          ? 'Your payment notification is with finance. Paid access starts only after received bank funds are matched.'
          : `Proof of payment for ${invoice.invoiceNumber} is with finance for review.`,
        actionUrl: '/developer/plans',
        data: { invoiceId: invoice.id, paymentId },
      });
    }

    return { success: true, paymentId, documentId };
  });
}

function getCommercialProductKeyFromInvoice(invoice: InvoiceRow): string {
  const metadata = parseJsonRecord(invoice.metadata);
  return String(metadata.commercial_product_key || `invoice_${invoice.id}`);
}

/**
 * Existing recurring agency billing proof workflow. Launch Access uses the
 * shared owner-scoped function above. The recurring path remains available to
 * governed test fixtures, while a paid release rejects its product-less gate.
 */
export async function submitAgencyPaymentProof(input: LaunchPaymentProofInput) {
  requireAnyPaidMvpLaunchAccessActivation('Payment-proof submission');
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });

  const agencyId = assertAgencyAdmin(input.user);
  const [invoiceCandidate] = await db
    .select({ invoice: billingInvoices, plan: plans })
    .from(billingInvoices)
    .innerJoin(plans, eq(billingInvoices.planId, plans.id))
    .where(
      and(
        eq(billingInvoices.id, input.invoiceId),
        eq(billingInvoices.ownerType, 'agency'),
        eq(billingInvoices.ownerId, agencyId),
      ),
    )
    .limit(1);
  if (!invoiceCandidate) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Invoice not found.' });
  }
  if (getPaidMvpLaunchAccessProductKey(invoiceCandidate.plan, 'agency')) {
    // Preserve the long-lived route name used by Agency surfaces while routing
    // the approved product through the shared owner-scoped Launch Access path.
    return submitPaidLaunchAccessPaymentProof(input);
  }

  // No recurring or future agency product inherits a paid-MVP release.
  requireCommercialActivation('Payment-proof submission');
  const mimeType = input.file.mimeType.trim().toLowerCase();
  if (!ALLOWED_PROOF_MIME_TYPES.has(mimeType)) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Unsupported proof-of-payment file type.',
    });
  }
  if (input.file.sizeBytes <= 0 || input.file.sizeBytes > MAX_PROOF_BYTES) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Proof-of-payment file is too large.' });
  }
  if (input.file.contentBase64.length > MAX_PROOF_BASE64_CHARS) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Proof-of-payment file is too large.' });
  }
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Payment amount must be a positive integer minor-unit value.',
    });
  }

  const fileBuffer = Buffer.from(input.file.contentBase64, 'base64');
  if (fileBuffer.length !== input.file.sizeBytes || fileBuffer.length > MAX_PROOF_BYTES) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Proof-of-payment file size mismatch.' });
  }

  return db.transaction(async tx => {
    const { subscription: lockedSubscription } = await lockAgencyBillingState(tx, agencyId);
    const invoice = await lockAgencyInvoice(tx, { invoiceId: input.invoiceId, agencyId });
    if (
      invoice.subscriptionId &&
      lockedSubscription &&
      invoice.subscriptionId !== lockedSubscription.id
    ) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'Invoice subscription no longer matches the agency account.',
      });
    }
    if (!['issued', 'submitted', 'partially_paid', 'overdue'].includes(invoice.status)) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Invoice cannot accept payment proof while ${invoice.status}.`,
      });
    }

    const billableAccountId = invoice.billableAccountId;
    const idempotencyKey = `manual_eft:${invoice.id}:${randomUUID()}`;
    const [paymentInsert] = await tx
      .insert(billingPayments)
      .values({
        invoiceId: invoice.id,
        subscriptionId: invoice.subscriptionId || null,
        ownerType: toBillingOwnerType(invoice.ownerType),
        ownerId: invoice.ownerId,
        billableAccountId,
        paymentMethod: 'manual_eft',
        state: 'under_review',
        amount: Math.round(input.amount),
        currency: invoice.currency,
        paymentReference: invoice.paymentReference,
        bankReference: input.bankReference || null,
        payerName: input.payerName || null,
        paymentDate: input.paymentDate ? toDbTimestamp(input.paymentDate) : nowDb(),
        submittedBy: input.user.id,
        idempotencyKey,
        metadata: {
          notes: input.notes || null,
          upload_source: 'agency_billing_workspace',
        },
      })
      .$returningId();

    const paymentId = Number(paymentInsert.id);
    const sha256Hash = createHash('sha256').update(fileBuffer).digest('hex');
    const extension = safeFileExtension(input.file.filename, mimeType);
    const storageKey = path.join(
      'agency',
      String(agencyId),
      `${paymentId}-${randomReferencePart(4)}${extension}`,
    );
    let storedDocument: Awaited<ReturnType<typeof storeBillingProofDocument>>;
    try {
      storedDocument = await storeBillingProofDocument({
        storageKey,
        buffer: fileBuffer,
        mimeType,
        originalFileName: input.file.filename,
      });
    } catch (error) {
      if (error instanceof BillingProofStorageConfigurationError) {
        throw new TRPCError({ code: 'PRECONDITION_FAILED', message: error.message });
      }
      throw error;
    }

    const [documentInsert] = await tx
      .insert(billingPaymentDocuments)
      .values({
        paymentId,
        invoiceId: invoice.id,
        ownerType: toBillingOwnerType(invoice.ownerType),
        ownerId: invoice.ownerId,
        billableAccountId,
        storageKey: storedDocument.storageKey,
        originalFileName: input.file.filename,
        mimeType,
        fileSizeBytes: fileBuffer.length,
        sha256Hash,
        visibility: 'private',
        status: 'active',
        uploadedBy: input.user.id,
        metadata: {
          source: 'manual_eft_upload',
          excluded_from_public_media: true,
          ...storedDocument.metadata,
        },
      })
      .$returningId();

    await tx
      .update(billingInvoices)
      .set({ status: 'submitted', updatedBy: input.user.id })
      .where(eq(billingInvoices.id, invoice.id));

    let nextSubscriptionStatus: CanonicalSubscriptionStatus = 'payment_under_review';
    let nextSubscriptionPeriodEnd: string | null = null;
    if (invoice.subscriptionId) {
      const [currentSubscription] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, invoice.subscriptionId))
        .limit(1);
      const currentStatus = currentSubscription?.status as CanonicalSubscriptionStatus | undefined;
      const shouldPreserveAccess = currentStatus
        ? ACTIVE_SUBSCRIPTION_STATUSES.has(currentStatus)
        : false;
      nextSubscriptionStatus = shouldPreserveAccess ? currentStatus! : 'payment_under_review';
      nextSubscriptionPeriodEnd = currentSubscription?.currentPeriodEnd || null;

      if (!shouldPreserveAccess) {
        await tx
          .update(subscriptions)
          .set({ status: 'payment_under_review', updatedBy: input.user.id })
          .where(eq(subscriptions.id, invoice.subscriptionId));
      }
    }

    await syncAgencyBillingShadow(tx, {
      agencyId,
      planId: invoice.planId,
      status: nextSubscriptionStatus,
      periodEnd: nextSubscriptionPeriodEnd,
    });

    await logBillingEvent(tx, {
      ownerType: toBillingOwnerType(invoice.ownerType),
      ownerId: invoice.ownerId,
      subscriptionId: invoice.subscriptionId,
      invoiceId: invoice.id,
      paymentId,
      actorUserId: input.user.id,
      eventType: 'payment_proof_received',
      message: `Proof of payment received for ${invoice.invoiceNumber}.`,
      afterData: {
        paymentId,
        documentId: Number(documentInsert.id),
        amount: input.amount,
        state: 'under_review',
        subscriptionStatus: nextSubscriptionStatus,
      },
    });

    await notifyAgencyUsers(tx, {
      agencyId,
      type: 'proof_received',
      title: 'Proof received',
      content: `Proof of payment for ${invoice.invoiceNumber} has been submitted for review.`,
      data: { invoiceId: invoice.id, paymentId },
    });

    return { success: true, paymentId, documentId: Number(documentInsert.id) };
  });
}

function requireLocationBillboardEnabled(operation: string) {
  if (!isLocationBillboardEnabled()) {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: `${operation} is unavailable: the location billboard product is not enabled.`,
    });
  }
}

export const LOCATION_BILLBOARD_COMMERCIAL_TERM_KIND = 'location_billboard';

/**
 * Issue (or return) the single EFT invoice for a quoted location billboard
 * campaign. The amount is the operator's quote, never client input. Idempotent
 * per campaign: locking the campaign row and the unique campaign.invoice_id
 * mean a replay returns the existing invoice. Runs inside the caller's
 * transaction when `tx` is given so the lifecycle change commits atomically.
 */
/**
 * The billing owner (agency, agent or developer account) behind an advertiser.
 * An agent's billable account is keyed by the agent's user id, exactly as in
 * Launch Access.
 */
export function resolveAdvertiserBillingOwner(advertiser: {
  ownerKind: string;
  agencyId: number | null;
  developerOrganisationId: number | null;
  primaryUserId: number;
}): { ownerType: BillingOwnerType; ownerId: number } {
  if (advertiser.ownerKind === 'agency' && advertiser.agencyId) {
    return { ownerType: 'agency', ownerId: Number(advertiser.agencyId) };
  }
  if (advertiser.ownerKind === 'developer' && advertiser.developerOrganisationId) {
    return { ownerType: 'developer', ownerId: Number(advertiser.developerOrganisationId) };
  }
  if (advertiser.ownerKind === 'agent') {
    return { ownerType: 'agent', ownerId: Number(advertiser.primaryUserId) };
  }
  throw new TRPCError({
    code: 'PRECONDITION_FAILED',
    message: 'The advertiser has no billing owner.',
  });
}

export async function createLocationBillboardInvoice(input: {
  actorUser: BillingUser;
  campaignId: number;
  tx?: BillingTx;
  /**
   * Set only by the self-serve booking service, which has already authorised
   * the caller as a member of the advertiser's owner. Otherwise finance only.
   */
  ownerBooked?: boolean;
}): Promise<{ invoice: InvoiceRow; created: boolean }> {
  if (!input.ownerBooked && !isBillingFinanceAdmin(input.actorUser)) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Finance admin privileges required.' });
  }
  requireLocationBillboardSalesOpen('Location billboard invoicing');

  const run = async (tx: BillingTx) => {
    await tx.execute(
      sql`SELECT id FROM location_billboard_campaigns WHERE id = ${input.campaignId} FOR UPDATE`,
    );
    const [row] = await tx
      .select({ campaign: locationBillboardCampaigns, advertiser: locationBillboardAdvertisers })
      .from(locationBillboardCampaigns)
      .innerJoin(
        locationBillboardAdvertisers,
        eq(locationBillboardAdvertisers.id, locationBillboardCampaigns.advertiserId),
      )
      .where(eq(locationBillboardCampaigns.id, input.campaignId))
      .limit(1);
    if (!row) throw new TRPCError({ code: 'NOT_FOUND', message: 'Campaign not found.' });
    const { campaign, advertiser } = row;

    if (campaign.invoiceId) {
      const [existing] = await tx
        .select()
        .from(billingInvoices)
        .where(eq(billingInvoices.id, campaign.invoiceId))
        .limit(1);
      if (!existing) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Invoice link is broken.' });
      }
      return { invoice: existing as InvoiceRow, created: false };
    }

    if (campaign.status !== 'quoted') {
      throw new TRPCError({
        code: 'CONFLICT',
        message: `Only a quoted campaign can be invoiced (status is ${campaign.status}).`,
      });
    }
    const amountDue = Number(campaign.quoteAmountCents);
    if (!Number.isSafeInteger(amountDue) || amountDue <= 0) {
      throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'The campaign has no valid quote.' });
    }
    if (!campaign.startsAt || !campaign.endsAt || !campaign.holdExpiresAt) {
      throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'The campaign quote is incomplete.' });
    }
    if (advertiser.status !== 'approved' && advertiser.status !== 'pending_review') {
      throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'The advertiser cannot be invoiced.' });
    }
    const holdExpiresAt = fromLocationBillboardDbUtc(campaign.holdExpiresAt);
    if (!holdExpiresAt || holdExpiresAt.getTime() <= Date.now()) {
      throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'The quote has expired.' });
    }

    // Bill the advertiser's existing owner account (agency, agent or developer),
    // admitted by the same helper Launch Access uses.
    const billingOwner = resolveAdvertiserBillingOwner(advertiser);
    const billableAccountId = await resolveBillableAccountId(
      tx,
      billingOwner.ownerType,
      billingOwner.ownerId,
    );
    const metadata = {
      product: 'location_billboard',
      commercial_product_key: 'location_billboard',
      campaignId: campaign.id,
      placeId: campaign.canonicalPlaceId,
      startsAt: campaign.startsAt,
      endsAt: campaign.endsAt,
    };
    const [insert] = await tx
      .insert(billingInvoices)
      .values({
        ownerType: billingOwner.ownerType,
        ownerId: billingOwner.ownerId,
        billableAccountId,
        subscriptionId: null,
        planId: null,
        invoiceNumber: buildInvoiceNumber(billingOwner.ownerType, billingOwner.ownerId),
        paymentReference: buildPaymentReference(billingOwner.ownerType, billingOwner.ownerId),
        status: 'issued',
        billingCycle: 'monthly',
        commercialTermKind: LOCATION_BILLBOARD_COMMERCIAL_TERM_KIND,
        amountDue,
        amountPaid: 0,
        discountAmount: 0,
        currency: campaign.quoteCurrency || 'ZAR',
        issuedAt: nowDb(),
        dueAt: toDbTimestamp(holdExpiresAt),
        periodStart: null,
        periodEnd: null,
        lineItems: [
          {
            description: `Location billboard - ${campaign.canonicalPlaceId} - 30 days`,
            commercialProductKey: 'location_billboard',
            commercialTermKind: LOCATION_BILLBOARD_COMMERCIAL_TERM_KIND,
            billingCycle: 'once_off',
            currency: campaign.quoteCurrency || 'ZAR',
            amount: amountDue,
            discountAmount: 0,
            taxAmount: 0,
            total: amountDue,
          },
        ],
        metadata,
        createdBy: input.actorUser.id,
        updatedBy: input.actorUser.id,
      })
      .$returningId();
    const invoiceId = Number(insert.id);
    await tx
      .update(locationBillboardCampaigns)
      .set({ invoiceId })
      .where(eq(locationBillboardCampaigns.id, campaign.id));
    const [invoice] = await tx
      .select()
      .from(billingInvoices)
      .where(eq(billingInvoices.id, invoiceId))
      .limit(1);

    await logBillingEvent(tx, {
      ownerType: billingOwner.ownerType,
      ownerId: billingOwner.ownerId,
      invoiceId,
      actorUserId: input.actorUser.id,
      eventType: 'location_billboard_invoice_issued',
      message: `Invoice ${invoice.invoiceNumber} issued for billboard campaign ${campaign.id}.`,
      afterData: { campaignId: campaign.id, amountDue, currency: invoice.currency },
    });
    return { invoice: invoice as InvoiceRow, created: true };
  };

  if (input.tx) return run(input.tx);
  const db = await getDb();
  if (!db) {
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
  }
  return db.transaction(run);
}

/**
 * Advertiser manual-EFT proof. Ownership is resolved from the invoice's
 * billable account to the advertiser's primary user, so a user can only
 * submit proof for their own advertiser's invoice. The file validation and the
 * storage/document write are the shared helpers used by Launch Access.
 */
export async function submitLocationBillboardPaymentProof(input: LaunchPaymentProofInput) {
  requireLocationBillboardEnabled('Payment-proof submission');
  const db = await getDb();
  if (!db) {
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
  }
  const { mimeType, buffer } = decodeProofFile(input.file);
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Payment amount must be a positive integer minor-unit value.',
    });
  }

  if (input.paymentDate) {
    const paidOn = new Date(input.paymentDate);
    if (!Number.isFinite(paidOn.getTime()) || paidOn.getTime() > Date.now()) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Payment date must be a valid date that is not in the future.',
      });
    }
  }

  return db.transaction(async tx => {
    await tx.execute(sql`
      SELECT bi.id FROM billing_invoices bi
      WHERE bi.id = ${input.invoiceId}
        AND bi.commercial_term_kind = ${LOCATION_BILLBOARD_COMMERCIAL_TERM_KIND}
      FOR UPDATE
    `);
    // Lock the campaign too, so the hold and status checks below cannot race a
    // cancel or a hold expiry that also locks this row.
    await tx.execute(
      sql`SELECT id FROM location_billboard_campaigns WHERE invoice_id = ${input.invoiceId} FOR UPDATE`,
    );
    const [row] = await tx
      .select({
        invoice: billingInvoices,
        advertiser: locationBillboardAdvertisers,
        campaign: locationBillboardCampaigns,
      })
      .from(billingInvoices)
      .innerJoin(
        locationBillboardCampaigns,
        eq(locationBillboardCampaigns.invoiceId, billingInvoices.id),
      )
      .innerJoin(
        locationBillboardAdvertisers,
        eq(locationBillboardAdvertisers.id, locationBillboardCampaigns.advertiserId),
      )
      .where(
        and(
          eq(billingInvoices.id, input.invoiceId),
          eq(billingInvoices.commercialTermKind, LOCATION_BILLBOARD_COMMERCIAL_TERM_KIND),
          inArray(locationBillboardAdvertisers.status, ['pending_review', 'approved']),
        ),
      )
      .limit(1);
    // Same response for "not yours" and "does not exist". Authorisation is
    // owner membership (agency admin, agent, developer), not only the user who
    // made the booking.
    if (!row || !(await userCanActForAdvertiser(tx, input.user, row.advertiser))) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Invoice not found.' });
    }
    const invoice = row.invoice as InvoiceRow;
    const billingOwner = resolveAdvertiserBillingOwner(row.advertiser);
    if (invoice.ownerType !== billingOwner.ownerType || invoice.ownerId !== billingOwner.ownerId) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Invoice not found.' });
    }
    if (!['quoted', 'invoiced'].includes(row.campaign.status)) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'This booking is no longer open for payment.',
      });
    }
    if (!['issued', 'submitted', 'partially_paid', 'overdue'].includes(invoice.status)) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Invoice cannot accept payment proof while ${invoice.status}.`,
      });
    }
    const [openProof] = await tx
      .select({ id: billingPayments.id })
      .from(billingPayments)
      .where(
        and(
          eq(billingPayments.invoiceId, invoice.id),
          inArray(billingPayments.state, ['submitted', 'under_review']),
        ),
      )
      .limit(1);
    if (openProof) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'A payment proof for this invoice is already awaiting review.',
      });
    }
    // A proof under finance review keeps the slot held: clear the unpaid-hold
    // expiry of a self-serve booking (the hold only governs UNPAID bookings).
    if (row.campaign.bookingSource === 'self_serve') {
      const holdEnds = fromLocationBillboardDbUtc(row.campaign.holdExpiresAt);
      if (holdEnds && holdEnds.getTime() <= Date.now()) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'The hold on this booking has expired. Please book again.',
        });
      }
      await tx
        .update(locationBillboardCampaigns)
        .set({ holdExpiresAt: null })
        .where(eq(locationBillboardCampaigns.id, row.campaign.id));
    }

    const [paymentInsert] = await tx
      .insert(billingPayments)
      .values({
        invoiceId: invoice.id,
        subscriptionId: null,
        ownerType: billingOwner.ownerType,
        ownerId: billingOwner.ownerId,
        billableAccountId: invoice.billableAccountId,
        paymentMethod: 'manual_eft',
        state: 'under_review',
        amount: Math.round(input.amount),
        currency: invoice.currency,
        paymentReference: invoice.paymentReference,
        bankReference: input.bankReference || null,
        payerName: input.payerName || null,
        paymentDate: input.paymentDate ? toDbTimestamp(input.paymentDate) : nowDb(),
        submittedBy: input.user.id,
        idempotencyKey: `manual_eft:${invoice.id}:${randomUUID()}`,
        metadata: {
          notes: input.notes || null,
          submission_kind: 'payment_proof',
          upload_source: 'advertiser_billing_workspace',
          commercial_product_key: 'location_billboard',
        },
      })
      .$returningId();
    const paymentId = Number(paymentInsert.id);
    const documentId = await storeAndRecordProofDocument(tx, {
      ownerType: billingOwner.ownerType,
      ownerId: billingOwner.ownerId,
      paymentId,
      invoice,
      file: input.file,
      mimeType,
      buffer,
      uploadedBy: input.user.id,
    });
    await tx
      .update(billingInvoices)
      .set({ status: 'submitted', updatedBy: input.user.id })
      .where(eq(billingInvoices.id, invoice.id));
    await logBillingEvent(tx, {
      ownerType: billingOwner.ownerType,
      ownerId: billingOwner.ownerId,
      invoiceId: invoice.id,
      paymentId,
      actorUserId: input.user.id,
      eventType: 'payment_proof_received',
      message: `Proof of payment received for ${invoice.invoiceNumber}.`,
      afterData: { paymentId, documentId, amount: input.amount, state: 'under_review' },
    });
    return { success: true, paymentId, documentId };
  });
}

export async function getDeveloperBillingWorkspace(user: BillingUser) {
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });

  const developerId = await assertDeveloperOwner(db, user);
  const billableAccountId = await resolveBillableAccountId(db, 'developer', developerId);
  const [subscriptionWithPlan] = await db
    .select({ subscription: subscriptions, plan: plans })
    .from(subscriptions)
    .leftJoin(plans, eq(subscriptions.planId, plans.id))
    .where(eq(subscriptions.billableAccountId, billableAccountId))
    .limit(1);
  const invoiceRows = await db
    .select()
    .from(billingInvoices)
    .where(eq(billingInvoices.billableAccountId, billableAccountId))
    .orderBy(desc(billingInvoices.createdAt));
  const paymentRows = await db
    .select()
    .from(billingPayments)
    .where(eq(billingPayments.billableAccountId, billableAccountId))
    .orderBy(desc(billingPayments.createdAt));

  return {
    developerId,
    plans: subscriptionWithPlan?.plan ? [subscriptionWithPlan.plan] : [],
    subscription: subscriptionWithPlan?.subscription || null,
    currentPlan: subscriptionWithPlan?.plan || null,
    activeInvoice:
      invoiceRows.find(invoice =>
        ['issued', 'submitted', 'partially_paid', 'overdue'].includes(invoice.status),
      ) || null,
    invoices: await withInvoiceDescriptions(db, invoiceRows),
    payments: paymentRows.map(customerPaymentProjection),
    bankDetails: getManualEftBankDetails('developer_launch_access'),
    proofStorage: getBillingProofStorageStatus(),
  };
}

/** Compatibility wrapper retained for the existing Developer billing surface. */
export async function submitDeveloperPaymentProof(input: LaunchPaymentProofInput) {
  return submitPaidLaunchAccessPaymentProof(input);
}

/** Read-only operator view; ownership comes exclusively from billable_accounts. */
export async function getAdminSubscriptions(input: {
  status?: CanonicalSubscriptionStatus;
  limit?: number;
  offset?: number;
}) {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
  const rows = await db.select({ subscription: subscriptions, plan: plans,
    account: billableAccounts, agency: agencies, developer: developerOrganisations,
    agent: { name: users.name, email: users.email },
  }).from(subscriptions)
    .innerJoin(billableAccounts, eq(subscriptions.billableAccountId, billableAccounts.id))
    .innerJoin(plans, eq(subscriptions.planId, plans.id))
    .leftJoin(users, and(eq(billableAccounts.accountKind, 'agent'), eq(users.id, billableAccounts.userId)))
    .leftJoin(agencies, and(eq(billableAccounts.accountKind, 'agency'), eq(agencies.id, billableAccounts.agencyId)))
    .leftJoin(developerOrganisations, and(eq(billableAccounts.accountKind, 'developer'), eq(developerOrganisations.id, billableAccounts.developerOrganisationId)))
    .where(input.status ? eq(subscriptions.status, input.status) : undefined)
    .orderBy(desc(subscriptions.createdAt), desc(subscriptions.id))
    .limit(Math.min(Math.max(input.limit ?? 50, 1), 100))
    .offset(Math.max(input.offset ?? 0, 0));
  return rows.map(row => ({ ...row.subscription, plan: row.plan,
    owner: { kind: row.account.accountKind,
      name: row.account.accountKind === 'agent' ? row.agent?.name : row.account.accountKind === 'agency' ? row.agency?.name : row.developer?.name,
      email: row.account.accountKind === 'agent' ? row.agent?.email : row.account.accountKind === 'agency' ? row.agency?.email : row.developer?.email,
    },
  }));
}

export async function getAdminFinanceQueue(input: {
  status?: PaymentState | 'all';
  limit?: number;
  offset?: number;
}) {
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });

  const status = input.status || 'under_review';
  const limit = Math.min(Math.max(input.limit || 50, 1), 100);
  const offset = Math.max(input.offset || 0, 0);
  const conditions =
    status === 'all' ? undefined : eq(billingPayments.state, status as PaymentState);

  const rows = await db
    .select({
      payment: billingPayments,
      invoice: billingInvoices,
      plan: plans,
      agency: agencies,
      developerOrganisation: developerOrganisations,
      billboardAdvertiser: {
        id: locationBillboardAdvertisers.id,
        businessName: locationBillboardAdvertisers.businessName,
      },
      agentUser: {
        name: users.name,
        email: users.email,
      },
      documentId: billingPaymentDocuments.id,
      documentFileName: billingPaymentDocuments.originalFileName,
      documentMimeType: billingPaymentDocuments.mimeType,
      documentSizeBytes: billingPaymentDocuments.fileSizeBytes,
    })
    .from(billingPayments)
    .innerJoin(billingInvoices, eq(billingPayments.invoiceId, billingInvoices.id))
    .leftJoin(plans, eq(billingInvoices.planId, plans.id))
    .leftJoin(billableAccounts, eq(billingInvoices.billableAccountId, billableAccounts.id))
    .leftJoin(
      users,
      and(eq(billableAccounts.accountKind, 'agent'), eq(users.id, billableAccounts.userId)),
    )
    .leftJoin(
      billingPaymentDocuments,
      and(
        eq(billingPaymentDocuments.paymentId, billingPayments.id),
        eq(billingPaymentDocuments.status, 'active'),
      ),
    )
    .leftJoin(
      agencies,
      and(eq(billableAccounts.accountKind, 'agency'), eq(agencies.id, billableAccounts.agencyId)),
    )
    .leftJoin(
      developerOrganisations,
      and(
        eq(billableAccounts.accountKind, 'developer'),
        eq(developerOrganisations.id, billableAccounts.developerOrganisationId),
      ),
    )
    .leftJoin(
      locationBillboardCampaigns,
      and(
        eq(billingInvoices.commercialTermKind, LOCATION_BILLBOARD_COMMERCIAL_TERM_KIND),
        eq(locationBillboardCampaigns.invoiceId, billingInvoices.id),
      ),
    )
    .leftJoin(
      locationBillboardAdvertisers,
      eq(locationBillboardAdvertisers.id, locationBillboardCampaigns.advertiserId),
    )
    .where(conditions)
    .orderBy(desc(billingPayments.createdAt))
    .limit(limit)
    .offset(offset);

  const [pendingCount] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(billingPayments)
    .where(inArray(billingPayments.state, ['submitted', 'under_review']));

  const invoiceIds = [...new Set<number>(rows.map(row => Number(row.invoice.id)))];
  const noticeHistory = invoiceIds.length
    ? await db
        .select({
          id: billingPayments.id,
          invoiceId: billingPayments.invoiceId,
          state: billingPayments.state,
          payerName: billingPayments.payerName,
          paymentDate: billingPayments.paymentDate,
          submittedAt: billingPayments.createdAt,
          reviewedAt: billingPayments.reviewedAt,
        })
        .from(billingPayments)
        .where(inArray(billingPayments.invoiceId, invoiceIds))
        .orderBy(desc(billingPayments.createdAt))
        .limit(500)
    : [];
  return {
    payments: rows.map(row => ({
      ...row,
      noticeHistory: noticeHistory.filter(item => item.invoiceId === row.invoice.id),
      commercialProductKey:
        row.invoice.commercialTermKind === LOCATION_BILLBOARD_COMMERCIAL_TERM_KIND
          ? LOCATION_BILLBOARD_COMMERCIAL_TERM_KIND
          : row.plan && isLaunchBillingOwnerType(row.invoice.ownerType)
          ? getPaidMvpLaunchAccessProductKey(row.plan, row.invoice.ownerType)
          : null,
    })),
    pagination: {
      limit,
      offset,
      totalPending: Number(pendingCount?.count || 0),
    },
  };
}

async function activateSubscriptionForPaidInvoice(
  tx: DbOrTx,
  input: {
    invoice: InvoiceRow;
    actorUserId: number;
    paymentId: number;
  },
) {
  if (!input.invoice.subscriptionId) return null;
  const metadata = parseJsonRecord(input.invoice.metadata);
  const effectivePlanId = Number(metadata.requested_plan_id || input.invoice.planId || 0);
  const [currentSubscription] = await tx
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.id, input.invoice.subscriptionId))
    .limit(1);

  const [activationPlan] = await tx
    .select()
    .from(plans)
    .where(eq(plans.id, effectivePlanId || Number(input.invoice.planId || 0)))
    .limit(1);

  let subscription: SubscriptionRow | null = null;

  if (activationPlan && resolveCommercialTerm(activationPlan).kind === 'paid_launch_access') {
    // Launch Access activation delegates to the verified-payment writer and
    // deliberately does NOT extend the legacy agencies billing shadow with a
    // new mutable commercial record. Behavioral consumers (invitation
    // delivery, public agency status) read canonical subscriptions directly.
    await activatePaidLaunchAccessForOwner({
      ownerType: input.invoice.ownerType as SubscriptionOwnerType,
      ownerId: input.invoice.ownerId,
      planId: activationPlan.id,
      verifiedPayment: {
        invoiceId: input.invoice.id,
        paymentId: input.paymentId,
        amountMinor: Number(input.invoice.amountPaid || 0),
        state: 'verified',
      },
      actorUserId: input.actorUserId,
      metadata,
      db: tx,
    });

    if (input.invoice.subscriptionId) {
      const [activatedRow] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, input.invoice.subscriptionId))
        .limit(1);
      subscription = activatedRow || null;
    }
  } else {
    const activatedAt = new Date();
    const activationPeriod = resolveActivationPeriod({
      invoice: input.invoice,
      subscription: currentSubscription || null,
      activatedAt,
    });
    const periodStart = toDbTimestamp(activationPeriod.periodStart);
    const periodEnd = toDbTimestamp(activationPeriod.periodEnd);

    await tx
      .update(subscriptions)
      .set({
        planId:
          Number.isFinite(effectivePlanId) && effectivePlanId > 0
            ? effectivePlanId
            : input.invoice.planId,
        status: 'active',
        trialEndsAt: null,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        graceEndsAt: null,
        cancelAtPeriodEnd: 0,
        cancelledAt: null,
        billingCycleAnchor: periodEnd,
        updatedBy: input.actorUserId,
        metadata: {
          ...metadata,
          billing_provider: 'manual_eft',
          activated_from_invoice_id: input.invoice.id,
          activated_at: toDbTimestamp(activatedAt),
          activation_period_policy: activationPeriod.reason,
        },
      })
      .where(eq(subscriptions.id, input.invoice.subscriptionId));

    const [activatedRow] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.id, input.invoice.subscriptionId))
      .limit(1);

    if (!activatedRow) return null;

    // Pre-existing recurring-plan behavior: keep the compatibility shadow
    // coherent for this branch only. No new shadow writes are introduced for
    // Launch Access products.
    if (input.invoice.ownerType === 'agency') {
      await syncAgencyBillingShadow(tx, {
        agencyId: input.invoice.ownerId,
        planId: activatedRow.planId,
        status: 'active',
        periodEnd: activatedRow.currentPeriodEnd || periodEnd,
      });
    }

    subscription = activatedRow;
  }

  return subscription;
}

export async function reviewManualPayment(input: {
  actorUser: BillingUser;
  paymentId: number;
  decision:
    | 'approve'
    | 'reject'
    | 'request_correction'
    | 'partial_payment'
    | 'duplicate'
    | 'unmatched';
  note?: string;
  verifiedAmount?: number;
  bankPaymentReference?: string;
  // Only the explicit bank evidence from finance, never the invoice fallback.
  financeReceipt?: { paidOn: string; reusedPayment: boolean; bankReference?: string };
  overpaymentReconciled?: boolean;
}) {
  // Launch Access must be released, or the location billboard product must be
  // enabled (its invoices are re-checked against the exact product below).
  if (!isLocationBillboardEnabled()) requireAnyPaidMvpLaunchAccessActivation('Payment review');
  // D1: approving an already-issued invoice is allowed after the sales window closes or
  // a pause; only new invoice requests require sales to be open.
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
  if (!isBillingFinanceAdmin(input.actorUser)) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Finance admin privileges required.' });
  }

  // This identifies the agency for locking only. The payment and invoice are
  // re-read under the final agency -> subscription -> invoice/payment locks.
  const [paymentLookup] = await db
    .select({
      ownerType: billingInvoices.ownerType,
      ownerId: billingInvoices.ownerId,
      commercialTermKind: billingInvoices.commercialTermKind,
    })
    .from(billingPayments)
    .innerJoin(billingInvoices, eq(billingPayments.invoiceId, billingInvoices.id))
    .where(eq(billingPayments.id, input.paymentId))
    .limit(1);
  if (!paymentLookup) throw new TRPCError({ code: 'NOT_FOUND', message: 'Payment not found.' });
  // A location billboard invoice is gated on its own product below, never on
  // Launch Access admission; every other invoice keeps the Launch Access gate.
  if (paymentLookup.commercialTermKind !== LOCATION_BILLBOARD_COMMERCIAL_TERM_KIND) {
    requireAnyPaidMvpLaunchAccessActivation('Payment review');
  }

  let activatedAgencyId: number | null = null;
  const result = await db.transaction(async tx => {
    let beforePayment: PaymentRow;
    let invoice: InvoiceRow;
    if (paymentLookup.ownerType === 'agency') {
      const { subscription: lockedSubscription } = await lockAgencyBillingState(
        tx,
        paymentLookup.ownerId,
      );
      // Re-read the payment after the agency and subscription locks; the lookup
      // above is not authoritative and may have become stale while waiting.
      const [lockedPaymentWithInvoice] = await tx
        .select({ payment: billingPayments, invoice: billingInvoices })
        .from(billingPayments)
        .innerJoin(billingInvoices, eq(billingPayments.invoiceId, billingInvoices.id))
        .where(eq(billingPayments.id, input.paymentId))
        .limit(1);
      if (!lockedPaymentWithInvoice)
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Payment not found.' });
      invoice = await lockAgencyInvoice(tx, {
        invoiceId: lockedPaymentWithInvoice.invoice.id,
        agencyId: paymentLookup.ownerId,
      });
      beforePayment = await lockInvoicePayment(tx, {
        paymentId: input.paymentId,
        invoiceId: invoice.id,
      });
      if (
        lockedSubscription &&
        invoice.subscriptionId &&
        invoice.subscriptionId !== lockedSubscription.id
      ) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'Invoice subscription no longer matches the agency account.',
        });
      }
    } else if (isLaunchBillingOwnerType(paymentLookup.ownerType)) {
      const owner: LaunchBillingOwner = {
        ownerType: paymentLookup.ownerType,
        ownerId: paymentLookup.ownerId,
        displayName: '',
      };
      const { subscription: lockedSubscription } = await lockLaunchBillingState(tx, owner);
      const [lockedPaymentWithInvoice] = await tx
        .select({ payment: billingPayments, invoice: billingInvoices })
        .from(billingPayments)
        .innerJoin(billingInvoices, eq(billingPayments.invoiceId, billingInvoices.id))
        .where(eq(billingPayments.id, input.paymentId))
        .limit(1);
      if (!lockedPaymentWithInvoice)
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Payment not found.' });
      invoice = await lockLaunchInvoice(tx, {
        invoiceId: lockedPaymentWithInvoice.invoice.id,
        owner,
      });
      beforePayment = await lockInvoicePayment(tx, {
        paymentId: input.paymentId,
        invoiceId: invoice.id,
      });
      if (
        lockedSubscription &&
        invoice.subscriptionId &&
        invoice.subscriptionId !== lockedSubscription.id
      ) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'Invoice subscription no longer matches the billing owner.',
        });
      }
    } else {
      const [row] = await tx
        .select({ payment: billingPayments, invoice: billingInvoices })
        .from(billingPayments)
        .innerJoin(billingInvoices, eq(billingPayments.invoiceId, billingInvoices.id))
        .where(eq(billingPayments.id, input.paymentId))
        .limit(1);
      if (!row) throw new TRPCError({ code: 'NOT_FOUND', message: 'Payment not found.' });
      beforePayment = row.payment;
      invoice = row.invoice;
    }
    const isLocationBillboardInvoice =
      invoice.commercialTermKind === LOCATION_BILLBOARD_COMMERCIAL_TERM_KIND;
    // Fail closed: the settlement/plan skip below applies only to a pure
    // billboard invoice, which carries neither a plan nor a subscription.
    if (isLocationBillboardInvoice && (invoice.planId != null || invoice.subscriptionId != null)) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: 'Location billboard invoices must not carry a plan or subscription.',
      });
    }
    if (isLocationBillboardInvoice) {
      requireLocationBillboardEnabled('Payment review');
    }
    if (input.decision === 'approve' && !isLocationBillboardInvoice) {
      requirePaidMvpOwnerAdmissionForSettlement({
        ownerType: invoice.ownerType,
        ownerId: invoice.ownerId,
      });
    }
    const [reviewPlan] = invoice.planId
      ? await tx.select().from(plans).where(eq(plans.id, invoice.planId)).limit(1)
      : [];
    const reviewProductKey = reviewPlan
      ? getPaidMvpLaunchAccessProductKey(reviewPlan, invoice.ownerType as LaunchBillingOwnerType)
      : null;
    if (isLocationBillboardInvoice) {
      // Gated above on the exact product; it carries no plan or subscription.
    } else if (reviewProductKey) {
      requireCommercialActivation('Payment review', reviewProductKey);
    } else if (reviewPlan && resolveCommercialTerm(reviewPlan).kind === 'paid_launch_access') {
      // A fixed-term row that is not one of the three approved MVP products
      // must fail closed; it must not inherit the controlled-fixture path for
      // legacy recurring acceptance coverage below.
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: 'Finance review is limited to approved paid-MVP Launch Access invoices.',
      });
    } else {
      // Preserve the existing owner-scoped recurring billing contract for
      // controlled regression fixtures. A paid release rejects this
      // product-less branch, so it cannot activate a deferred recurring plan.
      requireCommercialActivation('Payment review');
    }
    const reviewedAt = nowDb();
    const invoiceWasAlreadyPaid = invoice.status === 'paid';
    if (isLocationBillboardInvoice && input.decision === 'approve') {
      // Never verify money for a booking that was cancelled or ended: finance
      // must reject the payment or record a refund instead.
      const [linked] = await tx
        .select({ status: locationBillboardCampaigns.status })
        .from(locationBillboardCampaigns)
        .where(eq(locationBillboardCampaigns.invoiceId, invoice.id))
        .limit(1)
        // Locked, so a concurrent cancel (which locks this row) is serialised with us.
        .for('update');
      if (linked && (linked.status === 'cancelled' || linked.status === 'ended')) {
        throw new TRPCError({
          code: 'CONFLICT',
          message:
            'This booking is cancelled or ended. Reject the payment or record a refund instead of approving it.',
        });
      }
      // Paid bookings hold the slot until cancelled: clear any unpaid-hold expiry.
      await tx
        .update(locationBillboardCampaigns)
        .set({ holdExpiresAt: null })
        .where(
          and(
            eq(locationBillboardCampaigns.invoiceId, invoice.id),
            eq(locationBillboardCampaigns.bookingSource, 'self_serve'),
          ),
        );
    }

    if (beforePayment.state === 'verified' && input.decision === 'approve') {
      return { success: true, idempotent: true, invoiceStatus: invoice.status };
    }

    if (!['submitted', 'under_review'].includes(beforePayment.state)) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Payment cannot be reviewed while ${beforePayment.state}.`,
      });
    }

    const isPaymentNotice =
      parseJsonRecord(beforePayment.metadata).submission_kind === 'payment_notice';
    if (
      ['approve', 'partial_payment'].includes(input.decision) &&
      isPaymentNotice &&
      !input.note?.trim()
    ) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Record the bank reconciliation evidence before approving a payment.',
      });
    }

    if (input.decision === 'duplicate' && !input.note?.trim()) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Duplicate payment review requires a finance note.',
      });
    }

    if (invoiceWasAlreadyPaid && !BLOCKED_REVIEW_DECISIONS.has(input.decision)) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message:
          'An already-paid invoice cannot be approved again. Record the proof as duplicate, unmatched, or rejected.',
      });
    }

    if (BLOCKED_REVIEW_DECISIONS.has(input.decision)) {
      const reason =
        input.decision === 'request_correction'
          ? 'Correction requested'
          : input.decision === 'duplicate'
            ? 'Duplicate payment proof'
            : input.decision === 'unmatched'
              ? 'Payment could not be matched'
              : 'Payment rejected';
      let nextSubscriptionStatus: CanonicalSubscriptionStatus = 'pending_payment';
      let nextSubscriptionPeriodEnd: string | null = null;

      await tx
        .update(billingPayments)
        .set({
          state: 'rejected',
          reviewedBy: input.actorUser.id,
          reviewedAt,
          rejectionReason: input.note || reason,
          reviewNote: input.note || reason,
        })
        .where(eq(billingPayments.id, beforePayment.id));

      // A blocked review returns the payable to `issued`: the canonical
      // pre-proof state that accepts a corrected or replacement proof.
      // Retaining `submitted` would strand the invoice against every
      // resubmission gate.
      await tx
        .update(billingInvoices)
        .set({
          status: invoiceWasAlreadyPaid ? 'paid' : 'issued',
          paidAt: invoiceWasAlreadyPaid ? invoice.paidAt : null,
          updatedBy: input.actorUser.id,
        })
        .where(eq(billingInvoices.id, invoice.id));

      if (invoice.subscriptionId) {
        const [currentSubscription] = await tx
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.id, invoice.subscriptionId))
          .limit(1);
        const currentStatus = currentSubscription?.status as
          | CanonicalSubscriptionStatus
          | undefined;
        const shouldPreserveAccess =
          invoiceWasAlreadyPaid ||
          (currentStatus ? ACTIVE_SUBSCRIPTION_STATUSES.has(currentStatus) : false);
        nextSubscriptionStatus = shouldPreserveAccess
          ? currentStatus || 'active'
          : 'pending_payment';
        nextSubscriptionPeriodEnd = currentSubscription?.currentPeriodEnd || null;

        if (!shouldPreserveAccess) {
          await tx
            .update(subscriptions)
            .set({
              status: 'pending_payment',
              updatedBy: input.actorUser.id,
            })
            .where(eq(subscriptions.id, invoice.subscriptionId));
        }
      }

      await logBillingEvent(tx, {
        ownerType: toBillingOwnerType(invoice.ownerType),
        ownerId: invoice.ownerId,
        subscriptionId: invoice.subscriptionId,
        invoiceId: invoice.id,
        paymentId: beforePayment.id,
        actorUserId: input.actorUser.id,
        eventType: `payment_${input.decision}`,
        message: input.note || reason,
        beforeData: beforePayment,
        afterData: {
          state: 'rejected',
          invoiceStatus: invoiceWasAlreadyPaid ? 'paid' : 'issued',
          subscriptionStatus: nextSubscriptionStatus,
        },
      });

      // A billboard invoice never touches the owner's Launch Access shadow or
      // sends Launch Access notices.
      if (invoice.ownerType === 'agency' && !isLocationBillboardInvoice) {
        await syncAgencyBillingShadow(tx, {
          agencyId: invoice.ownerId,
          planId: invoice.planId,
          status: nextSubscriptionStatus,
          periodEnd: nextSubscriptionPeriodEnd,
        });
        await notifyAgencyUsers(tx, {
          agencyId: invoice.ownerId,
          type: 'payment_rejected',
          title:
            input.decision === 'request_correction'
              ? 'Payment correction requested'
              : 'Payment not approved',
          content:
            'Your payment could not be approved. Check the invoice reference and contact support for the next step.',
          data: { invoiceId: invoice.id, paymentId: beforePayment.id },
        });
      }

      if (invoice.ownerType === 'agent' && !isLocationBillboardInvoice) {
        await notifyAgentOwner(tx, {
          ownerId: invoice.ownerId,
          type:
            input.decision === 'reject'
              ? 'payment_rejected'
              : input.decision === 'request_correction'
                ? 'payment_correction_requested'
                : `payment_review_${input.decision}`,
          title:
            input.decision === 'reject'
              ? 'Payment proof not approved'
              : input.decision === 'request_correction'
                ? 'Payment correction requested'
                : 'Payment review update',
          content: `Your payment could not be approved. Check the invoice reference and contact support, or submit a corrected payment notice for ${invoice.invoiceNumber} from the Launch Access page.`,
          actionUrl: '/agent/select-package',
          data: { invoiceId: invoice.id, paymentId: beforePayment.id },
        });
      }

      if (invoice.ownerType === 'developer' && !isLocationBillboardInvoice) {
        await notifyDeveloperOrganisationOwners(tx, {
          organisationId: invoice.ownerId,
          type:
            input.decision === 'reject'
              ? 'payment_rejected'
              : input.decision === 'request_correction'
                ? 'payment_correction_requested'
                : `payment_review_${input.decision}`,
          title:
            input.decision === 'reject'
              ? 'Payment proof not approved'
              : input.decision === 'request_correction'
                ? 'Payment correction requested'
                : 'Payment review update',
          content: `Your payment could not be approved. Check the invoice reference and contact support, or submit a corrected payment notice for ${invoice.invoiceNumber} from the Developer Launch Access page.`,
          actionUrl: '/developer/plans',
          data: { invoiceId: invoice.id, paymentId: beforePayment.id },
        });
      }

      return {
        success: true,
        idempotent: invoiceWasAlreadyPaid,
        invoiceStatus: invoiceWasAlreadyPaid ? 'paid' : 'issued',
        subscriptionStatus: nextSubscriptionStatus,
      };
    }

    const verifiedAmount = input.verifiedAmount;
    if (!Number.isSafeInteger(verifiedAmount) || !verifiedAmount || verifiedAmount <= 0) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'An explicit verified amount in positive integer cents is required.',
      });
    }
    if (isPaymentNotice && input.bankPaymentReference?.trim() !== invoice.paymentReference) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message:
          'The received bank reference must exactly match this invoice. Keep unmatched funds for manual review.',
      });
    }
    const priorVerifiedAmount = await getLatestInvoicePaymentTotal(tx, invoice.id);
    // A partial decision deliberately cannot activate access. Accepting the
    // entire balance here would leave no payable amount for a later approval.
    if (
      input.decision === 'partial_payment' &&
      priorVerifiedAmount + verifiedAmount >= invoice.amountDue
    ) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message:
          'Partial payments must be below the remaining balance. Refresh and review the payment for approval.',
      });
    }
    if (isPaymentNotice && priorVerifiedAmount + verifiedAmount > invoice.amountDue) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message:
          'Excess funds require manual allocation or refund before this notification can activate access.',
      });
    }
    if (
      !invoiceWasAlreadyPaid &&
      priorVerifiedAmount + verifiedAmount > invoice.amountDue &&
      !(input.overpaymentReconciled === true && input.note?.trim())
    ) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: 'Overpayment requires explicit reconciliation and a finance note.',
      });
    }

    // Commit evidence and verification together under the payment lock.
    const matchedReference = isPaymentNotice
      ? input.bankPaymentReference?.trim()
      : input.financeReceipt?.bankReference?.trim();
    await tx
      .update(billingPayments)
      .set({
        state: 'verified',
        amount: verifiedAmount,
        ...(matchedReference ? { bankReference: matchedReference } : {}),
        reviewedBy: input.actorUser.id,
        reviewedAt,
        reviewNote: input.note || null,
      })
      .where(eq(billingPayments.id, beforePayment.id));

    const amountPaid = await getLatestInvoicePaymentTotal(tx, invoice.id);
    const invoicePaid = amountPaid >= invoice.amountDue && input.decision !== 'partial_payment';
    const invoiceSettled = invoiceWasAlreadyPaid || invoicePaid;
    const activationOccurred =
      invoicePaid && !invoiceWasAlreadyPaid && !isLocationBillboardInvoice;
    const nextInvoiceStatus: InvoiceStatus = invoiceSettled ? 'paid' : 'partially_paid';
    const overpaymentAmount = Math.max(0, amountPaid - invoice.amountDue);

    await tx
      .update(billingInvoices)
      .set({
        status: nextInvoiceStatus,
        amountPaid,
        paidAt: invoiceSettled ? invoice.paidAt || reviewedAt : null,
        updatedBy: input.actorUser.id,
        metadata: {
          ...parseJsonRecord(invoice.metadata),
          last_reviewed_payment_id: beforePayment.id,
          last_reviewed_at: reviewedAt,
          overpayment_amount: overpaymentAmount,
          overpayment_reconciled: input.overpaymentReconciled === true,
          overpayment_reconciliation_note: input.overpaymentReconciled ? input.note?.trim() : null,
          activation_transition: activationOccurred,
          already_paid_invoice_proof: invoiceWasAlreadyPaid,
          amount_rule: invoiceWasAlreadyPaid
            ? 'already_paid_invoice_does_not_reactivate'
            : invoicePaid
              ? overpaymentAmount > 0
                ? 'reconciled_overpayment_activates'
                : 'exact_or_full_payment_activates'
              : 'partial_payment_does_not_activate',
        },
      })
      .where(eq(billingInvoices.id, invoice.id));

    let subscription: SubscriptionRow | null = null;
    // A billboard payment grants NO entitlement or subscription.
    if (activationOccurred && !isLocationBillboardInvoice) {
      subscription = await activateSubscriptionForPaidInvoice(tx, {
        invoice: { ...invoice, amountPaid, status: nextInvoiceStatus },
        actorUserId: input.actorUser.id,
        paymentId: beforePayment.id,
      });
    } else if (invoice.subscriptionId) {
      const [currentSubscription] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, invoice.subscriptionId))
        .limit(1);
      subscription = currentSubscription || null;
      const currentStatus = currentSubscription?.status as CanonicalSubscriptionStatus | undefined;
      const shouldPreserveAccess = currentStatus
        ? ACTIVE_SUBSCRIPTION_STATUSES.has(currentStatus)
        : false;
      if (!invoiceWasAlreadyPaid && !shouldPreserveAccess) {
        await tx
          .update(subscriptions)
          .set({
            status: 'payment_under_review',
            updatedBy: input.actorUser.id,
          })
          .where(eq(subscriptions.id, invoice.subscriptionId));
      }
    }

    await logBillingEvent(tx, {
      ownerType: toBillingOwnerType(invoice.ownerType),
      ownerId: invoice.ownerId,
      subscriptionId: invoice.subscriptionId,
      invoiceId: invoice.id,
      paymentId: beforePayment.id,
      actorUserId: input.actorUser.id,
      eventType: activationOccurred
        ? 'payment_approved_subscription_activated'
        : isLocationBillboardInvoice && invoicePaid && !invoiceWasAlreadyPaid
          ? 'location_billboard_payment_approved'
          : invoiceWasAlreadyPaid
            ? 'payment_approved_invoice_already_paid'
            : 'payment_partially_approved',
      message:
        input.note ||
        (activationOccurred || (isLocationBillboardInvoice && invoicePaid && !invoiceWasAlreadyPaid)
          ? 'Payment approved.'
          : invoiceWasAlreadyPaid
            ? 'Additional proof recorded for an already-paid invoice; existing activation unchanged.'
            : 'Partial payment recorded.'),
      beforeData: beforePayment,
      afterData: {
        paymentState: 'verified',
        paidTermStart: activationOccurred
          ? parseJsonRecord(subscription?.metadata).paid_term_starts_at
          : null,
        paidTermEnd: activationOccurred
          ? parseJsonRecord(subscription?.metadata).paid_term_ends_at
          : null,
        bankPaymentReference: input.bankPaymentReference?.trim() || null,
        reconciliationNote: input.note?.trim() || null,
        invoiceStatus: nextInvoiceStatus,
        amountPaid,
        subscriptionStatus: subscription?.status || 'payment_under_review',
        activationOccurred,
        // Drives the inline "Invoice - PAID" email; invoice number, reference
        // and amount are re-read from the canonical invoice at send time.
        paidOn:
          input.financeReceipt?.paidOn ??
          String(beforePayment.paymentDate || reviewedAt).slice(0, 10),
        productName: reviewPlan?.displayName || null,
      },
    });

    // A receipt must commit or roll back with the ledger and entitlement.
    // Keep the customer's original reported date on the notice for comparison.
    if (input.financeReceipt) {
      const actorLabel =
        input.actorUser.email || input.actorUser.name || `user ${input.actorUser.id}`;
      await logBillingEvent(tx, {
        ownerType: toBillingOwnerType(invoice.ownerType),
        ownerId: invoice.ownerId,
        subscriptionId: invoice.subscriptionId,
        invoiceId: invoice.id,
        paymentId: beforePayment.id,
        actorUserId: input.actorUser.id,
        eventType: 'payment_recorded_by_finance',
        message: `Payment recorded by finance ${actorLabel} by reference.`,
        afterData: {
          paymentReference: invoice.paymentReference,
          amountReceivedMinor: verifiedAmount,
          paidOn: input.financeReceipt.paidOn,
          reusedPayment: input.financeReceipt.reusedPayment,
        },
      });
    }

    if (isLocationBillboardInvoice && invoicePaid && !invoiceWasAlreadyPaid) {
      // Self-serve: payment is now verified. If the creative is already approved
      // the campaign goes live in this same transaction (no admin clicks).
      const [campaignRow] = await tx
        .select({ id: locationBillboardCampaigns.id })
        .from(locationBillboardCampaigns)
        .where(eq(locationBillboardCampaigns.invoiceId, invoice.id))
        .limit(1);
      if (campaignRow) {
        // Lazy import: locationBillboardService itself imports this module.
        const { autoAdvanceSelfServeCampaign } = await import('./locationBillboardService');
        await autoAdvanceSelfServeCampaign(tx, Number(campaignRow.id));
      }
    }

    if (invoice.ownerType === 'agency' && !isLocationBillboardInvoice) {
      await notifyAgencyUsers(tx, {
        agencyId: invoice.ownerId,
        type: activationOccurred
          ? 'payment_approved'
          : invoiceWasAlreadyPaid
            ? 'payment_proof_recorded'
            : 'partial_payment',
        title: activationOccurred
          ? 'Payment approved'
          : invoiceWasAlreadyPaid
            ? 'Additional payment proof recorded'
            : 'Partial payment recorded',
        content: activationOccurred
          ? `Payment for ${invoice.invoiceNumber} has been approved and your 90-day Launch Access term is active. Start: ${parseJsonRecord(subscription?.metadata).paid_term_starts_at} UTC. End: ${parseJsonRecord(subscription?.metadata).paid_term_ends_at} UTC.`
          : invoiceWasAlreadyPaid
            ? `Additional proof for ${invoice.invoiceNumber} was recorded; the existing activation was not extended.`
            : `A partial payment was recorded for ${invoice.invoiceNumber}.`,
        data: { invoiceId: invoice.id, paymentId: beforePayment.id },
      });
      if (activationOccurred) {
        activatedAgencyId = invoice.ownerId;
      }
    }

    if (invoice.ownerType === 'agent' && !invoiceWasAlreadyPaid && !isLocationBillboardInvoice) {
      await notifyAgentOwner(tx, {
        ownerId: invoice.ownerId,
        type: activationOccurred ? 'payment_approved' : 'partial_payment',
        title: activationOccurred ? 'Launch Access activated' : 'Partial payment recorded',
        content: activationOccurred
          ? `Payment for ${invoice.invoiceNumber} has been verified. Your 90-day Launch Access term is active. Start: ${parseJsonRecord(subscription?.metadata).paid_term_starts_at} UTC. End: ${parseJsonRecord(subscription?.metadata).paid_term_ends_at} UTC.`
          : `A partial payment was recorded for ${invoice.invoiceNumber}.`,
        actionUrl: '/agent/dashboard',
        data: { invoiceId: invoice.id, paymentId: beforePayment.id },
      });
    }

    if (invoice.ownerType === 'developer' && !isLocationBillboardInvoice) {
      await notifyDeveloperOrganisationOwners(tx, {
        organisationId: invoice.ownerId,
        type: activationOccurred
          ? 'payment_approved'
          : invoiceWasAlreadyPaid
            ? 'payment_proof_recorded'
            : 'partial_payment',
        title: activationOccurred
          ? 'Developer Launch Access activated'
          : invoiceWasAlreadyPaid
            ? 'Additional payment proof recorded'
            : 'Partial payment recorded',
        content: activationOccurred
          ? `Payment for ${invoice.invoiceNumber} has been verified. Your organisation's 90-day Launch Access term is active. Start: ${parseJsonRecord(subscription?.metadata).paid_term_starts_at} UTC. End: ${parseJsonRecord(subscription?.metadata).paid_term_ends_at} UTC.`
          : invoiceWasAlreadyPaid
            ? `Additional proof for ${invoice.invoiceNumber} was recorded; the existing activation was not extended.`
            : `A partial payment was recorded for ${invoice.invoiceNumber}.`,
        actionUrl: '/developer/plans',
        data: { invoiceId: invoice.id, paymentId: beforePayment.id },
      });
    }

    return {
      success: true,
      idempotent: invoiceWasAlreadyPaid,
      invoiceStatus: nextInvoiceStatus,
      subscriptionStatus: subscription?.status || 'payment_under_review',
      activationOccurred,
    };
  });

  if (activatedAgencyId) {
    try {
      await deliverPendingAgencyInvitations(activatedAgencyId);
    } catch (error) {
      // Finance approval must remain durable even when an email provider is unavailable.
      console.error('[Billing] Agency activated but pending invitation delivery failed', {
        agencyId: activatedAgencyId,
        error,
      });
    }
  }

  return result;
}

async function resolveInvoiceOwnerDisplay(db: DbOrTx, ownerType: string, ownerId: number) {
  if (ownerType === 'agency') {
    const [row] = await db
      .select({ name: agencies.name })
      .from(agencies)
      .where(eq(agencies.id, ownerId))
      .limit(1);
    return row?.name || `Agency ${ownerId}`;
  }
  if (ownerType === 'developer') {
    const [row] = await db
      .select({ name: developerOrganisations.name })
      .from(developerOrganisations)
      .where(eq(developerOrganisations.id, ownerId))
      .limit(1);
    return row?.name || `Developer ${ownerId}`;
  }
  const [row] = await db
    .select({ name: users.name, email: users.email })
    .from(users)
    .where(eq(users.id, ownerId))
    .limit(1);
  return row?.name || row?.email || `Agent ${ownerId}`;
}

/** Finance-only preview of the invoice behind a payment reference. */
export async function lookupLaunchInvoiceByReference(input: {
  actorUser: BillingUser;
  paymentReference: string;
}) {
  if (!isBillingFinanceAdmin(input.actorUser)) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Finance admin privileges required.' });
  }
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
  const reference = input.paymentReference.trim();
  const [invoice] = await db
    .select()
    .from(billingInvoices)
    .where(eq(billingInvoices.paymentReference, reference))
    .limit(1);
  if (!invoice) throw new TRPCError({ code: 'NOT_FOUND', message: 'No invoice with this reference' });
  const payments = await db
    .select()
    .from(billingPayments)
    .where(eq(billingPayments.invoiceId, invoice.id));
  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    paymentReference: invoice.paymentReference,
    ownerType: invoice.ownerType,
    ownerName: await resolveInvoiceOwnerDisplay(db, invoice.ownerType, invoice.ownerId),
    amountDue: invoice.amountDue,
    amountPaid: invoice.amountPaid,
    currency: invoice.currency,
    status: invoice.status,
    payments: payments.map(payment => ({
      id: payment.id,
      state: payment.state,
      amount: payment.amount,
      paymentDate: payment.paymentDate,
      bankReference: payment.bankReference,
    })),
  };
}

/**
 * Finance records a received EFT by invoice reference, then settles it through
 * the existing reviewManualPayment approval path (no duplicated activation).
 */
export async function recordLaunchPaymentByReference(
  input: {
  actorUser: BillingUser;
  paymentReference: string;
  amountReceivedMinor: number;
  paidOn: string;
  bankReference?: string;
},
  // Injectable for tests only; production always uses the real review path.
  deps: { review?: typeof reviewManualPayment } = {},
) {
  if (!isBillingFinanceAdmin(input.actorUser)) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Finance admin privileges required.' });
  }
  requireAnyPaidMvpLaunchAccessActivation('Payment review');
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
  if (!Number.isSafeInteger(input.amountReceivedMinor) || input.amountReceivedMinor <= 0) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Amount received must be a positive integer minor-unit value.',
    });
  }
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(input.paidOn) ||
    Number.isNaN(Date.parse(input.paidOn)) ||
    new Date(input.paidOn).toISOString().slice(0, 10) !== input.paidOn
  ) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Paid-on date must be YYYY-MM-DD.' });
  }
  const reference = input.paymentReference.trim();
  const actorLabel = input.actorUser.email || input.actorUser.name || `user ${input.actorUser.id}`;

  const [found] = await db
    .select({ id: billingInvoices.id })
    .from(billingInvoices)
    .where(eq(billingInvoices.paymentReference, reference))
    .limit(1);
  if (!found) throw new TRPCError({ code: 'NOT_FOUND', message: 'No invoice with this reference' });

  const prepared = await db.transaction(async tx => {
    // Serialise concurrent recordings for the same invoice.
    await tx.execute(sql`SELECT id FROM billing_invoices WHERE id = ${found.id} FOR UPDATE`);
    const [invoice] = await tx
      .select()
      .from(billingInvoices)
      .where(eq(billingInvoices.id, found.id))
      .limit(1);
    if (!invoice) throw new TRPCError({ code: 'NOT_FOUND', message: 'No invoice with this reference' });
    if (invoice.status === 'paid') {
      throw new TRPCError({ code: 'CONFLICT', message: 'Already paid' });
    }
    if (!['issued', 'submitted', 'partially_paid', 'overdue'].includes(invoice.status)) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Invoice cannot accept payment while ${invoice.status}.`,
      });
    }
    const existing = await tx
      .select()
      .from(billingPayments)
      .where(eq(billingPayments.invoiceId, invoice.id));
    const reusable = existing.find(row => row.state === 'under_review');
    const balance = Math.max(0, invoice.amountDue - invoice.amountPaid);
    if (input.amountReceivedMinor > balance) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message:
          'Amount is more than the balance due; record the exact amount or use the full review screen',
      });
    }
    let paymentId: number;
    if (reusable) {
      paymentId = reusable.id;
    } else {
      const ownerName = await resolveInvoiceOwnerDisplay(tx, invoice.ownerType, invoice.ownerId);
      const [insert] = await tx
        .insert(billingPayments)
        .values({
          invoiceId: invoice.id,
          subscriptionId: invoice.subscriptionId || null,
          ownerType: toBillingOwnerType(invoice.ownerType),
          ownerId: invoice.ownerId,
          billableAccountId: invoice.billableAccountId,
          paymentMethod: 'manual_eft',
          state: 'under_review',
          amount: input.amountReceivedMinor,
          currency: invoice.currency,
          paymentReference: invoice.paymentReference,
          bankReference: input.bankReference?.trim() || null,
          payerName: ownerName,
          paymentDate: toDbTimestamp(`${input.paidOn}T00:00:00Z`),
          submittedBy: input.actorUser.id,
          idempotencyKey: `manual_eft_finance:${invoice.id}:${randomUUID()}`,
          metadata: {
            notes: `recorded by finance ${actorLabel}`,
            submission_kind: 'finance_recorded',
            upload_source: 'finance_by_reference',
            commercial_product_key: getCommercialProductKeyFromInvoice(invoice),
          },
        })
        .$returningId();
      paymentId = Number(insert.id);
    }
    return {
      paymentId,
      balance,
      bankPaymentReference: invoice.paymentReference,
      created: !reusable,
    };
  });

  const settleDecision = input.amountReceivedMinor < prepared.balance ? 'partial_payment' : 'approve';
  // reviewManualPayment owns its own locked transaction and cannot take an outer
  // one without changing its semantics, so a newly inserted row is compensated
  // (deleted) if the review fails, and the audit event is written on success only.
  let result: Awaited<ReturnType<typeof reviewManualPayment>>;
  try {
    result = await (deps.review ?? reviewManualPayment)({
      actorUser: input.actorUser,
      paymentId: prepared.paymentId,
      decision: settleDecision,
      note: `Recorded by finance ${actorLabel} by reference; received ${input.paidOn}.`,
      verifiedAmount: input.amountReceivedMinor,
      bankPaymentReference: input.bankReference?.trim() || prepared.bankPaymentReference,
      financeReceipt: {
        paidOn: input.paidOn,
        reusedPayment: !prepared.created,
        bankReference: input.bankReference?.trim(),
      },
    });
  } catch (error) {
    if (prepared.created) {
      try {
        await db
          .delete(billingPayments)
          .where(
            and(
              eq(billingPayments.id, prepared.paymentId),
              eq(billingPayments.state, 'under_review'),
            ),
          );
      } catch (cleanupError) {
        console.error('[Billing] Could not remove finance-recorded payment after failed review', {
          paymentId: prepared.paymentId,
          cleanupError,
        });
      }
    }
    throw error;
  }
  // Another reviewer settled the same row between preparation and review.
  // Their receipt is authoritative. Never audit this request as a new deposit.
  if (result.idempotent) {
    throw new TRPCError({
      code: 'CONFLICT',
      message: 'Payment already verified. Refresh the invoice before recording any further funds.',
    });
  }
  return { ...result, paymentId: prepared.paymentId };
}

export async function updateSubscriptionLifecycle(input: {
  actorUser: BillingUser;
  subscriptionId: number;
  status: CanonicalSubscriptionStatus;
  periodEnd?: string | null;
  graceEndsAt?: string | null;
  note?: string;
}) {
  // Keep the pre-database fail-closed boundary, while allowing a later
  // bounded MVP release to resolve the exact product after the subscription
  // owner/plan is known.
  requireAnyPaidMvpLaunchAccessActivation('Subscription lifecycle changes');
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
  if (!isBillingFinanceAdmin(input.actorUser)) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Finance admin privileges required.' });
  }

  const [subscriptionLookup] = await db
    .select({ ownerType: subscriptions.ownerType, ownerId: subscriptions.ownerId })
    .from(subscriptions)
    .where(eq(subscriptions.id, input.subscriptionId))
    .limit(1);
  if (!subscriptionLookup)
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Subscription not found.' });

  const result = await db.transaction(async tx => {
    const lockedAgencyState =
      subscriptionLookup.ownerType === 'agency'
        ? await lockAgencyBillingState(tx, subscriptionLookup.ownerId)
        : (await lockOwnerBillingState(tx, subscriptionLookup.ownerType, subscriptionLookup.ownerId),
          null);
    const [subscription] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.id, input.subscriptionId))
      .limit(1);

    if (!subscription)
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Subscription not found.' });
    if (
      lockedAgencyState &&
      (!lockedAgencyState.subscription || lockedAgencyState.subscription.id !== subscription.id)
    ) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'Subscription no longer matches the agency account.',
      });
    }

    const [plan] = await tx.select().from(plans).where(eq(plans.id, subscription.planId)).limit(1);
    requireSubscriptionCommercialActivation(
      'Subscription lifecycle changes',
      plan,
      subscription.ownerType,
    );

    if (
      (input.status === 'active' || input.status === 'grace_period') &&
      parseJsonRecord(subscription.metadata).access_revoked_at
    ) {
      throw new TRPCError({
        code: 'FORBIDDEN',
        message:
          'This access was revoked by an admin. Reactivate it only through a new approved purchase.',
      });
    }

    const updateSet: Partial<typeof subscriptions.$inferInsert> = {
      status: input.status,
      updatedBy: input.actorUser.id,
      metadata: {
        ...parseJsonRecord(subscription.metadata),
        lifecycle_note: input.note || null,
        lifecycle_updated_at: nowDb(),
      },
    };

    if (input.periodEnd !== undefined)
      updateSet.currentPeriodEnd = input.periodEnd ? toDbTimestamp(input.periodEnd) : null;
    if (input.graceEndsAt !== undefined)
      updateSet.graceEndsAt = input.graceEndsAt ? toDbTimestamp(input.graceEndsAt) : null;
    if (input.status === 'cancelled') {
      updateSet.cancelledAt = nowDb();
      updateSet.cancelAtPeriodEnd = 0;
    }

    await tx.update(subscriptions).set(updateSet).where(eq(subscriptions.id, input.subscriptionId));

    if (subscription.ownerType === 'agency') {
      await syncAgencyBillingShadow(tx, {
        agencyId: subscription.ownerId,
        planId: subscription.planId,
        status: input.status,
        periodEnd: updateSet.currentPeriodEnd ?? subscription.currentPeriodEnd ?? null,
      });
    }

    await logBillingEvent(tx, {
      ownerType: subscription.ownerType,
      ownerId: subscription.ownerId,
      subscriptionId: subscription.id,
      actorUserId: input.actorUser.id,
      eventType: 'subscription_lifecycle_updated',
      message: input.note || `Subscription moved to ${input.status}.`,
      beforeData: subscription,
      afterData: updateSet,
    });

    return { success: true };
  });

  // Any finance-driven activation grants the agency paid access, so queued
  // onboarding invitations must flush here exactly as they do after a
  // payment approval. Delivery re-checks canonical access itself.
  if (
    subscriptionLookup.ownerType === 'agency' &&
    (input.status === 'active' || input.status === 'grace_period')
  ) {
    try {
      await deliverPendingAgencyInvitations(subscriptionLookup.ownerId);
    } catch (error) {
      console.error(
        '[Billing] Agency activated via lifecycle override but pending invitation delivery failed',
        {
          agencyId: subscriptionLookup.ownerId,
          error,
        },
      );
    }
  }

  return result;
}

export async function requestAgencyCancellationAtPeriodEnd(user: BillingUser) {
  requireAnyPaidMvpLaunchAccessActivation('Subscription lifecycle changes');
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
  const agencyId = assertAgencyAdmin(user);

  return db.transaction(async tx => {
    const { subscription } = await lockAgencyBillingState(tx, agencyId);

    if (!subscription) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'No agency subscription found.' });
    }

    const [plan] = await tx.select().from(plans).where(eq(plans.id, subscription.planId)).limit(1);
    requireSubscriptionCommercialActivation('Subscription lifecycle changes', plan, 'agency');

    const accessPreservingStatus = ACTIVE_SUBSCRIPTION_STATUSES.has(
      subscription.status as CanonicalSubscriptionStatus,
    )
      ? subscription.status
      : 'cancelled';

    await tx
      .update(subscriptions)
      .set({
        status: accessPreservingStatus as CanonicalSubscriptionStatus,
        cancelAtPeriodEnd: 1,
        cancelledAt: nowDb(),
        updatedBy: user.id,
        metadata: {
          ...parseJsonRecord(subscription.metadata),
          cancellation_requested_at: nowDb(),
          cancellation_effective_at: subscription.currentPeriodEnd || null,
        },
      })
      .where(eq(subscriptions.id, subscription.id));

    await syncAgencyBillingShadow(tx, {
      agencyId,
      planId: subscription.planId,
      status: accessPreservingStatus as CanonicalSubscriptionStatus,
      periodEnd: subscription.currentPeriodEnd || null,
    });

    await logBillingEvent(tx, {
      ownerType: 'agency',
      ownerId: agencyId,
      subscriptionId: subscription.id,
      actorUserId: user.id,
      eventType: 'subscription_cancellation_requested',
      message: 'Cancellation requested for period end.',
      beforeData: subscription,
      afterData: { cancelAtPeriodEnd: true, status: accessPreservingStatus },
    });

    return { success: true, cancelAtPeriodEnd: true };
  });
}

export async function restoreAgencySubscription(user: BillingUser) {
  requireAnyPaidMvpLaunchAccessActivation('Subscription lifecycle changes');
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
  const agencyId = assertAgencyAdmin(user);

  return db.transaction(async tx => {
    const { subscription } = await lockAgencyBillingState(tx, agencyId);

    if (!subscription) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'No agency subscription found.' });
    }

    const [plan] = await tx.select().from(plans).where(eq(plans.id, subscription.planId)).limit(1);
    requireSubscriptionCommercialActivation('Subscription lifecycle changes', plan, 'agency');

    if (parseJsonRecord(subscription.metadata).access_revoked_at) {
      throw new TRPCError({
        code: 'FORBIDDEN',
        message: 'Access was ended by an administrator. Contact support.',
      });
    }

    const restoredStatus: CanonicalSubscriptionStatus =
      subscription.status === 'cancelled' && subscription.currentPeriodEnd
        ? 'active'
        : (subscription.status as CanonicalSubscriptionStatus);

    await tx
      .update(subscriptions)
      .set({
        status: restoredStatus,
        cancelAtPeriodEnd: 0,
        cancelledAt: null,
        updatedBy: user.id,
        metadata: {
          ...parseJsonRecord(subscription.metadata),
          restored_at: nowDb(),
        },
      })
      .where(eq(subscriptions.id, subscription.id));

    await syncAgencyBillingShadow(tx, {
      agencyId,
      planId: subscription.planId,
      status: restoredStatus,
      periodEnd: subscription.currentPeriodEnd || null,
    });

    await logBillingEvent(tx, {
      ownerType: 'agency',
      ownerId: agencyId,
      subscriptionId: subscription.id,
      actorUserId: user.id,
      eventType: 'subscription_restored',
      message: 'Cancellation request was removed.',
      beforeData: subscription,
      afterData: { cancelAtPeriodEnd: false, status: restoredStatus },
    });

    return { success: true, cancelAtPeriodEnd: false };
  });
}

/** Locks the owner row and subscription with the same path reviewManualPayment uses. */
async function lockOwnerBillingState(tx: BillingTx, ownerType: string, ownerId: number) {
  if (!isLaunchBillingOwnerType(ownerType)) return null;
  return lockLaunchBillingState(tx, { ownerType, ownerId, displayName: '' });
}

/**
 * Ends launch access now. Entitlements are derived from subscriptions.status
 * (only active/grace_period are entitled), so moving to `cancelled` closes every
 * publication/visibility gate. Idempotent: a subscription already revoked returns
 * without a second write or audit row. Also rejects the owner's still-pending
 * payments so a later approval cannot silently reactivate access. Runs inside the
 * caller's transaction.
 */
async function revokeSubscriptionAccessInTx(
  tx: BillingTx,
  input: {
    subscription: SubscriptionRow;
    actorUserId: number;
    reason: string;
    paymentId?: number | null;
    cause: 'revoke' | 'refund';
  },
): Promise<{ alreadyRevoked: boolean }> {
  const { subscription } = input;
  const existingMeta = parseJsonRecord(subscription.metadata);
  if (subscription.status === 'cancelled' && existingMeta.access_revoked_at) {
    return { alreadyRevoked: true };
  }

  const revokedAt = nowDb();
  const updateSet: Partial<typeof subscriptions.$inferInsert> = {
    status: 'cancelled',
    cancelledAt: revokedAt,
    cancelAtPeriodEnd: 0,
    currentPeriodEnd: revokedAt,
    graceEndsAt: null,
    updatedBy: input.actorUserId,
    metadata: {
      ...existingMeta,
      access_revoked_at: revokedAt,
      access_revoked_by: input.actorUserId,
      access_revoked_reason: input.reason,
      access_revoked_cause: input.cause,
    },
  };
  await tx.update(subscriptions).set(updateSet).where(eq(subscriptions.id, subscription.id));

  if (subscription.ownerType === 'agency') {
    await syncAgencyBillingShadow(tx, {
      agencyId: subscription.ownerId,
      planId: subscription.planId,
      status: 'cancelled',
      periodEnd: revokedAt,
    });
  }

  await logBillingEvent(tx, {
    ownerType: toBillingOwnerType(subscription.ownerType),
    ownerId: subscription.ownerId,
    subscriptionId: subscription.id,
    paymentId: input.paymentId ?? null,
    actorUserId: input.actorUserId,
    eventType: 'launch_access_revoked',
    message: input.reason,
    beforeData: subscription,
    afterData: updateSet,
  });

  const pending = await tx
    .select()
    .from(billingPayments)
    .where(
      and(
        eq(billingPayments.ownerType, subscription.ownerType),
        eq(billingPayments.ownerId, subscription.ownerId),
        inArray(billingPayments.state, ['submitted', 'under_review']),
      ),
    );
  for (const payment of pending as PaymentRow[]) {
    await tx
      .update(billingPayments)
      .set({
        state: 'rejected',
        reviewedBy: input.actorUserId,
        reviewedAt: revokedAt,
        rejectionReason: 'access revoked by admin',
        reviewNote: 'access revoked by admin',
      })
      .where(eq(billingPayments.id, payment.id));
    await tx
      .update(billingInvoices)
      .set({ status: 'issued', updatedBy: input.actorUserId })
      .where(and(eq(billingInvoices.id, payment.invoiceId), eq(billingInvoices.status, 'submitted')));
    await logBillingEvent(tx, {
      ownerType: toBillingOwnerType(subscription.ownerType),
      ownerId: subscription.ownerId,
      subscriptionId: subscription.id,
      invoiceId: payment.invoiceId,
      paymentId: payment.id,
      actorUserId: input.actorUserId,
      eventType: 'payment_rejected_access_revoked',
      message: 'access revoked by admin',
      beforeData: { state: payment.state },
      afterData: { state: 'rejected' },
    });
  }
  return { alreadyRevoked: false };
}

export async function revokeLaunchAccess(input: {
  actorUser: BillingUser;
  subscriptionId: number;
  reason: string;
}) {
  // Deliberately not gated on commercial activation: closing access is always safe.
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
  if (!isBillingFinanceAdmin(input.actorUser)) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Finance admin privileges required.' });
  }
  const reason = input.reason.trim();
  if (!reason) throw new TRPCError({ code: 'BAD_REQUEST', message: 'A reason is required.' });

  const [lookup] = await db
    .select({ ownerType: subscriptions.ownerType, ownerId: subscriptions.ownerId })
    .from(subscriptions)
    .where(eq(subscriptions.id, input.subscriptionId))
    .limit(1);
  if (!lookup) throw new TRPCError({ code: 'NOT_FOUND', message: 'Subscription not found.' });

  return db.transaction(async tx => {
    await lockOwnerBillingState(tx, lookup.ownerType, lookup.ownerId);
    const [subscription] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.id, input.subscriptionId))
      .limit(1);
    if (!subscription) throw new TRPCError({ code: 'NOT_FOUND', message: 'Subscription not found.' });
    const { alreadyRevoked } = await revokeSubscriptionAccessInTx(tx, {
      subscription,
      actorUserId: input.actorUser.id,
      reason,
      cause: 'revoke',
    });
    return { success: true, alreadyRevoked };
  });
}

function isRealPastOrTodayDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return false;
  // Today in South Africa (UTC+2) so a same-day refund is never "future".
  const today = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return value <= today;
}

/**
 * Records that Edward's bank refunded a verified manual-EFT payment (full amount only)
 * and revokes the linked access in the same transaction, but only when that payment is
 * the one that activated the subscription's current term. Never moves money or calls a
 * provider.
 */
export async function recordEftRefund(input: {
  actorUser: BillingUser;
  paymentId: number;
  amountMinor: number;
  refundedOn: string;
  note: string;
}) {
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
  if (!isBillingFinanceAdmin(input.actorUser)) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Finance admin privileges required.' });
  }
  const note = input.note.trim();
  if (!note) throw new TRPCError({ code: 'BAD_REQUEST', message: 'A reference note is required.' });
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Refund amount must be positive.' });
  }
  if (!isRealPastOrTodayDate(input.refundedOn)) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Refund date must be a real calendar date, today or earlier.',
    });
  }

  const [lookup] = await db
    .select({ ownerType: billingInvoices.ownerType, ownerId: billingInvoices.ownerId })
    .from(billingPayments)
    .innerJoin(billingInvoices, eq(billingPayments.invoiceId, billingInvoices.id))
    .where(eq(billingPayments.id, input.paymentId))
    .limit(1);
  if (!lookup) throw new TRPCError({ code: 'NOT_FOUND', message: 'Payment not found.' });

  return db.transaction(async tx => {
    await lockOwnerBillingState(tx, lookup.ownerType, lookup.ownerId);
    await tx.execute(sql`SELECT id FROM billing_payments WHERE id = ${input.paymentId} FOR UPDATE`);
    const [payment] = await tx
      .select()
      .from(billingPayments)
      .where(eq(billingPayments.id, input.paymentId))
      .limit(1);
    if (!payment) throw new TRPCError({ code: 'NOT_FOUND', message: 'Payment not found.' });

    if (payment.state === 'refunded') {
      // True no-op for identical details; anything else is a conflicting second refund.
      const prior = parseJsonRecord(parseJsonRecord(payment.metadata).refund);
      if (
        Number(prior.amount_minor) === input.amountMinor &&
        prior.refunded_on === input.refundedOn &&
        prior.note === note
      ) {
        return { success: true, alreadyRefunded: true, accessRevoked: false, alreadyRevoked: false };
      }
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'This payment is already recorded as refunded with different details.',
      });
    }
    if (payment.state !== 'verified') {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'Only a verified (approved) payment can be recorded as refunded.',
      });
    }
    if (input.amountMinor !== Number(payment.amount)) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Refund amount must equal the full payment amount; partial refunds are not supported.',
      });
    }

    let subscription: SubscriptionRow | null = null;
    if (payment.subscriptionId) {
      const [row] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, payment.subscriptionId))
        .limit(1);
      subscription = row || null;
    }
    // Only the payment that activated the current term may end it; an older refunded
    // payment must not close a newer paid term on the same subscription row.
    const activatesCurrentTerm =
      Boolean(subscription) &&
      Number(parseJsonRecord(subscription!.metadata).verified_payment_id) === Number(payment.id);

    const refundedAt = nowDb();
    const reason = `EFT refund recorded: ${note}`;
    const afterMeta = {
      ...parseJsonRecord(payment.metadata),
      refund: {
        amount_minor: input.amountMinor,
        refunded_on: input.refundedOn,
        note,
        recorded_by: input.actorUser.id,
        recorded_at: refundedAt,
      },
    };
    await tx
      .update(billingPayments)
      .set({ state: 'refunded', metadata: afterMeta })
      .where(eq(billingPayments.id, payment.id));
    await logBillingEvent(tx, {
      ownerType: toBillingOwnerType(payment.ownerType),
      ownerId: payment.ownerId,
      subscriptionId: payment.subscriptionId,
      invoiceId: payment.invoiceId,
      paymentId: payment.id,
      actorUserId: input.actorUser.id,
      eventType: 'payment_refund_recorded',
      message: reason,
      beforeData: { state: payment.state },
      afterData: {
        state: 'refunded',
        refund: afterMeta.refund,
        access_revoked: activatesCurrentTerm,
      },
    });

    let alreadyRevoked = false;
    if (subscription && activatesCurrentTerm) {
      ({ alreadyRevoked } = await revokeSubscriptionAccessInTx(tx, {
        subscription,
        actorUserId: input.actorUser.id,
        reason,
        paymentId: payment.id,
        cause: 'refund',
      }));
    }
    return {
      success: true,
      alreadyRefunded: false,
      accessRevoked: activatesCurrentTerm,
      alreadyRevoked,
    };
  });
}

export async function getBillingDocumentForUser(input: { user: BillingUser; documentId: number }) {
  const db = await getDb();
  if (!db)
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });

  const [document] = await db
    .select()
    .from(billingPaymentDocuments)
    .where(
      and(
        eq(billingPaymentDocuments.id, input.documentId),
        eq(billingPaymentDocuments.status, 'active'),
      ),
    )
    .limit(1);

  if (!document) throw new TRPCError({ code: 'NOT_FOUND', message: 'Document not found.' });

  const isFinanceAdmin = isBillingFinanceAdmin(input.user);
  const isOwningAgencyUser =
    document.ownerType === 'agency' && Number(input.user.agencyId || 0) === document.ownerId;
  const developerActor =
    input.user.role === 'property_developer'
      ? await resolveDeveloperActorForUser(db, input.user.id)
      : null;
  const isOwningDeveloperUser =
    document.ownerType === 'developer' &&
    Number(developerActor?.organisationId || 0) === document.ownerId;
  const isOwningAgentUser =
    document.ownerType === 'agent' &&
    input.user.role === 'agent' &&
    input.user.id === document.ownerId;
  if (!isFinanceAdmin && !isOwningAgencyUser && !isOwningDeveloperUser && !isOwningAgentUser) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Document is private.' });
  }

  let buffer: Buffer;
  try {
    buffer = await readBillingProofDocument({
      storageKey: document.storageKey,
      metadata: parseJsonRecord(document.metadata),
    });
  } catch (error) {
    if (error instanceof BillingProofStorageConfigurationError) {
      throw new TRPCError({ code: 'PRECONDITION_FAILED', message: error.message });
    }
    const errorName = String((error as any)?.name || '');
    const errorCode = String((error as any)?.code || '');
    if (errorCode === 'ENOENT' || errorName === 'NoSuchKey' || errorName === 'NotFound') {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Stored proof document is unavailable.' });
    }
    throw error;
  }
  const hash = createHash('sha256').update(buffer).digest('hex');
  if (hash !== document.sha256Hash) {
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Document integrity check failed.',
    });
  }

  return {
    filename: document.originalFileName,
    mimeType: document.mimeType,
    sizeBytes: document.fileSizeBytes,
    contentBase64: buffer.toString('base64'),
  };
}
