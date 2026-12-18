import { z } from 'zod';
import { randomBytes } from 'crypto';
import {
  router,
  superAdminProcedure,
  agencyAdminProcedure,
  agentProcedure,
  publicProcedure,
  protectedProcedure,
} from './_core/trpc';
import { TRPCError } from '@trpc/server';
import {
  agencies,
  agents,
  leadActivities,
  leads,
  plans,
  showings,
  subscriptions,
  properties,
  users,
  notifications,
  agencyBranding,
  agencyAgentMemberships,
  invitations,
  planEntitlements,
  listings,
  listingApprovalQueue,
  listingMedia,
  listingAnalytics,
  listingLeads,
  agencyListingPerformanceReviews,
  agencyListingPerformanceActivity,
  agencyDeals,
  agencyDealOfferVersions,
  agencyTransactions,
  agencyCommissionSettlements,
  agencyCommissionSettlementPayments,
  billableAccounts,
  agencyTransactionMilestones,
  agencyTransactionConditions,
  agencyTransactionParties,
  agencyTransactionDocuments,
  agencyTransactionActivity,
  sellerProspects,
  sellerMandateOperations,
  SELLER_PROSPECT_TERMINAL_STAGE_VALUES,
} from '../drizzle/schema';
import { excludeLandFromGenericListingWorkflow } from './services/landLaunchContainmentService';
import { resolveMediaDeliveryUrl } from './_core/mediaStorage';
import { safeErrorSummary } from './_core/safeError';
import { buildAgencyListWhere } from './services/adminAgencyListQuery';
import {
  findPublicAgencyBrandingBySlug,
  findPublicAgencyById,
  findPublicAgencyBySlug,
  findPublicAgencyIdBySlug,
  listPublicAgencies,
  listPublicInventoryForAgency,
  listPublicInventoryLocationsForAgency,
  pagePublicInventoryForAgency,
} from './services/agencyPublicProfileService';
import { PLACE_ID_REGEX } from '../shared/placeAuthority';
import { PUBLIC_PROPERTY_TYPES } from '../shared/property-taxonomy';
import {
  AGENCY_PROPERTY_SPECIALISATION_KEYS,
  AGENCY_SERVICE_KEYS,
} from '../shared/agencyDiscoveryCatalogues';
import {
  getAgencyDiscoverySettings,
  saveAgencyDiscoverySettings,
} from './services/agencyDiscoveryManagementService';

async function withDeadlockRetry(operation: () => Promise<any>): Promise<any> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const code =
        (error as { cause?: { code?: string }; code?: string })?.cause?.code ??
        (error as { code?: string })?.code;
      if (
        attempt >= 1 ||
        !['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT', '40001'].includes(code ?? '')
      ) {
        throw error;
      }
    }
  }
}
import {
  eq,
  like,
  or,
  desc,
  asc,
  and,
  inArray,
  notInArray,
  sql,
  isNull,
  isNotNull,
  lt,
  ne,
  aliasedTable,
} from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import {
  getDb,
  getAgencyDashboardStats,
  getAgencyPerformanceData,
  getAgencyRecentLeads,
  getAgencyRecentListings,
  getLeadConversionStats,
  getAgencyCommissionStats,
  getAgentPerformanceLeaderboard,
  submitListingForReview as submitListingForReviewById,
  archiveListing as archiveListingById,
  updateListingAgentAssignment,
  updateListingAgentAssignments,
} from './db';
import { logAudit } from './_core/auditLog';
import { requireUser } from './_core/requireUser';
import {
  getEntitlementNumber,
  isPaidSubscriptionEntitled,
  isPaidSubscriptionRowEntitled,
  setSubscriptionPlanForOwner,
} from './services/planAccessService';
import { getManualEftBillingAmount } from './services/billingFoundationService';
import { requireAgentCanReceiveAssignedLeads } from './services/agentLeadAccessGate';
import { evaluateAgencyPublicationReadiness } from './services/listingPublicationEntitlementService';
import { getAgencyOperatingHome } from './services/agencyOperatingHome';
import {
  isCurrentActiveAgencyMembership,
  listCurrentActiveMembershipAgentIds,
  listCurrentAgencyMembershipsForAgent,
  maintainAgencyAgentMembership,
  resolveCurrentAgencyMembershipForAgent,
} from './services/agencyMembershipService';
import {
  deriveLeadReadiness,
  firstOutreachOverdueSql,
  firstResponseOverdueSql,
  FIRST_RESPONSE_SLA_MINUTES,
  isTwoWayContactOutcome,
  leadStatusTimestamps,
  validateLeadTransition,
} from './services/leadTransitionService';
import { requireAgentLeadOfferReadiness } from './services/agentLeadOfferReadinessService';
import {
  getCommercialProductKey,
  getConfiguredLaunchFeeMinor,
  isPaidCommercialTermExpired,
  resolveCommercialTerm,
} from './services/commercialTerm';
import {
  endCanonicalAgencyMembership,
  establishCanonicalAgencyMembership,
} from './services/agencyMembershipService';
import {
  assertListingPublicationEntitled,
  ListingPublicationEntitlementError,
} from './services/listingPublicationEntitlementService';
import { nowAsDbTimestamp, toDbTimestampRequired } from './utils/dbTypeUtils';
import {
  COMMERCIAL_INVENTORY_MANAGEMENT_MESSAGE,
  isCommercialMarketingPropertyType,
} from '../shared/commercial-domain';
import {
  COMMERCIAL_LEAD_DEDICATED_WORKFLOW_MESSAGE,
  commercialLeadContextCandidateIds,
  loadCommercialLeadContext,
  loadCommercialLeadContexts,
} from './services/commercialLeadContextService';
import { LISTING_SUBMISSION_READINESS_THRESHOLD } from '../shared/listing-workflow-types';
import {
  deriveAgencyJourneyAccessState,
  type AgencySubscriptionDisplayStatus,
} from '../shared/agencyJourney';

/**
 * Agency Router - Manages real estate agencies
 * Super admins can create and manage all agencies
 * Agency admins can only view/update their own agency
 */

// Validation schemas
const createAgencySchema = z.object({
  name: z.string().min(2, 'Agency name must be at least 2 characters'),
  slug: z
    .string()
    .min(2)
    .regex(/^[a-z0-9-]+$/, 'Slug must contain only lowercase letters, numbers, and hyphens'),
  description: z.string().optional(),
  logo: z.string().url().optional(),
  website: z.string().url().optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  province: z.string().optional(),
});

const updateAgencySchema = createAgencySchema.partial().extend({
  id: z.number(),
});

const agencyDiscoveryNullableText = (maxLength: number) =>
  z.string().trim().max(maxLength).nullable();

const agencyDiscoverySettingsInputSchema = z
  .object({
    agencyId: z.number().int().positive().optional(),
    profile: z
      .object({
        name: z.string().trim().min(2).max(255),
        description: agencyDiscoveryNullableText(5000),
        logoUrl: agencyDiscoveryNullableText(2048),
        website: agencyDiscoveryNullableText(2048),
        email: agencyDiscoveryNullableText(320),
        phone: agencyDiscoveryNullableText(50),
        city: agencyDiscoveryNullableText(100),
        province: agencyDiscoveryNullableText(100),
      })
      .strict(),
    coverage: z
      .object({
        mode: z.enum(['team_derived', 'declared']),
        canonicalPlaceIds: z.array(z.string().trim().min(1).max(40)).max(50),
      })
      .strict(),
    services: z
      .array(z.enum(AGENCY_SERVICE_KEYS))
      .max(AGENCY_SERVICE_KEYS.length)
      .refine(values => new Set(values).size === values.length, 'Duplicate services are not allowed.'),
    propertySpecialisations: z
      .array(z.enum(AGENCY_PROPERTY_SPECIALISATION_KEYS))
      .max(AGENCY_PROPERTY_SPECIALISATION_KEYS.length)
      .refine(
        values => new Set(values).size === values.length,
        'Duplicate property specialisations are not allowed.',
      ),
  })
  .strict();

function resolveManagedDiscoveryAgencyId(
  ctx: { user: any },
  requestedAgencyId?: number,
): number {
  const user = requireUser(ctx as any);
  if (user.role === 'super_admin') {
    if (!Number.isSafeInteger(Number(requestedAgencyId)) || Number(requestedAgencyId) <= 0) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Select an agency before managing its discovery settings.',
      });
    }
    return Number(requestedAgencyId);
  }
  const ownAgencyId = Number(user.agencyId || 0);
  if (!Number.isSafeInteger(ownAgencyId) || ownAgencyId <= 0) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Agency membership is required.' });
  }
  if (requestedAgencyId !== undefined && Number(requestedAgencyId) !== ownAgencyId) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'You can only manage your own agency discovery settings.',
    });
  }
  return ownAgencyId;
}

const agencyFiltersSchema = z.object({
  search: z.string().optional(),
  subscriptionPlan: z.enum(['free', 'basic', 'premium', 'enterprise']).optional(),
  isVerified: z.boolean().optional(),
  limit: z.number().min(1).max(100).default(20),
  offset: z.number().min(0).default(0),
}).strict();

const leadStatusSchema = z.enum([
  'new',
  'contacted',
  'qualified',
  'converted',
  'closed',
  'viewing_scheduled',
  'offer_sent',
  'lost',
]);
const leadContactChannelSchema = z.enum(['call', 'whatsapp', 'email', 'sms', 'other']);
const leadContactOutcomeSchema = z.enum([
  'reached',
  'replied',
  'no_answer',
  'voicemail',
  'viewing_booked',
  'follow_up_required',
  'not_interested',
  'invalid_contact',
  'other',
]);

const viewingStatusSchema = z.enum([
  'requested',
  'awaiting_confirmation',
  'confirmed',
  'completed',
  'cancelled',
  'no_show',
  'rescheduled',
]);

const viewingFilterStatusSchema = z.enum([
  'all',
  'upcoming',
  'awaiting_confirmation',
  'unconfirmed',
  'confirmed',
  'completed',
  'cancelled',
  'no_show',
  'feedback_required',
  'rescheduled',
]);

const viewingFeedbackInputSchema = z.object({
  attended: z.boolean().optional(),
  interestLevel: z.enum(['high', 'medium', 'low', 'none']).optional(),
  priceReaction: z.string().trim().max(1000).optional(),
  propertyFit: z.string().trim().max(1000).optional(),
  objections: z.string().trim().max(2000).optional(),
  financingNotes: z.string().trim().max(2000).optional(),
  sellerFeedback: z.string().trim().max(2000).optional(),
  recommendedNextAction: z
    .enum(['offer', 'nurture', 'follow_up', 'reschedule', 'close_lost', 'none'])
    .optional(),
  followUpDate: z.string().trim().optional(),
  notes: z.string().trim().max(3000).optional(),
});

const dealTransactionTypeSchema = z.enum(['sale', 'rental']);
const dealInterestStatusSchema = z.enum([
  'interested',
  'maybe_nurture',
  'not_interested',
  'wants_offer',
  'wants_another_viewing',
  'needs_finance',
  'needs_to_sell',
]);
const offerActorSchema = z.enum(['buyer', 'seller', 'landlord', 'tenant', 'agency']);
const offerEventTypeSchema = z.enum([
  'initial_offer',
  'seller_counter',
  'buyer_counter',
  'landlord_counter',
  'tenant_counter',
  'acceptance_note',
]);
const offerStatusSchema = z.enum([
  'draft',
  'submitted',
  'under_review',
  'countered',
  'accepted',
  'rejected',
  'withdrawn',
  'expired',
  'superseded',
]);
const transactionWorkItemStatusSchema = z.enum([
  'pending',
  'in_progress',
  'completed',
  'waived',
  'cancelled',
  'blocked',
]);
const transactionResponsiblePartySchema = z.enum([
  'agency',
  'buyer',
  'seller',
  'tenant',
  'landlord',
  'conveyancer',
  'bond_originator',
  'attorney',
  'service_provider',
  'other',
]);
const transactionPartyRoleSchema = z.enum([
  'buyer',
  'tenant',
  'seller',
  'landlord',
  'listing_agent',
  'buyer_agent',
  'agency_manager',
  'bond_originator',
  'conveyancer',
  'bond_attorney',
  'cancellation_attorney',
  'inspector',
  'managing_agent',
  'service_provider',
  'other',
]);
const transactionDocumentTypeSchema = z.enum([
  'signed_offer',
  'id_document',
  'proof_of_address',
  'proof_of_funds',
  'prequalification',
  'bond_approval',
  'fica',
  'mandate',
  'compliance_certificate',
  'lease',
  'inspection',
  'other',
]);
const transferDutyVatTreatmentSchema = z.enum([
  'unknown',
  'transfer_duty',
  'vat',
  'exempt',
  'not_applicable',
]);
const commissionBasisSchema = z.enum(['percentage', 'fixed']);
const commissionVatTreatmentSchema = z.enum(['inclusive', 'exclusive', 'not_applicable']);
const commissionStatusSchema = z.enum(['estimated', 'payable', 'paid', 'cancelled']);

const moneyInputSchema = z.coerce.number().nonnegative().max(999_999_999_999);
const nullableMoneyInputSchema = moneyInputSchema.optional().nullable();
const dateInputSchema = z.string().trim().max(80).optional().nullable();

const offerTermsInputSchema = z.object({
  amount: moneyInputSchema,
  depositAmount: nullableMoneyInputSchema,
  financeRequired: z.boolean().optional(),
  bondAmount: nullableMoneyInputSchema,
  cashPortion: nullableMoneyInputSchema,
  occupationDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
  occupationalRent: nullableMoneyInputSchema,
  monthlyRental: nullableMoneyInputSchema,
  leaseDurationMonths: z.number().int().min(1).max(120).optional().nullable(),
  rentalDeposit: nullableMoneyInputSchema,
  offerExpiry: dateInputSchema,
  conditionsSummary: z.string().trim().max(4000).optional().nullable(),
  fixturesSummary: z.string().trim().max(4000).optional().nullable(),
  specialConditions: z.string().trim().max(4000).optional().nullable(),
});

const createDealInputSchema = z.object({
  leadId: z.number().int().positive(),
  sourceViewingId: z.number().int().positive().optional().nullable(),
  listingId: z.number().int().positive().optional().nullable(),
  propertyId: z.number().int().positive().optional().nullable(),
  responsibleAgentId: z.number().int().positive().optional().nullable(),
  transactionType: dealTransactionTypeSchema.default('sale'),
  interestStatus: dealInterestStatusSchema.default('wants_offer'),
  notes: z.string().trim().max(2000).optional(),
  terms: offerTermsInputSchema.optional(),
});

const createOfferVersionInputSchema = z.object({
  dealId: z.number().int().positive(),
  actor: offerActorSchema.default('buyer'),
  eventType: offerEventTypeSchema.default('buyer_counter'),
  status: z.enum(['draft', 'submitted']).default('draft'),
  parentOfferVersionId: z.number().int().positive().optional().nullable(),
  terms: offerTermsInputSchema,
  note: z.string().trim().max(2000).optional(),
});

const submitOfferInputSchema = z.object({
  offerVersionId: z.number().int().positive(),
  note: z.string().trim().max(2000).optional(),
});

const acceptOfferInputSchema = z.object({
  offerVersionId: z.number().int().positive(),
  commissionBasis: commissionBasisSchema.default('percentage'),
  commissionPercentage: z.coerce.number().min(0).max(100).default(5),
  commissionFixedAmount: nullableMoneyInputSchema,
  commissionVatTreatment: commissionVatTreatmentSchema.default('exclusive'),
  agencySharePercentage: z.coerce.number().min(0).max(100).default(50),
  referralSplit: moneyInputSchema.default(0),
  otherDeductions: moneyInputSchema.default(0),
  expectedPaymentDate: dateInputSchema,
  targetCompletionDate: dateInputSchema,
  transferDutyVatTreatment: transferDutyVatTreatmentSchema.default('unknown'),
  note: z.string().trim().max(2000).optional(),
});

const addTransactionConditionInputSchema = z.object({
  transactionId: z.number().int().positive(),
  title: z.string().trim().min(2).max(180),
  description: z.string().trim().max(2000).optional(),
  responsibleParty: transactionResponsiblePartySchema.default('agency'),
  dueAt: dateInputSchema,
  notes: z.string().trim().max(2000).optional(),
});

const updateTransactionWorkItemInputSchema = z.object({
  transactionId: z.number().int().positive(),
  itemType: z.enum(['milestone', 'condition']),
  itemId: z.number().int().positive(),
  status: transactionWorkItemStatusSchema,
  notes: z.string().trim().max(2000).optional(),
  waivedOrCancelledReason: z.string().trim().max(2000).optional(),
});

const addTransactionPartyInputSchema = z.object({
  transactionId: z.number().int().positive(),
  role: transactionPartyRoleSchema,
  name: z.string().trim().min(2).max(200),
  email: z.string().trim().email().optional().nullable(),
  phone: z.string().trim().max(50).optional().nullable(),
  organization: z.string().trim().max(200).optional().nullable(),
  notes: z.string().trim().max(2000).optional(),
});

const addTransactionDocumentInputSchema = z.object({
  transactionId: z.number().int().positive(),
  conditionId: z.number().int().positive().optional().nullable(),
  documentType: transactionDocumentTypeSchema,
  fileName: z.string().trim().min(2).max(255),
  storageKey: z.string().trim().min(6).max(500),
  contentType: z.string().trim().max(120).optional().nullable(),
  fileSize: z.number().int().positive().max(200_000_000).optional().nullable(),
  notes: z.string().trim().max(2000).optional(),
});

const updateTransactionInputSchema = z.object({
  transactionId: z.number().int().positive(),
  stage: z.string().trim().min(2).max(80).optional(),
  status: z.enum(['open', 'in_progress', 'completed', 'cancelled']).optional(),
  riskStatus: z
    .enum(['on_track', 'watch', 'at_risk', 'blocked', 'complete', 'cancelled'])
    .optional(),
  nextAction: z.string().trim().max(255).optional().nullable(),
  nextDeadline: dateInputSchema,
  expectedPaymentDate: dateInputSchema,
  commissionStatus: commissionStatusSchema.optional(),
  note: z.string().trim().max(2000).optional(),
});

const recordCommissionPaymentInputSchema = z.object({
  settlementId: z.number().int().positive(),
  amountReceived: moneyInputSchema.refine(
    value => value > 0,
    'Payment amount must be greater than zero',
  ),
  receivedAt: z.string().trim().min(10).max(80),
  reference: z.string().trim().max(160).optional().nullable(),
  note: z.string().trim().max(2000).optional().nullable(),
  varianceReason: z.string().trim().max(2000).optional().nullable(),
});

const updateCommissionSettlementStatusInputSchema = z.object({
  settlementId: z.number().int().positive(),
  // Receipt-derived statuses are deliberately not writable: they are computed from the
  // append-only receipt history. Finance can only raise or cancel an exception.
  status: z.enum(['disputed', 'cancelled']),
  varianceReason: z.string().trim().min(2).max(2000).optional(),
});

const resolveCommissionDisputeInputSchema = z.object({
  settlementId: z.number().int().positive(),
  resolutionNote: z.string().trim().min(2).max(2000),
});

const performanceRecommendationSchema = z.enum([
  'keep_unchanged',
  'improve_media',
  'improve_description',
  'correct_information',
  'change_price',
  'adjust_viewing_availability',
  'increase_marketing',
  'pause_listing',
  'withdraw_listing',
  'review_later',
]);
const sellerDecisionSchema = z.enum([
  'pending',
  'accepted',
  'partially_accepted',
  'rejected',
  'deferred',
  'unable_to_contact',
  'unavailable',
]);
const performanceReviewInputSchema = z.object({
  listingId: z.number().int().positive(),
  contactChannel: z.enum(['call', 'whatsapp', 'email', 'meeting', 'other']).optional(),
  agentAssessment: z.string().trim().max(4000).optional().nullable(),
  buyerFeedbackThemes: z.string().trim().max(4000).optional().nullable(),
  recommendation: performanceRecommendationSchema.default('review_later'),
  recommendationReason: z.string().trim().max(4000).optional().nullable(),
  sellerFeedback: z.string().trim().max(4000).optional().nullable(),
  sellerDecision: sellerDecisionSchema.default('pending'),
  contactDate: z.string().trim().max(80).optional().nullable(),
  followUpNote: z.string().trim().max(2000).optional().nullable(),
  proposedPrice: nullableMoneyInputSchema,
  effectiveDate: dateInputSchema,
  nextReviewAt: dateInputSchema,
});

type ViewingStatus = z.infer<typeof viewingStatusSchema>;
type DealTransactionType = z.infer<typeof dealTransactionTypeSchema>;
type OfferStatus = z.infer<typeof offerStatusSchema>;
type TransactionWorkItemStatus = z.infer<typeof transactionWorkItemStatusSchema>;
type AgencyDb = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type ViewingRescheduleEntry = {
  previousScheduledAt: string | null;
  nextScheduledAt: string;
  previousStatus: ViewingStatus;
  nextStatus: ViewingStatus;
  rescheduledAt: string;
  rescheduledByUserId: number;
  note: string | null;
};
type AgencyBillingStatus = AgencySubscriptionDisplayStatus;

const VIEWING_TRANSITIONS: Record<ViewingStatus, ViewingStatus[]> = {
  requested: ['awaiting_confirmation', 'confirmed', 'cancelled', 'rescheduled'],
  awaiting_confirmation: ['confirmed', 'cancelled', 'rescheduled'],
  confirmed: ['completed', 'cancelled', 'no_show', 'rescheduled'],
  completed: [],
  cancelled: [],
  no_show: ['rescheduled'],
  rescheduled: ['awaiting_confirmation', 'confirmed', 'cancelled'],
};

const ACTIVE_VIEWING_STATUSES = [
  'requested',
  'awaiting_confirmation',
  'confirmed',
  'rescheduled',
] as const;

const AGENCY_WORKSPACE_TIME_ZONE = 'Africa/Johannesburg';
const AGENCY_WORKSPACE_UTC_OFFSET = '+02:00';
const AGENCY_DAY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: AGENCY_WORKSPACE_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const AGENCY_TIME_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: AGENCY_WORKSPACE_TIME_ZONE,
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
const AGENCY_LOCAL_VIEWING_DATE_TIME_PATTERN =
  /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?$/;

const ACTIVE_BILLING_STATUSES = new Set(['active']);
const PENDING_BILLING_STATUSES = new Set([
  'pending_payment',
  'payment_under_review',
  'incomplete',
  'incomplete_expired',
  'trial',
  'trialing',
]);
const PAST_DUE_BILLING_STATUSES = new Set(['past_due']);
const SUSPENDED_BILLING_STATUSES = new Set(['suspended', 'unpaid']);
const CANCELLED_BILLING_STATUSES = new Set(['cancelled', 'canceled']);
const ACTIVE_MEMBER_ROLES = new Set(['agent', 'agency_admin']);
const ACTIVE_WORK_LEAD_STATUSES = [
  'new',
  'contacted',
  'qualified',
  'viewing_scheduled',
  'offer_sent',
] as const;
const ACTIVE_WORK_LISTING_STATUSES = ['available', 'published'] as const;
const PENDING_WORK_LISTING_STATUSES = ['pending', 'draft'] as const;
const ACTIVE_CANONICAL_LISTING_STATUSES = ['approved', 'published'] as const;
const PENDING_CANONICAL_LISTING_STATUSES = ['draft', 'pending_review', 'rejected'] as const;

function normalizeBillingStatus(value: unknown): AgencyBillingStatus {
  const status = String(value || '')
    .toLowerCase()
    .trim();
  if (!status) return 'not_started';
  if (ACTIVE_BILLING_STATUSES.has(status)) return 'active';
  if (status === 'grace_period') return 'grace_period';
  if (status === 'payment_under_review') return 'payment_under_review';
  if (status === 'pending_payment') return 'pending_payment';
  if (PAST_DUE_BILLING_STATUSES.has(status)) return 'past_due';
  if (SUSPENDED_BILLING_STATUSES.has(status)) return 'suspended';
  if (CANCELLED_BILLING_STATUSES.has(status)) return 'cancelled';
  if (status === 'expired') return 'expired';
  if (PENDING_BILLING_STATUSES.has(status)) return 'pending_payment';
  return 'unavailable';
}

/**
 * Resolve the agency-facing commercial state from one canonical subscription
 * and its plan. A raw `active` value is insufficient: a fixed term may have
 * elapsed, and a subscription without an eligible agency plan must not unlock
 * the workspace merely because its historical status still says active.
 */
function resolveAgencyCommercialAccess(
  subscription: typeof subscriptions.$inferSelect | null,
  plan: typeof plans.$inferSelect | null,
  now = new Date(),
): { billingStatus: AgencyBillingStatus; billingActive: boolean } {
  if (!subscription) return { billingStatus: 'not_started', billingActive: false };

  if (!plan || plan.segment !== 'agency' || Number(plan.isActive) !== 1) {
    return { billingStatus: 'unavailable', billingActive: false };
  }

  const normalizedStatus = normalizeBillingStatus(subscription.status);
  const term = resolveCommercialTerm(plan);
  const billingActive =
    term.kind !== 'free_trial' &&
    isPaidSubscriptionRowEntitled(
      {
        status: subscription.status,
        currentPeriodEnd: subscription.currentPeriodEnd,
        graceEndsAt: subscription.graceEndsAt,
      },
      now,
    ) &&
    !isPaidCommercialTermExpired(term, subscription.status, subscription.currentPeriodEnd, now);

  if ((normalizedStatus === 'active' || normalizedStatus === 'grace_period') && !billingActive) {
    return { billingStatus: 'expired', billingActive: false };
  }

  return { billingStatus: normalizedStatus, billingActive };
}

function toLeadTemperature(score: unknown): {
  label: 'hot' | 'warm' | 'cool';
  score: number;
  source: 'server-derived';
  thresholds: { hot: number; warm: number };
} {
  const numeric = Number(score || 0);
  const safeScore = Number.isFinite(numeric) ? Math.max(0, Math.min(100, numeric)) : 0;
  return {
    label: safeScore >= 80 ? 'hot' : safeScore >= 55 ? 'warm' : 'cool',
    score: safeScore,
    source: 'server-derived',
    thresholds: { hot: 80, warm: 55 },
  };
}

function getNextLeadAction(lead: typeof leads.$inferSelect) {
  if (String(lead.nextAction || '').trim()) return String(lead.nextAction).trim();
  if (!lead.agentId && !lead.assignedTo) return 'Assign owner';
  if (lead.nextFollowUp) {
    const followUpTime = new Date(lead.nextFollowUp).getTime();
    if (Number.isFinite(followUpTime) && followUpTime < Date.now()) return 'Follow-up overdue';
    return 'Follow-up scheduled';
  }
  if (lead.status === 'new') return 'Make first buyer contact';
  if (lead.status === 'contacted') return 'Qualify buyer';
  if (lead.status === 'qualified') return 'Schedule viewing';
  if (lead.status === 'viewing_scheduled') return 'Capture viewing outcome';
  if (lead.status === 'offer_sent') return 'Track offer';
  return 'Review activity';
}

function getLeadFirstResponseState(lead: typeof leads.$inferSelect) {
  const createdAt = lead.createdAt ? new Date(lead.createdAt) : null;
  const firstRespondedAt = lead.firstRespondedAt || lead.lastContactedAt;
  const respondedAt = firstRespondedAt ? new Date(firstRespondedAt) : null;
  const createdTime = createdAt && !Number.isNaN(createdAt.getTime()) ? createdAt.getTime() : null;
  const respondedTime =
    respondedAt && !Number.isNaN(respondedAt.getTime()) ? respondedAt.getTime() : null;
  const active = ACTIVE_WORK_LEAD_STATUSES.includes(lead.status as any);
  const ageMinutes =
    createdTime == null ? null : Math.max(0, Math.floor((Date.now() - createdTime) / 60_000));

  return {
    slaMinutes: FIRST_RESPONSE_SLA_MINUTES,
    firstRespondedAt: respondedTime == null ? null : respondedAt!.toISOString(),
    firstResponseMinutes:
      createdTime == null || respondedTime == null
        ? null
        : Math.max(0, Math.round((respondedTime - createdTime) / 60_000)),
    firstResponseOverdue: Boolean(
      active &&
      respondedTime == null &&
      ageMinutes != null &&
      ageMinutes >= FIRST_RESPONSE_SLA_MINUTES,
    ),
    firstOutreachOverdue: false,
    firstResponseDueAt:
      createdTime == null
        ? null
        : new Date(createdTime + FIRST_RESPONSE_SLA_MINUTES * 60_000).toISOString(),
    firstOutreachDueAt:
      createdTime == null
        ? null
        : new Date(createdTime + FIRST_RESPONSE_SLA_MINUTES * 60_000).toISOString(),
  };
}

function parseLeadActivityMetadata(value: unknown): Record<string, unknown> | null {
  if (value == null || value === '') return null;
  if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;

  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function decorateLeadActivity(activity: typeof leadActivities.$inferSelect) {
  return {
    ...activity,
    metadata: parseLeadActivityMetadata(activity.metadata),
  };
}

function isLeadOverdue(lead: typeof leads.$inferSelect) {
  if (!lead.nextFollowUp) return false;
  const followUpTime = new Date(lead.nextFollowUp).getTime();
  return Number.isFinite(followUpTime) && followUpTime < Date.now();
}

function decorateLeadForWorkspace(
  lead: typeof leads.$inferSelect,
  firstResponseState?: Partial<ReturnType<typeof getLeadFirstResponseState>>,
) {
  return {
    ...lead,
    temperature: toLeadTemperature(lead.qualificationScore),
    readiness: deriveLeadReadiness(lead),
    nextAction: getNextLeadAction(lead),
    overdueFollowUp: isLeadOverdue(lead),
    ...getLeadFirstResponseState(lead),
    ...firstResponseState,
  };
}

function requireAgencyId(user: ReturnType<typeof requireUser>) {
  if (!user.agencyId) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'You must be part of an agency',
    });
  }

  return user.agencyId;
}

type AgencyWorkspaceActor = {
  agencyId: number;
  userId: number;
  agentId: number | null;
};

/**
 * Retained user/agent agency IDs are projections for history and session
 * routing. They cannot authorize a suspended or departed agent to keep
 * working an agency's private operational data. Agency managers retain their
 * organisation authority; agents must additionally hold the one current
 * canonical membership for this exact agency.
 */
async function requireCurrentAgencyWorkspaceActor(
  db: AgencyDb,
  user: ReturnType<typeof requireUser>,
): Promise<AgencyWorkspaceActor> {
  const agencyId = requireAgencyId(user);
  if (user.role !== 'agent') {
    return { agencyId, userId: user.id, agentId: null };
  }

  const [agent] = await db
    .select({ id: agents.id })
    .from(agents)
    .where(and(eq(agents.userId, user.id), eq(agents.status, 'approved')))
    .limit(1);
  if (!agent) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'An approved agent profile is required to access agency work.',
    });
  }

  const currentMembership = await resolveCurrentAgencyMembershipForAgent(db, Number(agent.id));
  if (!currentMembership || Number(currentMembership.agencyId) !== Number(agencyId)) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'A current agency membership is required to access agency work.',
    });
  }

  return { agencyId, userId: user.id, agentId: Number(agent.id) };
}

async function requireAgencyLead(
  db: AgencyDb,
  user: ReturnType<typeof requireUser>,
  leadId: number,
) {
  const agencyId = requireAgencyId(user);

  const [lead] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, leadId), eq(leads.agencyId, agencyId)))
    .limit(1);

  if (!lead) {
    throw new TRPCError({
      code: 'NOT_FOUND',
      message: 'Lead not found',
    });
  }

  if (user.role === 'agent') {
    const [assignedAgent] = lead.agentId
      ? await db
          .select({ id: agents.id })
          .from(agents)
          .where(
            and(
              eq(agents.id, lead.agentId),
              eq(agents.agencyId, agencyId),
              eq(agents.userId, user.id),
              eq(agents.status, 'approved'),
            ),
          )
          .limit(1)
      : [];
    if (!assignedAgent) {
      throw new TRPCError({
        code: 'FORBIDDEN',
        message: 'You can only work leads assigned to you.',
      });
    }

    // The profile's agency projection is not a custody authority. An agent
    // may work an agency lead only while their canonical membership remains
    // current for this exact tenant. This preserves agency administration
    // while preventing stale affiliation from retaining CRM access.
    const currentMembership = await resolveCurrentAgencyMembershipForAgent(db, assignedAgent.id);
    if (!currentMembership || Number(currentMembership.agencyId) !== Number(agencyId)) {
      throw new TRPCError({
        code: 'FORBIDDEN',
        message: 'A current agency membership is required to work this lead.',
      });
    }
  }

  return lead;
}

async function requireAgencyAgent(db: AgencyDb, agencyId: number, agentId: number) {
  const [agent] = await db
    .select()
    .from(agents)
    .where(and(eq(agents.id, agentId), eq(agents.status, 'approved')))
    .limit(1);

  if (!agent) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'Agent is not an approved member of your agency',
    });
  }

  // Canonical currency: an approved profile alone is not enough — the agent
  // must hold a current active membership so suspended/left affiliations can
  // never receive assignments through stale profile state.
  const currentMembership = await resolveCurrentAgencyMembershipForAgent(db, agentId);
  if (!currentMembership || Number(currentMembership.agencyId) !== agencyId) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'This agent does not have a current agency membership and cannot be assigned work',
    });
  }

  return agent;
}

function requireAgencyManager(user: ReturnType<typeof requireUser>) {
  if (user.role !== 'agency_admin' && user.role !== 'super_admin') {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'Agency manager privileges required',
    });
  }
}

function safeParseJsonObject(value?: string | null): Record<string, any> | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function normalizeViewingRescheduleHistory(value: unknown): ViewingRescheduleEntry[] {
  if (!Array.isArray(value)) return [];

  return value
    .map(entry => {
      if (!entry || typeof entry !== 'object') return null;
      const candidate = entry as Partial<ViewingRescheduleEntry>;
      const previousStatus = normalizeViewingStatus(candidate.previousStatus);
      const nextStatus = normalizeViewingStatus(candidate.nextStatus);
      const nextScheduledAt = String(candidate.nextScheduledAt || '').trim();
      const rescheduledAt = String(candidate.rescheduledAt || '').trim();
      const rescheduledByUserId = Number(candidate.rescheduledByUserId || 0);
      if (!nextScheduledAt || !rescheduledAt || !rescheduledByUserId) return null;

      return {
        previousScheduledAt: candidate.previousScheduledAt
          ? String(candidate.previousScheduledAt)
          : null,
        nextScheduledAt,
        previousStatus,
        nextStatus,
        rescheduledAt,
        rescheduledByUserId,
        note: candidate.note ? String(candidate.note) : null,
      };
    })
    .filter((entry): entry is ViewingRescheduleEntry => Boolean(entry));
}

function parseViewingNotes(value?: string | null) {
  const parsed = safeParseJsonObject(value);
  if (parsed) {
    return {
      summary: String(parsed.summary || parsed.notes || '').trim() || null,
      location: String(parsed.location || '').trim() || null,
      instructions: String(parsed.instructions || '').trim() || null,
      nextAction: String(parsed.nextAction || '').trim() || null,
      rescheduleHistory: normalizeViewingRescheduleHistory(parsed.rescheduleHistory),
      legacy: false,
    };
  }

  const summary = String(value || '').trim();
  return {
    summary: summary || null,
    location: null,
    instructions: null,
    nextAction: null,
    rescheduleHistory: [],
    legacy: Boolean(summary),
  };
}

function serializeViewingNotes(input: {
  notes?: string | null;
  location?: string | null;
  instructions?: string | null;
  nextAction?: string | null;
  rescheduleHistory?: ViewingRescheduleEntry[];
}) {
  const payload = {
    summary: String(input.notes || '').trim() || null,
    location: String(input.location || '').trim() || null,
    instructions: String(input.instructions || '').trim() || null,
    nextAction: String(input.nextAction || '').trim() || null,
    rescheduleHistory: input.rescheduleHistory?.length ? input.rescheduleHistory : undefined,
  };

  if (
    !payload.summary &&
    !payload.location &&
    !payload.instructions &&
    !payload.nextAction &&
    !payload.rescheduleHistory
  ) {
    return null;
  }

  return JSON.stringify(payload);
}

function appendViewingRescheduleHistory(
  currentNotes: string | null | undefined,
  entry: ViewingRescheduleEntry,
) {
  const notes = parseViewingNotes(currentNotes);
  return serializeViewingNotes({
    notes: notes.summary,
    location: notes.location,
    instructions: notes.instructions,
    nextAction: notes.nextAction,
    rescheduleHistory: [...notes.rescheduleHistory, entry],
  });
}

function parseViewingFeedback(value?: string | null) {
  const parsed = safeParseJsonObject(value);
  if (parsed) return parsed;

  const summary = String(value || '').trim();
  return summary ? { notes: summary, legacy: true } : null;
}

function hasViewingFeedback(value?: string | null) {
  return Boolean(String(value || '').trim());
}

function serializeViewingFeedback(
  input: z.infer<typeof viewingFeedbackInputSchema>,
  actorUserId: number,
) {
  return JSON.stringify({
    attended: input.attended,
    interestLevel: input.interestLevel || null,
    priceReaction: input.priceReaction || null,
    propertyFit: input.propertyFit || null,
    objections: input.objections || null,
    financingNotes: input.financingNotes || null,
    sellerFeedback: input.sellerFeedback || null,
    recommendedNextAction: input.recommendedNextAction || null,
    followUpDate: input.followUpDate || null,
    notes: input.notes || null,
    capturedByUserId: actorUserId,
    capturedAt: nowAsDbTimestamp(),
  });
}

function normalizeViewingStatus(status: unknown): ViewingStatus {
  if (status === 'scheduled') return 'confirmed';
  if (viewingStatusSchema.safeParse(status).success) return status as ViewingStatus;
  return 'requested';
}

function assertViewingTransitionAllowed(currentStatus: unknown, targetStatus: ViewingStatus) {
  const current = normalizeViewingStatus(currentStatus);
  if (current === targetStatus) return;

  const allowed = VIEWING_TRANSITIONS[current] || [];
  if (!allowed.includes(targetStatus)) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `Cannot move viewing from ${current} to ${targetStatus}.`,
    });
  }
}

function formatAgencyTimeKey(date: Date) {
  const parts = AGENCY_TIME_FORMATTER.formatToParts(date);
  const hour = parts.find(part => part.type === 'hour')?.value;
  const minute = parts.find(part => part.type === 'minute')?.value;
  const second = parts.find(part => part.type === 'second')?.value;
  return hour && minute && second ? `${hour}:${minute}:${second}` : null;
}

function parseAgencyViewingDate(value: string) {
  const raw = String(value || '').trim();
  const localMatch = raw.match(AGENCY_LOCAL_VIEWING_DATE_TIME_PATTERN);
  if (!localMatch) return new Date(raw);

  const [, dateKey, hour, minute, suppliedSecond] = localMatch;
  const second = suppliedSecond || '00';
  const parsedDate = new Date(
    `${dateKey}T${hour}:${minute}:${second}${AGENCY_WORKSPACE_UTC_OFFSET}`,
  );
  if (
    Number.isNaN(parsedDate.getTime()) ||
    formatAgencyDateKey(parsedDate) !== dateKey ||
    formatAgencyTimeKey(parsedDate) !== `${hour}:${minute}:${second}`
  ) {
    return null;
  }
  return parsedDate;
}

function assertViewingDateAllowed(value: string) {
  const parsedDate = parseAgencyViewingDate(value);
  if (!parsedDate || Number.isNaN(parsedDate.getTime())) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Viewing date is invalid.',
    });
  }

  if (parsedDate.getTime() < Date.now() - 5 * 60_000) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Viewing date must be in the future.',
    });
  }

  return parsedDate;
}

function formatAgencyDateKey(date: Date) {
  const parts = AGENCY_DAY_FORMATTER.formatToParts(date);
  const year = parts.find(part => part.type === 'year')?.value;
  const month = parts.find(part => part.type === 'month')?.value;
  const day = parts.find(part => part.type === 'day')?.value;
  if (!year || !month || !day) {
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Unable to format agency date.',
    });
  }
  return `${year}-${month}-${day}`;
}

function parseAgencyDateKey(dateInput?: string | null) {
  if (!dateInput) return formatAgencyDateKey(new Date());

  const dateKey = String(dateInput).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Date filter is invalid.' });
  }

  const localMidnight = new Date(`${dateKey}T00:00:00${AGENCY_WORKSPACE_UTC_OFFSET}`);
  if (Number.isNaN(localMidnight.getTime()) || formatAgencyDateKey(localMidnight) !== dateKey) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Date filter is invalid.' });
  }

  return dateKey;
}

function addAgencyDays(dateKey: string, days: number) {
  const localMidnight = new Date(`${dateKey}T00:00:00${AGENCY_WORKSPACE_UTC_OFFSET}`);
  localMidnight.setUTCDate(localMidnight.getUTCDate() + days);
  return formatAgencyDateKey(localMidnight);
}

function getDayBounds(dateInput?: string | null) {
  const dateKey = parseAgencyDateKey(dateInput);
  const nextDateKey = addAgencyDays(dateKey, 1);
  const start = new Date(`${dateKey}T00:00:00${AGENCY_WORKSPACE_UTC_OFFSET}`);
  const end = new Date(`${nextDateKey}T00:00:00${AGENCY_WORKSPACE_UTC_OFFSET}`);

  return {
    dateKey,
    timeZone: AGENCY_WORKSPACE_TIME_ZONE,
    start,
    end,
    startDb: toDbTimestampRequired(start),
    endDb: toDbTimestampRequired(end),
  };
}

async function requireAgencyProperty(db: AgencyDb, agencyId: number, propertyId: number) {
  const [property] = await db
    .select()
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);
  if (!property) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Property not found' });
  }

  if (property.sourceListingId) {
    try {
      await requireAgencyListing(db, agencyId, property.sourceListingId);
      return property;
    } catch (error) {
      if (!(error instanceof TRPCError) || error.code !== 'NOT_FOUND') throw error;
    }
  }

  if (property.agentId) {
    const [agent] = await db
      .select({ id: agents.id })
      .from(agents)
      .where(and(eq(agents.id, property.agentId), eq(agents.agencyId, agencyId)))
      .limit(1);
    if (agent) return property;
  }

  const [owner] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, property.ownerId), eq(users.agencyId, agencyId)))
    .limit(1);
  if (owner) return property;

  throw new TRPCError({ code: 'NOT_FOUND', message: 'Property not found' });
}

async function resolveViewingInventory(input: {
  db: AgencyDb;
  agencyId: number;
  lead: typeof leads.$inferSelect;
  listingId?: number | null;
  propertyId?: number | null;
}) {
  const { db, agencyId, lead } = input;
  let listingId = input.listingId || null;
  let propertyId = input.propertyId || lead.propertyId || null;

  if (
    commercialLeadContextCandidateIds([lead]).length > 0 &&
    (await loadCommercialLeadContext(db, lead.id))
  ) {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: COMMERCIAL_LEAD_DEDICATED_WORKFLOW_MESSAGE,
    });
  }

  if (listingId) {
    const listing = await requireAgencyListing(db, agencyId, listingId);
    if (isCommercialMarketingPropertyType(listing.propertyType)) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: COMMERCIAL_LEAD_DEDICATED_WORKFLOW_MESSAGE,
      });
    }
    const [publicProperty] = await db
      .select({
        id: properties.id,
        sourceListingId: properties.sourceListingId,
      })
      .from(properties)
      .where(eq(properties.sourceListingId, listingId))
      .orderBy(desc(properties.updatedAt))
      .limit(1);

    if (
      lead.propertyId &&
      publicProperty?.id &&
      Number(lead.propertyId) !== Number(publicProperty.id)
    ) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Selected listing does not match the lead property.',
      });
    }

    if (lead.propertyId && !publicProperty) {
      const leadProperty = await requireAgencyProperty(db, agencyId, lead.propertyId);
      if (
        leadProperty.sourceListingId &&
        Number(leadProperty.sourceListingId) !== Number(listingId)
      ) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Selected listing does not match the lead property.',
        });
      }
    }

    propertyId = publicProperty?.id || propertyId;
  }

  if (propertyId) {
    const property = await requireAgencyProperty(db, agencyId, propertyId);
    if (isCommercialMarketingPropertyType(property.propertyType)) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: COMMERCIAL_LEAD_DEDICATED_WORKFLOW_MESSAGE,
      });
    }
    if (!listingId && property.sourceListingId) {
      const sourceListingId = Number(property.sourceListingId);
      listingId = sourceListingId;
      await requireAgencyListing(db, agencyId, sourceListingId);
    }
  }

  return { listingId, propertyId };
}

async function requireAgencyViewing(db: AgencyDb, agencyId: number, viewingId: number) {
  const viewingCreator = aliasedTable(users, 'viewing_creator_guard');
  const [row] = await db
    .select({
      showing: showings,
      agent: agents,
      creatorAgencyId: viewingCreator.agencyId,
    })
    .from(showings)
    .leftJoin(agents, eq(showings.agentId, agents.id))
    .leftJoin(viewingCreator, eq(showings.createdByUserId, viewingCreator.id))
    .where(eq(showings.id, viewingId))
    .limit(1);

  if (!row?.showing || !row.agent || Number(row.agent.agencyId || 0) !== agencyId) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Viewing not found' });
  }

  if (row.showing.createdByUserId && Number(row.creatorAgencyId || 0) !== agencyId) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Viewing not found' });
  }

  if (row.showing.leadId) {
    const [lead] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.id, row.showing.leadId), eq(leads.agencyId, agencyId)))
      .limit(1);
    if (!lead) throw new TRPCError({ code: 'NOT_FOUND', message: 'Viewing not found' });
  }

  if (row.showing.listingId) {
    await requireAgencyListing(db, agencyId, row.showing.listingId);
  }

  if (row.showing.propertyId) {
    await requireAgencyProperty(db, agencyId, row.showing.propertyId);
  }

  return row.showing;
}

function getViewingQueueStatus(showing: typeof showings.$inferSelect) {
  const status = normalizeViewingStatus(showing.status);
  if (status === 'completed' && !hasViewingFeedback(showing.feedback)) return 'feedback_required';
  if (status === 'requested') return 'awaiting_confirmation';
  return status;
}

/**
 * `showings.scheduledAt` is stored as UTC MySQL timestamp text.  The driver
 * returns that text without an offset, so returning it directly makes every
 * browser (and a server-side `new Date`) interpret the instant in its host
 * timezone.  Keep the persisted value untouched and make the API boundary
 * explicit instead.
 */
function viewingApiTimestamp(value: string | Date | null | undefined) {
  if (value == null) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();

  const raw = String(value).trim();
  if (!raw) return null;

  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?$/.test(raw)) {
    const parsed = new Date(`${raw.replace(' ', 'T')}Z`);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }

  return raw;
}

function mapViewingRow(row: any) {
  const showing = row.showing;
  const notes = parseViewingNotes(showing.notes);
  const feedback = parseViewingFeedback(showing.feedback);
  const status = normalizeViewingStatus(showing.status);
  const scheduledAt = viewingApiTimestamp(showing.scheduledAt);
  const now = Date.now();
  const scheduledTime = scheduledAt ? new Date(scheduledAt).getTime() : NaN;
  const isUpcoming = Number.isFinite(scheduledTime) && scheduledTime >= now;

  return {
    id: Number(showing.id),
    listingId: showing.listingId == null ? null : Number(showing.listingId),
    propertyId: showing.propertyId == null ? null : Number(showing.propertyId),
    leadId: showing.leadId == null ? null : Number(showing.leadId),
    agentId: showing.agentId == null ? null : Number(showing.agentId),
    createdByUserId: showing.createdByUserId == null ? null : Number(showing.createdByUserId),
    scheduledAt,
    durationMinutes: Number(showing.durationMinutes || 30),
    status,
    queueStatus: getViewingQueueStatus(showing),
    isUpcoming,
    isFeedbackRequired: status === 'completed' && !hasViewingFeedback(showing.feedback),
    attendee: showing.visitorName || row.leadName || null,
    notes: notes.summary,
    location: notes.location,
    instructions: notes.instructions,
    nextAction: notes.nextAction,
    rescheduleHistory: notes.rescheduleHistory,
    feedback: showing.feedback,
    feedbackStructured: feedback,
    createdAt: showing.createdAt,
    updatedAt: showing.updatedAt,
    creator: row.creatorId
      ? {
          id: Number(row.creatorId),
          name:
            row.creatorName ||
            [row.creatorFirstName, row.creatorLastName].filter(Boolean).join(' ').trim() ||
            row.creatorEmail ||
            'Creator',
          email: row.creatorEmail,
        }
      : null,
    agent: row.agentId
      ? {
          id: Number(row.agentId),
          userId: row.agentUserId == null ? null : Number(row.agentUserId),
          name:
            row.agentDisplayName ||
            [row.agentFirstName, row.agentLastName].filter(Boolean).join(' ').trim() ||
            row.agentEmail ||
            'Assigned agent',
          email: row.agentEmail,
          phone: row.agentPhone,
        }
      : null,
    lead: row.leadId
      ? {
          id: Number(row.leadId),
          name: row.leadName,
          email: row.leadEmail,
          phone: row.leadPhone,
          status: row.leadStatus,
          nextFollowUp: row.leadNextFollowUp,
          qualificationScore:
            row.leadQualificationScore == null ? null : Number(row.leadQualificationScore),
        }
      : null,
    listing: row.listingId
      ? {
          id: Number(row.listingId),
          title: row.listingTitle,
          address: row.listingAddress,
          city: row.listingCity,
          province: row.listingProvince,
          status: row.listingStatus,
        }
      : null,
    property: row.propertyId
      ? {
          id: Number(row.propertyId),
          title: row.propertyTitle,
          address: row.propertyAddress,
          city: row.propertyCity,
          province: row.propertyProvince,
          price: row.propertyPrice == null ? null : Number(row.propertyPrice),
          status: row.propertyStatus,
        }
      : null,
  };
}

async function createViewingNotification(input: {
  db: AgencyDb;
  userId?: number | null;
  event: string;
  title: string;
  content: string;
  showingId: number;
  agencyId: number;
  dedupeKey?: string;
}) {
  if (!input.userId) return;
  try {
    if (input.dedupeKey) {
      const [existing] = await input.db
        .select({ id: notifications.id })
        .from(notifications)
        .where(
          and(
            eq(notifications.userId, input.userId),
            eq(notifications.type, 'showing_scheduled'),
            like(notifications.data, `%"dedupeKey":"${input.dedupeKey}"%`),
          ),
        )
        .limit(1);

      if (existing) return;
    }

    await input.db.insert(notifications).values({
      userId: input.userId,
      type: 'showing_scheduled',
      title: input.title,
      content: input.content,
      data: JSON.stringify({
        event: input.event,
        showingId: input.showingId,
        agencyId: input.agencyId,
        dedupeKey: input.dedupeKey || null,
      }),
      isRead: 0,
    });
  } catch (error) {
    console.warn('[agency.viewings] Notification insert skipped', safeErrorSummary(error));
  }
}

async function listAgencyViewings(input: {
  db: AgencyDb;
  agencyId: number;
  status?: z.infer<typeof viewingFilterStatusSchema>;
  agentId?: number | null;
  listingId?: number | null;
  propertyId?: number | null;
  search?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  viewingId?: number | null;
  limit?: number;
  offset?: number;
}) {
  const viewingAgent = aliasedTable(agents, 'viewing_agent');
  const listingAgent = aliasedTable(agents, 'viewing_listing_agent');
  const listingOwner = aliasedTable(users, 'viewing_listing_owner');
  const propertyAgent = aliasedTable(agents, 'viewing_property_agent');
  const propertyOwner = aliasedTable(users, 'viewing_property_owner');
  const sourceListing = aliasedTable(listings, 'viewing_source_listing');
  const sourceListingAgent = aliasedTable(agents, 'viewing_source_listing_agent');
  const sourceListingOwner = aliasedTable(users, 'viewing_source_listing_owner');
  const creatorUser = aliasedTable(users, 'viewing_creator');

  const conditions: SQL[] = [
    eq(viewingAgent.agencyId, input.agencyId),
    or(isNull(showings.createdByUserId), eq(creatorUser.agencyId, input.agencyId))!,
    or(isNull(showings.leadId), eq(leads.agencyId, input.agencyId))!,
    or(
      isNull(showings.listingId),
      eq(listings.agencyId, input.agencyId),
      eq(listingAgent.agencyId, input.agencyId),
      eq(listingOwner.agencyId, input.agencyId),
    )!,
    or(
      isNull(showings.propertyId),
      eq(sourceListing.agencyId, input.agencyId),
      eq(sourceListingAgent.agencyId, input.agencyId),
      eq(sourceListingOwner.agencyId, input.agencyId),
      eq(propertyAgent.agencyId, input.agencyId),
      eq(propertyOwner.agencyId, input.agencyId),
      eq(leads.agencyId, input.agencyId),
    )!,
  ];

  if (input.agentId) conditions.push(eq(showings.agentId, input.agentId));
  if (input.viewingId) conditions.push(eq(showings.id, input.viewingId));
  if (input.listingId) conditions.push(eq(showings.listingId, input.listingId));
  if (input.propertyId) conditions.push(eq(showings.propertyId, input.propertyId));

  if (input.dateFrom) {
    const from = getDayBounds(input.dateFrom).startDb;
    conditions.push(sql`${showings.scheduledAt} >= ${from}`);
  }

  if (input.dateTo) {
    const to = getDayBounds(input.dateTo).endDb;
    conditions.push(sql`${showings.scheduledAt} < ${to}`);
  }

  const status = input.status || 'all';
  switch (status) {
    case 'upcoming':
      conditions.push(inArray(showings.status, ACTIVE_VIEWING_STATUSES as any));
      conditions.push(sql`${showings.scheduledAt} >= ${nowAsDbTimestamp()}`);
      break;
    case 'awaiting_confirmation':
    case 'unconfirmed':
      conditions.push(inArray(showings.status, ['requested', 'awaiting_confirmation'] as any));
      break;
    case 'feedback_required':
      conditions.push(eq(showings.status, 'completed' as any));
      conditions.push(sql`(${showings.feedback} IS NULL OR ${showings.feedback} = '')`);
      break;
    case 'confirmed':
    case 'completed':
    case 'cancelled':
    case 'no_show':
    case 'rescheduled':
      conditions.push(eq(showings.status, status as any));
      break;
    case 'all':
    default:
      break;
  }

  const search = String(input.search || '').trim();
  if (search) {
    const pattern = `%${search}%`;
    conditions.push(
      or(
        like(showings.visitorName, pattern),
        like(leads.name, pattern),
        like(leads.email, pattern),
        like(leads.phone, pattern),
        like(listings.title, pattern),
        like(properties.title, pattern),
      )!,
    );
  }

  const rows = await input.db
    .select({
      showing: showings,
      agentId: viewingAgent.id,
      agentUserId: viewingAgent.userId,
      agentFirstName: viewingAgent.firstName,
      agentLastName: viewingAgent.lastName,
      agentDisplayName: viewingAgent.displayName,
      agentEmail: viewingAgent.email,
      agentPhone: viewingAgent.phone,
      creatorId: creatorUser.id,
      creatorEmail: creatorUser.email,
      creatorName: creatorUser.name,
      creatorFirstName: creatorUser.firstName,
      creatorLastName: creatorUser.lastName,
      leadId: leads.id,
      leadName: leads.name,
      leadEmail: leads.email,
      leadPhone: leads.phone,
      leadStatus: leads.status,
      leadNextFollowUp: leads.nextFollowUp,
      leadQualificationScore: leads.qualificationScore,
      listingId: listings.id,
      listingTitle: listings.title,
      listingAddress: listings.address,
      listingCity: listings.city,
      listingProvince: listings.province,
      listingStatus: listings.status,
      propertyId: properties.id,
      propertyTitle: properties.title,
      propertyAddress: properties.address,
      propertyCity: properties.city,
      propertyProvince: properties.province,
      propertyPrice: properties.price,
      propertyStatus: properties.status,
    })
    .from(showings)
    .leftJoin(viewingAgent, eq(showings.agentId, viewingAgent.id))
    .leftJoin(creatorUser, eq(showings.createdByUserId, creatorUser.id))
    .leftJoin(leads, eq(showings.leadId, leads.id))
    .leftJoin(listings, eq(showings.listingId, listings.id))
    .leftJoin(listingAgent, eq(listings.agentId, listingAgent.id))
    .leftJoin(listingOwner, eq(listings.ownerId, listingOwner.id))
    .leftJoin(properties, eq(showings.propertyId, properties.id))
    .leftJoin(propertyAgent, eq(properties.agentId, propertyAgent.id))
    .leftJoin(propertyOwner, eq(properties.ownerId, propertyOwner.id))
    .leftJoin(sourceListing, eq(properties.sourceListingId, sourceListing.id))
    .leftJoin(sourceListingAgent, eq(sourceListing.agentId, sourceListingAgent.id))
    .leftJoin(sourceListingOwner, eq(sourceListing.ownerId, sourceListingOwner.id))
    .where(and(...conditions))
    .orderBy(showings.scheduledAt)
    .limit(input.limit || 50)
    .offset(input.offset || 0);

  return rows.map(mapViewingRow);
}

function getUserDisplayName(user: {
  name?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
}) {
  return (
    String(user.name || '').trim() ||
    [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
    String(user.email || '').trim() ||
    'Team member'
  );
}

function getAgentDisplayName(agent: {
  displayName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
}) {
  return (
    String(agent.displayName || '').trim() ||
    [agent.firstName, agent.lastName].filter(Boolean).join(' ').trim() ||
    String(agent.email || '').trim() ||
    'Agent profile'
  );
}

function getMemberNameParts(user: typeof users.$inferSelect) {
  const display = getUserDisplayName(user);
  const parts = display.split(/\s+/).filter(Boolean);
  const emailStem = String(user.email || 'agency-agent@example.com')
    .split('@')[0]
    .replace(/[._-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  return {
    firstName: user.firstName || parts[0] || emailStem[0] || 'Agency',
    lastName: user.lastName || parts.slice(1).join(' ') || emailStem.slice(1).join(' ') || 'Agent',
  };
}

async function ensureAgentProfileForAgencyMember(
  db: AgencyDb,
  targetUser: typeof users.$inferSelect,
  agencyId: number,
  actorUserId: number,
) {
  const [existingAgent] = await db
    .select()
    .from(agents)
    .where(eq(agents.userId, targetUser.id))
    .limit(1);

  if (existingAgent) {
    if (existingAgent.agencyId !== agencyId || existingAgent.status !== 'approved') {
      await db
        .update(agents)
        .set({
          agencyId,
          status: 'approved',
          approvedBy: actorUserId,
          approvedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(agents.id, existingAgent.id));
    }
    await maintainAgencyAgentMembership(db, {
      agencyId,
      agentId: existingAgent.id,
      status: 'active',
      actorUserId,
    });
    return existingAgent.id;
  }

  const { firstName, lastName } = getMemberNameParts(targetUser);
  const [result] = await db.insert(agents).values({
    userId: targetUser.id,
    agencyId,
    firstName,
    lastName,
    displayName: getUserDisplayName(targetUser),
    email: targetUser.email,
    phone: targetUser.phone,
    role: 'agent',
    isVerified: 0,
    isFeatured: 0,
    status: 'approved',
    approvedBy: actorUserId,
    approvedAt: new Date(),
    profileCompletionScore: 35,
  });

  const agentId = Number(result.insertId || 0);
  if (agentId) {
    await maintainAgencyAgentMembership(db, {
      agencyId,
      agentId,
      status: 'active',
      actorUserId,
    });
  }

  return agentId;
}

function leadOwnerCondition(userId: number, agentId?: number | null) {
  if (agentId) {
    return or(eq(leads.agentId, agentId), eq(leads.assignedTo, userId))!;
  }
  return eq(leads.assignedTo, userId);
}

function propertyOwnerCondition(userId: number, agentId?: number | null) {
  if (agentId) {
    return or(eq(properties.agentId, agentId), eq(properties.ownerId, userId))!;
  }
  return eq(properties.ownerId, userId);
}

function canonicalListingOwnerCondition(userId: number, agentId?: number | null) {
  if (agentId) {
    return or(eq(listings.agentId, agentId), eq(listings.ownerId, userId))!;
  }
  return eq(listings.ownerId, userId);
}

function agencyListingScopeCondition(agencyId: number) {
  // Agency inventory ownership is materialized on the canonical listing.
  // Historical user/agent agency projections remain available for audit but
  // cannot pull an unscoped private draft into a former agency workspace.
  return eq(listings.agencyId, agencyId);
}

/** The general agency workspace intentionally excludes Commercial inventory. */
function genericAgencyListingScopeCondition(agencyId: number) {
  return and(
    agencyListingScopeCondition(agencyId),
    ne(listings.propertyType, 'commercial'),
    excludeLandFromGenericListingWorkflow(),
  )!;
}

function rejectGenericAgencyCommercialWorkflow(listing: { propertyType?: unknown }): void {
  if (!isCommercialMarketingPropertyType(listing.propertyType)) return;
  throw new TRPCError({
    code: 'BAD_REQUEST',
    message: COMMERCIAL_INVENTORY_MANAGEMENT_MESSAGE,
  });
}

const listingInventoryFiltersSchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: z
    .enum([
      'all',
      'draft',
      'ready_to_submit',
      'pending_review',
      'rejected',
      'approved',
      'published',
      'private_pending_edits',
      'sold',
      'rented',
      'archived',
    ])
    .default('all'),
  assignment: z.enum(['all', 'unassigned', 'inactive']).default('all'),
  assignedAgentId: z.number().int().positive().optional(),
  ownerUserId: z.number().int().positive().optional(),
  transactionType: z.enum(['all', 'sell', 'rent', 'auction']).default('all'),
  attention: z
    .enum([
      'all',
      'ready_to_submit',
      'needs_attention',
      'missing_media',
      'rejected',
      'stale',
      'no_enquiries',
      'inactive_agent',
      'publication_mismatch',
    ])
    .default('all'),
  limit: z.number().int().min(1).max(100).default(25),
  offset: z.number().int().min(0).default(0),
});

function priceForListing(row: {
  action?: string | null;
  askingPrice?: string | number | null;
  monthlyRent?: string | number | null;
  startingBid?: string | number | null;
}) {
  const action = String(row.action || '').toLowerCase();
  const value =
    action === 'rent'
      ? row.monthlyRent
      : action === 'auction'
        ? row.startingBid
        : action === 'sell'
          ? row.askingPrice
          : (row.askingPrice ?? row.monthlyRent ?? row.startingBid ?? null);
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

function parseStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (!value) return [];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
    } catch {
      return value.trim() ? [value.trim()] : [];
    }
  }
  return [];
}

function daysBetweenNow(value?: string | Date | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - date.getTime()) / 86_400_000));
}

function isPublicMirrorStatus(status?: string | null) {
  return ['available', 'published'].includes(String(status || ''));
}

function derivePublicationState(row: any) {
  const status = String(row.status || 'draft');
  const publicPropertyId = row.publicPropertyId ? Number(row.publicPropertyId) : null;
  const publicStatus = row.publicPropertyStatus ? String(row.publicPropertyStatus) : null;

  if (status === 'archived') return 'archived';
  if (publicPropertyId && isPublicMirrorStatus(publicStatus) && status === 'pending_review') {
    return 'public_with_private_pending_edits';
  }
  if (publicPropertyId && isPublicMirrorStatus(publicStatus)) return 'published';
  if (publicPropertyId && publicStatus === 'archived') return 'withdrawn';
  if (status === 'published') return 'publication_mismatch';
  if (status === 'approved') return 'approved_not_published';
  return 'private';
}

function agentBelongsToAgency(row: any, agencyId: number) {
  return Boolean(row.agentId && Number(row.agentAgencyId || 0) === agencyId);
}

function deriveListingHealth(row: any, publicationState: string, agencyId: number) {
  const reasons: string[] = [];
  const status = String(row.status || 'draft');
  const readinessScore = Number(row.readinessScore || 0);
  const mediaCount = Number(row.mediaCount || 0);
  const price = priceForListing(row);
  const updatedAgeDays = daysBetweenNow(row.updatedAt);
  const daysLive = daysBetweenNow(row.publishedAt);
  const publicEnquiries = Number(row.publicEnquiries || 0);

  if (!row.agentId) reasons.push('unassigned_listing');
  if (row.agentId && !agentBelongsToAgency(row, agencyId)) {
    reasons.push('assigned_agent_outside_agency');
  }
  if (row.agentId && agentBelongsToAgency(row, agencyId) && row.agentStatus !== 'approved') {
    reasons.push('assigned_agent_inactive');
  }
  if (status === 'rejected') reasons.push('rejection_correction_required');
  if (readinessScore < 100) reasons.push('required_details_missing');
  if (mediaCount === 0) reasons.push('missing_media');
  if (!row.address || !row.city || !row.province) reasons.push('location_incomplete');
  if (!price) reasons.push('pricing_missing');
  if (['draft', 'rejected'].includes(status) && updatedAgeDays !== null && updatedAgeDays >= 14) {
    reasons.push('stale_draft');
  }
  const submittedAt = row.queueSubmittedAt || row.updatedAt;
  const reviewAgeDays =
    status === 'pending_review' && submittedAt ? daysBetweenNow(submittedAt) : null;
  if (status === 'pending_review' && reviewAgeDays !== null && reviewAgeDays >= 3) {
    reasons.push('review_aging');
  }
  if (publicationState === 'publication_mismatch') reasons.push('publication_mismatch');
  if (
    publicationState === 'published' &&
    daysLive !== null &&
    daysLive >= 14 &&
    publicEnquiries === 0
  ) {
    reasons.push('published_no_recent_enquiries');
  }

  const score = Math.max(0, Math.min(100, readinessScore));
  return {
    score,
    reasons: Array.from(new Set(reasons)),
    needsAttention: reasons.length > 0,
  };
}

function deriveListingNextAction(
  row: any,
  publicationState: string,
  health: { reasons: string[] },
) {
  const status = String(row.status || 'draft');
  if (
    health.reasons.includes('review_aging') &&
    publicationState !== 'public_with_private_pending_edits'
  ) {
    return 'Chase review progress with Property Listify';
  }
  if (health.reasons.includes('assigned_agent_outside_agency'))
    return 'Reassign outside-agency agent';
  if (health.reasons.includes('assigned_agent_inactive')) return 'Reassign inactive agent';
  if (!row.agentId) return 'Assign listing';
  if (status === 'rejected') return 'Correct and resubmit';
  if (
    status === 'draft' &&
    Number(row.readinessScore || 0) >= LISTING_SUBMISSION_READINESS_THRESHOLD
  )
    return 'Submit for review';
  if (status === 'draft') return 'Complete draft';
  if (status === 'pending_review') {
    return publicationState === 'public_with_private_pending_edits'
      ? 'Await edit review'
      : 'Await admin review';
  }
  if (publicationState === 'publication_mismatch') return 'Resolve publication mirror';
  if (publicationState === 'published') return 'Monitor performance';
  if (status === 'archived') return 'Archived';
  return 'Review listing';
}

function mapAgencyListingRow(row: any, agencyId: number) {
  const publicationState = derivePublicationState(row);
  const health = deriveListingHealth(row, publicationState, agencyId);
  const price = priceForListing(row);
  const publicPropertyId = row.publicPropertyId ? Number(row.publicPropertyId) : null;
  const assignmentInAgency = agentBelongsToAgency(row, agencyId);
  const hasPropertyPerformance = Boolean(publicPropertyId);
  const hasListingAnalytics = Boolean(row.analyticsUpdatedAt);
  const listingLeadCount = Number(row.listingLeadCount || 0);
  const performanceSource = hasPropertyPerformance
    ? 'properties_mirror'
    : hasListingAnalytics
      ? 'listing_analytics'
      : listingLeadCount > 0
        ? 'canonical_leads'
        : 'unavailable';
  const publicViews =
    row.publicViews === null || row.publicViews === undefined ? null : Number(row.publicViews);
  const publicEnquiries =
    row.publicEnquiries === null || row.publicEnquiries === undefined
      ? listingLeadCount > 0
        ? listingLeadCount
        : null
      : Number(row.publicEnquiries);
  const daysLive = daysBetweenNow(row.publishedAt);
  const publicUrl =
    publicPropertyId &&
    ['published', 'public_with_private_pending_edits'].includes(publicationState)
      ? `/property/${publicPropertyId}`
      : null;

  return {
    id: Number(row.id),
    title: row.title,
    address: row.address,
    city: row.city,
    suburb: row.suburb,
    province: row.province,
    transactionType: row.action,
    propertyType: row.propertyType,
    price,
    authoringStatus: row.status,
    approvalStatus: row.approvalStatus,
    publicationState,
    publicPropertyId,
    publicUrl,
    assignedAgent:
      row.agentId && assignmentInAgency
        ? {
            id: Number(row.agentId),
            name: getAgentDisplayName({
              displayName: row.agentDisplayName,
              firstName: row.agentFirstName,
              lastName: row.agentLastName,
              email: row.agentEmail,
            }),
            email: row.agentEmail,
            status: row.agentStatus,
          }
        : null,
    assignment: {
      agentId: row.agentId ? Number(row.agentId) : null,
      inAgency: assignmentInAgency,
      label: row.agentId
        ? assignmentInAgency
          ? 'Assigned'
          : 'Outside agency assignment'
        : 'Unassigned',
      status: row.agentStatus || null,
    },
    creator: {
      id: Number(row.ownerId),
      name: getUserDisplayName({
        name: row.ownerName,
        firstName: row.ownerFirstName,
        lastName: row.ownerLastName,
        email: row.ownerEmail,
      }),
      email: row.ownerEmail,
    },
    agencyId: row.agencyId ? Number(row.agencyId) : null,
    readinessScore: Number(row.readinessScore || 0),
    qualityScore: Number(row.qualityScore || 0),
    health,
    media: {
      total: Number(row.mediaCount || 0),
      images: Number(row.imageCount || 0),
      thumbnailUrl: resolveMediaDeliveryUrl(row.thumbnailUrl),
    },
    performance: {
      views: publicViews,
      enquiries: publicEnquiries,
      daysLive,
      conversionRate:
        publicViews !== null && publicViews > 0 && publicEnquiries !== null
          ? Number(((publicEnquiries / publicViews) * 100).toFixed(1))
          : null,
      source: performanceSource,
      available: performanceSource !== 'unavailable',
    },
    rejection: {
      reason: row.rejectionReason || row.queueRejectionReason || null,
      reasons: parseStringArray(row.rejectionReasons),
      note: row.rejectionNote || row.queueReviewNotes || null,
      reviewedAt: row.reviewedAt || row.queueReviewedAt || null,
    },
    review: {
      submittedAt: row.queueSubmittedAt || null,
      reviewedAt: row.queueReviewedAt || row.reviewedAt || null,
      status: row.queueStatus || row.approvalStatus || null,
    },
    timestamps: {
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      publishedAt: row.publishedAt,
      archivedAt: row.archivedAt,
    },
    nextAction: deriveListingNextAction(row, publicationState, health),
  };
}

export const __agencyListingInventoryTestHooks = {
  derivePublicationState,
  mapAgencyListingRow,
};

export const __agencyViewingWorkflowTestHooks = {
  assertViewingTransitionAllowed,
  getViewingQueueStatus,
  mapViewingRow,
  normalizeViewingStatus,
  parseViewingFeedback,
  parseViewingNotes,
  serializeViewingNotes,
};

function agencyListingSelectFields() {
  return {
    id: listings.id,
    title: listings.title,
    address: listings.address,
    city: listings.city,
    suburb: listings.suburb,
    province: listings.province,
    action: listings.action,
    propertyType: listings.propertyType,
    askingPrice: listings.askingPrice,
    monthlyRent: listings.monthlyRent,
    startingBid: listings.startingBid,
    status: listings.status,
    approvalStatus: listings.approvalStatus,
    agencyId: listings.agencyId,
    ownerId: listings.ownerId,
    agentId: listings.agentId,
    readinessScore: listings.readinessScore,
    qualityScore: listings.qualityScore,
    rejectionReason: listings.rejectionReason,
    rejectionReasons: listings.rejectionReasons,
    rejectionNote: listings.rejectionNote,
    reviewedAt: listings.reviewedAt,
    createdAt: listings.createdAt,
    updatedAt: listings.updatedAt,
    publishedAt: listings.publishedAt,
    archivedAt: listings.archivedAt,
    agentFirstName: agents.firstName,
    agentLastName: agents.lastName,
    agentDisplayName: agents.displayName,
    agentEmail: agents.email,
    agentStatus: agents.status,
    agentAgencyId: agents.agencyId,
    ownerName: users.name,
    ownerFirstName: users.firstName,
    ownerLastName: users.lastName,
    ownerEmail: users.email,
    ownerAgencyId: users.agencyId,
    mediaCount: sql<number>`(
      SELECT COUNT(*)
      FROM listing_media lm
      WHERE lm.listingId = ${listings.id}
    )`,
    imageCount: sql<number>`(
      SELECT COUNT(*)
      FROM listing_media lm
      WHERE lm.listingId = ${listings.id}
        AND lm.mediaType = 'image'
    )`,
    thumbnailUrl: sql<string | null>`(
      SELECT COALESCE(NULLIF(TRIM(lm.thumbnailUrl), ''),
                      NULLIF(TRIM(lm.processedUrl), ''),
                      NULLIF(TRIM(lm.originalUrl), ''))
      FROM listing_media lm
      WHERE lm.listingId = ${listings.id}
        AND lm.mediaType = 'image'
        AND lm.processingStatus = 'completed'
      ORDER BY lm.isPrimary DESC, lm.displayOrder ASC, lm.id ASC
      LIMIT 1
    )`,
    publicPropertyId: sql<number | null>`(
      SELECT p.id
      FROM properties p
      WHERE p.sourceListingId = ${listings.id}
      ORDER BY p.updatedAt DESC
      LIMIT 1
    )`,
    publicPropertyStatus: sql<string | null>`(
      SELECT p.status
      FROM properties p
      WHERE p.sourceListingId = ${listings.id}
      ORDER BY p.updatedAt DESC
      LIMIT 1
    )`,
    publicViews: sql<number | null>`COALESCE(
      (
        SELECT p.views
        FROM properties p
        WHERE p.sourceListingId = ${listings.id}
        ORDER BY p.updatedAt DESC
        LIMIT 1
      ),
      (
        SELECT la.totalViews
        FROM listing_analytics la
        WHERE la.listingId = ${listings.id}
        ORDER BY la.lastUpdated DESC
        LIMIT 1
      )
    )`,
    publicEnquiries: sql<number | null>`COALESCE(
      (
        SELECT NULLIF(COUNT(*), 0)
        FROM leads canonical_lead
        INNER JOIN properties lead_property ON lead_property.id = canonical_lead.propertyId
        WHERE lead_property.sourceListingId = ${listings.id}
      ),
      (
        SELECT la.totalLeads
        FROM listing_analytics la
        WHERE la.listingId = ${listings.id}
        ORDER BY la.lastUpdated DESC
        LIMIT 1
      )
    )`,
    listingLeadCount: sql<number>`(
      SELECT COUNT(*)
      FROM leads canonical_lead
      INNER JOIN properties lead_property ON lead_property.id = canonical_lead.propertyId
      WHERE lead_property.sourceListingId = ${listings.id}
    )`,
    analyticsUpdatedAt: sql<string | null>`(
      SELECT la.lastUpdated
      FROM listing_analytics la
      WHERE la.listingId = ${listings.id}
      ORDER BY la.lastUpdated DESC
      LIMIT 1
    )`,
    queueSubmittedAt: sql<string | null>`(
      SELECT q.submittedAt
      FROM listing_approval_queue q
      WHERE q.listingId = ${listings.id}
      ORDER BY q.submittedAt DESC
      LIMIT 1
    )`,
    queueReviewedAt: sql<string | null>`(
      SELECT q.reviewedAt
      FROM listing_approval_queue q
      WHERE q.listingId = ${listings.id}
      ORDER BY q.submittedAt DESC
      LIMIT 1
    )`,
    queueStatus: sql<string | null>`(
      SELECT q.status
      FROM listing_approval_queue q
      WHERE q.listingId = ${listings.id}
      ORDER BY q.submittedAt DESC
      LIMIT 1
    )`,
    queueReviewNotes: sql<string | null>`(
      SELECT q.reviewNotes
      FROM listing_approval_queue q
      WHERE q.listingId = ${listings.id}
      ORDER BY q.submittedAt DESC
      LIMIT 1
    )`,
    queueRejectionReason: sql<string | null>`(
      SELECT q.rejectionReason
      FROM listing_approval_queue q
      WHERE q.listingId = ${listings.id}
      ORDER BY q.submittedAt DESC
      LIMIT 1
    )`,
  };
}

function applyAgencyListingFilterConditions(
  conditions: SQL[],
  filters: z.infer<typeof listingInventoryFiltersSchema>,
) {
  if (filters.search) {
    const pattern = `%${filters.search}%`;
    conditions.push(
      or(
        like(listings.title, pattern),
        like(listings.address, pattern),
        like(listings.slug, pattern),
      )!,
    );
  }

  if (filters.status !== 'all') {
    if (filters.status === 'ready_to_submit') {
      conditions.push(inArray(listings.status, ['draft', 'rejected'] as any));
      conditions.push(sql`${listings.readinessScore} >= ${LISTING_SUBMISSION_READINESS_THRESHOLD}`);
    } else if (filters.status === 'private_pending_edits') {
      conditions.push(eq(listings.status, 'pending_review' as any));
      conditions.push(
        sql`EXISTS (
          SELECT 1
          FROM properties p
          WHERE p.sourceListingId = ${listings.id}
            AND p.status IN ('available', 'published')
        )`,
      );
    } else {
      conditions.push(eq(listings.status, filters.status as any));
    }
  }

  if (filters.assignment === 'unassigned') {
    conditions.push(isNull(listings.agentId));
  }

  if (filters.assignment === 'inactive') {
    conditions.push(isNotNull(listings.agentId));
    conditions.push(sql`(${agents.status} IS NULL OR ${agents.status} <> 'approved')`);
  }

  if (filters.assignedAgentId) {
    conditions.push(eq(listings.agentId, filters.assignedAgentId));
  }

  if (filters.ownerUserId) {
    conditions.push(
      or(eq(listings.ownerId, filters.ownerUserId), eq(agents.userId, filters.ownerUserId))!,
    );
  }

  if (filters.transactionType !== 'all') {
    conditions.push(eq(listings.action, filters.transactionType as any));
  }

  switch (filters.attention) {
    case 'ready_to_submit':
      conditions.push(inArray(listings.status, ['draft', 'rejected'] as any));
      conditions.push(sql`${listings.readinessScore} >= ${LISTING_SUBMISSION_READINESS_THRESHOLD}`);
      break;
    case 'needs_attention':
      conditions.push(
        sql`(${listings.readinessScore} < ${LISTING_SUBMISSION_READINESS_THRESHOLD} OR ${listings.status} = 'rejected')`,
      );
      break;
    case 'missing_media':
      conditions.push(
        sql`NOT EXISTS (
          SELECT 1
          FROM listing_media lm
          WHERE lm.listingId = ${listings.id}
        )`,
      );
      break;
    case 'rejected':
      conditions.push(eq(listings.status, 'rejected' as any));
      break;
    case 'stale':
      conditions.push(sql`TIMESTAMPDIFF(DAY, ${listings.updatedAt}, NOW()) >= 21`);
      break;
    case 'no_enquiries':
      conditions.push(
        sql`EXISTS (
          SELECT 1
          FROM properties p
          WHERE p.sourceListingId = ${listings.id}
            AND p.status IN ('available', 'published')
            AND COALESCE(p.enquiries, 0) = 0
        )`,
      );
      break;
    case 'inactive_agent':
      conditions.push(isNotNull(listings.agentId));
      conditions.push(sql`(${agents.status} IS NULL OR ${agents.status} <> 'approved')`);
      break;
    case 'publication_mismatch':
      conditions.push(eq(listings.status, 'published' as any));
      conditions.push(
        sql`NOT EXISTS (
          SELECT 1
          FROM properties p
          WHERE p.sourceListingId = ${listings.id}
            AND p.status IN ('available', 'published')
        )`,
      );
      break;
    case 'all':
    default:
      break;
  }
}

async function requireAgencyListing(db: AgencyDb, agencyId: number, listingId: number) {
  const [row] = await db
    .select({
      id: listings.id,
      title: listings.title,
      propertyType: listings.propertyType,
      status: listings.status,
      ownerId: listings.ownerId,
      agentId: listings.agentId,
      agencyId: listings.agencyId,
      readinessScore: listings.readinessScore,
      publishedAt: listings.publishedAt,
      askingPrice: listings.askingPrice,
      monthlyRent: listings.monthlyRent,
      startingBid: listings.startingBid,
    })
    .from(listings)
    .leftJoin(agents, eq(listings.agentId, agents.id))
    .leftJoin(users, eq(listings.ownerId, users.id))
    .where(
      and(
        eq(listings.id, listingId),
        agencyListingScopeCondition(agencyId),
        excludeLandFromGenericListingWorkflow(),
      ),
    )
    .limit(1);

  if (!row) {
    throw new TRPCError({
      code: 'NOT_FOUND',
      message: 'Listing not found',
    });
  }

  return row;
}

async function requirePerformanceListingAccess(
  db: AgencyDb,
  actor: AgencyWorkspaceActor,
  listingId: number,
) {
  const listing = await requireAgencyListing(db, actor.agencyId, listingId);
  if (
    actor.agentId !== null &&
    Number(listing.agentId || 0) !== actor.agentId &&
    Number(listing.ownerId || 0) !== actor.userId
  ) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'You can only review listings assigned to you.',
    });
  }
  return listing;
}

async function createListingPerformanceSnapshot(db: AgencyDb, agencyId: number, listingId: number) {
  const listing = await requireAgencyListing(db, agencyId, listingId);
  const [
    [analytics],
    [mirrorStats],
    [canonicalLeadCounts],
    [legacyLeadCounts],
    [showingCounts],
    [offerCounts],
    [mediaCounts],
  ] = await Promise.all([
    db
      .select()
      .from(listingAnalytics)
      .where(eq(listingAnalytics.listingId, listingId))
      .orderBy(desc(listingAnalytics.lastUpdated), desc(listingAnalytics.id))
      .limit(1),
    db
      .select({ views: properties.views })
      .from(properties)
      .where(eq(properties.sourceListingId, listingId))
      .limit(1),
    db
      .select({
        enquiries: sql<number>`COUNT(*)`,
        progressing: sql<number>`SUM(CASE WHEN ${leads.status} IN ('contacted','qualified','viewing_scheduled','offer_sent','converted','closed') THEN 1 ELSE 0 END)`,
      })
      .from(leads)
      .innerJoin(properties, eq(leads.propertyId, properties.id))
      .where(eq(properties.sourceListingId, listingId)),
    db
      .select({
        enquiries: sql<number>`COUNT(*)`,
        progressing: sql<number>`SUM(CASE WHEN ${listingLeads.status} IN ('contacted','qualified','viewing_scheduled','offer_made','converted') THEN 1 ELSE 0 END)`,
      })
      .from(listingLeads)
      .where(eq(listingLeads.listingId, listingId)),
    db
      .select({
        requested: sql<number>`SUM(CASE WHEN ${showings.status} = 'requested' THEN 1 ELSE 0 END)`,
        confirmed: sql<number>`SUM(CASE WHEN ${showings.status} = 'confirmed' THEN 1 ELSE 0 END)`,
        completed: sql<number>`SUM(CASE WHEN ${showings.status} = 'completed' THEN 1 ELSE 0 END)`,
        cancelled: sql<number>`SUM(CASE WHEN ${showings.status} IN ('cancelled', 'no_show') THEN 1 ELSE 0 END)`,
      })
      .from(showings)
      .where(eq(showings.listingId, listingId)),
    db
      .select({ offers: sql<number>`COUNT(*)` })
      .from(agencyDeals)
      .innerJoin(agencyDealOfferVersions, eq(agencyDealOfferVersions.dealId, agencyDeals.id))
      .where(and(eq(agencyDeals.agencyId, agencyId), eq(agencyDeals.listingId, listingId))),
    db
      .select({ media: sql<number>`COUNT(*)` })
      .from(listingMedia)
      .where(eq(listingMedia.listingId, listingId)),
  ]);
  // Mirror counters are the live truth once a public projection exists;
  // listing_analytics is a retired writer retained as a non-additive
  // baseline (same precedence the inventory projection applies).
  const views = Math.max(Number(mirrorStats?.views || 0), Number(analytics?.totalViews || 0));
  // Canonical public capture writes `leads`. Historical listing_leads and
  // listing_analytics remain a non-additive baseline until a governed data
  // reconciliation can prove overlap and retire them without double-counting.
  const canonicalEnquiries = Number(canonicalLeadCounts?.enquiries || 0);
  const legacyBaseline = Math.max(
    Number(analytics?.totalLeads || 0),
    Number(legacyLeadCounts?.enquiries || 0),
  );
  const enquiries = Math.max(canonicalEnquiries, legacyBaseline);
  const daysLive = daysBetweenNow((listing as any).publishedAt) || 0;
  const flags = [
    ...(daysLive >= 14 && views === 0 ? ['no_engagement'] : []),
    ...(views > 0 && enquiries === 0 ? ['views_without_enquiries'] : []),
    ...(enquiries > 0 && Number(showingCounts?.requested || 0) === 0
      ? ['enquiries_without_viewings']
      : []),
    ...(Number(showingCounts?.completed || 0) > 0 && Number(offerCounts?.offers || 0) === 0
      ? ['viewings_without_offers']
      : []),
    ...(Number(mediaCounts?.media || 0) === 0 ? ['missing_media'] : []),
  ];
  return {
    metrics: {
      capturedAt: nowAsDbTimestamp(),
      reviewPeriodStart: (listing as any).publishedAt || null,
      reviewPeriodEnd: nowAsDbTimestamp(),
      daysLive,
      views,
      uniqueViews: Number(analytics?.uniqueVisitors || 0),
      enquiries,
      progressingLeads:
        canonicalEnquiries > 0
          ? Number(canonicalLeadCounts?.progressing || 0)
          : Number(legacyLeadCounts?.progressing || 0),
      viewingRequests: Number(showingCounts?.requested || 0),
      confirmedViewings: Number(showingCounts?.confirmed || 0),
      completedViewings: Number(showingCounts?.completed || 0),
      cancelledOrNoShowViewings: Number(showingCounts?.cancelled || 0),
      offers: Number(offerCounts?.offers || 0),
      currentPrice: priceForListing(listing as any),
    },
    flags,
  };
}

function insertResultId(result: any) {
  return Number(result?.insertId || result?.[0]?.insertId || 0);
}

function toDecimalString(value?: number | null) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return null;
  return Number(value).toFixed(2);
}

function toRequiredDecimalString(value: number) {
  return Number(value || 0).toFixed(2);
}

function decimalToNumber(value: unknown) {
  const number = Number(value || 0);
  return Number.isFinite(number) ? number : 0;
}

function parseOptionalDbTimestamp(value?: string | null) {
  const raw = String(value || '').trim();
  if (!raw) return null;

  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T09:00:00${AGENCY_WORKSPACE_UTC_OFFSET}`)
    : new Date(raw);

  if (Number.isNaN(date.getTime())) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Date value is invalid.' });
  }

  return toDbTimestampRequired(date);
}

function futureDbTimestamp(daysFromNow: number, hour = 9) {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  date.setHours(hour, 0, 0, 0);
  return toDbTimestampRequired(date);
}

function normalizeOfferTerms(input: z.infer<typeof offerTermsInputSchema>) {
  return {
    amount: Number(input.amount || 0),
    depositAmount: input.depositAmount == null ? null : Number(input.depositAmount),
    financeRequired: Boolean(input.financeRequired),
    bondAmount: input.bondAmount == null ? null : Number(input.bondAmount),
    cashPortion: input.cashPortion == null ? null : Number(input.cashPortion),
    occupationDate: input.occupationDate || null,
    occupationalRent: input.occupationalRent == null ? null : Number(input.occupationalRent),
    monthlyRental: input.monthlyRental == null ? null : Number(input.monthlyRental),
    leaseDurationMonths: input.leaseDurationMonths || null,
    rentalDeposit: input.rentalDeposit == null ? null : Number(input.rentalDeposit),
    offerExpiry: input.offerExpiry || null,
    conditionsSummary: input.conditionsSummary || null,
    fixturesSummary: input.fixturesSummary || null,
    specialConditions: input.specialConditions || null,
  };
}

function offerVersionInsertValues(input: {
  agencyId: number;
  dealId: number;
  versionNumber: number;
  parentOfferVersionId?: number | null;
  actor: z.infer<typeof offerActorSchema>;
  eventType: z.infer<typeof offerEventTypeSchema>;
  status: OfferStatus;
  terms: z.infer<typeof offerTermsInputSchema>;
  userId: number;
}) {
  const terms = normalizeOfferTerms(input.terms);
  const submittedAt =
    input.status === 'submitted' || input.status === 'under_review' ? nowAsDbTimestamp() : null;

  return {
    agencyId: input.agencyId,
    dealId: input.dealId,
    parentOfferVersionId: input.parentOfferVersionId || null,
    versionNumber: input.versionNumber,
    actor: input.actor,
    eventType: input.eventType,
    status: input.status,
    amount: toRequiredDecimalString(terms.amount),
    depositAmount: toDecimalString(terms.depositAmount),
    financeRequired: terms.financeRequired ? 1 : 0,
    bondAmount: toDecimalString(terms.bondAmount),
    cashPortion: toDecimalString(terms.cashPortion),
    occupationDate: terms.occupationDate,
    occupationalRent: toDecimalString(terms.occupationalRent),
    monthlyRental: toDecimalString(terms.monthlyRental),
    leaseDurationMonths: terms.leaseDurationMonths,
    rentalDeposit: toDecimalString(terms.rentalDeposit),
    offerExpiry: parseOptionalDbTimestamp(terms.offerExpiry),
    conditionsSummary: terms.conditionsSummary,
    fixturesSummary: terms.fixturesSummary,
    specialConditions: terms.specialConditions,
    termsSnapshot: terms,
    submittedAt,
    createdByUserId: input.userId,
  } as const;
}

function calculateCommission(input: {
  acceptedAmount: number;
  basis: z.infer<typeof commissionBasisSchema>;
  percentage: number;
  fixedAmount?: number | null;
  agencySharePercentage: number;
  referralSplit: number;
  otherDeductions: number;
}) {
  const gross =
    input.basis === 'fixed'
      ? Number(input.fixedAmount || 0)
      : (input.acceptedAmount * Number(input.percentage || 0)) / 100;
  const referralSplit = Number(input.referralSplit || 0);
  const otherDeductions = Number(input.otherDeductions || 0);
  const expected = Math.max(gross - referralSplit - otherDeductions, 0);
  const agencyShare = expected * (Number(input.agencySharePercentage || 0) / 100);
  const agentShare = Math.max(expected - agencyShare, 0);

  return {
    grossCommission: Number(gross.toFixed(2)),
    agencyShare: Number(agencyShare.toFixed(2)),
    agentShare: Number(agentShare.toFixed(2)),
    referralSplit: Number(referralSplit.toFixed(2)),
    otherDeductions: Number(otherDeductions.toFixed(2)),
    expectedCommission: Number(expected.toFixed(2)),
  };
}

function settlementStatusFromPayments(expectedCommission: number, amountReceived: number) {
  if (amountReceived <= 0) return 'awaiting_payment' as const;
  if (amountReceived < expectedCommission) return 'partially_received' as const;
  if (amountReceived === expectedCommission) return 'received' as const;
  return 'reconciliation_required' as const;
}

function workflowTemplates(transactionType: DealTransactionType) {
  if (transactionType === 'rental') {
    return {
      stage: 'application_submitted',
      nextAction: 'Complete tenant screening',
      milestones: [
        ['application_submitted', 'Application submitted', 'agency', 0, 'completed'],
        ['screening', 'Screening', 'agency', 2, 'pending'],
        ['approved', 'Approval decision', 'landlord', 3, 'pending'],
        ['deposit_due', 'Deposit and first payment due', 'tenant', 5, 'pending'],
        ['lease_prepared', 'Lease prepared', 'agency', 6, 'pending'],
        ['lease_signed', 'Lease signed', 'tenant', 7, 'pending'],
        ['incoming_inspection', 'Incoming inspection', 'agency', 9, 'pending'],
        ['occupation', 'Keys and occupation', 'tenant', 10, 'pending'],
        ['complete', 'Complete', 'agency', 11, 'pending'],
      ] as const,
      conditions: [
        ['Tenant screening', 'Screening must be completed before approval.', 'agency', 2],
        ['Deposit and first payment', 'Deposit and first payment must be confirmed.', 'tenant', 5],
        ['Lease signed', 'Signed lease must be stored privately on the transaction.', 'tenant', 7],
        [
          'Incoming inspection',
          'Inspection record must be completed before occupation.',
          'agency',
          9,
        ],
      ] as const,
    };
  }

  return {
    stage: 'offer_accepted',
    nextAction: 'Collect signed offer and deposit confirmation',
    milestones: [
      ['offer_accepted', 'Offer accepted', 'agency', 0, 'completed'],
      ['deposit_due', 'Deposit due', 'buyer', 3, 'pending'],
      ['bond_application', 'Bond application', 'buyer', 5, 'pending'],
      ['bond_approval', 'Bond approval', 'bond_originator', 21, 'pending'],
      ['suspensive_conditions', 'Suspensive conditions fulfilled', 'agency', 30, 'pending'],
      ['conveyancer_instructed', 'Conveyancer instructed', 'seller', 5, 'pending'],
      ['compliance_documents', 'Compliance and documents', 'seller', 35, 'pending'],
      ['transfer_documents_signed', 'Transfer documents signed', 'conveyancer', 45, 'pending'],
      ['lodgement', 'Lodgement', 'conveyancer', 75, 'pending'],
      ['registration', 'Registration', 'conveyancer', 90, 'pending'],
      ['commission_payable', 'Commission payable', 'agency', 91, 'pending'],
    ] as const,
    conditions: [
      [
        'Signed offer document',
        'Signed offer must be uploaded to the private transaction.',
        'agency',
        1,
      ],
      ['Deposit payment', 'Deposit payment must be confirmed by the due date.', 'buyer', 3],
      ['Bond approval', 'Bond approval must be recorded if finance is required.', 'buyer', 21],
      ['FICA documents', 'Required FICA documents must be collected privately.', 'buyer', 7],
    ] as const,
  };
}

function mapDealLead(lead?: typeof leads.$inferSelect | null) {
  return lead
    ? {
        id: lead.id,
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
        status: lead.status,
      }
    : null;
}

function mapDealListing(listing?: Partial<typeof listings.$inferSelect> | null) {
  return listing
    ? {
        id: listing.id,
        title: listing.title,
        action: listing.action,
        city: listing.city,
        province: listing.province,
        askingPrice: decimalToNumber(listing.askingPrice),
        monthlyRent: decimalToNumber(listing.monthlyRent),
        status: listing.status,
      }
    : null;
}

function mapDealProperty(property?: Partial<typeof properties.$inferSelect> | null) {
  return property
    ? {
        id: property.id,
        title: property.title,
        city: property.city,
        province: property.province,
        price: decimalToNumber(property.price),
        status: property.status,
      }
    : null;
}

function mapDealAgent(agent?: Partial<typeof agents.$inferSelect> | null) {
  return agent
    ? {
        id: agent.id,
        userId: agent.userId,
        name: getAgentDisplayName(agent) || 'Assigned agent',
        email: agent.email,
        phone: agent.phone,
      }
    : null;
}

function mapOfferVersion(offer: typeof agencyDealOfferVersions.$inferSelect) {
  return {
    ...offer,
    amount: decimalToNumber(offer.amount),
    depositAmount: offer.depositAmount == null ? null : decimalToNumber(offer.depositAmount),
    bondAmount: offer.bondAmount == null ? null : decimalToNumber(offer.bondAmount),
    cashPortion: offer.cashPortion == null ? null : decimalToNumber(offer.cashPortion),
    occupationalRent:
      offer.occupationalRent == null ? null : decimalToNumber(offer.occupationalRent),
    monthlyRental: offer.monthlyRental == null ? null : decimalToNumber(offer.monthlyRental),
    rentalDeposit: offer.rentalDeposit == null ? null : decimalToNumber(offer.rentalDeposit),
    financeRequired: Boolean(offer.financeRequired),
  };
}

function mapTransaction(transaction: typeof agencyTransactions.$inferSelect) {
  return {
    ...transaction,
    acceptedAmount: decimalToNumber(transaction.acceptedAmount),
    commissionPercentage: decimalToNumber(transaction.commissionPercentage),
    commissionFixedAmount:
      transaction.commissionFixedAmount == null
        ? null
        : decimalToNumber(transaction.commissionFixedAmount),
    grossCommission: decimalToNumber(transaction.grossCommission),
    agencyShare: decimalToNumber(transaction.agencyShare),
    agentShare: decimalToNumber(transaction.agentShare),
    referralSplit: decimalToNumber(transaction.referralSplit),
    otherDeductions: decimalToNumber(transaction.otherDeductions),
    expectedCommission: decimalToNumber(transaction.expectedCommission),
  };
}

function mapWorkItem<T extends { dueAt?: string | null; status?: string | null }>(item: T) {
  return {
    ...item,
    overdue:
      item.dueAt && !['completed', 'waived', 'cancelled'].includes(String(item.status || ''))
        ? new Date(item.dueAt).getTime() < Date.now()
        : false,
  };
}

async function requireAgencyDeal(db: AgencyDb, agencyId: number, dealId: number) {
  const [deal] = await db
    .select()
    .from(agencyDeals)
    .where(and(eq(agencyDeals.id, dealId), eq(agencyDeals.agencyId, agencyId)))
    .limit(1);

  if (!deal) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Deal not found' });
  }

  return deal;
}

async function requireAgencyOfferVersion(db: AgencyDb, agencyId: number, offerVersionId: number) {
  const [row] = await db
    .select({ offer: agencyDealOfferVersions, deal: agencyDeals })
    .from(agencyDealOfferVersions)
    .innerJoin(agencyDeals, eq(agencyDealOfferVersions.dealId, agencyDeals.id))
    .where(
      and(
        eq(agencyDealOfferVersions.id, offerVersionId),
        eq(agencyDealOfferVersions.agencyId, agencyId),
        eq(agencyDeals.agencyId, agencyId),
      ),
    )
    .limit(1);

  if (!row?.offer || !row.deal) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Offer version not found' });
  }

  return row;
}

async function requireAgencyTransaction(db: AgencyDb, agencyId: number, transactionId: number) {
  const [transaction] = await db
    .select()
    .from(agencyTransactions)
    .where(and(eq(agencyTransactions.id, transactionId), eq(agencyTransactions.agencyId, agencyId)))
    .limit(1);

  if (!transaction) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Transaction not found' });
  }

  return transaction;
}

async function getExistingTransactionForDeal(db: AgencyDb, agencyId: number, dealId: number) {
  const [transaction] = await db
    .select()
    .from(agencyTransactions)
    .where(and(eq(agencyTransactions.dealId, dealId), eq(agencyTransactions.agencyId, agencyId)))
    .limit(1);

  return transaction || null;
}

async function getNextOfferVersionNumber(db: AgencyDb, agencyId: number, dealId: number) {
  const [row] = await db
    .select({ maxVersion: sql<number>`MAX(${agencyDealOfferVersions.versionNumber})` })
    .from(agencyDealOfferVersions)
    .where(
      and(
        eq(agencyDealOfferVersions.dealId, dealId),
        eq(agencyDealOfferVersions.agencyId, agencyId),
      ),
    );

  return Number(row?.maxVersion || 0) + 1;
}

async function resolveDealContext(input: {
  db: AgencyDb;
  agencyId: number;
  user: ReturnType<typeof requireUser>;
  leadId: number;
  sourceViewingId?: number | null;
  listingId?: number | null;
  propertyId?: number | null;
  responsibleAgentId?: number | null;
}) {
  const { db, agencyId, user } = input;
  const lead = await requireAgencyLead(db, user, input.leadId);
  if (
    commercialLeadContextCandidateIds([lead]).length > 0 &&
    (await loadCommercialLeadContext(db, lead.id))
  ) {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: COMMERCIAL_LEAD_DEDICATED_WORKFLOW_MESSAGE,
    });
  }
  let listingId = input.listingId || null;
  let propertyId = input.propertyId || lead.propertyId || null;
  let responsibleAgentId = input.responsibleAgentId || lead.agentId || null;
  let sourceViewing: typeof showings.$inferSelect | null = null;

  if (input.sourceViewingId) {
    const viewing = await requireAgencyViewing(db, agencyId, input.sourceViewingId);
    sourceViewing = viewing;
    if (normalizeViewingStatus(viewing.status) !== 'completed') {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'A source viewing must be completed before it can start an offer.',
      });
    }
    if (viewing.leadId && Number(viewing.leadId) !== input.leadId) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Source viewing belongs to a different lead.',
      });
    }
    listingId = listingId || viewing.listingId || null;
    propertyId = propertyId || viewing.propertyId || null;
    responsibleAgentId = responsibleAgentId || viewing.agentId || null;
  }

  if (listingId) await requireAgencyListing(db, agencyId, listingId);
  if (propertyId) await requireAgencyProperty(db, agencyId, propertyId);
  const responsibleAgent = responsibleAgentId
    ? await requireAgencyAgent(db, agencyId, responsibleAgentId)
    : lead.agentId
      ? await requireAgencyAgent(db, agencyId, lead.agentId)
      : null;

  if (!responsibleAgent) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Assign a responsible agency agent before opening offer work.',
    });
  }

  return {
    lead,
    sourceViewing,
    listingId,
    propertyId,
    responsibleAgent,
  };
}

async function createTransactionActivity(input: {
  db: AgencyDb;
  agencyId: number;
  transactionId: number;
  userId: number;
  eventType: string;
  description: string;
  metadata?: Record<string, unknown>;
}) {
  await input.db.insert(agencyTransactionActivity).values({
    agencyId: input.agencyId,
    transactionId: input.transactionId,
    actorUserId: input.userId,
    eventType: input.eventType,
    description: input.description,
    metadata: input.metadata || null,
  });
}

async function recomputeTransactionNextStep(db: AgencyDb, agencyId: number, transactionId: number) {
  const [condition] = await db
    .select()
    .from(agencyTransactionConditions)
    .where(
      and(
        eq(agencyTransactionConditions.agencyId, agencyId),
        eq(agencyTransactionConditions.transactionId, transactionId),
        inArray(agencyTransactionConditions.status, ['pending', 'in_progress', 'blocked'] as any),
      ),
    )
    .orderBy(agencyTransactionConditions.dueAt)
    .limit(1);

  const [milestone] = await db
    .select()
    .from(agencyTransactionMilestones)
    .where(
      and(
        eq(agencyTransactionMilestones.agencyId, agencyId),
        eq(agencyTransactionMilestones.transactionId, transactionId),
        inArray(agencyTransactionMilestones.status, ['pending', 'in_progress', 'blocked'] as any),
      ),
    )
    .orderBy(agencyTransactionMilestones.dueAt)
    .limit(1);

  const candidates = [
    condition
      ? {
          title: condition.title,
          dueAt: condition.dueAt,
          risk: condition.status === 'blocked' ? 'blocked' : 'watch',
        }
      : null,
    milestone
      ? {
          title: milestone.title,
          dueAt: milestone.dueAt,
          risk: milestone.status === 'blocked' ? 'blocked' : 'watch',
        }
      : null,
  ].filter(Boolean) as Array<{ title: string; dueAt?: string | null; risk: string }>;

  candidates.sort((a, b) => {
    const left = a.dueAt ? new Date(a.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
    const right = b.dueAt ? new Date(b.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
    return left - right;
  });

  const next = candidates[0] || null;
  const overdue = next?.dueAt ? new Date(next.dueAt).getTime() < Date.now() : false;
  const riskStatus = next ? (overdue ? 'at_risk' : next.risk) : 'on_track';

  await db
    .update(agencyTransactions)
    .set({
      nextAction: next?.title || 'Review transaction progress',
      nextDeadline: next?.dueAt || null,
      riskStatus: riskStatus as any,
      updatedAt: nowAsDbTimestamp(),
    })
    .where(
      and(eq(agencyTransactions.id, transactionId), eq(agencyTransactions.agencyId, agencyId)),
    );

  const [updated] = await db
    .select()
    .from(agencyTransactions)
    .where(and(eq(agencyTransactions.id, transactionId), eq(agencyTransactions.agencyId, agencyId)))
    .limit(1);

  return updated;
}

async function getDealWorkspaceRows(input: {
  db: AgencyDb;
  agencyId: number;
  limit: number;
  dealId?: number;
}) {
  const baseConditions = [eq(agencyDeals.agencyId, input.agencyId)];
  if (input.dealId) baseConditions.push(eq(agencyDeals.id, input.dealId));

  const rows = await input.db
    .select({
      deal: agencyDeals,
      lead: leads,
      listing: listings,
      property: properties,
      agent: agents,
    })
    .from(agencyDeals)
    .leftJoin(leads, eq(agencyDeals.leadId, leads.id))
    .leftJoin(listings, eq(agencyDeals.listingId, listings.id))
    .leftJoin(properties, eq(agencyDeals.propertyId, properties.id))
    .leftJoin(agents, eq(agencyDeals.responsibleAgentId, agents.id))
    .where(and(...baseConditions))
    .orderBy(desc(agencyDeals.updatedAt))
    .limit(input.limit);

  const dealIds = rows.map(row => row.deal.id);
  if (!dealIds.length) return [];

  const offerRows = await input.db
    .select()
    .from(agencyDealOfferVersions)
    .where(
      and(
        eq(agencyDealOfferVersions.agencyId, input.agencyId),
        inArray(agencyDealOfferVersions.dealId, dealIds),
      ),
    )
    .orderBy(asc(agencyDealOfferVersions.versionNumber));

  const transactionRows = await input.db
    .select()
    .from(agencyTransactions)
    .where(
      and(
        eq(agencyTransactions.agencyId, input.agencyId),
        inArray(agencyTransactions.dealId, dealIds),
      ),
    );
  const transactionIds = transactionRows.map(transaction => transaction.id);

  const [milestoneRows, conditionRows, partyRows, documentRows, activityRows] =
    transactionIds.length
      ? await Promise.all([
          input.db
            .select()
            .from(agencyTransactionMilestones)
            .where(
              and(
                eq(agencyTransactionMilestones.agencyId, input.agencyId),
                inArray(agencyTransactionMilestones.transactionId, transactionIds),
              ),
            )
            .orderBy(asc(agencyTransactionMilestones.sequence)),
          input.db
            .select()
            .from(agencyTransactionConditions)
            .where(
              and(
                eq(agencyTransactionConditions.agencyId, input.agencyId),
                inArray(agencyTransactionConditions.transactionId, transactionIds),
              ),
            )
            .orderBy(asc(agencyTransactionConditions.dueAt)),
          input.db
            .select()
            .from(agencyTransactionParties)
            .where(
              and(
                eq(agencyTransactionParties.agencyId, input.agencyId),
                inArray(agencyTransactionParties.transactionId, transactionIds),
              ),
            ),
          input.db
            .select()
            .from(agencyTransactionDocuments)
            .where(
              and(
                eq(agencyTransactionDocuments.agencyId, input.agencyId),
                inArray(agencyTransactionDocuments.transactionId, transactionIds),
              ),
            )
            .orderBy(desc(agencyTransactionDocuments.uploadedAt)),
          input.db
            .select()
            .from(agencyTransactionActivity)
            .where(
              and(
                eq(agencyTransactionActivity.agencyId, input.agencyId),
                inArray(agencyTransactionActivity.transactionId, transactionIds),
              ),
            )
            .orderBy(desc(agencyTransactionActivity.createdAt)),
        ])
      : [[], [], [], [], []];

  const offersByDeal = new Map<number, typeof offerRows>();
  offerRows.forEach(offer => {
    offersByDeal.set(offer.dealId, [...(offersByDeal.get(offer.dealId) || []), offer]);
  });

  const transactionByDeal = new Map<number, typeof agencyTransactions.$inferSelect>();
  transactionRows.forEach(transaction => {
    transactionByDeal.set(transaction.dealId, transaction);
  });
  const milestonesByTransaction = new Map<number, typeof milestoneRows>();
  milestoneRows.forEach(milestone => {
    milestonesByTransaction.set(milestone.transactionId, [
      ...(milestonesByTransaction.get(milestone.transactionId) || []),
      milestone,
    ]);
  });
  const conditionsByTransaction = new Map<number, typeof conditionRows>();
  conditionRows.forEach(condition => {
    conditionsByTransaction.set(condition.transactionId, [
      ...(conditionsByTransaction.get(condition.transactionId) || []),
      condition,
    ]);
  });
  const partiesByTransaction = new Map<number, typeof partyRows>();
  partyRows.forEach(party => {
    partiesByTransaction.set(party.transactionId, [
      ...(partiesByTransaction.get(party.transactionId) || []),
      party,
    ]);
  });
  const documentsByTransaction = new Map<number, typeof documentRows>();
  documentRows.forEach(document => {
    documentsByTransaction.set(document.transactionId, [
      ...(documentsByTransaction.get(document.transactionId) || []),
      document,
    ]);
  });
  const activityByTransaction = new Map<number, typeof activityRows>();
  activityRows.forEach(activity => {
    activityByTransaction.set(activity.transactionId, [
      ...(activityByTransaction.get(activity.transactionId) || []),
      activity,
    ]);
  });

  return rows.map(row => {
    const offersForDeal = offersByDeal.get(row.deal.id) || [];
    const latestOffer = offersForDeal[offersForDeal.length - 1] || null;
    const transaction = transactionByDeal.get(row.deal.id) || null;
    const transactionId = transaction?.id || 0;

    return {
      ...row.deal,
      acceptedAmount:
        row.deal.acceptedAmount == null ? null : decimalToNumber(row.deal.acceptedAmount),
      lead: mapDealLead(row.lead),
      listing: mapDealListing(row.listing),
      property: mapDealProperty(row.property),
      agent: mapDealAgent(row.agent),
      offers: offersForDeal.map(mapOfferVersion),
      latestOffer: latestOffer ? mapOfferVersion(latestOffer) : null,
      transaction: transaction
        ? {
            ...mapTransaction(transaction),
            milestones: (milestonesByTransaction.get(transactionId) || []).map(mapWorkItem),
            conditions: (conditionsByTransaction.get(transactionId) || []).map(mapWorkItem),
            parties: partiesByTransaction.get(transactionId) || [],
            documents: documentsByTransaction.get(transactionId) || [],
            activity: activityByTransaction.get(transactionId) || [],
          }
        : null,
    };
  });
}

export const __agencyDealEngineTestHooks = {
  calculateCommission,
  settlementStatusFromPayments,
  normalizeOfferTerms,
  workflowTemplates,
};

async function getAgencyListingSummary(db: AgencyDb, agencyId: number) {
  const scope = genericAgencyListingScopeCondition(agencyId);
  const scopedRows = await db
    .select({
      authoringStatus: listings.status,
      count: sql<number>`COUNT(*)`,
    })
    .from(listings)
    .leftJoin(agents, eq(listings.agentId, agents.id))
    .leftJoin(users, eq(listings.ownerId, users.id))
    .where(scope)
    .groupBy(listings.status);

  const [
    unassigned,
    inactiveAgent,
    readyToSubmit,
    missingMedia,
    published,
    privatePendingEdits,
    publicationMismatch,
  ] = await Promise.all([
    countRows(
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(listings)
        .leftJoin(agents, eq(listings.agentId, agents.id))
        .leftJoin(users, eq(listings.ownerId, users.id))
        .where(and(scope, isNull(listings.agentId))),
    ),
    countRows(
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(listings)
        .leftJoin(agents, eq(listings.agentId, agents.id))
        .leftJoin(users, eq(listings.ownerId, users.id))
        .where(
          and(
            scope,
            isNotNull(listings.agentId),
            sql`(${agents.status} IS NULL OR ${agents.status} <> 'approved')`,
          ),
        ),
    ),
    countRows(
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(listings)
        .leftJoin(agents, eq(listings.agentId, agents.id))
        .leftJoin(users, eq(listings.ownerId, users.id))
        .where(
          and(
            scope,
            inArray(listings.status, ['draft', 'rejected'] as any),
            sql`${listings.readinessScore} >= ${LISTING_SUBMISSION_READINESS_THRESHOLD}`,
          ),
        ),
    ),
    countRows(
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(listings)
        .leftJoin(agents, eq(listings.agentId, agents.id))
        .leftJoin(users, eq(listings.ownerId, users.id))
        .where(
          and(
            scope,
            sql`NOT EXISTS (
              SELECT 1
              FROM listing_media lm
              WHERE lm.listingId = ${listings.id}
            )`,
          ),
        ),
    ),
    countRows(
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(listings)
        .leftJoin(agents, eq(listings.agentId, agents.id))
        .leftJoin(users, eq(listings.ownerId, users.id))
        .where(
          and(
            scope,
            sql`EXISTS (
              SELECT 1
              FROM properties p
              WHERE p.sourceListingId = ${listings.id}
                AND p.status IN ('available', 'published')
            )`,
          ),
        ),
    ),
    countRows(
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(listings)
        .leftJoin(agents, eq(listings.agentId, agents.id))
        .leftJoin(users, eq(listings.ownerId, users.id))
        .where(
          and(
            scope,
            eq(listings.status, 'pending_review' as any),
            sql`EXISTS (
              SELECT 1
              FROM properties p
              WHERE p.sourceListingId = ${listings.id}
                AND p.status IN ('available', 'published')
            )`,
          ),
        ),
    ),
    countRows(
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(listings)
        .leftJoin(agents, eq(listings.agentId, agents.id))
        .leftJoin(users, eq(listings.ownerId, users.id))
        .where(
          and(
            scope,
            eq(listings.status, 'published' as any),
            sql`NOT EXISTS (
              SELECT 1
              FROM properties p
              WHERE p.sourceListingId = ${listings.id}
                AND p.status IN ('available', 'published')
            )`,
          ),
        ),
    ),
  ]);

  const byAuthoringStatus: Record<string, number> = {};
  for (const row of scopedRows) {
    byAuthoringStatus[String(row.authoringStatus || 'unknown')] = Number(row.count || 0);
  }

  return {
    byAuthoringStatus,
    unassigned,
    inactiveAgent,
    readyToSubmit,
    missingMedia,
    published,
    privatePendingEdits,
    publicationMismatch,
    needsAttention:
      unassigned +
      inactiveAgent +
      readyToSubmit +
      missingMedia +
      privatePendingEdits +
      publicationMismatch,
  };
}

async function countRows(query: PromiseLike<Array<{ count: unknown }>>) {
  const [row] = await query;
  return Number(row?.count || 0);
}

async function getAgencyMemberWorkload(input: {
  db: AgencyDb;
  agencyId: number;
  userId: number;
  agentId?: number | null;
}) {
  const { db, agencyId, userId, agentId } = input;
  const leadOwner = leadOwnerCondition(userId, agentId);
  const listingOwner = propertyOwnerCondition(userId, agentId);
  const canonicalListingOwner = canonicalListingOwnerCondition(userId, agentId);

  const [
    assignedActiveLeads,
    overdueFollowUps,
    activeLegacyProperties,
    pendingLegacyProperties,
    activeCanonicalListings,
    pendingCanonicalListings,
    upcomingViewings,
  ] = await Promise.all([
    countRows(
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(leads)
        .where(
          and(
            eq(leads.agencyId, agencyId),
            leadOwner,
            inArray(leads.status, ACTIVE_WORK_LEAD_STATUSES as any),
          ),
        ),
    ),
    countRows(
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(leads)
        .where(
          and(
            eq(leads.agencyId, agencyId),
            leadOwner,
            inArray(leads.status, ACTIVE_WORK_LEAD_STATUSES as any),
            sql`${leads.nextFollowUp} IS NOT NULL AND ${leads.nextFollowUp} < NOW()`,
          ),
        ),
    ),
    countRows(
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(properties)
        .where(
          and(
            listingOwner,
            isNull(properties.sourceListingId),
            inArray(properties.status, ACTIVE_WORK_LISTING_STATUSES as any),
          ),
        ),
    ),
    countRows(
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(properties)
        .where(
          and(
            listingOwner,
            isNull(properties.sourceListingId),
            inArray(properties.status, PENDING_WORK_LISTING_STATUSES as any),
          ),
        ),
    ),
    countRows(
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(listings)
        .leftJoin(agents, eq(listings.agentId, agents.id))
        .leftJoin(users, eq(listings.ownerId, users.id))
        .where(
          and(
            agencyListingScopeCondition(agencyId),
            canonicalListingOwner,
            inArray(listings.status, ACTIVE_CANONICAL_LISTING_STATUSES as any),
          ),
        ),
    ),
    countRows(
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(listings)
        .leftJoin(agents, eq(listings.agentId, agents.id))
        .leftJoin(users, eq(listings.ownerId, users.id))
        .where(
          and(
            agencyListingScopeCondition(agencyId),
            canonicalListingOwner,
            inArray(listings.status, PENDING_CANONICAL_LISTING_STATUSES as any),
          ),
        ),
    ),
    agentId
      ? countRows(
          db
            .select({ count: sql<number>`COUNT(*)` })
            .from(showings)
            .where(
              and(
                eq(showings.agentId, agentId),
                inArray(showings.status, ACTIVE_VIEWING_STATUSES as any),
                sql`${showings.scheduledAt} >= NOW()`,
              ),
            ),
        )
      : Promise.resolve(0),
  ]);

  const activeListings = activeLegacyProperties + activeCanonicalListings;
  const pendingListingWork = pendingLegacyProperties + pendingCanonicalListings;

  return {
    assignedActiveLeads,
    overdueFollowUps,
    activeListings,
    pendingListingWork,
    upcomingViewings,
    hasActiveWork:
      assignedActiveLeads +
        overdueFollowUps +
        activeListings +
        pendingListingWork +
        upcomingViewings >
      0,
  };
}

async function countAgencyAdmins(db: AgencyDb, agencyId: number) {
  return countRows(
    db
      .select({ count: sql<number>`COUNT(*)` })
      .from(users)
      .where(and(eq(users.agencyId, agencyId), eq(users.role, 'agency_admin'))),
  );
}

function membershipStatusForRow(input: { userRole: string | null; agentStatus?: string | null }) {
  if (input.userRole === 'visitor' || input.agentStatus === 'suspended') return 'suspended';
  if (ACTIVE_MEMBER_ROLES.has(String(input.userRole || ''))) return 'active';
  return 'inactive';
}

async function getAgencyTeamMembers(db: AgencyDb, agencyId: number) {
  const rows = await db
    .select({
      user: users,
      agent: agents,
    })
    .from(users)
    .leftJoin(agents, eq(users.id, agents.userId))
    .where(eq(users.agencyId, agencyId))
    .orderBy(desc(users.createdAt));

  // One canonical-membership lookup for the whole agency: the roster derives
  // its lifecycle truth from agency_agent_memberships rather than the legacy
  // users.role / agents.status heuristics.
  const membershipRows = await db
    .select()
    .from(agencyAgentMemberships)
    .where(eq(agencyAgentMemberships.agencyId, agencyId));
  const membershipByAgentId = new Map<number, typeof agencyAgentMemberships.$inferSelect>();
  for (const row of membershipRows) {
    membershipByAgentId.set(Number(row.agentId), row);
  }

  return Promise.all(
    rows.map(async ({ user, agent }) => {
      const workload = await getAgencyMemberWorkload({
        db,
        agencyId,
        userId: user.id,
        agentId: agent?.id || null,
      });

      const canonicalMembership = agent ? membershipByAgentId.get(Number(agent.id)) : undefined;
      const isCurrent = canonicalMembership
        ? isCurrentActiveAgencyMembership(canonicalMembership)
        : null;

      // Status precedence: the canonical membership row decides when one
      // exists; legacy users.role/agents.status only covers members whose
      // profile predates the membership authority (source reflects that).
      const membershipStatus =
        canonicalMembership && !isCurrent
          ? canonicalMembership.status === 'invited'
            ? 'invited'
            : canonicalMembership.status === 'suspended'
              ? 'suspended'
              : 'inactive'
          : membershipStatusForRow({
              userRole: user.role,
              agentStatus: agent?.status,
            });

      return {
        id: user.id,
        userId: user.id,
        name: getUserDisplayName(user),
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        isSubaccount: user.isSubaccount,
        membership: {
          status: membershipStatus,
          role: user.role,
          membershipRole: canonicalMembership?.role ?? null,
          governanceMode: canonicalMembership?.governanceMode ?? null,
          effectiveFrom: canonicalMembership?.effectiveFrom ?? null,
          effectiveTo: canonicalMembership?.effectiveTo ?? null,
          agencyId,
          source: canonicalMembership
            ? 'agency_agent_memberships'
            : agent
              ? 'none'
              : 'legacy_user_role',
          team: null,
          branch: null,
        },
        permissions: {
          canReceiveLeadAssignments:
            membershipStatus === 'active' &&
            Boolean(agent?.id) &&
            (canonicalMembership === undefined || isCurrent === true),
          canManageAgency: user.role === 'agency_admin' && membershipStatus === 'active',
          canAccessWorkspace:
            membershipStatus === 'active' &&
            (canonicalMembership === undefined || isCurrent === true),
        },
        workload,
        agentProfile: agent
          ? {
              ...agent,
              name: getAgentDisplayName(agent),
            }
          : null,
      };
    }),
  );
}

async function requireAgencyMemberUser(db: AgencyDb, agencyId: number, userId: number) {
  const [targetUser] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, userId), eq(users.agencyId, agencyId)))
    .limit(1);

  if (!targetUser) {
    throw new TRPCError({
      code: 'NOT_FOUND',
      message: 'User not found in your agency',
    });
  }

  return targetUser;
}

async function getApprovedAgentProfileForUser(db: AgencyDb, agencyId: number, userId: number) {
  const [agent] = await db
    .select()
    .from(agents)
    .where(
      and(eq(agents.userId, userId), eq(agents.agencyId, agencyId), eq(agents.status, 'approved')),
    )
    .limit(1);

  return agent || null;
}

async function getAgencyAccessStateForUser(
  db: AgencyDb,
  input: {
    user: ReturnType<typeof requireUser>;
    agency: typeof agencies.$inferSelect;
    profileConfigured: boolean;
    brandingConfigured: boolean;
  },
) {
  const agencyId = Number(input.user.agencyId || input.agency.id);
  const [billableAccount] = await db
    .select({ id: billableAccounts.id })
    .from(billableAccounts)
    .where(and(eq(billableAccounts.accountKind, 'agency'), eq(billableAccounts.agencyId, agencyId)))
    .limit(1);
  const base = {
    onboardingComplete: Boolean(input.profileConfigured && input.brandingConfigured),
    billingStatus: 'not_started' as AgencyBillingStatus,
    planKey: null as string | null,
    planAccessSource: 'none',
    degraded: false,
    fallbackReason: null as string | null,
    actionableReason: 'Subscription has not been started.',
    workspaceAccess: {
      listings: false,
      publishing: false,
      teamManagement: input.profileConfigured,
      reporting: false,
    },
  };

  const [canonical] = await db
    .select({
      subscription: subscriptions,
      plan: plans,
    })
    .from(subscriptions)
    .leftJoin(plans, eq(subscriptions.planId, plans.id))
    .where(
      billableAccount
        ? and(
            eq(subscriptions.billableAccountId, billableAccount.id),
            eq(subscriptions.ownerType, 'agency'),
            eq(subscriptions.ownerId, agencyId),
          )
        : sql`1 = 0`,
    )
    .limit(1);

  const commercialAccess = resolveAgencyCommercialAccess(
    canonical?.subscription || null,
    canonical?.plan || null,
  );

  if (canonical?.subscription) {
    base.billingStatus = commercialAccess.billingStatus;
    base.planKey = canonical.plan?.name || null;
    base.planAccessSource = 'subscriptions';
    base.actionableReason = commercialAccess.billingActive
      ? 'Access is active from the canonical subscription record.'
      : base.billingStatus === 'unavailable'
        ? 'The canonical subscription does not have an eligible agency plan.'
        : `Subscription status is ${base.billingStatus}.`;
  } else {
    base.billingStatus = 'not_started';
    base.planKey = null;
    base.planAccessSource = 'none';
    base.degraded = false;
    base.fallbackReason = 'No canonical subscription row found.';
    base.actionableReason = 'No canonical subscription exists for this agency.';
  }

  const billingActive = commercialAccess.billingActive;
  base.workspaceAccess = {
    listings: input.profileConfigured,
    publishing: billingActive && input.profileConfigured && input.brandingConfigured,
    teamManagement: input.profileConfigured,
    reporting: billingActive && input.profileConfigured,
  };

  if (!input.profileConfigured) {
    base.actionableReason = 'Agency profile must be completed first.';
  } else if (!input.brandingConfigured) {
    base.actionableReason = 'Agency branding must be configured before publishing.';
  } else if (!billingActive && base.billingStatus === 'expired') {
    base.actionableReason = 'Launch Access has expired. Renew it before publishing listings.';
  } else if (!billingActive && base.billingStatus !== 'unavailable') {
    base.actionableReason = `Billing status is ${base.billingStatus}; activate a subscription to unlock publishing.`;
  }

  return base;
}

/**
 * Overlay the canonical subscription status onto a public agency row.
 * The retired agencies.subscriptionStatus column is no longer synced for
 * Launch Access products, so public consumers must see the subscriptions
 * authority's answer instead of stale shadow data.
 */
async function withCanonicalAgencySubscriptionStatus<
  T extends { id: number; subscriptionStatus: string | null },
>(db: NonNullable<Awaited<ReturnType<typeof getDb>>>, agency: T): Promise<T> {
  const [billableAccount] = await db
    .select({ id: billableAccounts.id })
    .from(billableAccounts)
    .where(
      and(eq(billableAccounts.accountKind, 'agency'), eq(billableAccounts.agencyId, agency.id)),
    )
    .limit(1);
  const [canonical] = await db
    .select({ subscription: subscriptions, plan: plans })
    .from(subscriptions)
    .leftJoin(plans, eq(subscriptions.planId, plans.id))
    .where(
      billableAccount
        ? and(
            eq(subscriptions.billableAccountId, billableAccount.id),
            eq(subscriptions.ownerType, 'agency'),
            eq(subscriptions.ownerId, agency.id),
          )
        : sql`1 = 0`,
    )
    .limit(1);
  const commercialAccess = resolveAgencyCommercialAccess(
    canonical?.subscription || null,
    canonical?.plan || null,
  );

  return {
    ...agency,
    subscriptionStatus: commercialAccess.billingStatus,
  };
}

export const agencyRouter = router({
  /**
   * Server-computed daily brief + ranked next-actions for the agency
   * principal. Composes canonical signals (leads currency, publication
   * readiness, inventory pipeline) without per-member N+1 work.
   */
  getOperatingHome: agencyAdminProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) {
      throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
    }
    const user = requireUser(ctx);
    const agencyId = requireAgencyId(user);
    return getAgencyOperatingHome({ db: db as any, agencyId });
  }),

  getOnboardingStatus: agencyAdminProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) {
      throw new Error('Database not available');
    }

    const user = requireUser(ctx);
    const emptyJourney = deriveAgencyJourneyAccessState({
      hasAgency: false,
      profileConfigured: false,
      brandingConfigured: false,
      billingActivated: false,
      teamReady: false,
      subscriptionStatus: 'not_started',
    });
    const emptyState = {
      hasAgency: false,
      profileConfigured: false,
      brandingConfigured: false,
      billingActivated: false,
      teamReady: false,
      publicationReadiness: null,
      onboardingStep: 0,
      ...emptyJourney,
      teamMembersCount: 0,
      invitationsCount: 0,
      accessState: {
        onboardingComplete: false,
        billingStatus: 'not_started' as AgencyBillingStatus,
        planKey: null as string | null,
        planAccessSource: 'none',
        degraded: false,
        fallbackReason: 'No canonical subscription row found.',
        actionableReason: 'Create an agency profile before starting Launch Access.',
        workspaceAccess: {
          listings: false,
          publishing: false,
          teamManagement: false,
          reporting: false,
        },
      },
      agency: null as null | {
        id: number;
        name: string;
        slug: string;
        subscriptionStatus: string;
        subscriptionPlan: string;
        city: string | null;
        province: string | null;
      },
    };

    if (!user.agencyId) {
      return emptyState;
    }

    const [agency] = await db
      .select()
      .from(agencies)
      .where(eq(agencies.id, user.agencyId))
      .limit(1);

    if (!agency) {
      return emptyState;
    }

    const [branding] = await db
      .select({
        companyName: agencyBranding.companyName,
        primaryColor: agencyBranding.primaryColor,
        secondaryColor: agencyBranding.secondaryColor,
      })
      .from(agencyBranding)
      .where(eq(agencyBranding.agencyId, user.agencyId))
      .limit(1);

    const teamMembers = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.agencyId, user.agencyId), eq(users.isSubaccount, 1)));

    // Team truth counts CURRENT canonical memberships (agent → user), not
    // the isSubaccount population which retains suspended and removed
    // members.
    const agencyMembershipRows = await db
      .select({ agentId: agencyAgentMemberships.agentId, status: agencyAgentMemberships.status })
      .from(agencyAgentMemberships)
      .where(eq(agencyAgentMemberships.agencyId, user.agencyId));
    const activeMembershipUserIds = new Set<number>();
    for (const row of agencyMembershipRows) {
      if (!isCurrentActiveAgencyMembership(row)) continue;
      const [linked] = await db
        .select({ userId: agents.userId })
        .from(agents)
        .where(eq(agents.id, row.agentId))
        .limit(1);
      const linkedUserId = linked?.userId ? Number(linked.userId) : null;
      if (linkedUserId) activeMembershipUserIds.add(linkedUserId);
    }

    const pendingInvitations = await db
      .select({ id: invitations.id })
      .from(invitations)
      .where(and(eq(invitations.agencyId, user.agencyId), eq(invitations.status, 'pending')));

    const profileConfigured = Boolean(
      agency.name && agency.email && agency.city && agency.province,
    );
    const brandingConfigured = Boolean(
      branding?.companyName && branding?.primaryColor && branding?.secondaryColor,
    );
    const teamReady = activeMembershipUserIds.size > 0 || pendingInvitations.length > 0;
    const accessState = await getAgencyAccessStateForUser(db, {
      user,
      agency,
      profileConfigured,
      brandingConfigured,
    });
    const accessBillingActivated = isPaidSubscriptionEntitled(accessState.billingStatus as any);

    let onboardingStep = 0;
    if (profileConfigured) onboardingStep = 1;
    if (brandingConfigured) onboardingStep = 2;
    if (accessBillingActivated) onboardingStep = 3;
    if (teamReady) onboardingStep = 4;

    const { dashboardUnlocked, fullFeaturesUnlocked, recommendedNextStep } =
      deriveAgencyJourneyAccessState({
        hasAgency: true,
        profileConfigured,
        brandingConfigured,
        billingActivated: accessBillingActivated,
        teamReady,
        subscriptionStatus: accessState.billingStatus,
      });

    if (
      Number(user.onboardingStep || 0) !== onboardingStep ||
      Number(user.onboardingComplete || 0) !== (fullFeaturesUnlocked ? 1 : 0)
    ) {
      await db
        .update(users)
        .set({
          onboardingStep,
          onboardingComplete: fullFeaturesUnlocked ? 1 : 0,
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));
    }

    // Publication readiness: enumerate the full gate stack (verification,
    // profile, branding, subscription term, capacity) so the agency sees its
    // path to live inventory before authoring.
    const publicationReadiness = await evaluateAgencyPublicationReadiness(db, agency.id, {
      includeCapacityCount: true,
    });

    return {
      hasAgency: true,
      profileConfigured,
      brandingConfigured,
      billingActivated: accessBillingActivated,
      publicationReadiness,
      teamReady,
      onboardingStep,
      dashboardUnlocked,
      fullFeaturesUnlocked,
      recommendedNextStep,
      teamMembersCount: activeMembershipUserIds.size,
      invitationsCount: pendingInvitations.length,
      accessState,
      agency: {
        id: agency.id,
        name: agency.name,
        slug: agency.slug,
        subscriptionStatus: accessState.billingStatus,
        subscriptionPlan: accessState.planKey || 'unassigned',
        city: agency.city,
        province: agency.province,
      },
    };
  }),

  getAccessState: agencyAdminProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) {
      throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
    }

    const user = requireUser(ctx);
    if (!user.agencyId) {
      throw new TRPCError({
        code: 'FORBIDDEN',
        message: 'You must be part of an agency',
      });
    }

    const [agency] = await db
      .select()
      .from(agencies)
      .where(eq(agencies.id, user.agencyId))
      .limit(1);

    if (!agency) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Agency not found' });
    }

    const [branding] = await db
      .select({
        companyName: agencyBranding.companyName,
        primaryColor: agencyBranding.primaryColor,
        secondaryColor: agencyBranding.secondaryColor,
      })
      .from(agencyBranding)
      .where(eq(agencyBranding.agencyId, user.agencyId))
      .limit(1);

    const profileConfigured = Boolean(
      agency.name && agency.email && agency.city && agency.province,
    );
    const brandingConfigured = Boolean(
      branding?.companyName && branding?.primaryColor && branding?.secondaryColor,
    );

    return getAgencyAccessStateForUser(db, {
      user,
      agency,
      profileConfigured,
      brandingConfigured,
    });
  }),

  getBillingState: agencyAdminProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) {
      throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
    }

    const user = requireUser(ctx);
    if (!user.agencyId) {
      throw new TRPCError({
        code: 'FORBIDDEN',
        message: 'You must be part of an agency',
      });
    }

    const [agency] = await db
      .select()
      .from(agencies)
      .where(eq(agencies.id, user.agencyId))
      .limit(1);

    if (!agency) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Agency not found' });
    }

    const [branding] = await db
      .select({
        companyName: agencyBranding.companyName,
        primaryColor: agencyBranding.primaryColor,
        secondaryColor: agencyBranding.secondaryColor,
      })
      .from(agencyBranding)
      .where(eq(agencyBranding.agencyId, user.agencyId))
      .limit(1);

    const profileConfigured = Boolean(
      agency.name && agency.email && agency.city && agency.province,
    );
    const brandingConfigured = Boolean(
      branding?.companyName && branding?.primaryColor && branding?.secondaryColor,
    );
    const accessState = await getAgencyAccessStateForUser(db, {
      user,
      agency,
      profileConfigured,
      brandingConfigured,
    });

    const [agencyAccount] = await db
      .select({ id: billableAccounts.id })
      .from(billableAccounts)
      .where(
        and(
          eq(billableAccounts.accountKind, 'agency'),
          eq(billableAccounts.agencyId, user.agencyId),
        ),
      )
      .limit(1);
    const [canonicalSubscription] = await db
      .select({
        subscription: subscriptions,
        plan: plans,
      })
      .from(subscriptions)
      .leftJoin(plans, eq(subscriptions.planId, plans.id))
      .where(
        agencyAccount
          ? and(
              eq(subscriptions.billableAccountId, agencyAccount.id),
              eq(subscriptions.ownerType, 'agency'),
              eq(subscriptions.ownerId, Number(user.agencyId)),
            )
          : sql`1 = 0`,
      )
      .limit(1);

    const availablePlans = await db
      .select()
      .from(plans)
      .where(
        and(
          eq(plans.isActive, 1),
          or(eq(plans.segment, 'agency'), eq(plans.segment, 'enterprise'))!,
        ),
      )
      .orderBy(plans.sortOrder);

    return {
      agency: {
        id: agency.id,
        name: agency.name,
      },
      accessState,
      canonicalSubscription: canonicalSubscription || null,
      plans: availablePlans,
    };
  }),

  /**
   * Creates the one agency a verified prospective principal may bootstrap.
   * The persisted user row is locked so retries and concurrent requests cannot
   * create competing agencies for the same principal.
   */
  createOnboarding: protectedProcedure
    .input(
      z.object({
        basicInfo: z.object({
          name: z.string().min(2, 'Agency name must be at least 2 characters'),
          description: z.string().min(10, 'Description must be at least 10 characters'),
          email: z.string().email('Invalid email address'),
          phone: z.string().optional(),
          website: z.string().url().optional().or(z.literal('')),
          address: z.string().min(5, 'Address must be at least 5 characters'),
          city: z.string().min(2, 'City is required'),
          province: z.string().min(2, 'Province is required'),
        }),
        branding: z.object({
          logoUrl: z.string().optional(),
          primaryColor: z.string().regex(/^#[0-9A-F]{6}$/i, 'Invalid color format'),
          secondaryColor: z.string().regex(/^#[0-9A-F]{6}$/i, 'Invalid color format'),
          tagline: z.string().max(100, 'Tagline must be less than 100 characters').optional(),
          companyName: z.string().min(2, 'Company name is required'),
        }),
        teamEmails: z.array(z.string().trim().email()).optional().default([]),
        planId: z.number(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) {
        throw new Error('Database not available');
      }
      const authenticatedUser = requireUser(ctx);

      const result = await withDeadlockRetry(() =>
        db.transaction(async tx => {
          await tx.execute(sql`SELECT id FROM users WHERE id = ${authenticatedUser.id} FOR UPDATE`);
          const [principal] = await tx
            .select()
            .from(users)
            .where(eq(users.id, authenticatedUser.id))
            .limit(1);
          if (!principal) {
            throw new TRPCError({
              code: 'FORBIDDEN',
              message: 'Agency onboarding requires a valid principal account.',
            });
          }
          if (Number(principal.emailVerified) !== 1) {
            throw new TRPCError({
              code: 'PRECONDITION_FAILED',
              message: 'Verify your email before creating an agency.',
            });
          }
          if (principal.role !== 'agency_admin') {
            throw new TRPCError({
              code: 'FORBIDDEN',
              message: 'Only a registered agency principal can create an agency.',
            });
          }
          const normalizedTeamEmails = Array.from(
            new Set(
              input.teamEmails
                .map(email => email.trim().toLowerCase())
                .filter(Boolean)
                .filter(
                  email =>
                    email !==
                    String(principal.email || '')
                      .trim()
                      .toLowerCase(),
                ),
            ),
          );

          const linkedAgents = await tx
            .select({ id: agents.id, agencyId: agents.agencyId })
            .from(agents)
            .where(eq(agents.userId, principal.id));
          if (linkedAgents.length) {
            const memberships = await tx
              .select({ id: agencyAgentMemberships.id })
              .from(agencyAgentMemberships)
              .where(
                inArray(
                  agencyAgentMemberships.agentId,
                  linkedAgents.map(agent => agent.id),
                ),
              );
            throw new TRPCError({
              code: 'CONFLICT',
              message:
                memberships.length || linkedAgents.some(agent => agent.agencyId)
                  ? 'This account already has an agency membership and cannot create a new agency.'
                  : 'This account is already an agent identity and cannot become an agency principal through onboarding.',
            });
          }

          if (principal.agencyId) {
            const [[existingAgency], [existingBranding], [agencyAccount], [existingSubscription]] =
              await Promise.all([
                tx.select().from(agencies).where(eq(agencies.id, principal.agencyId)).limit(1),
                tx
                  .select()
                  .from(agencyBranding)
                  .where(eq(agencyBranding.agencyId, principal.agencyId))
                  .limit(1),
                tx
                  .select({ id: billableAccounts.id })
                  .from(billableAccounts)
                  .where(
                    and(
                      eq(billableAccounts.accountKind, 'agency'),
                      eq(billableAccounts.agencyId, principal.agencyId),
                    ),
                  )
                  .limit(1),
                tx
                  .select()
                  .from(subscriptions)
                  .where(
                    sql`EXISTS (
                SELECT 1
                FROM ${billableAccounts} account
                WHERE account.id = ${subscriptions.billableAccountId}
                  AND account.account_kind = 'agency'
                  AND account.agency_id = ${principal.agencyId}
              )`,
                  )
                  .limit(1),
              ]);
            if (
              !existingAgency ||
              !existingBranding ||
              !agencyAccount ||
              !existingSubscription ||
              !Number(existingSubscription.planId || 0)
            ) {
              throw new TRPCError({
                code: 'CONFLICT',
                message:
                  'This account is linked to an incomplete agency onboarding record. Contact support to resolve it.',
              });
            }
            return {
              agencyId: Number(existingAgency.id),
              slug: existingAgency.slug,
              subscriptionId: Number(existingSubscription.id),
              planId: Number(existingSubscription.planId || 0),
              alreadyCreated: true,
            };
          }

          const [plan] = await tx.select().from(plans).where(eq(plans.id, input.planId)).limit(1);
          if (!plan || Number(plan.isActive) !== 1 || plan.segment !== 'agency') {
            throw new TRPCError({
              code: 'PRECONDITION_FAILED',
              message: 'Select an active agency plan.',
            });
          }
          const commercialTerm = resolveCommercialTerm(plan);
          if (commercialTerm.kind === 'free_trial') {
            throw new TRPCError({
              code: 'PRECONDITION_FAILED',
              message:
                'Free agency trials are retired. Request Agency Launch Access and complete manual-EFT verification.',
            });
          }
          if (commercialTerm.kind === 'paid_launch_access') {
            if (
              getCommercialProductKey(plan) !== 'agency_launch_access' ||
              commercialTerm.durationDays !== 90 ||
              commercialTerm.autoRenews ||
              getConfiguredLaunchFeeMinor(plan) !== 99900
            ) {
              throw new TRPCError({
                code: 'PRECONDITION_FAILED',
                message:
                  'The selected agency Launch Access product is not configured with its approved terms.',
              });
            }
          } else {
            if (!['month', 'year'].includes(String(plan.interval))) {
              throw new TRPCError({
                code: 'PRECONDITION_FAILED',
                message: 'The selected agency plan has an unsupported billing interval.',
              });
            }
            if (getManualEftBillingAmount(plan, 'monthly') <= 0) {
              throw new TRPCError({
                code: 'PRECONDITION_FAILED',
                message: 'The selected agency plan has no valid manual-EFT price.',
              });
            }
          }
          const entitlementRows = await tx
            .select({
              featureKey: planEntitlements.featureKey,
              valueJson: planEntitlements.valueJson,
            })
            .from(planEntitlements)
            .where(eq(planEntitlements.planId, plan.id));
          const entitlements = Object.fromEntries(
            entitlementRows.map(row => [row.featureKey, row.valueJson]),
          );
          if (getEntitlementNumber(entitlements, 'max_active_listings', 0) <= 0) {
            throw new TRPCError({
              code: 'PRECONDITION_FAILED',
              message: 'The selected agency plan does not include listing publication capacity.',
            });
          }

          const existing = await tx
            .select()
            .from(agencies)
            .where(
              or(
                eq(agencies.name, input.basicInfo.name),
                eq(agencies.email, input.basicInfo.email),
              ),
            )
            .limit(1);
          if (existing.length) {
            throw new TRPCError({
              code: 'CONFLICT',
              message: 'Agency name or email already registered.',
            });
          }

          const slug = input.basicInfo.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '');
          const [slugExists] = await tx
            .select()
            .from(agencies)
            .where(eq(agencies.slug, slug))
            .limit(1);
          const finalSlug = slugExists ? `${slug}-${Date.now()}` : slug;
          const [agencyResult] = await tx.insert(agencies).values({
            name: input.basicInfo.name,
            slug: finalSlug,
            description: input.basicInfo.description,
            email: input.basicInfo.email,
            phone: input.basicInfo.phone || null,
            website: input.basicInfo.website || null,
            address: input.basicInfo.address,
            city: input.basicInfo.city,
            province: input.basicInfo.province,
            logo: input.branding.logoUrl || null,
            subscriptionPlan: 'free',
            subscriptionStatus: 'pending_payment',
            isVerified: 0,
          });
          const agencyId = Number(agencyResult.insertId);

          await tx.insert(agencyBranding).values({
            agencyId,
            primaryColor: input.branding.primaryColor,
            secondaryColor: input.branding.secondaryColor,
            companyName: input.branding.companyName,
            tagline: input.branding.tagline || null,
            logoUrl: input.branding.logoUrl || null,
            isEnabled: 1,
          });

          const principalPhone = input.basicInfo.phone?.trim();
          await tx
            .update(users)
            .set({
              agencyId,
              role: 'agency_admin',
              ...(principalPhone ? { phone: principalPhone } : {}),
              updatedAt: new Date(),
            })
            .where(eq(users.id, principal.id));

          const subscription = await setSubscriptionPlanForOwner({
            ownerType: 'agency',
            ownerId: agencyId,
            planId: plan.id,
            status: 'pending_payment',
            allowPendingPayment: commercialTerm.kind === 'paid_launch_access',
            metadata: {
              source: 'agency_onboarding',
              legacy_agency_subscription_status: 'pending_payment',
              commercial_term_kind: commercialTerm.kind,
              commercial_product_key: getCommercialProductKey(plan),
            },
            actorUserId: principal.id,
            db: tx,
          });
          if (!subscription) throw new Error('Unable to create the canonical agency subscription.');

          if (normalizedTeamEmails.length) {
            await tx.insert(invitations).values(
              normalizedTeamEmails.map(email => ({
                agencyId,
                email,
                invitedBy: principal.id,
                role: 'agent',
                token: randomBytes(32).toString('hex'),
                status: 'pending' as const,
                expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
              })),
            );
          }

          return {
            agencyId,
            slug: finalSlug,
            subscriptionId: subscription.id,
            planId: plan.id,
            alreadyCreated: false,
          };
        }),
      );

      if (!result.alreadyCreated) {
        await logAudit({
          userId: authenticatedUser.id,
          action: 'agency.create_onboarding',
          targetType: 'agency',
          targetId: result.agencyId,
          metadata: { planId: result.planId },
          req: ctx.req,
        });
      }

      return result;
    }),

  /**
  /**
   * Create a new agency (Super Admin only)
   */
  create: superAdminProcedure.input(createAgencySchema).mutation(async ({ input, ctx }) => {
    const db = await getDb();
    if (!db) {
      throw new Error('Database not available');
    }
    const user = requireUser(ctx);

    // Check if slug already exists
    const existing = await db.select().from(agencies).where(eq(agencies.slug, input.slug)).limit(1);
    if (existing.length > 0) {
      throw new Error('An agency with this slug already exists');
    }

    // Create agency
    const [result] = await db.insert(agencies).values({
      name: input.name,
      slug: input.slug,
      description: input.description || null,
      logo: input.logo || null,
      website: input.website || null,
      email: input.email || null,
      phone: input.phone || null,
      address: input.address || null,
      city: input.city || null,
      province: input.province || null,
      // A manually created agency has no canonical commercial state yet.
      // Claiming a retired 'trial' here contradicted the subscriptions
      // authority; pending_payment honestly reports outstanding activation.
      subscriptionPlan: 'free',
      subscriptionStatus: 'pending_payment',
      isVerified: 0,
    });

    // Audit log
    await logAudit({
      userId: user.id,
      action: 'agency.create',
      targetType: 'agency',
      targetId: Number(result.insertId),
      req: ctx.req,
    });

    // Fetch and return the created agency
    const [agency] = await db
      .select()
      .from(agencies)
      .where(eq(agencies.id, Number(result.insertId)));
    return agency;
  }),

  /**
   * Get all agencies with filters (Super Admin only)
   */
  list: superAdminProcedure.input(agencyFiltersSchema).query(async ({ input }) => {
    const db = await getDb();
    if (!db) {
      throw new Error('Database not available');
    }

    const where = buildAgencyListWhere(input);

    try {
      const results = await db
        .select()
        .from(agencies)
        .where(where)
        .orderBy(desc(agencies.createdAt))
        .limit(input.limit)
        .offset(input.offset);

      // Total for the same filters. This used to select a bare id column instead of COUNT(*),
      // so the total was one agency's id, not a count.
      const [countRow] = await db
        .select({ count: sql<number>`COUNT(*)` })
        .from(agencies)
        .where(where);

      return {
        agencies: results,
        total: Number(countRow?.count) || 0,
        limit: input.limit,
        offset: input.offset,
      };
    } catch (error) {
      console.error('[agency.list] query failed:', safeErrorSummary(error));
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Agencies could not be loaded',
        cause: error,
      });
    }
  }),

  /**
   * Get agency by ID (Public - for display). The commercial status is
   * derived from the canonical subscriptions authority rather than the
   * retired agencies billing columns, which are no longer kept in sync for
   * Launch Access products.
   */
  getById: publicProcedure.input(z.object({ id: z.number() })).query(async ({ input, ctx }) => {
    const db = await getDb();
    if (!db) {
      throw new Error('Database not available');
    }

    const user = ctx.user;
    const isPrivileged =
      user?.role === 'super_admin' ||
      (user?.role === 'agency_admin' && Number(user.agencyId) === Number(input.id));
    if (isPrivileged) {
      const [agency] = await db.select().from(agencies).where(eq(agencies.id, input.id)).limit(1);

      if (!agency) {
        throw new Error('Agency not found');
      }

      return withCanonicalAgencySubscriptionStatus(db, agency);
    }

    return findPublicAgencyById(db, input.id);
  }),

  /**
   * Get agency by slug (Public - for display). Commercial status is derived
   * from the canonical subscriptions authority (see getById).
   */
  getBySlug: publicProcedure.input(z.object({ slug: z.string() })).query(async ({ input, ctx }) => {
    const db = await getDb();
    if (!db) {
      throw new Error('Database not available');
    }

    const user = ctx.user;
    if (user?.role === 'super_admin') {
      const [agency] = await db
        .select()
        .from(agencies)
        .where(eq(agencies.slug, input.slug))
        .limit(1);
      if (!agency) {
        throw new Error('Agency not found');
      }
      return withCanonicalAgencySubscriptionStatus(db, agency);
    }
    if (user?.role === 'agency_admin' && Number(user.agencyId) > 0) {
      const [agency] = await db
        .select()
        .from(agencies)
        .where(and(eq(agencies.slug, input.slug), eq(agencies.id, Number(user.agencyId))))
        .limit(1);
      if (agency && Number(agency.id) === Number(user.agencyId)) {
        return withCanonicalAgencySubscriptionStatus(db, agency);
      }
    }

    return findPublicAgencyBySlug(db, input.slug);
  }),

  /**
   * Public Agency discovery directory. Only verified agencies with a current
   * canonical Agency Launch Access term are returned, with team membership
   * and coverage derived from enquiry-eligible current members.
   */
  listPublic: publicProcedure
    .input(
      z
        .object({
          canonicalPlaceId: z.string().regex(PLACE_ID_REGEX).optional(),
          q: z.string().max(120).optional(),
          service: z.enum(AGENCY_SERVICE_KEYS).optional(),
          propertySpecialisation: z.enum(AGENCY_PROPERTY_SPECIALISATION_KEYS).optional(),
        })
        .strict()
        .optional(),
    )
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message: 'Agency discovery is unavailable until the database is connected.',
        });
      }
      try {
        return await listPublicAgencies(db, input ?? {});
      } catch (error) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Agency discovery lookup failed.',
          cause: error,
        });
      }
    }),

  /**
   * Public Agency storefront by slug. Returns null when the agency is not
   * publicly eligible; no raw agency row crosses this anonymous boundary.
   */
  getPublicProfileBySlug: publicProcedure
    .input(z.object({ slug: z.string().min(1).max(255) }).strict())
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) return null;
      return findPublicAgencyBySlug(db, input.slug);
    }),

  getPublicInventoryForAgency: publicProcedure
    .input(z.object({ slug: z.string().min(1).max(255) }).strict())
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) return [];
      const agencyId = await findPublicAgencyIdBySlug(db, input.slug);
      return agencyId ? listPublicInventoryForAgency(db, agencyId) : [];
    }),

  getPublicInventoryPageForAgency: publicProcedure
    .input(
      z
        .object({
          slug: z.string().min(1).max(255),
          limit: z.number().int().min(1).max(24).default(6),
          cursor: z.number().int().positive().optional(),
          listingType: z.enum(['sale', 'rent']).optional(),
          propertyType: z.enum(PUBLIC_PROPERTY_TYPES).optional(),
          canonicalPlaceId: z.string().regex(PLACE_ID_REGEX).optional(),
          sort: z.enum(['newest', 'oldest']).default('newest'),
        })
        .strict(),
    )
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) return { items: [], nextCursor: null };
      const agencyId = await findPublicAgencyIdBySlug(db, input.slug);
      if (!agencyId) return { items: [], nextCursor: null };
      return pagePublicInventoryForAgency(db, agencyId, input);
    }),

  getPublicInventoryLocationsForAgency: publicProcedure
    .input(z.object({ slug: z.string().min(1).max(255) }).strict())
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) return [];
      const agencyId = await findPublicAgencyIdBySlug(db, input.slug);
      return agencyId ? listPublicInventoryLocationsForAgency(db, agencyId) : [];
    }),

  /**
   * Public, enabled agency branding for the agency microsite. Returns null when
   * the agency is not publicly eligible or has no enabled branding record, so
   * platform defaults are never presented as an agency's own positioning.
   */
  getPublicBrandingForAgency: publicProcedure
    .input(z.object({ slug: z.string().min(1).max(255) }).strict())
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) return null;
      return findPublicAgencyBrandingBySlug(db, input.slug);
    }),

  /**
   * Authenticated agency discovery management. Agency admins manage only
   * their own agency; super admins must identify the target agency explicitly.
   */
  getDiscoverySettings: agencyAdminProcedure
    .input(
      z
        .object({ agencyId: z.number().int().positive().optional() })
        .strict()
        .optional(),
    )
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Database not available',
        });
      }
      const agencyId = resolveManagedDiscoveryAgencyId(ctx, input?.agencyId);
      return getAgencyDiscoverySettings(db, agencyId);
    }),

  saveDiscoverySettings: agencyAdminProcedure
    .input(agencyDiscoverySettingsInputSchema)
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Database not available',
        });
      }
      const user = requireUser(ctx);
      const agencyId = resolveManagedDiscoveryAgencyId(ctx, input.agencyId);
      const result = await saveAgencyDiscoverySettings(db, agencyId, {
        profile: input.profile,
        coverage: input.coverage,
        services: input.services,
        propertySpecialisations: input.propertySpecialisations,
      });
      await logAudit({
        userId: user.id,
        action: 'agency.discovery_settings.update',
        targetType: 'agency',
        targetId: agencyId,
        req: ctx.req,
      });
      return result;
    }),

  /**
   * Update agency (Super Admin or Agency Admin for their own agency)
   */
  update: agencyAdminProcedure.input(updateAgencySchema).mutation(async ({ input, ctx }) => {
    const db = await getDb();
    if (!db) {
      throw new Error('Database not available');
    }
    const user = requireUser(ctx);

    const { id, ...updateData } = input;

    // Get the agency
    const [agency] = await db.select().from(agencies).where(eq(agencies.id, id)).limit(1);
    if (!agency) {
      throw new Error('Agency not found');
    }

    // Authorization check: super_admin can update any, agency_admin only their own
    if (user.role !== 'super_admin') {
      if (!user.agencyId || user.agencyId !== id) {
        throw new Error('You can only update your own agency');
      }
    }

    // Update agency
    await db
      .update(agencies)
      .set({
        ...updateData,
        updatedAt: new Date(),
      })
      .where(eq(agencies.id, id));

    // Audit log
    await logAudit({
      userId: user.id,
      action: 'agency.update',
      targetType: 'agency',
      targetId: id,
      req: ctx.req,
    });

    // Return updated agency
    const [updated] = await db.select().from(agencies).where(eq(agencies.id, id));
    return updated;
  }),

  /**
   * Delete agency (Super Admin only)
   */
  delete: superAdminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) {
        throw new Error('Database not available');
      }
      const user = requireUser(ctx);

      // Check if agency exists
      const [agency] = await db.select().from(agencies).where(eq(agencies.id, input.id)).limit(1);
      if (!agency) {
        throw new Error('Agency not found');
      }

      const [billableAccount] = await db
        .select({ id: billableAccounts.id })
        .from(billableAccounts)
        .where(
          and(eq(billableAccounts.accountKind, 'agency'), eq(billableAccounts.agencyId, input.id)),
        )
        .limit(1);
      if (billableAccount) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            'Agency cannot be deleted after billing has been initialized; retire the agency through the governed lifecycle first.',
        });
      }

      // Delete agency (cascade will handle related records)
      await db.delete(agencies).where(eq(agencies.id, input.id));

      // Audit log
      await logAudit({
        userId: user.id,
        action: 'agency.delete',
        targetType: 'agency',
        targetId: input.id,
        req: ctx.req,
      });

      return { success: true };
    }),

  /**
   * Verify agency (Super Admin only)
   */
  verify: superAdminProcedure
    .input(z.object({ id: z.number(), isVerified: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) {
        throw new Error('Database not available');
      }
      const user = requireUser(ctx);

      await db
        .update(agencies)
        .set({
          isVerified: input.isVerified ? 1 : 0,
          updatedAt: new Date(),
        })
        .where(eq(agencies.id, input.id));

      // Audit log
      await logAudit({
        userId: user.id,
        action: input.isVerified ? 'agency.verify' : 'agency.unverify',
        targetType: 'agency',
        targetId: input.id,
        req: ctx.req,
      });

      const [updated] = await db.select().from(agencies).where(eq(agencies.id, input.id));
      return updated;
    }),

  /**
   * Get agency dashboard statistics
   */
  getDashboardStats: agencyAdminProcedure.query(async ({ ctx }) => {
    if (!ctx.user.agencyId) {
      throw new TRPCError({ code: 'FORBIDDEN', message: 'An agency membership is required' });
    }
    try {
      return await getAgencyDashboardStats(ctx.user.agencyId);
    } catch (error) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: 'Agency dashboard statistics are unavailable',
        cause: error,
      });
    }
  }),

  /**
   * Get agency performance data for charts
   */
  getPerformanceData: agencyAdminProcedure
    .input(z.object({ months: z.number().default(6) }).optional())
    .query(async ({ ctx, input }) => {
      if (!ctx.user.agencyId) {
        throw new TRPCError({ code: 'FORBIDDEN', message: 'An agency membership is required' });
      }
      try {
        return await getAgencyPerformanceData(ctx.user.agencyId, input?.months || 6);
      } catch (error) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message: 'Agency performance data is unavailable',
          cause: error,
        });
      }
    }),

  /**
   * Get recent leads for agency dashboard
   */
  getRecentLeads: agencyAdminProcedure
    .input(z.object({ limit: z.number().default(5) }).optional())
    .query(async ({ ctx, input }) => {
      const user = requireUser(ctx);
      if (!user.agencyId) {
        throw new Error('You must be part of an agency');
      }
      return await getAgencyRecentLeads(user.agencyId, input?.limit || 5);
    }),

  /**
   * Get agency-owned leads for operational follow-up.
   */
  getLeads: agentProcedure
    .input(
      z
        .object({
          status: z.union([leadStatusSchema, z.literal('all')]).default('all'),
          agentId: z.number().int().positive().optional(),
          unassignedOnly: z.boolean().optional(),
          overdueOnly: z.boolean().optional(),
          limit: z.number().int().min(1).max(200).default(50),
        })
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      if (!user.agencyId) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'You must be part of an agency',
        });
      }

      const [agency] = await db
        .select({ isVerified: agencies.isVerified })
        .from(agencies)
        .where(eq(agencies.id, user.agencyId))
        .limit(1);
      if (Number(agency?.isVerified || 0) !== 1) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'Only verified agencies can access operational leads.',
        });
      }

      const filters = input || { status: 'all' as const, limit: 50 };
      const conditions: SQL[] = [eq(leads.agencyId, user.agencyId)];

      if (user.role === 'agent') {
        const [agent] = await db
          .select({ id: agents.id })
          .from(agents)
          .where(and(eq(agents.userId, user.id), eq(agents.status, 'approved')))
          .limit(1);
        if (!agent) {
          throw new TRPCError({ code: 'FORBIDDEN', message: 'Approved agent profile required.' });
        }
        const currentMembership = await resolveCurrentAgencyMembershipForAgent(
          db,
          Number(agent.id),
        );
        if (!currentMembership || Number(currentMembership.agencyId) !== Number(user.agencyId)) {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'A current agency membership is required to access agency leads.',
          });
        }
        conditions.push(eq(leads.agentId, agent.id));
      }

      if (filters.status && filters.status !== 'all') {
        conditions.push(eq(leads.status, filters.status));
      }

      if (filters.agentId) {
        conditions.push(eq(leads.agentId, filters.agentId));
      }

      if (filters.unassignedOnly) {
        conditions.push(isNull(leads.agentId));
      }

      if (filters.overdueOnly) {
        const overdueBefore = new Date().toISOString().slice(0, 19).replace('T', ' ');
        conditions.push(
          and(
            isNotNull(leads.nextFollowUp),
            lt(leads.nextFollowUp, overdueBefore),
            inArray(leads.status, ['new', 'contacted', 'qualified', 'viewing_scheduled', 'offer_sent'] as any),
          )!,
        );
      }

      const rows = await db
        .select({
          lead: leads,
          property: properties,
          agent: agents,
          firstResponseOverdue: firstResponseOverdueSql(),
          firstOutreachOverdue: firstOutreachOverdueSql(),
        })
        .from(leads)
        .leftJoin(properties, eq(leads.propertyId, properties.id))
        .leftJoin(
          agents,
          and(eq(leads.agentId, agents.id), eq(agents.agencyId, user.agencyId)),
        )
        .where(and(...conditions))
        .orderBy(desc(leads.createdAt))
        .limit(filters.limit);

      const commercialContexts = await loadCommercialLeadContexts(
        db,
        commercialLeadContextCandidateIds(rows.map(({ lead }) => lead)),
      );

      return rows.map(({ lead, property, agent, firstResponseOverdue, firstOutreachOverdue }) => ({
        ...decorateLeadForWorkspace(lead, {
          firstResponseOverdue: Boolean(firstResponseOverdue),
          firstOutreachOverdue: Boolean(firstOutreachOverdue),
        }),
        agent: agent
          ? {
              id: agent.id,
              userId: agent.userId,
              name:
                agent.displayName ||
                [agent.firstName, agent.lastName].filter(Boolean).join(' ').trim() ||
                'Assigned agent',
              email: agent.email,
              phone: agent.phone,
            }
          : null,
        property: property
          ? {
              id: property.id,
              title: property.title,
              city: property.city,
              province: property.province,
              price: Number(property.price || 0),
              status: property.status,
            }
          : null,
        commercial: commercialContexts.get(lead.id) || null,
      }));
    }),

  /**
   * Update agency-owned lead status.
   */
  updateLeadStatus: agentProcedure
    .input(
      z.object({
        leadId: z.number().int().positive(),
        status: leadStatusSchema,
        notes: z.string().trim().max(1000).optional(),
        lostReason: z.string().trim().max(1000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      if (!user.agencyId) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'You must be part of an agency',
        });
      }
      const agencyId = requireAgencyId(user);
      const lead = await requireAgencyLead(db, user, input.leadId);
      const needsOfferReadiness =
        input.status !== lead.status &&
        (input.status === 'offer_sent' ||
          (input.status === 'converted' && lead.status !== 'offer_sent'));
      const offerReadiness = needsOfferReadiness
        ? await requireAgentLeadOfferReadiness(db, lead)
        : null;
      validateLeadTransition(lead, input.status, {
        lostReason: input.lostReason,
        qualificationConfirmed: Boolean(offerReadiness?.readiness.affordabilityConfirmed),
      });
      const now = nowAsDbTimestamp();

      await db
        .update(leads)
        .set({
          status: input.status,
          updatedAt: now,
          nextAction:
            input.status === 'lost' || input.status === 'converted' || input.status === 'closed'
              ? null
              : lead.nextAction ||
                getNextLeadAction({ ...lead, status: input.status, nextAction: null } as any),
          ...leadStatusTimestamps(lead, input.status, now, { lostReason: input.lostReason }),
        })
        .where(and(eq(leads.id, input.leadId), eq(leads.agencyId, user.agencyId)));

      await db.insert(leadActivities).values({
        leadId: input.leadId,
        userId: user.id,
        type: 'status_change',
        description:
          input.notes ||
          (input.status === 'lost'
            ? `Agency status changed to lost: ${input.lostReason}`
            : `Agency status changed to ${input.status}`),
      });

      await logAudit({
        userId: user.id,
        action: 'agency.lead_status_update',
        targetType: 'lead',
        targetId: input.leadId,
        metadata: {
          agencyId: user.agencyId,
          previousStatus: lead.status,
          nextStatus: input.status,
        },
        req: ctx.req,
      });

      return { success: true };
    }),

  getLeadDetail: agentProcedure
    .input(z.object({ leadId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const agencyId = requireAgencyId(user);
      const lead = await requireAgencyLead(db, user, input.leadId);
      const commercial =
        commercialLeadContextCandidateIds([lead]).length > 0
          ? await loadCommercialLeadContext(db, lead.id)
          : null;

      const [property] = lead.propertyId
        ? await db.select().from(properties).where(eq(properties.id, lead.propertyId)).limit(1)
        : [];
      const [agent] = lead.agentId
        ? await db
            .select()
            .from(agents)
            .where(and(eq(agents.id, lead.agentId), eq(agents.agencyId, agencyId)))
            .limit(1)
        : [];

      const [firstResponseState] = await db
        .select({
          firstResponseOverdue: firstResponseOverdueSql(),
          firstOutreachOverdue: firstOutreachOverdueSql(),
        })
        .from(leads)
        .where(and(eq(leads.id, input.leadId), eq(leads.agencyId, agencyId)))
        .limit(1);

      const activities = await db
        .select()
        .from(leadActivities)
        .where(eq(leadActivities.leadId, input.leadId))
        .orderBy(desc(leadActivities.createdAt))
        .limit(50);

      const viewingRows = await db
        .select({
          showing: showings,
          agent: agents,
        })
        .from(showings)
        .leftJoin(agents, and(eq(showings.agentId, agents.id), eq(agents.agencyId, agencyId)))
        .where(eq(showings.leadId, input.leadId))
        .orderBy(desc(showings.scheduledAt))
        .limit(20);

      return {
        ...decorateLeadForWorkspace(lead, {
          firstResponseOverdue: Boolean(firstResponseState?.firstResponseOverdue),
          firstOutreachOverdue: Boolean(firstResponseState?.firstOutreachOverdue),
        }),
        property: property
          ? {
              id: property.id,
              title: property.title,
              city: property.city,
              province: property.province,
              price: Number(property.price || 0),
              status: property.status,
            }
          : null,
        commercial,
        agent: agent
          ? {
              id: agent.id,
              userId: agent.userId,
              name:
                agent.displayName ||
                [agent.firstName, agent.lastName].filter(Boolean).join(' ').trim() ||
                'Assigned agent',
              email: agent.email,
              phone: agent.phone,
            }
          : null,
        activities: activities.map(decorateLeadActivity),
        viewings: viewingRows.map(row => ({
          ...row.showing,
          agent: row.agent
            ? {
                id: row.agent.id,
                name:
                  row.agent.displayName ||
                  [row.agent.firstName, row.agent.lastName].filter(Boolean).join(' ').trim() ||
                  'Assigned agent',
                email: row.agent.email,
              }
            : null,
        })),
      };
    }),

  assignLead: agencyAdminProcedure
    .input(
      z.object({
        leadId: z.number().int().positive(),
        agentId: z.number().int().positive().nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      if (!user.agencyId) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'You must be part of an agency',
        });
      }
      const agencyId = requireAgencyId(user);

      const lead = await requireAgencyLead(db, user, input.leadId);
      const assignedAgent = input.agentId
        ? await requireAgencyAgent(db, user.agencyId, input.agentId)
        : null;
      if (assignedAgent?.userId) {
        await requireAgentCanReceiveAssignedLeads(Number(assignedAgent.userId));
      }
      const now = nowAsDbTimestamp();

      await db
        .update(leads)
        .set({
          agentId: assignedAgent?.id || null,
          assignedTo: assignedAgent?.userId || null,
          assignedAt: assignedAgent ? now : null,
          updatedAt: now,
        })
        .where(and(eq(leads.id, input.leadId), eq(leads.agencyId, user.agencyId)));

      await db.insert(leadActivities).values({
        leadId: input.leadId,
        userId: user.id,
        type: 'note',
        description: assignedAgent
          ? `Assigned to ${
              assignedAgent.displayName ||
              [assignedAgent.firstName, assignedAgent.lastName].filter(Boolean).join(' ').trim() ||
              assignedAgent.email ||
              `agent #${assignedAgent.id}`
            }.`
          : 'Lead assignment cleared.',
      });

      // The assignee learns about the assignment the same way public capture
      // notifies agents — otherwise new work lands silently in their inbox.
      if (assignedAgent?.userId) {
        await db.insert(notifications).values({
          userId: Number(assignedAgent.userId),
          type: 'lead_assigned',
          title: 'Lead assigned to you',
          content: `${user.name || 'An agency admin'} assigned you ${lead.name || 'a new lead'}.`,
          data: JSON.stringify({ leadId: input.leadId }),
          isRead: 0,
        });
      }

      await logAudit({
        userId: user.id,
        action: 'agency.lead_assignment_update',
        targetType: 'lead',
        targetId: input.leadId,
        metadata: {
          agencyId: user.agencyId,
          previousAgentId: lead.agentId,
          nextAgentId: assignedAgent?.id || null,
        },
        req: ctx.req,
      });

      return { success: true };
    }),

  addLeadNote: agentProcedure
    .input(
      z.object({
        leadId: z.number().int().positive(),
        note: z.string().trim().min(1).max(2000),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const agencyId = requireAgencyId(user);
      const lead = await requireAgencyLead(db, user, input.leadId);
      const now = nowAsDbTimestamp();
      const author = user.email || `user #${user.id}`;
      const noteEntry = `[${now}] ${author}: ${input.note}`;

      await db
        .update(leads)
        .set({
          notes: lead.notes ? `${lead.notes}\n${noteEntry}` : noteEntry,
          updatedAt: now,
        })
        .where(and(eq(leads.id, input.leadId), eq(leads.agencyId, agencyId)));

      await db.insert(leadActivities).values({
        leadId: input.leadId,
        userId: user.id,
        type: 'note',
        description: input.note,
      });

      return { success: true };
    }),

  recordLeadContactAttempt: agentProcedure
    .input(
      z
        .object({
          leadId: z.number().int().positive(),
          channel: leadContactChannelSchema,
          outcome: leadContactOutcomeSchema,
          summary: z.string().trim().min(1).max(2000),
          nextAction: z.string().trim().min(1).max(255),
          nextFollowUp: z.string().trim().min(1).optional().nullable(),
        })
        .superRefine((input, context) => {
          if (input.outcome === 'follow_up_required' && !input.nextFollowUp) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['nextFollowUp'],
              message: 'Schedule the required follow-up.',
            });
          }
        }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }
      const user = requireUser(ctx);
      const agencyId = requireAgencyId(user);
      const lead = await requireAgencyLead(db, user, input.leadId);
      const parsedFollowUp = input.nextFollowUp ? new Date(input.nextFollowUp) : null;
      if (parsedFollowUp && Number.isNaN(parsedFollowUp.getTime())) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Follow-up date is invalid.' });
      }
      const nextFollowUp = parsedFollowUp
        ? toDbTimestampRequired(parsedFollowUp)
        : input.nextFollowUp === null
          ? null
          : lead.nextFollowUp;
      const connected = isTwoWayContactOutcome(input.outcome);
      const recordedAt = sql`NOW()`;
      const nextAction = input.nextAction;

      await db.transaction(async (tx: any) => {
        await tx
          .update(leads)
          .set({
            nextFollowUp,
            nextAction,
            ...(connected
              ? {
                  firstRespondedAt: lead.firstRespondedAt || recordedAt,
                  lastContactedAt: recordedAt,
                }
              : {}),
            updatedAt: recordedAt,
          })
          .where(and(eq(leads.id, lead.id), eq(leads.agencyId, agencyId)));
        await tx.insert(leadActivities).values({
          leadId: lead.id,
          userId: user.id,
          type: 'contact_attempt',
          description: input.summary,
          metadata: JSON.stringify({
            channel: input.channel,
            outcome: input.outcome,
            previousStatus: lead.status,
            status: lead.status,
            nextAction,
            nextFollowUp,
          }),
        });
      });

      await logAudit({
        userId: user.id,
        action: 'agency.lead_contact_attempt_recorded',
        targetType: 'lead',
        targetId: lead.id,
        metadata: {
          agencyId,
          channel: input.channel,
          outcome: input.outcome,
          previousStatus: lead.status,
          status: lead.status,
        },
        req: ctx.req,
      });

      return { success: true, status: lead.status, nextAction };
    }),

  setLeadFollowUp: agentProcedure
    .input(
      z.object({
        leadId: z.number().int().positive(),
        nextFollowUp: z.string().min(1),
        note: z.string().trim().max(1000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const agencyId = requireAgencyId(user);
      const lead = await requireAgencyLead(db, user, input.leadId);
      const parsedDate = new Date(input.nextFollowUp);

      if (Number.isNaN(parsedDate.getTime())) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Follow-up date is invalid.',
        });
      }

      const followUp = toDbTimestampRequired(parsedDate);
      const now = nowAsDbTimestamp();

      await db
        .update(leads)
        .set({
          nextFollowUp: followUp,
          nextAction: input.note || 'Complete scheduled buyer follow-up',
          updatedAt: now,
        })
        .where(and(eq(leads.id, input.leadId), eq(leads.agencyId, agencyId)));

      await db.insert(leadActivities).values({
        leadId: input.leadId,
        userId: user.id,
        type: 'note',
        description: input.note || `Follow-up scheduled for ${followUp}.`,
      });

      await logAudit({
        userId: user.id,
        action: 'agency.lead_follow_up_set',
        targetType: 'lead',
        targetId: input.leadId,
        metadata: {
          agencyId,
          previousFollowUp: lead.nextFollowUp,
          nextFollowUp: followUp,
        },
        req: ctx.req,
      });

      return { success: true };
    }),

  completeLeadFollowUp: agentProcedure
    .input(
      z.object({
        leadId: z.number().int().positive(),
        note: z.string().trim().min(1).max(1000),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const agencyId = requireAgencyId(user);
      const lead = await requireAgencyLead(db, user, input.leadId);
      const now = nowAsDbTimestamp();

      await db
        .update(leads)
        .set({
          nextFollowUp: null,
          nextAction: input.note,
          updatedAt: now,
        })
        .where(and(eq(leads.id, input.leadId), eq(leads.agencyId, agencyId)));

      await db.insert(leadActivities).values({
        leadId: input.leadId,
        userId: user.id,
        type: 'note',
        description: `Follow-up completed. ${input.note}`,
        metadata: JSON.stringify({ kind: 'follow_up_completion', outcome: input.note }),
      });

      return { success: true };
    }),

  scheduleLeadViewing: agentProcedure
    .input(
      z.object({
        leadId: z.number().int().positive(),
        agentId: z.number().int().positive().optional(),
        listingId: z.number().int().positive().optional(),
        propertyId: z.number().int().positive().optional(),
        scheduledAt: z.string().min(1),
        durationMinutes: z.number().int().min(15).max(240).default(45),
        status: z.enum(['requested', 'awaiting_confirmation', 'confirmed']).default('confirmed'),
        location: z.string().trim().max(500).optional(),
        instructions: z.string().trim().max(1000).optional(),
        notes: z.string().trim().max(1000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      if (!user.agencyId) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'You must be part of an agency',
        });
      }
      const agencyId = requireAgencyId(user);

      const lead = await requireAgencyLead(db, user, input.leadId);
      // Commercial enquiries have a dedicated workflow. Check that boundary
      // immediately after tenant-scoped lead authority, before ordinary agent
      // assignment or generic inventory resolution can affect the outcome.
      const inventory = await resolveViewingInventory({
        db,
        agencyId,
        lead,
        listingId: input.listingId,
        propertyId: input.propertyId,
      });
      const showingDate = assertViewingDateAllowed(input.scheduledAt);

      const showingAgentId = input.agentId || lead.agentId;
      if (!showingAgentId) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Assign an agency agent before scheduling a viewing.',
        });
      }

      const showingAgent = await requireAgencyAgent(db, agencyId, showingAgentId);
      const scheduledAt = toDbTimestampRequired(showingDate);
      const now = nowAsDbTimestamp();

      let showingId = 0;
      await db.transaction(async tx => {
        // Serialize viewing creation against every other lead transition. The
        // preflight read above is only for authorization and inventory
        // resolution; the transition decision must use the locked row.
        const [lockedLead] = await tx
          .select()
          .from(leads)
          .where(and(eq(leads.id, lead.id), eq(leads.agencyId, agencyId)))
          .for('update')
          .limit(1);
        if (!lockedLead) {
          throw new TRPCError({ code: 'NOT_FOUND', message: 'Lead not found' });
        }
        validateLeadTransition(lockedLead, 'viewing_scheduled');
        const [result] = await tx.insert(showings).values({
          listingId: inventory.listingId,
          propertyId: inventory.propertyId,
          leadId: lead.id,
          agentId: showingAgent.id,
          scheduledAt,
          status: input.status,
          createdByUserId: user.id,
          prospectIdentityId: lockedLead.prospectIdentityId,
          visitorName: lockedLead.name,
          durationMinutes: input.durationMinutes,
          notes: serializeViewingNotes({
            notes: input.notes,
            location: input.location,
            instructions: input.instructions,
          }),
        });
        showingId = Number(result.insertId || 0);

        await tx
          .update(leads)
          .set({
            agentId: showingAgent.id,
            assignedTo: showingAgent.userId || lockedLead.assignedTo,
            assignedAt: lockedLead.assignedAt || now,
            status: 'viewing_scheduled',
            updatedAt: now,
            ...leadStatusTimestamps(lockedLead, 'viewing_scheduled', now),
          })
          .where(and(eq(leads.id, input.leadId), eq(leads.agencyId, agencyId)));

        await tx.insert(leadActivities).values({
          leadId: lockedLead.id,
          userId: user.id,
          type: 'meeting',
          description: `Viewing ${input.status} for ${scheduledAt}.`,
        });
      });

      await createViewingNotification({
        db,
        userId: showingAgent.userId,
        event: 'viewing_booked',
        title: input.status === 'confirmed' ? 'Viewing confirmed' : 'Viewing needs confirmation',
        content: `${lead.name} is scheduled for ${scheduledAt}.`,
        showingId,
        agencyId,
        dedupeKey: `viewing:${showingId}:created`,
      });

      await logAudit({
        userId: user.id,
        action: 'agency.lead_viewing_scheduled',
        targetType: 'lead',
        targetId: input.leadId,
        metadata: {
          agencyId,
          showingId,
          scheduledAt,
          agentId: showingAgent.id,
        },
        req: ctx.req,
      });

      return { success: true, showingId };
    }),

  getViewings: agentProcedure
    .input(
      z
        .object({
          status: viewingFilterStatusSchema.default('upcoming'),
          agentId: z.number().int().positive().optional(),
          listingId: z.number().int().positive().optional(),
          propertyId: z.number().int().positive().optional(),
          search: z.string().trim().max(120).optional(),
          dateFrom: z.string().trim().optional(),
          dateTo: z.string().trim().optional(),
          limit: z.number().int().min(1).max(200).default(50),
          offset: z.number().int().min(0).default(0),
        })
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
      const filters = input || { status: 'upcoming' as const, limit: 50, offset: 0 };

      if (filters.agentId) {
        await requireAgencyAgent(db, agencyId, filters.agentId);
      }
      if (filters.listingId) {
        await requireAgencyListing(db, agencyId, filters.listingId);
      }
      if (filters.propertyId) {
        await requireAgencyProperty(db, agencyId, filters.propertyId);
      }

      const viewings = await listAgencyViewings({
        db,
        agencyId,
        status: filters.status,
        agentId: filters.agentId,
        listingId: filters.listingId,
        propertyId: filters.propertyId,
        search: filters.search,
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        limit: filters.limit,
        offset: filters.offset,
      });

      return {
        viewings,
        limit: filters.limit,
        offset: filters.offset,
      };
    }),

  getViewingDetail: agentProcedure
    .input(z.object({ viewingId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
      const showing = await requireAgencyViewing(db, agencyId, input.viewingId);
      const [viewing] = await listAgencyViewings({
        db,
        agencyId,
        viewingId: input.viewingId,
        status: 'all',
        limit: 1,
      });

      const activities = showing.leadId
        ? await db
            .select()
            .from(leadActivities)
            .where(eq(leadActivities.leadId, showing.leadId))
            .orderBy(desc(leadActivities.createdAt))
            .limit(30)
        : [];

      return {
        ...viewing,
        activities: activities.map(decorateLeadActivity),
        lifecycle: {
          allowedNextStatuses: VIEWING_TRANSITIONS[normalizeViewingStatus(showing.status)] || [],
        },
      };
    }),

  createViewing: agentProcedure
    .input(
      z.object({
        leadId: z.number().int().positive(),
        listingId: z.number().int().positive().optional(),
        propertyId: z.number().int().positive().optional(),
        agentId: z.number().int().positive(),
        scheduledAt: z.string().min(1),
        durationMinutes: z.number().int().min(15).max(240).default(45),
        status: z
          .enum(['requested', 'awaiting_confirmation', 'confirmed'])
          .default('awaiting_confirmation'),
        location: z.string().trim().max(500).optional(),
        instructions: z.string().trim().max(1000).optional(),
        notes: z.string().trim().max(1000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const agencyId = requireAgencyId(user);
      const lead = await requireAgencyLead(db, user, input.leadId);
      // Keep Commercial enquiries on their dedicated workflow before looking
      // up an ordinary assignee or inventory for a generic viewing.
      const inventory = await resolveViewingInventory({
        db,
        agencyId,
        lead,
        listingId: input.listingId,
        propertyId: input.propertyId,
      });
      const showingAgent = await requireAgencyAgent(db, agencyId, input.agentId);
      const showingDate = assertViewingDateAllowed(input.scheduledAt);
      const scheduledAt = toDbTimestampRequired(showingDate);
      const now = nowAsDbTimestamp();

      validateLeadTransition(lead, 'viewing_scheduled');
      let viewingId = 0;
      await db.transaction(async tx => {
        const [result] = await tx.insert(showings).values({
          listingId: inventory.listingId,
          propertyId: inventory.propertyId,
          leadId: lead.id,
          agentId: showingAgent.id,
          scheduledAt,
          status: input.status,
          createdByUserId: user.id,
          prospectIdentityId: lead.prospectIdentityId,
          visitorName: lead.name,
          durationMinutes: input.durationMinutes,
          notes: serializeViewingNotes({
            notes: input.notes,
            location: input.location,
            instructions: input.instructions,
          }),
        });
        viewingId = Number(result.insertId || 0);

        await tx
          .update(leads)
          .set({
            agentId: showingAgent.id,
            assignedTo: showingAgent.userId || lead.assignedTo,
            assignedAt: lead.assignedAt || now,
            status: 'viewing_scheduled',
            updatedAt: now,
            ...leadStatusTimestamps(lead, 'viewing_scheduled', now),
          })
          .where(and(eq(leads.id, input.leadId), eq(leads.agencyId, agencyId)));

        await tx.insert(leadActivities).values({
          leadId: input.leadId,
          userId: user.id,
          type: 'meeting',
          description: `Viewing ${input.status} for ${scheduledAt}.`,
        });
      });

      await createViewingNotification({
        db,
        userId: showingAgent.userId,
        event: 'viewing_booked',
        title: input.status === 'confirmed' ? 'Viewing confirmed' : 'Viewing needs confirmation',
        content: `${lead.name} is scheduled for ${scheduledAt}.`,
        showingId: viewingId,
        agencyId,
        dedupeKey: `viewing:${viewingId}:created`,
      });

      await logAudit({
        userId: user.id,
        action: 'agency.viewing_created',
        targetType: 'showing',
        targetId: viewingId,
        metadata: {
          agencyId,
          leadId: lead.id,
          listingId: inventory.listingId,
          propertyId: inventory.propertyId,
          agentId: showingAgent.id,
          scheduledAt,
          status: input.status,
        },
        req: ctx.req,
      });

      return { success: true, viewingId };
    }),

  updateViewingStatus: agentProcedure
    .input(
      z.object({
        viewingId: z.number().int().positive(),
        status: viewingStatusSchema,
        note: z.string().trim().max(1000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
      const viewing = await requireAgencyViewing(db, agencyId, input.viewingId);
      const currentStatus = normalizeViewingStatus(viewing.status);
      if (currentStatus === input.status) {
        return { success: true, idempotent: true };
      }

      assertViewingTransitionAllowed(viewing.status, input.status);
      const now = nowAsDbTimestamp();

      await db.transaction(async tx => {
        await tx
          .update(showings)
          .set({
            status: input.status,
            updatedAt: now,
          })
          .where(eq(showings.id, input.viewingId));

        if (viewing.leadId) {
          await tx.insert(leadActivities).values({
            leadId: viewing.leadId,
            userId: user.id,
            type: input.status === 'completed' ? 'meeting' : 'status_change',
            description: input.note || `Viewing moved to ${input.status}.`,
          });
        }
      });

      await createViewingNotification({
        db,
        userId: viewing.agentId
          ? (await requireAgencyAgent(db, agencyId, viewing.agentId)).userId
          : null,
        event: `viewing_${input.status}`,
        title: `Viewing ${input.status.replace(/_/g, ' ')}`,
        content: input.note || `Viewing #${input.viewingId} moved to ${input.status}.`,
        showingId: input.viewingId,
        agencyId,
        dedupeKey: `viewing:${input.viewingId}:status:${input.status}`,
      });

      await logAudit({
        userId: user.id,
        action: 'agency.viewing_status_update',
        targetType: 'showing',
        targetId: input.viewingId,
        metadata: {
          agencyId,
          previousStatus: currentStatus,
          nextStatus: input.status,
        },
        req: ctx.req,
      });

      return { success: true };
    }),

  rescheduleViewing: agentProcedure
    .input(
      z.object({
        viewingId: z.number().int().positive(),
        scheduledAt: z.string().min(1),
        durationMinutes: z.number().int().min(15).max(240).optional(),
        status: z
          .enum(['rescheduled', 'awaiting_confirmation', 'confirmed'])
          .default('rescheduled'),
        note: z.string().trim().max(1000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
      const viewing = await requireAgencyViewing(db, agencyId, input.viewingId);
      const currentStatus = normalizeViewingStatus(viewing.status);
      const nextStatus = input.status;
      assertViewingTransitionAllowed(viewing.status, 'rescheduled');
      if (nextStatus !== 'rescheduled') {
        assertViewingTransitionAllowed('rescheduled', nextStatus);
      }
      const scheduledAt = toDbTimestampRequired(assertViewingDateAllowed(input.scheduledAt));
      const durationMinutes = input.durationMinutes || viewing.durationMinutes;
      const now = nowAsDbTimestamp();
      if (
        viewing.scheduledAt === scheduledAt &&
        Number(viewing.durationMinutes || 30) === Number(durationMinutes || 30) &&
        currentStatus === nextStatus
      ) {
        return { success: true, idempotent: true };
      }

      const notes = appendViewingRescheduleHistory(viewing.notes, {
        previousScheduledAt: viewing.scheduledAt || null,
        nextScheduledAt: scheduledAt,
        previousStatus: currentStatus,
        nextStatus,
        rescheduledAt: now,
        rescheduledByUserId: user.id,
        note: input.note || null,
      });

      await db.transaction(async tx => {
        await tx
          .update(showings)
          .set({
            scheduledAt,
            durationMinutes,
            status: nextStatus,
            notes,
            updatedAt: now,
          })
          .where(eq(showings.id, input.viewingId));

        if (viewing.leadId) {
          await tx.insert(leadActivities).values({
            leadId: viewing.leadId,
            userId: user.id,
            type: 'meeting',
            description:
              input.note ||
              `Viewing rescheduled from ${viewing.scheduledAt || 'unscheduled'} to ${scheduledAt}.`,
          });
        }
      });

      await createViewingNotification({
        db,
        userId: viewing.agentId
          ? (await requireAgencyAgent(db, agencyId, viewing.agentId)).userId
          : null,
        event: 'viewing_rescheduled',
        title:
          nextStatus === 'confirmed' ? 'Viewing rescheduled and confirmed' : 'Viewing rescheduled',
        content: input.note || `Viewing moved to ${scheduledAt}.`,
        showingId: input.viewingId,
        agencyId,
        dedupeKey: `viewing:${input.viewingId}:rescheduled:${scheduledAt}:${nextStatus}`,
      });

      await logAudit({
        userId: user.id,
        action: 'agency.viewing_rescheduled',
        targetType: 'showing',
        targetId: input.viewingId,
        metadata: {
          agencyId,
          previousScheduledAt: viewing.scheduledAt,
          nextScheduledAt: scheduledAt,
          previousStatus: currentStatus,
          nextStatus,
        },
        req: ctx.req,
      });

      return { success: true };
    }),

  reassignViewing: agentProcedure
    .input(
      z.object({
        viewingId: z.number().int().positive(),
        agentId: z.number().int().positive(),
        note: z.string().trim().max(1000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      requireAgencyManager(user);
      const agencyId = requireAgencyId(user);
      const viewing = await requireAgencyViewing(db, agencyId, input.viewingId);
      const assignedAgent = await requireAgencyAgent(db, agencyId, input.agentId);
      const now = nowAsDbTimestamp();

      if (['completed', 'cancelled'].includes(normalizeViewingStatus(viewing.status))) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Completed or cancelled viewings cannot be reassigned.',
        });
      }

      if (Number(viewing.agentId) === Number(assignedAgent.id)) {
        return { success: true, idempotent: true };
      }

      await db.transaction(async tx => {
        await tx
          .update(showings)
          .set({
            agentId: assignedAgent.id,
            updatedAt: now,
          })
          .where(eq(showings.id, input.viewingId));

        if (viewing.leadId) {
          await tx
            .update(leads)
            .set({
              agentId: assignedAgent.id,
              assignedTo: assignedAgent.userId || null,
              assignedAt: now,
              updatedAt: now,
            })
            .where(and(eq(leads.id, viewing.leadId), eq(leads.agencyId, agencyId)));

          await tx.insert(leadActivities).values({
            leadId: viewing.leadId,
            userId: user.id,
            type: 'note',
            description:
              input.note || `Viewing reassigned to ${getAgentDisplayName(assignedAgent)}.`,
          });
        }
      });

      await createViewingNotification({
        db,
        userId: assignedAgent.userId,
        event: 'viewing_reassigned',
        title: 'Viewing reassigned',
        content: input.note || `Viewing #${input.viewingId} has been assigned to you.`,
        showingId: input.viewingId,
        agencyId,
        dedupeKey: `viewing:${input.viewingId}:reassigned:${assignedAgent.id}`,
      });

      await logAudit({
        userId: user.id,
        action: 'agency.viewing_reassigned',
        targetType: 'showing',
        targetId: input.viewingId,
        metadata: {
          agencyId,
          previousAgentId: viewing.agentId,
          nextAgentId: assignedAgent.id,
        },
        req: ctx.req,
      });

      return { success: true };
    }),

  submitViewingFeedback: agentProcedure
    .input(
      z.object({
        viewingId: z.number().int().positive(),
        feedback: viewingFeedbackInputSchema,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
      const viewing = await requireAgencyViewing(db, agencyId, input.viewingId);
      if (normalizeViewingStatus(viewing.status) !== 'completed') {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Feedback can only be captured after a completed viewing.',
        });
      }

      let followUp: string | null = null;
      if (input.feedback.followUpDate) {
        const followUpDate = new Date(input.feedback.followUpDate);
        if (Number.isNaN(followUpDate.getTime())) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: 'Follow-up date is invalid.' });
        }
        followUp = toDbTimestampRequired(followUpDate);
      }

      const feedback = serializeViewingFeedback(input.feedback, user.id);
      const now = nowAsDbTimestamp();

      await db.transaction(async tx => {
        await tx
          .update(showings)
          .set({
            feedback,
            updatedAt: now,
          })
          .where(eq(showings.id, input.viewingId));

        if (viewing.leadId) {
          await tx.insert(leadActivities).values({
            leadId: viewing.leadId,
            userId: user.id,
            type: 'note',
            description: `Viewing feedback captured: ${
              input.feedback.recommendedNextAction || 'review next action'
            }.`,
          });

          if (followUp) {
            await tx
              .update(leads)
              .set({
                nextFollowUp: followUp,
                updatedAt: now,
              })
              .where(and(eq(leads.id, viewing.leadId), eq(leads.agencyId, agencyId)));
          }
        }
      });

      await logAudit({
        userId: user.id,
        action: 'agency.viewing_feedback_saved',
        targetType: 'showing',
        targetId: input.viewingId,
        metadata: {
          agencyId,
          recommendedNextAction: input.feedback.recommendedNextAction || null,
          followUpDate: input.feedback.followUpDate || null,
        },
        req: ctx.req,
      });

      return { success: true };
    }),

  getDealWorkspace: agentProcedure
    .input(
      z
        .object({
          dealId: z.number().int().positive().optional(),
          limit: z.number().int().min(1).max(100).default(50),
        })
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
      return await getDealWorkspaceRows({
        db,
        agencyId,
        limit: input?.limit || 50,
        dealId: input?.dealId,
      });
    }),

  createDeal: agentProcedure.input(createDealInputSchema).mutation(async ({ ctx, input }) => {
    const db = await getDb();
    if (!db) {
      throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
    }

    const user = requireUser(ctx);
    const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
    const context = await resolveDealContext({
      db,
      agencyId,
      user,
      leadId: input.leadId,
      sourceViewingId: input.sourceViewingId,
      listingId: input.listingId,
      propertyId: input.propertyId,
      responsibleAgentId: input.responsibleAgentId,
    });

    if (['lost', 'closed'].includes(String(context.lead.status || ''))) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Closed or lost leads cannot start new offer work.',
      });
    }

    let dealId = 0;
    let offerVersionId: number | null = null;
    const stage = input.terms ? 'draft_offer' : 'interest';
    const nextAction = input.terms ? 'Submit offer to seller decision' : 'Draft offer terms';
    const nextDeadline = input.terms?.offerExpiry
      ? parseOptionalDbTimestamp(input.terms.offerExpiry)
      : null;

    await db.transaction(async tx => {
      const [dealInsert] = await tx.insert(agencyDeals).values({
        agencyId,
        leadId: context.lead.id,
        listingId: context.listingId,
        propertyId: context.propertyId,
        sourceViewingId: context.sourceViewing?.id || null,
        responsibleAgentId: context.responsibleAgent.id,
        transactionType: input.transactionType,
        stage,
        interestStatus: input.interestStatus,
        riskStatus: input.interestStatus === 'not_interested' ? 'cancelled' : 'on_track',
        nextAction,
        nextDeadline,
        createdByUserId: user.id,
        updatedByUserId: user.id,
      } as any);
      dealId = insertResultId(dealInsert);

      if (input.terms) {
        const [offerInsert] = await tx.insert(agencyDealOfferVersions).values(
          offerVersionInsertValues({
            agencyId,
            dealId,
            versionNumber: 1,
            actor: input.transactionType === 'rental' ? 'tenant' : 'buyer',
            eventType: 'initial_offer',
            status: 'draft',
            terms: input.terms,
            userId: user.id,
          }) as any,
        );
        offerVersionId = insertResultId(offerInsert);
      }

      await tx.insert(leadActivities).values({
        leadId: context.lead.id,
        userId: user.id,
        type: 'note',
        description:
          input.notes ||
          `Deal opened from ${context.sourceViewing ? 'completed viewing' : 'agency lead'} with ${input.interestStatus.replace(/_/g, ' ')} interest.`,
      });
    });

    await logAudit({
      userId: user.id,
      action: 'agency.deal_created',
      targetType: 'agency_deal',
      targetId: dealId,
      metadata: {
        agencyId,
        leadId: context.lead.id,
        sourceViewingId: context.sourceViewing?.id || null,
        offerVersionId,
      },
      req: ctx.req,
    });

    return { success: true, dealId, offerVersionId };
  }),

  createOfferVersion: agentProcedure
    .input(createOfferVersionInputSchema)
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
      const deal = await requireAgencyDeal(db, agencyId, input.dealId);
      const existingTransaction = await getExistingTransactionForDeal(db, agencyId, deal.id);
      if (existingTransaction) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message:
            'This deal already has an accepted transaction. Add transaction updates instead.',
        });
      }

      const nextDeadline = input.terms.offerExpiry
        ? parseOptionalDbTimestamp(input.terms.offerExpiry)
        : deal.nextDeadline;
      let versionNumber = 0;
      let offerVersionId = 0;

      await db.transaction(async tx => {
        const [lockedDeal] = await tx
          .select({ id: agencyDeals.id })
          .from(agencyDeals)
          .where(and(eq(agencyDeals.id, deal.id), eq(agencyDeals.agencyId, agencyId)))
          .for('update')
          .limit(1);
        if (!lockedDeal) {
          throw new TRPCError({ code: 'NOT_FOUND', message: 'Deal not found' });
        }
        versionNumber = await getNextOfferVersionNumber(tx, agencyId, deal.id);

        let leadStatusChangedFrom: string | null = null;
        if (input.status === 'submitted' && deal.leadId) {
          const [lead] = await tx
            .select()
            .from(leads)
            .where(and(eq(leads.id, deal.leadId), eq(leads.agencyId, agencyId)))
            .for('update')
            .limit(1);
          if (!lead) {
            throw new TRPCError({ code: 'NOT_FOUND', message: 'Lead not found' });
          }

          if (lead.status !== 'offer_sent') {
            const offerReadiness = await requireAgentLeadOfferReadiness(tx, lead);
            validateLeadTransition(lead, 'offer_sent', {
              qualificationConfirmed: offerReadiness.readiness.affordabilityConfirmed,
            });
            const now = nowAsDbTimestamp();
            await tx
              .update(leads)
              .set({
                status: 'offer_sent',
                updatedAt: now,
                ...leadStatusTimestamps(lead, 'offer_sent', now),
              })
              .where(and(eq(leads.id, lead.id), eq(leads.agencyId, agencyId)));
            leadStatusChangedFrom = String(lead.status);
          }
        }

        if (versionNumber > 1 && input.eventType.includes('counter')) {
          await tx
            .update(agencyDealOfferVersions)
            .set({ status: 'countered', updatedAt: nowAsDbTimestamp() } as any)
            .where(
              and(
                eq(agencyDealOfferVersions.agencyId, agencyId),
                eq(agencyDealOfferVersions.dealId, deal.id),
                inArray(agencyDealOfferVersions.status, ['submitted', 'under_review'] as any),
              ),
            );
        }

        const [offerInsert] = await tx.insert(agencyDealOfferVersions).values(
          offerVersionInsertValues({
            agencyId,
            dealId: deal.id,
            versionNumber,
            parentOfferVersionId: input.parentOfferVersionId,
            actor: input.actor,
            eventType: input.eventType,
            status: input.status,
            terms: input.terms,
            userId: user.id,
          }) as any,
        );
        offerVersionId = insertResultId(offerInsert);

        await tx
          .update(agencyDeals)
          .set({
            stage: input.status === 'draft' ? 'draft_offer' : 'negotiation',
            nextAction:
              input.status === 'draft' ? 'Submit offer version' : 'Review negotiation response',
            nextDeadline,
            updatedByUserId: user.id,
            updatedAt: nowAsDbTimestamp(),
          } as any)
          .where(and(eq(agencyDeals.id, deal.id), eq(agencyDeals.agencyId, agencyId)));

        if (deal.leadId) {
          await tx.insert(leadActivities).values({
            leadId: deal.leadId,
            userId: user.id,
            type: leadStatusChangedFrom ? 'status_change' : 'note',
            description: leadStatusChangedFrom
              ? `Lead moved from ${leadStatusChangedFrom} to offer_sent when Offer V${versionNumber} was submitted.`
              : input.note ||
                `Offer V${versionNumber} recorded: ${input.eventType.replace(/_/g, ' ')}.`,
          });
        }
      });

      await logAudit({
        userId: user.id,
        action: 'agency.offer_version_created',
        targetType: 'agency_deal_offer_version',
        targetId: offerVersionId,
        metadata: { agencyId, dealId: deal.id, versionNumber, eventType: input.eventType },
        req: ctx.req,
      });

      return { success: true, offerVersionId, versionNumber };
    }),

  submitOfferVersion: agentProcedure
    .input(submitOfferInputSchema)
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
      const { offer, deal } = await requireAgencyOfferVersion(db, agencyId, input.offerVersionId);
      if (!['draft', 'countered'].includes(String(offer.status || ''))) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Only draft or countered offer versions can be submitted.',
        });
      }

      const now = nowAsDbTimestamp();
      let leadStatusChangedFrom: string | null = null;
      await db.transaction(async tx => {
        const [lockedDeal] = await tx
          .select({ id: agencyDeals.id })
          .from(agencyDeals)
          .where(and(eq(agencyDeals.id, deal.id), eq(agencyDeals.agencyId, agencyId)))
          .for('update')
          .limit(1);
        if (!lockedDeal) {
          throw new TRPCError({ code: 'NOT_FOUND', message: 'Deal not found' });
        }
        const [submittedOffer] = await tx
          .select()
          .from(agencyDealOfferVersions)
          .where(
            and(
              eq(agencyDealOfferVersions.id, offer.id),
              eq(agencyDealOfferVersions.agencyId, agencyId),
              eq(agencyDealOfferVersions.dealId, deal.id),
            ),
          )
          .for('update')
          .limit(1);
        if (!submittedOffer) {
          throw new TRPCError({ code: 'NOT_FOUND', message: 'Offer version not found' });
        }
        if (!['draft', 'countered'].includes(String(submittedOffer.status || ''))) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Only draft or countered offer versions can be submitted.',
          });
        }

        if (deal.leadId) {
          const [lead] = await tx
            .select()
            .from(leads)
            .where(and(eq(leads.id, deal.leadId), eq(leads.agencyId, agencyId)))
            .for('update')
            .limit(1);
          if (!lead) {
            throw new TRPCError({ code: 'NOT_FOUND', message: 'Lead not found' });
          }

          if (lead.status !== 'offer_sent') {
            const offerReadiness = await requireAgentLeadOfferReadiness(tx, lead);
            validateLeadTransition(lead, 'offer_sent', {
              qualificationConfirmed: offerReadiness.readiness.affordabilityConfirmed,
            });
            await tx
              .update(leads)
              .set({
                status: 'offer_sent',
                updatedAt: now,
                ...leadStatusTimestamps(lead, 'offer_sent', now),
              })
              .where(and(eq(leads.id, lead.id), eq(leads.agencyId, agencyId)));
            leadStatusChangedFrom = String(lead.status);
          }
        }

        await tx
          .update(agencyDealOfferVersions)
          .set({ status: 'submitted', submittedAt: now, updatedAt: now } as any)
          .where(
            and(
              eq(agencyDealOfferVersions.id, submittedOffer.id),
              eq(agencyDealOfferVersions.agencyId, agencyId),
            ),
          );
        await tx
          .update(agencyDeals)
          .set({
            stage: 'submitted',
            nextAction: 'Record seller decision or counter-offer',
            nextDeadline: submittedOffer.offerExpiry,
            updatedByUserId: user.id,
            updatedAt: now,
          } as any)
          .where(and(eq(agencyDeals.id, deal.id), eq(agencyDeals.agencyId, agencyId)));
        if (deal.leadId) {
          await tx.insert(leadActivities).values({
            leadId: deal.leadId,
            userId: user.id,
            type: leadStatusChangedFrom ? 'status_change' : 'note',
            description: leadStatusChangedFrom
              ? `Lead moved from ${leadStatusChangedFrom} to offer_sent when Offer V${submittedOffer.versionNumber} was submitted.`
              : input.note || `Offer V${submittedOffer.versionNumber} submitted for decision.`,
          });
        }
      });

      await logAudit({
        userId: user.id,
        action: 'agency.offer_submitted',
        targetType: 'agency_deal_offer_version',
        targetId: offer.id,
        metadata: { agencyId, dealId: deal.id, offerExpiry: offer.offerExpiry || null },
        req: ctx.req,
      });

      return { success: true };
    }),

  acceptOfferVersion: agentProcedure
    .input(acceptOfferInputSchema)
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
      const { offer, deal } = await requireAgencyOfferVersion(db, agencyId, input.offerVersionId);
      const existingTransaction = await getExistingTransactionForDeal(db, agencyId, deal.id);
      if (existingTransaction) {
        return {
          success: true,
          idempotent: true,
          transactionId: existingTransaction.id,
          dealId: deal.id,
        };
      }

      if (!['submitted', 'under_review'].includes(String(offer.status || ''))) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Only submitted or under-review offer versions can be accepted.',
        });
      }

      const acceptedAmount = decimalToNumber(offer.amount);
      const commission = calculateCommission({
        acceptedAmount,
        basis: input.commissionBasis,
        percentage: input.commissionPercentage,
        fixedAmount: input.commissionFixedAmount,
        agencySharePercentage: input.agencySharePercentage,
        referralSplit: input.referralSplit,
        otherDeductions: input.otherDeductions,
      });
      const template = workflowTemplates(deal.transactionType as DealTransactionType);
      const now = nowAsDbTimestamp();
      let transactionId = 0;
      let idempotentAcceptance = false;
      let lockedLead: typeof leads.$inferSelect | null = null;

      await db.transaction(async tx => {
        // Serialize acceptance on the deal row. The preflight read above is
        // advisory; concurrent acceptors must re-check the unique transaction
        // authority while holding the same lock before mutating offer state.
        const [lockedDeal] = await tx
          .select({ id: agencyDeals.id })
          .from(agencyDeals)
          .where(and(eq(agencyDeals.id, deal.id), eq(agencyDeals.agencyId, agencyId)))
          .for('update')
          .limit(1);
        if (!lockedDeal) {
          throw new TRPCError({ code: 'NOT_FOUND', message: 'Deal not found' });
        }
        const [existingTransactionInLock] = await tx
          .select({ id: agencyTransactions.id })
          .from(agencyTransactions)
          .where(
            and(eq(agencyTransactions.dealId, deal.id), eq(agencyTransactions.agencyId, agencyId)),
          )
          .limit(1);
        if (existingTransactionInLock) {
          transactionId = Number(existingTransactionInLock.id);
          idempotentAcceptance = true;
          return;
        }

        if (deal.leadId) {
          const [lead] = await tx
            .select()
            .from(leads)
            .where(and(eq(leads.id, deal.leadId), eq(leads.agencyId, agencyId)))
            .for('update')
            .limit(1);
          if (!lead) {
            throw new TRPCError({ code: 'NOT_FOUND', message: 'Lead not found' });
          }
          lockedLead = lead;
          if (lead.status !== 'offer_sent' && lead.status !== 'converted') {
            await requireAgentLeadOfferReadiness(tx, lead);
            validateLeadTransition(lead, 'converted');
          }
        }

        await tx
          .update(agencyDealOfferVersions)
          .set({ status: 'superseded', updatedAt: now } as any)
          .where(
            and(
              eq(agencyDealOfferVersions.agencyId, agencyId),
              eq(agencyDealOfferVersions.dealId, deal.id),
              ne(agencyDealOfferVersions.id, offer.id),
              inArray(agencyDealOfferVersions.status, [
                'draft',
                'submitted',
                'under_review',
                'countered',
              ] as any),
            ),
          );
        await tx
          .update(agencyDealOfferVersions)
          .set({ status: 'accepted', decidedAt: now, updatedAt: now } as any)
          .where(
            and(
              eq(agencyDealOfferVersions.id, offer.id),
              eq(agencyDealOfferVersions.agencyId, agencyId),
            ),
          );

        const firstDeadline = template.milestones.find(milestone => milestone[4] !== 'completed');
        const [transactionInsert] = await tx.insert(agencyTransactions).values({
          agencyId,
          dealId: deal.id,
          leadId: deal.leadId,
          listingId: deal.listingId,
          propertyId: deal.propertyId,
          responsibleAgentId: deal.responsibleAgentId,
          acceptedOfferVersionId: offer.id,
          transactionType: deal.transactionType,
          status: 'open',
          stage: template.stage,
          riskStatus: 'watch',
          acceptedAmount: toRequiredDecimalString(acceptedAmount),
          acceptedTermsSnapshot: offer.termsSnapshot || {
            amount: acceptedAmount,
            conditionsSummary: offer.conditionsSummary,
            specialConditions: offer.specialConditions,
          },
          targetCompletionDate: parseOptionalDbTimestamp(input.targetCompletionDate),
          nextAction: template.nextAction,
          nextDeadline: firstDeadline ? futureDbTimestamp(firstDeadline[3]) : null,
          transferDutyVatTreatment: input.transferDutyVatTreatment,
          commissionBasis: input.commissionBasis,
          commissionPercentage: toRequiredDecimalString(input.commissionPercentage),
          commissionFixedAmount: toDecimalString(input.commissionFixedAmount),
          commissionVatTreatment: input.commissionVatTreatment,
          grossCommission: toRequiredDecimalString(commission.grossCommission),
          agencyShare: toRequiredDecimalString(commission.agencyShare),
          agentShare: toRequiredDecimalString(commission.agentShare),
          referralSplit: toRequiredDecimalString(commission.referralSplit),
          otherDeductions: toRequiredDecimalString(commission.otherDeductions),
          expectedCommission: toRequiredDecimalString(commission.expectedCommission),
          commissionStatus: 'estimated',
          expectedPaymentDate: parseOptionalDbTimestamp(input.expectedPaymentDate),
          createdByUserId: user.id,
          updatedByUserId: user.id,
        } as any);
        transactionId = insertResultId(transactionInsert);

        await tx.insert(agencyCommissionSettlements).values({
          agencyId,
          transactionId,
          responsibleAgentId: deal.responsibleAgentId,
          expectedCommission: toRequiredDecimalString(commission.expectedCommission),
          agentShare: toRequiredDecimalString(commission.agentShare),
          agencyShare: toRequiredDecimalString(commission.agencyShare),
          expectedPaymentDate: parseOptionalDbTimestamp(input.expectedPaymentDate),
          status: 'forecast',
        } as any);

        await tx.insert(agencyTransactionMilestones).values(
          template.milestones.map((milestone, index) => ({
            agencyId,
            transactionId,
            sequence: index + 1,
            milestoneKey: milestone[0],
            title: milestone[1],
            responsibleParty: milestone[2],
            dueAt: futureDbTimestamp(milestone[3]),
            status: milestone[4],
            completedAt: milestone[4] === 'completed' ? now : null,
          })) as any,
        );

        await tx.insert(agencyTransactionConditions).values(
          template.conditions.map(condition => ({
            agencyId,
            transactionId,
            title: condition[0],
            description: condition[1],
            responsibleParty: condition[2],
            dueAt: futureDbTimestamp(condition[3]),
            status: 'pending',
            createdByUserId: user.id,
          })) as any,
        );

        if (deal.leadId && lockedLead) {
          const lead = lockedLead;
          await tx.insert(agencyTransactionParties).values({
              agencyId,
              transactionId,
              role: deal.transactionType === 'rental' ? 'tenant' : 'buyer',
              name: lead.name,
              email: lead.email,
              phone: lead.phone,
            } as any);

          await tx
            .update(leads)
            .set({
              status: 'converted',
              funnelStage: 'sale',
              convertedAt: now,
              updatedAt: now,
            } as any)
            .where(and(eq(leads.id, deal.leadId), eq(leads.agencyId, agencyId)));

          await tx.insert(leadActivities).values({
            leadId: deal.leadId,
            userId: user.id,
            type: 'status_change',
            metadata: JSON.stringify({ previousStatus: lead.status, nextStatus: 'converted' }),
            description:
              input.note ||
              `Offer V${offer.versionNumber} accepted and transaction #${transactionId} opened.`,
          });
        }

        if (deal.responsibleAgentId) {
          const [agent] = await tx
            .select()
            .from(agents)
            .where(eq(agents.id, deal.responsibleAgentId))
            .limit(1);
          if (agent) {
            await tx.insert(agencyTransactionParties).values({
              agencyId,
              transactionId,
              role: 'listing_agent',
              name: getAgentDisplayName(agent) || `Agent #${agent.id}`,
              email: agent.email,
              phone: agent.phone,
              agentId: agent.id,
              userId: agent.userId,
            } as any);
          }
        }

        await tx
          .update(agencyDeals)
          .set({
            stage: 'transaction_open',
            riskStatus: 'watch',
            acceptedOfferVersionId: offer.id,
            acceptedAmount: toRequiredDecimalString(acceptedAmount),
            acceptedAt: now,
            nextAction: template.nextAction,
            nextDeadline: firstDeadline ? futureDbTimestamp(firstDeadline[3]) : null,
            updatedByUserId: user.id,
            updatedAt: now,
          } as any)
          .where(and(eq(agencyDeals.id, deal.id), eq(agencyDeals.agencyId, agencyId)));

        await tx.insert(agencyTransactionActivity).values([
          {
            agencyId,
            transactionId,
            actorUserId: user.id,
            eventType: 'offer_accepted',
            description: `Offer V${offer.versionNumber} accepted at R${acceptedAmount.toFixed(2)}.`,
            metadata: { offerVersionId: offer.id, dealId: deal.id },
          },
          {
            agencyId,
            transactionId,
            actorUserId: user.id,
            eventType: 'transaction_opened',
            description: `Accepted offer opened a ${deal.transactionType} transaction with expected commission R${commission.expectedCommission.toFixed(2)}.`,
            metadata: { offerVersionId: offer.id, dealId: deal.id },
          },
        ] as any);
      });

      const refreshed = await recomputeTransactionNextStep(db, agencyId, transactionId);

      if (idempotentAcceptance) {
        return { success: true, idempotent: true, transactionId, dealId: deal.id };
      }

      await logAudit({
        userId: user.id,
        action: 'agency.offer_accepted_transaction_opened',
        targetType: 'agency_transaction',
        targetId: transactionId,
        metadata: {
          agencyId,
          dealId: deal.id,
          offerVersionId: offer.id,
          expectedCommission: commission.expectedCommission,
          nextDeadline: refreshed?.nextDeadline || null,
        },
        req: ctx.req,
      });

      return { success: true, idempotent: false, transactionId, dealId: deal.id };
    }),

  addTransactionCondition: agentProcedure
    .input(addTransactionConditionInputSchema)
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
      await requireAgencyTransaction(db, agencyId, input.transactionId);

      const [conditionInsert] = await db.insert(agencyTransactionConditions).values({
        agencyId,
        transactionId: input.transactionId,
        title: input.title,
        description: input.description || null,
        responsibleParty: input.responsibleParty,
        dueAt: parseOptionalDbTimestamp(input.dueAt),
        status: 'pending',
        notes: input.notes || null,
        createdByUserId: user.id,
      } as any);
      const conditionId = insertResultId(conditionInsert);
      await createTransactionActivity({
        db,
        agencyId,
        transactionId: input.transactionId,
        userId: user.id,
        eventType: 'condition_added',
        description: `Condition added: ${input.title}.`,
      });
      await recomputeTransactionNextStep(db, agencyId, input.transactionId);

      return { success: true, conditionId };
    }),

  updateTransactionWorkItem: agentProcedure
    .input(updateTransactionWorkItemInputSchema)
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
      await requireAgencyTransaction(db, agencyId, input.transactionId);
      const now = nowAsDbTimestamp();
      const terminal = ['completed', 'waived', 'cancelled'].includes(input.status);
      let workItemTitle = '';

      if (input.itemType === 'milestone') {
        const [milestone] = await db
          .select()
          .from(agencyTransactionMilestones)
          .where(
            and(
              eq(agencyTransactionMilestones.id, input.itemId),
              eq(agencyTransactionMilestones.transactionId, input.transactionId),
              eq(agencyTransactionMilestones.agencyId, agencyId),
            ),
          )
          .limit(1);
        if (!milestone) throw new TRPCError({ code: 'NOT_FOUND', message: 'Milestone not found' });
        workItemTitle = milestone.title;
        await db
          .update(agencyTransactionMilestones)
          .set({
            status: input.status,
            completedAt: terminal ? now : null,
            notes: input.notes || milestone.notes,
            updatedAt: now,
          } as any)
          .where(eq(agencyTransactionMilestones.id, input.itemId));
      } else {
        const [condition] = await db
          .select()
          .from(agencyTransactionConditions)
          .where(
            and(
              eq(agencyTransactionConditions.id, input.itemId),
              eq(agencyTransactionConditions.transactionId, input.transactionId),
              eq(agencyTransactionConditions.agencyId, agencyId),
            ),
          )
          .limit(1);
        if (!condition) throw new TRPCError({ code: 'NOT_FOUND', message: 'Condition not found' });
        workItemTitle = condition.title;
        await db
          .update(agencyTransactionConditions)
          .set({
            status: input.status,
            completedAt: terminal ? now : null,
            waivedOrCancelledReason:
              input.status === 'waived' || input.status === 'cancelled'
                ? input.waivedOrCancelledReason || condition.waivedOrCancelledReason
                : condition.waivedOrCancelledReason,
            notes: input.notes || condition.notes,
            updatedAt: now,
          } as any)
          .where(eq(agencyTransactionConditions.id, input.itemId));
      }

      await createTransactionActivity({
        db,
        agencyId,
        transactionId: input.transactionId,
        userId: user.id,
        eventType: `${input.itemType}_${input.status}`,
        description: `${input.itemType === 'milestone' ? 'Milestone' : 'Condition'} "${workItemTitle}" marked ${input.status}.`,
      });
      await recomputeTransactionNextStep(db, agencyId, input.transactionId);

      return { success: true };
    }),

  addTransactionParty: agentProcedure
    .input(addTransactionPartyInputSchema)
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
      await requireAgencyTransaction(db, agencyId, input.transactionId);

      const [partyInsert] = await db.insert(agencyTransactionParties).values({
        agencyId,
        transactionId: input.transactionId,
        role: input.role,
        name: input.name,
        email: input.email || null,
        phone: input.phone || null,
        organization: input.organization || null,
        notes: input.notes || null,
      } as any);
      const partyId = insertResultId(partyInsert);
      await createTransactionActivity({
        db,
        agencyId,
        transactionId: input.transactionId,
        userId: user.id,
        eventType: 'party_added',
        description: `${input.role.replace(/_/g, ' ')} added: ${input.name}.`,
      });

      return { success: true, partyId };
    }),

  addTransactionDocument: agentProcedure
    .input(addTransactionDocumentInputSchema)
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
      await requireAgencyTransaction(db, agencyId, input.transactionId);
      const storageKey = input.storageKey.trim();
      const expectedPrivatePrefix = `private/agency-${agencyId}/transactions/${input.transactionId}/`;
      if (/^https?:\/\//i.test(storageKey) || !storageKey.startsWith(expectedPrivatePrefix)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Document metadata must use an agency-private transaction storage reference.',
        });
      }

      if (input.conditionId) {
        const [condition] = await db
          .select()
          .from(agencyTransactionConditions)
          .where(
            and(
              eq(agencyTransactionConditions.id, input.conditionId),
              eq(agencyTransactionConditions.transactionId, input.transactionId),
              eq(agencyTransactionConditions.agencyId, agencyId),
            ),
          )
          .limit(1);
        if (!condition) {
          throw new TRPCError({ code: 'NOT_FOUND', message: 'Condition not found' });
        }
      }

      const [documentInsert] = await db.insert(agencyTransactionDocuments).values({
        agencyId,
        transactionId: input.transactionId,
        conditionId: input.conditionId || null,
        documentType: input.documentType,
        fileName: input.fileName,
        storageKey,
        contentType: input.contentType || null,
        fileSize: input.fileSize || null,
        visibilityScope: 'agency_private',
        uploadedByUserId: user.id,
        notes: input.notes || null,
      } as any);
      const documentId = insertResultId(documentInsert);

      if (input.conditionId) {
        await db
          .update(agencyTransactionConditions)
          .set({ evidenceDocumentId: documentId, updatedAt: nowAsDbTimestamp() } as any)
          .where(eq(agencyTransactionConditions.id, input.conditionId));
      }

      await createTransactionActivity({
        db,
        agencyId,
        transactionId: input.transactionId,
        userId: user.id,
        eventType: 'document_added',
        description: `${input.documentType.replace(/_/g, ' ')} uploaded privately: ${input.fileName}.`,
        metadata: { documentId, conditionId: input.conditionId || null },
      });

      return { success: true, documentId };
    }),

  updateTransaction: agentProcedure
    .input(updateTransactionInputSchema)
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
      const transaction = await requireAgencyTransaction(db, agencyId, input.transactionId);
      const now = nowAsDbTimestamp();
      let nextStatus = input.status || transaction.status;
      let commissionStatus = input.commissionStatus || transaction.commissionStatus;
      let riskStatus = input.riskStatus || transaction.riskStatus;

      await db.transaction(async tx => {
        // Serialize status and commission transitions against other agency
        // operators. The preflight row is only an authorization check.
        const [lockedTransaction] = await tx
          .select()
          .from(agencyTransactions)
          .where(
            and(
              eq(agencyTransactions.id, transaction.id),
              eq(agencyTransactions.agencyId, agencyId),
            ),
          )
          .for('update')
          .limit(1);
        if (!lockedTransaction) {
          throw new TRPCError({ code: 'NOT_FOUND', message: 'Transaction not found' });
        }
        nextStatus = input.status || lockedTransaction.status;
        commissionStatus =
          input.commissionStatus ||
          (nextStatus === 'completed' && lockedTransaction.commissionStatus === 'estimated'
            ? 'payable'
            : lockedTransaction.commissionStatus);
        riskStatus =
          input.riskStatus ||
          (nextStatus === 'completed'
            ? 'complete'
            : nextStatus === 'cancelled'
              ? 'cancelled'
              : lockedTransaction.riskStatus);
        await tx
          .update(agencyTransactions)
          .set({
            stage: input.stage || lockedTransaction.stage,
            status: nextStatus,
            riskStatus,
            nextAction:
              input.nextAction === undefined ? lockedTransaction.nextAction : input.nextAction,
            nextDeadline:
              input.nextDeadline === undefined
                ? lockedTransaction.nextDeadline
                : parseOptionalDbTimestamp(input.nextDeadline),
            expectedPaymentDate:
              input.expectedPaymentDate === undefined
                ? lockedTransaction.expectedPaymentDate
                : parseOptionalDbTimestamp(input.expectedPaymentDate),
            commissionStatus,
            completedAt:
              nextStatus === 'completed'
                ? lockedTransaction.completedAt || now
                : lockedTransaction.completedAt,
            cancelledAt:
              nextStatus === 'cancelled'
                ? lockedTransaction.cancelledAt || now
                : lockedTransaction.cancelledAt,
            updatedByUserId: user.id,
            updatedAt: now,
          } as any)
          .where(
            and(
              eq(agencyTransactions.id, transaction.id),
              eq(agencyTransactions.agencyId, agencyId),
            ),
          );

        if (input.status === 'completed' || input.status === 'cancelled') {
          await tx
            .update(agencyCommissionSettlements)
            .set({
              status: input.status === 'completed' ? 'awaiting_payment' : 'cancelled',
              updatedAt: now,
            } as any)
            .where(
              and(
                eq(agencyCommissionSettlements.agencyId, agencyId),
                eq(agencyCommissionSettlements.transactionId, transaction.id),
                inArray(agencyCommissionSettlements.status, [
                  'forecast',
                  'awaiting_completion',
                ] as any),
              ),
            );
        }

        await tx
          .update(agencyDeals)
          .set({
            stage:
              nextStatus === 'completed'
                ? 'completed'
                : nextStatus === 'cancelled'
                  ? 'cancelled'
                  : 'transaction_progression',
            riskStatus,
            nextAction:
              input.nextAction === undefined ? lockedTransaction.nextAction : input.nextAction,
            nextDeadline:
              input.nextDeadline === undefined
                ? lockedTransaction.nextDeadline
                : parseOptionalDbTimestamp(input.nextDeadline),
            updatedByUserId: user.id,
            updatedAt: now,
          } as any)
          .where(and(eq(agencyDeals.id, transaction.dealId), eq(agencyDeals.agencyId, agencyId)));

        await tx.insert(agencyTransactionActivity).values({
          agencyId,
          transactionId: transaction.id,
          actorUserId: user.id,
          eventType: 'transaction_updated',
          description:
            input.note || `Transaction updated${input.status ? ` to ${input.status}` : ''}.`,
          metadata: {
            previousStatus: lockedTransaction.status,
            nextStatus,
            commissionStatus,
          },
        });
      });

      return { success: true };
    }),

  getCommissionSettlements: agentProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db)
      throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });

    const user = requireUser(ctx);
    const { agencyId, agentId: ownAgentId } = await requireCurrentAgencyWorkspaceActor(db, user);

    const rows = await db
      .select({
        settlement: agencyCommissionSettlements,
        transaction: agencyTransactions,
        deal: agencyDeals,
        listing: listings,
        property: properties,
        agent: agents,
      })
      .from(agencyCommissionSettlements)
      .innerJoin(
        agencyTransactions,
        eq(agencyCommissionSettlements.transactionId, agencyTransactions.id),
      )
      .innerJoin(agencyDeals, eq(agencyTransactions.dealId, agencyDeals.id))
      .leftJoin(listings, eq(agencyDeals.listingId, listings.id))
      .leftJoin(properties, eq(agencyDeals.propertyId, properties.id))
      .leftJoin(agents, eq(agencyCommissionSettlements.responsibleAgentId, agents.id))
      .where(
        and(
          eq(agencyCommissionSettlements.agencyId, agencyId),
          user.role === 'agent'
            ? eq(agencyCommissionSettlements.responsibleAgentId, ownAgentId!)
            : undefined,
        ),
      )
      .orderBy(
        asc(agencyCommissionSettlements.expectedPaymentDate),
        desc(agencyCommissionSettlements.createdAt),
      );
    if (!rows.length) return [];

    const settlementIds = rows.map(row => row.settlement.id);
    const payments = await db
      .select()
      .from(agencyCommissionSettlementPayments)
      .where(
        and(
          eq(agencyCommissionSettlementPayments.agencyId, agencyId),
          inArray(agencyCommissionSettlementPayments.settlementId, settlementIds),
        ),
      )
      .orderBy(asc(agencyCommissionSettlementPayments.receivedAt));
    const paymentsBySettlement = new Map<number, typeof payments>();
    payments.forEach(payment => {
      paymentsBySettlement.set(payment.settlementId, [
        ...(paymentsBySettlement.get(payment.settlementId) || []),
        payment,
      ]);
    });

    return rows.map(({ settlement, transaction, deal, listing, property, agent }) => {
      const settlementPayments = paymentsBySettlement.get(settlement.id) || [];
      const amountReceived = settlementPayments.reduce(
        (total, payment) => total + decimalToNumber(payment.amountReceived),
        0,
      );
      const expectedCommission = decimalToNumber(settlement.expectedCommission);
      return {
        ...settlement,
        expectedCommission,
        agentShare: decimalToNumber(settlement.agentShare),
        agencyShare: decimalToNumber(settlement.agencyShare),
        amountReceived: Number(amountReceived.toFixed(2)),
        variance: Number((amountReceived - expectedCommission).toFixed(2)),
        overdue:
          Boolean(settlement.expectedPaymentDate) &&
          ['awaiting_payment', 'partially_received'].includes(String(settlement.status)) &&
          new Date(String(settlement.expectedPaymentDate)).getTime() < Date.now(),
        transaction: mapTransaction(transaction),
        deal: { id: deal.id, transactionType: deal.transactionType },
        listing: mapDealListing(listing),
        property: mapDealProperty(property),
        agent: mapDealAgent(agent),
        payments: settlementPayments.map(payment => ({
          ...payment,
          amountReceived: decimalToNumber(payment.amountReceived),
        })),
      };
    });
  }),

  recordCommissionPayment: agencyAdminProcedure
    .input(recordCommissionPaymentInputSchema)
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });

      const user = requireUser(ctx);
      const agencyId = requireAgencyId(user);
      const [settlement] = await db
        .select()
        .from(agencyCommissionSettlements)
        .where(
          and(
            eq(agencyCommissionSettlements.id, input.settlementId),
            eq(agencyCommissionSettlements.agencyId, agencyId),
          ),
        )
        .limit(1);
      if (!settlement)
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Commission settlement not found' });
      if (['cancelled', 'disputed'].includes(String(settlement.status))) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Resolve the settlement status before recording a payment.',
        });
      }

      const receivedAt = parseOptionalDbTimestamp(input.receivedAt);
      if (!receivedAt)
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'A valid received date is required.' });
      const transaction = await requireAgencyTransaction(db, agencyId, settlement.transactionId);
      let nextStatus: ReturnType<typeof settlementStatusFromPayments> = 'awaiting_payment';
      let amountReceived = 0;
      await db.transaction(async tx => {
        await tx.insert(agencyCommissionSettlementPayments).values({
          agencyId,
          settlementId: settlement.id,
          amountReceived: toRequiredDecimalString(input.amountReceived),
          receivedAt,
          reference: input.reference || null,
          note: input.note || null,
          recordedByUserId: user.id,
        } as any);
        const payments = await tx
          .select({ amount: agencyCommissionSettlementPayments.amountReceived })
          .from(agencyCommissionSettlementPayments)
          .where(
            and(
              eq(agencyCommissionSettlementPayments.agencyId, agencyId),
              eq(agencyCommissionSettlementPayments.settlementId, settlement.id),
            ),
          );
        amountReceived = payments.reduce(
          (total, payment) => total + decimalToNumber(payment.amount),
          0,
        );
        nextStatus = settlementStatusFromPayments(
          decimalToNumber(settlement.expectedCommission),
          amountReceived,
        );
        if (
          nextStatus === 'reconciliation_required' &&
          !input.varianceReason &&
          !settlement.varianceReason
        ) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'A variance reason is required when received commission exceeds the forecast.',
          });
        }
        const now = nowAsDbTimestamp();
        await tx
          .update(agencyCommissionSettlements)
          .set({
            status: nextStatus,
            varianceReason:
              input.varianceReason === undefined ? settlement.varianceReason : input.varianceReason,
            approvedByUserId: user.id,
            approvedAt: now,
            updatedAt: now,
          } as any)
          .where(
            and(
              eq(agencyCommissionSettlements.id, settlement.id),
              eq(agencyCommissionSettlements.agencyId, agencyId),
            ),
          );
        await tx
          .update(agencyTransactions)
          .set({
            commissionStatus: nextStatus === 'received' ? 'paid' : transaction.commissionStatus,
            paidDate: nextStatus === 'received' ? receivedAt : transaction.paidDate,
            updatedByUserId: user.id,
            updatedAt: now,
          } as any)
          .where(
            and(
              eq(agencyTransactions.id, transaction.id),
              eq(agencyTransactions.agencyId, agencyId),
            ),
          );
        await createTransactionActivity({
          db: tx as AgencyDb,
          agencyId,
          transactionId: transaction.id,
          userId: user.id,
          eventType: 'commission_payment_recorded',
          description: `Commission receipt of ${input.amountReceived.toFixed(2)} recorded; settlement is ${nextStatus.replace(/_/g, ' ')}.`,
          metadata: {
            settlementId: settlement.id,
            amountReceived,
            expectedCommission: decimalToNumber(settlement.expectedCommission),
            nextStatus,
          },
        });
      });
      return {
        success: true,
        amountReceived: Number(amountReceived.toFixed(2)),
        status: nextStatus,
      };
    }),

  updateCommissionSettlementStatus: agencyAdminProcedure
    .input(updateCommissionSettlementStatusInputSchema)
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });

      const user = requireUser(ctx);
      const agencyId = requireAgencyId(user);
      const [settlement] = await db
        .select()
        .from(agencyCommissionSettlements)
        .where(
          and(
            eq(agencyCommissionSettlements.id, input.settlementId),
            eq(agencyCommissionSettlements.agencyId, agencyId),
          ),
        )
        .limit(1);
      if (!settlement)
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Commission settlement not found' });
      if (String(settlement.status) === 'received') {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'A received settlement cannot be changed without a reconciliation workflow.',
        });
      }
      if (input.status === 'disputed' && !input.varianceReason) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'A dispute reason is required.' });
      }

      await db.transaction(async tx => {
        if (input.status === 'cancelled') {
          const [paymentCount] = await tx
            .select({ count: sql<number>`COUNT(*)` })
            .from(agencyCommissionSettlementPayments)
            .where(
              and(
                eq(agencyCommissionSettlementPayments.agencyId, agencyId),
                eq(agencyCommissionSettlementPayments.settlementId, settlement.id),
              ),
            );
          if (Number(paymentCount?.count || 0) > 0) {
            throw new TRPCError({
              code: 'BAD_REQUEST',
              message: 'A settlement with receipts cannot be cancelled.',
            });
          }
        }
        const now = nowAsDbTimestamp();
        await tx
          .update(agencyCommissionSettlements)
          .set({
            status: input.status,
            varianceReason:
              input.status === 'disputed' ? input.varianceReason : settlement.varianceReason,
            approvedByUserId: user.id,
            approvedAt: now,
            updatedAt: now,
          } as any)
          .where(
            and(
              eq(agencyCommissionSettlements.id, settlement.id),
              eq(agencyCommissionSettlements.agencyId, agencyId),
            ),
          );
        if (input.status === 'cancelled') {
          await tx
            .update(agencyTransactions)
            .set({
              commissionStatus: 'cancelled',
              updatedByUserId: user.id,
              updatedAt: now,
            } as any)
            .where(
              and(
                eq(agencyTransactions.id, settlement.transactionId),
                eq(agencyTransactions.agencyId, agencyId),
              ),
            );
        }
        await createTransactionActivity({
          db: tx as AgencyDb,
          agencyId,
          transactionId: settlement.transactionId,
          userId: user.id,
          eventType: `commission_settlement_${input.status}`,
          description: `Commission settlement marked ${input.status.replace(/_/g, ' ')}.${input.varianceReason ? ` Reason: ${input.varianceReason}` : ''}`,
          metadata: {
            settlementId: settlement.id,
            status: input.status,
            varianceReason: input.varianceReason || null,
          },
        });
      });
      return { success: true, status: input.status };
    }),

  resolveCommissionSettlementDispute: agencyAdminProcedure
    .input(resolveCommissionDisputeInputSchema)
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });

      const user = requireUser(ctx);
      const agencyId = requireAgencyId(user);
      const [settlement] = await db
        .select()
        .from(agencyCommissionSettlements)
        .where(
          and(
            eq(agencyCommissionSettlements.id, input.settlementId),
            eq(agencyCommissionSettlements.agencyId, agencyId),
          ),
        )
        .limit(1);
      if (!settlement)
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Commission settlement not found' });
      if (String(settlement.status) !== 'disputed') {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Only disputed settlements can be resolved.',
        });
      }

      const payments = await db
        .select({ amount: agencyCommissionSettlementPayments.amountReceived })
        .from(agencyCommissionSettlementPayments)
        .where(
          and(
            eq(agencyCommissionSettlementPayments.agencyId, agencyId),
            eq(agencyCommissionSettlementPayments.settlementId, settlement.id),
          ),
        );
      const amountReceived = payments.reduce(
        (total, payment) => total + decimalToNumber(payment.amount),
        0,
      );
      const nextStatus = settlementStatusFromPayments(
        decimalToNumber(settlement.expectedCommission),
        amountReceived,
      );
      const now = nowAsDbTimestamp();
      await db.transaction(async tx => {
        await tx
          .update(agencyCommissionSettlements)
          .set({
            status: nextStatus,
            varianceReason: input.resolutionNote,
            approvedByUserId: user.id,
            approvedAt: now,
            updatedAt: now,
          } as any)
          .where(
            and(
              eq(agencyCommissionSettlements.id, settlement.id),
              eq(agencyCommissionSettlements.agencyId, agencyId),
            ),
          );
        await createTransactionActivity({
          db: tx as AgencyDb,
          agencyId,
          transactionId: settlement.transactionId,
          userId: user.id,
          eventType: 'commission_dispute_resolved',
          description: `Commission dispute resolved; settlement returned to ${nextStatus.replace(/_/g, ' ')}. ${input.resolutionNote}`,
          metadata: {
            settlementId: settlement.id,
            amountReceived,
            nextStatus,
            resolutionNote: input.resolutionNote,
          },
        });
      });
      return { success: true, status: nextStatus };
    }),

  getListingPerformance: protectedProcedure
    .input(z.object({ listingId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      const user = requireUser(ctx);
      const actor = await requireCurrentAgencyWorkspaceActor(db, user);
      const { agencyId } = actor;
      await requirePerformanceListingAccess(db, actor, input.listingId);
      const [snapshot, reviews] = await Promise.all([
        createListingPerformanceSnapshot(db, agencyId, input.listingId),
        db
          .select()
          .from(agencyListingPerformanceReviews)
          .where(
            and(
              eq(agencyListingPerformanceReviews.agencyId, agencyId),
              eq(agencyListingPerformanceReviews.listingId, input.listingId),
            ),
          )
          .orderBy(desc(agencyListingPerformanceReviews.createdAt)),
      ]);
      const revisionIds = reviews
        .map(review => Number(review.canonicalRevisionListingId || 0))
        .filter(Boolean);
      const revisionRows = revisionIds.length
        ? await db
            .select({
              id: listings.id,
              status: listings.status,
              rejectionReason: listings.rejectionReason,
            })
            .from(listings)
            .where(inArray(listings.id, revisionIds))
        : [];
      const revisionById = new Map(revisionRows.map(row => [row.id, row]));
      return {
        listingId: input.listingId,
        live: snapshot,
        reviews: reviews.map(review => ({
          ...review,
          canonicalRevision: review.canonicalRevisionListingId
            ? revisionById.get(Number(review.canonicalRevisionListingId)) || null
            : null,
        })),
        reportBoundary:
          'Metrics reflect Property Listify activity only. They are operational engagement data, not all market activity, a CMA, or a valuation certificate.',
      };
    }),

  getListingPerformanceQueue: protectedProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db)
      throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
    const user = requireUser(ctx);
    const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
    const rows = await db
      .select({ listing: listings, agent: agents })
      .from(listings)
      .leftJoin(agents, eq(listings.agentId, agents.id))
      .where(and(eq(listings.agencyId, agencyId), eq(listings.status, 'published')))
      .orderBy(desc(listings.updatedAt));
    const visible =
      user.role === 'agent'
        ? rows.filter(row => row.agent?.userId === user.id || row.listing.ownerId === user.id)
        : rows;
    return Promise.all(
      visible.map(async row => {
        const live = await createListingPerformanceSnapshot(db, agencyId, row.listing.id);
        const [latestReview] = await db
          .select()
          .from(agencyListingPerformanceReviews)
          .where(
            and(
              eq(agencyListingPerformanceReviews.agencyId, agencyId),
              eq(agencyListingPerformanceReviews.listingId, row.listing.id),
            ),
          )
          .orderBy(desc(agencyListingPerformanceReviews.createdAt))
          .limit(1);
        const flags = live.flags;
        const due = latestReview?.nextReviewAt ? new Date(latestReview.nextReviewAt) : null;
        const overdue = Boolean(due && due.getTime() < Date.now());
        const reason = overdue
          ? `Seller review overdue by ${Math.max(1, Math.ceil((Date.now() - due!.getTime()) / 86_400_000))} day${Math.ceil((Date.now() - due!.getTime()) / 86_400_000) === 1 ? '' : 's'}.`
          : flags.includes('views_without_enquiries')
            ? `Listing has ${live.metrics.views} views but no enquiries.`
            : flags.includes('enquiries_without_viewings')
              ? `Listing has ${live.metrics.enquiries} enquiries without a viewing request.`
              : flags.includes('viewings_without_offers')
                ? `Listing has ${live.metrics.completedViewings} completed viewing${live.metrics.completedViewings === 1 ? '' : 's'} but no offers.`
                : flags.includes('no_engagement')
                  ? `No engagement recorded in ${live.metrics.daysLive} days live.`
                  : flags.includes('missing_media')
                    ? 'Listing-quality blocker: no media is attached.'
                    : 'No immediate action is due.';
        return {
          listing: {
            id: row.listing.id,
            title: row.listing.title,
            address: row.listing.address,
            city: row.listing.city,
            askingPrice: row.listing.askingPrice,
            publishedAt: row.listing.publishedAt,
          },
          responsibleAgent: row.agent
            ? {
                id: row.agent.id,
                name:
                  row.agent.displayName ||
                  [row.agent.firstName, row.agent.lastName].filter(Boolean).join(' ') ||
                  'Assigned agent',
              }
            : null,
          live,
          latestReview: latestReview || null,
          reason,
          actionable: overdue || flags.length > 0,
        };
      }),
    );
  }),

  getListingPerformanceReport: protectedProcedure
    .input(z.object({ reviewId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      const user = requireUser(ctx);
      const actor = await requireCurrentAgencyWorkspaceActor(db, user);
      const { agencyId } = actor;
      const [review] = await db
        .select()
        .from(agencyListingPerformanceReviews)
        .where(
          and(
            eq(agencyListingPerformanceReviews.id, input.reviewId),
            eq(agencyListingPerformanceReviews.agencyId, agencyId),
          ),
        )
        .limit(1);
      if (!review) throw new TRPCError({ code: 'NOT_FOUND', message: 'Seller review not found' });
      const listing = await requirePerformanceListingAccess(db, actor, review.listingId);
      const [agency] = await db
        .select({ name: agencies.name })
        .from(agencies)
        .where(eq(agencies.id, agencyId))
        .limit(1);
      const [agent] = review.responsibleAgentId
        ? await db
            .select({
              displayName: agents.displayName,
              firstName: agents.firstName,
              lastName: agents.lastName,
            })
            .from(agents)
            .where(eq(agents.id, review.responsibleAgentId))
            .limit(1)
        : [];
      return {
        agencyName: agency?.name || 'Property Listify agency',
        agentName:
          agent?.displayName ||
          [agent?.firstName, agent?.lastName].filter(Boolean).join(' ') ||
          'Assigned agent',
        listing: {
          title: listing.title,
          address: listing.address,
          city: listing.city,
          reference: `Listing ${listing.id}`,
          currentPrice: priceForListing(listing as any),
        },
        review,
        limitations: [
          'Metrics reflect activity recorded within Property Listify.',
          'Activity from external portals and offline marketing may not be included.',
          'This report is not an automated valuation.',
          'This report is not a formal CMA or valuation certificate.',
        ],
      };
    }),

  recordListingPerformanceReview: protectedProcedure
    .input(performanceReviewInputSchema)
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      const user = requireUser(ctx);
      const actor = await requireCurrentAgencyWorkspaceActor(db, user);
      const { agencyId } = actor;
      const listing = await requirePerformanceListingAccess(db, actor, input.listingId);
      if (String(listing.status) !== 'published')
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message: 'Seller reviews can only be recorded for published listings.',
        });
      if (input.sellerDecision !== 'unable_to_contact' && !input.contactDate)
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'A contact date is required unless the seller could not be reached.',
        });
      if (
        input.recommendation === 'change_price' &&
        (input.proposedPrice == null || !input.recommendationReason)
      )
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'A proposed price and rationale are required for a price recommendation.',
        });
      if (
        ['deferred', 'unable_to_contact', 'pending'].includes(input.sellerDecision) &&
        !input.nextReviewAt
      )
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'A next review date is required when follow-up is needed.',
        });
      const snapshot = await createListingPerformanceSnapshot(db, agencyId, input.listingId);
      const [agent] = await db
        .select({ id: agents.id })
        .from(agents)
        .where(and(eq(agents.userId, user.id), eq(agents.agencyId, agencyId)))
        .limit(1);
      const now = nowAsDbTimestamp();
      const [result] = await db.insert(agencyListingPerformanceReviews).values({
        agencyId,
        listingId: input.listingId,
        responsibleAgentId: listing.agentId || agent?.id || null,
        createdByUserId: user.id,
        reviewStatus: input.sellerDecision === 'pending' ? 'scheduled' : 'completed',
        contactDate: input.contactDate ? toDbTimestampRequired(input.contactDate) : null,
        contactChannel: input.contactChannel || null,
        // Review-period boundaries describe the immutable activity snapshot, not when the seller was contacted.
        reviewPeriodStart: snapshot.metrics.reviewPeriodStart,
        reviewPeriodEnd: snapshot.metrics.reviewPeriodEnd,
        metricsSnapshot: snapshot.metrics,
        healthFlagsSnapshot: snapshot.flags,
        agentAssessment: input.agentAssessment || null,
        buyerFeedbackThemes: input.buyerFeedbackThemes || null,
        recommendation: input.recommendation,
        recommendationReason: input.recommendationReason || null,
        sellerFeedback:
          [input.sellerFeedback, input.followUpNote].filter(Boolean).join('\n\nFollow-up: ') ||
          null,
        sellerDecision: input.sellerDecision,
        proposedPrice: toDecimalString(input.proposedPrice),
        effectiveDate: input.effectiveDate ? toDbTimestampRequired(input.effectiveDate) : null,
        nextReviewAt: input.nextReviewAt ? toDbTimestampRequired(input.nextReviewAt) : null,
      } as any);
      const reviewId = insertResultId(result);
      await db.insert(agencyListingPerformanceActivity).values({
        agencyId,
        reviewId,
        userId: user.id,
        eventType: 'seller_review_recorded',
        description: 'Seller performance review recorded.',
        metadata: {
          sellerDecision: input.sellerDecision,
          recommendation: input.recommendation,
          flags: snapshot.flags,
        },
      });
      return { success: true, reviewId, snapshot };
    }),

  requestListingPerformancePriceRevision: protectedProcedure
    .input(z.object({ reviewId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      const user = requireUser(ctx);
      const actor = await requireCurrentAgencyWorkspaceActor(db, user);
      const { agencyId } = actor;
      const [review] = await db
        .select()
        .from(agencyListingPerformanceReviews)
        .where(
          and(
            eq(agencyListingPerformanceReviews.id, input.reviewId),
            eq(agencyListingPerformanceReviews.agencyId, agencyId),
          ),
        )
        .limit(1);
      if (!review)
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Performance review not found' });
      await requirePerformanceListingAccess(db, actor, review.listingId);
      if (
        review.recommendation !== 'change_price' ||
        review.sellerDecision !== 'accepted' ||
        !review.proposedPrice
      )
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            'Only an accepted price recommendation with a proposed price can start a revision.',
        });
      if (review.canonicalRevisionListingId) {
        const [existing] = await db
          .select({ id: listings.id, status: listings.status })
          .from(listings)
          .where(eq(listings.id, review.canonicalRevisionListingId))
          .limit(1);
        if (existing)
          return {
            success: true,
            status: existing.status,
            revisionListingId: existing.id,
            duplicate: true,
          };
      }
      const [source] = await db
        .select()
        .from(listings)
        .where(and(eq(listings.id, review.listingId), eq(listings.agencyId, agencyId)))
        .limit(1);
      if (!source || String(source.status) !== 'published')
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message: 'A private revision can only be created from an active published listing.',
        });
      const [otherRevision] = await db
        .select({ id: listings.id, status: listings.status })
        .from(listings)
        .where(
          and(
            eq(listings.revisionOfListingId, source.id),
            inArray(listings.status, ['draft', 'pending_review'] as any),
          ),
        )
        .limit(1);
      if (otherRevision)
        throw new TRPCError({
          code: 'CONFLICT',
          message:
            'Another listing revision is already in progress. Open that revision to continue.',
        });
      const {
        id: _id,
        createdAt: _createdAt,
        updatedAt: _updatedAt,
        publishedAt: _publishedAt,
        reviewedBy: _reviewedBy,
        reviewedAt: _reviewedAt,
        rejectionReason: _rejectionReason,
        rejectionReasons: _rejectionReasons,
        rejectionNote: _rejectionNote,
        ...draftFields
      } = source as any;
      const [draftResult] = await db.insert(listings).values({
        ...draftFields,
        askingPrice: review.proposedPrice,
        status: 'draft',
        approvalStatus: 'pending',
        revisionOfListingId: source.id,
        slug: `${source.slug}-revision-${review.id}`.slice(0, 255),
        publishedAt: null,
        archivedAt: null,
        rejectionReason: null,
        rejectionReasons: null,
        rejectionNote: null,
        updatedAt: nowAsDbTimestamp(),
      } as any);
      const revisionListingId = insertResultId(draftResult);
      await db
        .update(agencyListingPerformanceReviews)
        .set({
          revisionRequestedAt: nowAsDbTimestamp(),
          canonicalRevisionListingId: revisionListingId,
        })
        .where(eq(agencyListingPerformanceReviews.id, review.id));
      await db.insert(agencyListingPerformanceActivity).values({
        agencyId,
        reviewId: review.id,
        userId: user.id,
        eventType: 'price_revision_draft_created',
        description:
          'Private canonical listing revision draft created from the accepted seller price action.',
        metadata: { proposedPrice: review.proposedPrice, revisionListingId },
      });
      return { success: true, status: 'draft', revisionListingId, duplicate: false };
    }),

  getMyDay: agentProcedure
    .input(
      z
        .object({
          date: z.string().trim().optional(),
          limit: z.number().int().min(1).max(50).default(12),
        })
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const { agencyId } = await requireCurrentAgencyWorkspaceActor(db, user);
      const bounds = getDayBounds(input?.date);
      const dayKey = bounds.dateKey;
      const nextDayKey = addAgencyDays(dayKey, 1);
      const limit = input?.limit || 12;

      const [
        overdueFollowUps,
        dueTodayFollowUps,
        todayViewings,
        unconfirmedViewings,
        feedbackRequiredViewings,
        urgentLeads,
        firstOutreachOverdueLeads,
        upcomingViewings,
        listingRows,
        offerDeadlineRows,
        conditionDeadlineRows,
        milestoneDeadlineRows,
        overdueSellerFollowUps,
        dueTodaySellerFollowUps,
      ] = await Promise.all([
        db
          .select({ lead: leads, property: properties, agent: agents })
          .from(leads)
          .leftJoin(properties, eq(leads.propertyId, properties.id))
          .leftJoin(agents, eq(leads.agentId, agents.id))
          .where(
            and(
              eq(leads.agencyId, agencyId),
              user.role === 'agent' ? eq(agents.userId, user.id) : undefined,
              inArray(leads.status, ACTIVE_WORK_LEAD_STATUSES as any),
              sql`${leads.nextFollowUp} IS NOT NULL AND ${leads.nextFollowUp} < ${bounds.startDb}`,
            ),
          )
          .orderBy(leads.nextFollowUp)
          .limit(limit),
        db
          .select({ lead: leads, property: properties, agent: agents })
          .from(leads)
          .leftJoin(properties, eq(leads.propertyId, properties.id))
          .leftJoin(agents, eq(leads.agentId, agents.id))
          .where(
            and(
              eq(leads.agencyId, agencyId),
              user.role === 'agent' ? eq(agents.userId, user.id) : undefined,
              inArray(leads.status, ACTIVE_WORK_LEAD_STATUSES as any),
              sql`${leads.nextFollowUp} >= ${bounds.startDb} AND ${leads.nextFollowUp} < ${bounds.endDb}`,
            ),
          )
          .orderBy(leads.nextFollowUp)
          .limit(limit),
        listAgencyViewings({
          db,
          agencyId,
          status: 'all',
          dateFrom: dayKey,
          dateTo: dayKey,
          limit,
        }),
        listAgencyViewings({
          db,
          agencyId,
          status: 'unconfirmed',
          limit,
        }),
        listAgencyViewings({
          db,
          agencyId,
          status: 'feedback_required',
          limit,
        }),
        db
          .select({ lead: leads, property: properties, agent: agents })
          .from(leads)
          .leftJoin(properties, eq(leads.propertyId, properties.id))
          .leftJoin(agents, eq(leads.agentId, agents.id))
          .where(
            and(
              eq(leads.agencyId, agencyId),
              user.role === 'agent' ? eq(agents.userId, user.id) : undefined,
              or(eq(leads.status, 'new'), isNull(leads.agentId))!,
            ),
          )
          .orderBy(desc(leads.createdAt))
          .limit(limit),
        db
          .select({ lead: leads, property: properties, agent: agents })
          .from(leads)
          .leftJoin(properties, eq(leads.propertyId, properties.id))
          .leftJoin(agents, eq(leads.agentId, agents.id))
          .where(
            and(
              eq(leads.agencyId, agencyId),
              user.role === 'agent' ? eq(agents.userId, user.id) : undefined,
              sql`${firstOutreachOverdueSql()} = 1`,
            ),
          )
          .orderBy(leads.createdAt)
          .limit(limit),
        listAgencyViewings({
          db,
          agencyId,
          status: 'upcoming',
          dateFrom: nextDayKey,
          limit,
        }),
        db
          .select(agencyListingSelectFields())
          .from(listings)
          .leftJoin(agents, eq(listings.agentId, agents.id))
          .leftJoin(users, eq(listings.ownerId, users.id))
          .where(
            and(
              agencyListingScopeCondition(agencyId),
              or(
                isNull(listings.agentId),
                inArray(listings.status, ['draft', 'pending_review', 'rejected'] as any),
                sql`${listings.readinessScore} < ${LISTING_SUBMISSION_READINESS_THRESHOLD}`,
              )!,
            ),
          )
          .orderBy(desc(listings.updatedAt))
          .limit(limit),
        db
          .select({
            offer: agencyDealOfferVersions,
            deal: agencyDeals,
            lead: leads,
            listing: listings,
            property: properties,
          })
          .from(agencyDealOfferVersions)
          .innerJoin(agencyDeals, eq(agencyDealOfferVersions.dealId, agencyDeals.id))
          .leftJoin(leads, eq(agencyDeals.leadId, leads.id))
          .leftJoin(listings, eq(agencyDeals.listingId, listings.id))
          .leftJoin(properties, eq(agencyDeals.propertyId, properties.id))
          .where(
            and(
              eq(agencyDealOfferVersions.agencyId, agencyId),
              eq(agencyDeals.agencyId, agencyId),
              inArray(agencyDealOfferVersions.status, [
                'draft',
                'submitted',
                'under_review',
                'countered',
              ] as any),
              sql`${agencyDealOfferVersions.offerExpiry} IS NOT NULL AND ${agencyDealOfferVersions.offerExpiry} < ${bounds.endDb}`,
            ),
          )
          .orderBy(agencyDealOfferVersions.offerExpiry)
          .limit(limit),
        db
          .select({
            condition: agencyTransactionConditions,
            transaction: agencyTransactions,
            deal: agencyDeals,
            lead: leads,
            listing: listings,
            property: properties,
          })
          .from(agencyTransactionConditions)
          .innerJoin(
            agencyTransactions,
            eq(agencyTransactionConditions.transactionId, agencyTransactions.id),
          )
          .innerJoin(agencyDeals, eq(agencyTransactions.dealId, agencyDeals.id))
          .leftJoin(leads, eq(agencyTransactions.leadId, leads.id))
          .leftJoin(listings, eq(agencyTransactions.listingId, listings.id))
          .leftJoin(properties, eq(agencyTransactions.propertyId, properties.id))
          .where(
            and(
              eq(agencyTransactionConditions.agencyId, agencyId),
              eq(agencyTransactions.agencyId, agencyId),
              inArray(agencyTransactionConditions.status, [
                'pending',
                'in_progress',
                'blocked',
              ] as any),
              sql`${agencyTransactionConditions.dueAt} IS NOT NULL AND ${agencyTransactionConditions.dueAt} < ${bounds.endDb}`,
            ),
          )
          .orderBy(agencyTransactionConditions.dueAt)
          .limit(limit),
        db
          .select({
            milestone: agencyTransactionMilestones,
            transaction: agencyTransactions,
            deal: agencyDeals,
            lead: leads,
            listing: listings,
            property: properties,
          })
          .from(agencyTransactionMilestones)
          .innerJoin(
            agencyTransactions,
            eq(agencyTransactionMilestones.transactionId, agencyTransactions.id),
          )
          .innerJoin(agencyDeals, eq(agencyTransactions.dealId, agencyDeals.id))
          .leftJoin(leads, eq(agencyTransactions.leadId, leads.id))
          .leftJoin(listings, eq(agencyTransactions.listingId, listings.id))
          .leftJoin(properties, eq(agencyTransactions.propertyId, properties.id))
          .where(
            and(
              eq(agencyTransactionMilestones.agencyId, agencyId),
              eq(agencyTransactions.agencyId, agencyId),
              inArray(agencyTransactionMilestones.status, [
                'pending',
                'in_progress',
                'blocked',
              ] as any),
              sql`${agencyTransactionMilestones.dueAt} IS NOT NULL AND ${agencyTransactionMilestones.dueAt} < ${bounds.endDb}`,
            ),
          )
          .orderBy(agencyTransactionMilestones.dueAt)
          .limit(limit),
        db
          .select({ prospect: sellerProspects, agent: agents })
          .from(sellerProspects)
          .leftJoin(agents, eq(sellerProspects.assignedAgentId, agents.id))
          .where(
            and(
              eq(sellerProspects.agencyId, agencyId),
              user.role === 'agent' ? eq(agents.userId, user.id) : undefined,
              notInArray(sellerProspects.stage, SELLER_PROSPECT_TERMINAL_STAGE_VALUES as any),
              sql`${sellerProspects.nextFollowUp} IS NOT NULL AND ${sellerProspects.nextFollowUp} < ${bounds.startDb}`,
            ),
          )
          .orderBy(sellerProspects.nextFollowUp)
          .limit(limit),
        db
          .select({ prospect: sellerProspects, agent: agents })
          .from(sellerProspects)
          .leftJoin(agents, eq(sellerProspects.assignedAgentId, agents.id))
          .where(
            and(
              eq(sellerProspects.agencyId, agencyId),
              user.role === 'agent' ? eq(agents.userId, user.id) : undefined,
              notInArray(sellerProspects.stage, SELLER_PROSPECT_TERMINAL_STAGE_VALUES as any),
              sql`${sellerProspects.nextFollowUp} >= ${bounds.startDb} AND ${sellerProspects.nextFollowUp} < ${bounds.endDb}`,
            ),
          )
          .orderBy(sellerProspects.nextFollowUp)
          .limit(limit),
      ]);

      const mapLead = (
        row: { lead: typeof leads.$inferSelect; property: any; agent: any },
        firstResponseState?: Partial<ReturnType<typeof getLeadFirstResponseState>>,
      ) => ({
        ...decorateLeadForWorkspace(row.lead, firstResponseState),
        property: row.property
          ? {
              id: row.property.id,
              title: row.property.title,
              city: row.property.city,
              province: row.property.province,
              price: Number(row.property.price || 0),
              status: row.property.status,
            }
          : null,
        agent: row.agent
          ? {
              id: row.agent.id,
              userId: row.agent.userId,
              name:
                row.agent.displayName ||
                [row.agent.firstName, row.agent.lastName].filter(Boolean).join(' ').trim() ||
                'Assigned agent',
              email: row.agent.email,
              phone: row.agent.phone,
            }
          : null,
      });

      const mapDealDeadline = (row: any) => {
        const offer = row.offer;
        const condition = row.condition;
        const milestone = row.milestone;
        const transaction = row.transaction;
        const deal = row.deal;
        const dueAt = offer?.offerExpiry || condition?.dueAt || milestone?.dueAt || null;
        const title = offer
          ? `Offer V${offer.versionNumber} expires`
          : condition
            ? condition.title
            : milestone?.title || 'Transaction deadline';
        const type = offer ? 'offer_expiry' : condition ? 'condition' : 'milestone';
        const amount = offer?.amount || transaction?.acceptedAmount || deal?.acceptedAmount || null;

        return {
          id: `${type}:${offer?.id || condition?.id || milestone?.id}`,
          type,
          title,
          detail:
            row.lead?.name ||
            row.listing?.title ||
            row.property?.title ||
            `Deal #${deal?.id || transaction?.dealId}`,
          dueAt,
          overdue: dueAt ? new Date(dueAt).getTime() < bounds.start.getTime() : false,
          dealId: deal?.id || transaction?.dealId || null,
          transactionId: transaction?.id || null,
          amount: amount == null ? null : decimalToNumber(amount),
          status: offer?.status || condition?.status || milestone?.status || null,
          listing: mapDealListing(row.listing),
          property: mapDealProperty(row.property),
          lead: mapDealLead(row.lead),
        };
      };

      const transactionDeadlineCandidates = [
        ...offerDeadlineRows.map(mapDealDeadline),
        ...conditionDeadlineRows.map(mapDealDeadline),
        ...milestoneDeadlineRows.map(mapDealDeadline),
      ].sort((left, right) => {
        const leftTime = left.dueAt ? new Date(left.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
        const rightTime = right.dueAt ? new Date(right.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
        return leftTime - rightTime;
      });
      const transactionDeadlines = Array.from(
        new Map(transactionDeadlineCandidates.map(deadline => [deadline.id, deadline])).values(),
      );

      const mapSellerProspect = (row: any) => ({
        ...row.prospect,
        assignedAgent: row.agent
          ? {
              id: row.agent.id,
              name:
                row.agent.displayName ||
                [row.agent.firstName, row.agent.lastName].filter(Boolean).join(' ').trim() ||
                'Assigned agent',
              phone: row.agent.phone,
            }
          : null,
      });

      // One mandate work item per prospect: the next blocking action, not every checklist row.
      const mandateWorkRows = await db
        .select({ operation: sellerMandateOperations, prospect: sellerProspects, agent: agents })
        .from(sellerMandateOperations)
        .innerJoin(
          sellerProspects,
          eq(sellerMandateOperations.sellerProspectId, sellerProspects.id),
        )
        .leftJoin(agents, eq(sellerProspects.assignedAgentId, agents.id))
        .where(
          and(
            eq(sellerMandateOperations.agencyId, agencyId),
            user.role === 'agent' ? eq(agents.userId, user.id) : undefined,
            ne(sellerMandateOperations.status, 'withdrawn'),
            notInArray(sellerProspects.stage, SELLER_PROSPECT_TERMINAL_STAGE_VALUES as any),
          ),
        )
        .orderBy(asc(sellerProspects.mandateExpiresAt), desc(sellerMandateOperations.updatedAt))
        .limit(limit);
      const mandateWork = mandateWorkRows.map((row: any) => {
        const expiry = row.prospect.mandateExpiresAt
          ? new Date(row.prospect.mandateExpiresAt)
          : null;
        const expired = Boolean(expiry && expiry.getTime() < bounds.start.getTime());
        const expiringSoon = Boolean(
          expiry && expiry.getTime() < bounds.start.getTime() + 14 * 86_400_000,
        );
        const requirements = (row.operation.requirements || {}) as Record<string, unknown>;
        const incomplete = Object.values(requirements).some(value => value !== true);
        const type = expired
          ? 'mandate_expired'
          : expiringSoon
            ? 'mandate_expiring_soon'
            : row.operation.documentStatus === 'pending'
              ? 'mandate_document_outstanding'
              : incomplete
                ? 'mandate_requirements_incomplete'
                : row.operation.status === 'awaiting_seller'
                  ? 'mandate_awaiting_seller'
                  : row.operation.status === 'onboarding'
                    ? 'seller_onboarding_incomplete'
                    : row.operation.status === 'listing_ready'
                      ? 'listing_ready_not_started'
                      : 'mandate_next_action';
        return {
          id: `mandate:${row.operation.id}`,
          type,
          sellerProspectId: row.prospect.id,
          ownerName: row.prospect.ownerName,
          propertyAddress: row.prospect.propertyAddress,
          dueAt:
            expired || expiringSoon ? row.prospect.mandateExpiresAt : row.operation.priceReviewAt,
          nextAction: row.operation.nextAction || 'Complete mandate requirements',
          status: row.operation.status,
          expired,
          assignedAgent: mapSellerProspect(row).assignedAgent,
        };
      });

      // A review is one personal work item, regardless of how many signals it contains.
      const performanceReviewRows = await db
        .select({ review: agencyListingPerformanceReviews, listing: listings, agent: agents })
        .from(agencyListingPerformanceReviews)
        .innerJoin(listings, eq(agencyListingPerformanceReviews.listingId, listings.id))
        .leftJoin(agents, eq(agencyListingPerformanceReviews.responsibleAgentId, agents.id))
        .where(
          and(
            eq(agencyListingPerformanceReviews.agencyId, agencyId),
            user.role === 'agent' ? eq(agents.userId, user.id) : undefined,
            or(
              sql`${agencyListingPerformanceReviews.nextReviewAt} IS NOT NULL AND ${agencyListingPerformanceReviews.nextReviewAt} < ${bounds.endDb}`,
              and(
                eq(agencyListingPerformanceReviews.recommendation, 'change_price'),
                eq(agencyListingPerformanceReviews.sellerDecision, 'accepted'),
                isNull(agencyListingPerformanceReviews.revisionRequestedAt),
              ),
              eq(agencyListingPerformanceReviews.sellerDecision, 'unavailable'),
            )!,
          ),
        )
        .orderBy(
          asc(agencyListingPerformanceReviews.nextReviewAt),
          desc(agencyListingPerformanceReviews.createdAt),
        )
        .limit(limit);
      const performanceReviewWork = performanceReviewRows.map((row: any) => {
        const dueAt = row.review.nextReviewAt || row.review.createdAt;
        const overdue =
          row.review.nextReviewAt &&
          new Date(row.review.nextReviewAt).getTime() < bounds.start.getTime();
        const type =
          row.review.sellerDecision === 'unavailable'
            ? 'listing_unavailable_still_public'
            : row.review.recommendation === 'change_price' &&
                row.review.sellerDecision === 'accepted' &&
                !row.review.revisionRequestedAt
              ? 'accepted_price_change_awaiting_revision'
              : overdue
                ? 'seller_review_overdue'
                : 'seller_review_due';
        const reason =
          type === 'listing_unavailable_still_public'
            ? 'Seller reported the property unavailable; confirm its public listing status.'
            : type === 'accepted_price_change_awaiting_revision'
              ? 'Seller accepted a price change; create the listing revision.'
              : overdue
                ? 'Seller review is overdue.'
                : 'Seller review is due today.';
        return {
          id: `listing-performance:${row.review.id}`,
          reviewId: row.review.id,
          listingId: row.listing.id,
          property: row.listing.title || row.listing.address,
          responsibleAgent:
            row.agent?.displayName ||
            [row.agent?.firstName, row.agent?.lastName].filter(Boolean).join(' ') ||
            'Assigned agent',
          dueAt,
          overdue: Boolean(overdue),
          type,
          reason,
          resolution:
            type === 'accepted_price_change_awaiting_revision'
              ? 'Clear when the canonical revision handoff is created.'
              : type === 'listing_unavailable_still_public'
                ? 'Clear when the listing is no longer public or the seller decision is corrected.'
                : 'Clear when a later seller review resolves or reschedules the due action.',
        };
      });

      return {
        date: dayKey,
        overdueFollowUps: overdueFollowUps.map(mapLead),
        dueTodayFollowUps: dueTodayFollowUps.map(mapLead),
        todayViewings,
        unconfirmedViewings,
        feedbackRequiredViewings,
        urgentLeads: urgentLeads.map(mapLead),
        firstOutreachOverdueLeads: firstOutreachOverdueLeads.map(row =>
          mapLead(row, { firstOutreachOverdue: true }),
        ),
        listingTasks: listingRows.map(row => mapAgencyListingRow(row, agencyId)),
        transactionDeadlines,
        overdueSellerFollowUps: overdueSellerFollowUps.map(mapSellerProspect),
        dueTodaySellerFollowUps: dueTodaySellerFollowUps.map(mapSellerProspect),
        mandateWork,
        performanceReviewWork,
        upcomingWork: upcomingViewings,
        counts: {
          overdueFollowUps: overdueFollowUps.length,
          dueTodayFollowUps: dueTodayFollowUps.length,
          todayViewings: todayViewings.length,
          unconfirmedViewings: unconfirmedViewings.length,
          feedbackRequiredViewings: feedbackRequiredViewings.length,
          urgentLeads: urgentLeads.length,
          firstOutreachOverdueLeads: firstOutreachOverdueLeads.length,
          listingTasks: listingRows.length,
          transactionDeadlines: transactionDeadlines.length,
          overdueSellerFollowUps: overdueSellerFollowUps.length,
          mandateWork: mandateWork.length,
          performanceReviewWork: performanceReviewWork.length,
          dueTodaySellerFollowUps: dueTodaySellerFollowUps.length,
          upcomingWork: upcomingViewings.length,
        },
      };
    }),

  /**
   * Get recent listings for agency dashboard
   */
  getRecentListings: agencyAdminProcedure
    .input(z.object({ limit: z.number().default(5) }).optional())
    .query(async ({ ctx, input }) => {
      const user = requireUser(ctx);
      if (!user.agencyId) {
        throw new Error('You must be part of an agency');
      }
      return await getAgencyRecentListings(user.agencyId, input?.limit || 5);
    }),

  getListingInventory: agencyAdminProcedure
    .input(listingInventoryFiltersSchema.optional())
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const agencyId = requireAgencyId(user);
      const filters = listingInventoryFiltersSchema.parse(input || {});
      const conditions: SQL[] = [genericAgencyListingScopeCondition(agencyId)];
      applyAgencyListingFilterConditions(conditions, filters);

      const [rows, total, summary] = await Promise.all([
        db
          .select(agencyListingSelectFields())
          .from(listings)
          .leftJoin(agents, eq(listings.agentId, agents.id))
          .leftJoin(users, eq(listings.ownerId, users.id))
          .where(and(...conditions))
          .orderBy(desc(listings.updatedAt), desc(listings.createdAt))
          .limit(filters.limit)
          .offset(filters.offset),
        countRows(
          db
            .select({ count: sql<number>`COUNT(DISTINCT ${listings.id})` })
            .from(listings)
            .leftJoin(agents, eq(listings.agentId, agents.id))
            .leftJoin(users, eq(listings.ownerId, users.id))
            .where(and(...conditions)),
        ),
        getAgencyListingSummary(db, agencyId),
      ]);

      return {
        listings: rows.map(row => mapAgencyListingRow(row, agencyId)),
        total,
        limit: filters.limit,
        offset: filters.offset,
        summary,
        contract: {
          sourceOfTruth: 'listings',
          publicationMirror: 'properties.sourceListingId',
          performanceSource: 'canonical_leads_with_historical_non_additive_baseline',
        },
      };
    }),

  getListingDetail: agencyAdminProcedure
    .input(z.object({ listingId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const agencyId = requireAgencyId(user);
      const listing = await requireAgencyListing(db, agencyId, input.listingId);
      rejectGenericAgencyCommercialWorkflow(listing);

      const [row] = await db
        .select(agencyListingSelectFields())
        .from(listings)
        .leftJoin(agents, eq(listings.agentId, agents.id))
        .leftJoin(users, eq(listings.ownerId, users.id))
        .where(and(eq(listings.id, input.listingId), genericAgencyListingScopeCondition(agencyId)))
        .limit(1);

      if (!row) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Listing not found' });
      }

      const [media, reviewHistory] = await Promise.all([
        db
          .select({
            id: listingMedia.id,
            mediaType: listingMedia.mediaType,
            originalUrl: listingMedia.originalUrl,
            processedUrl: listingMedia.processedUrl,
            thumbnailUrl: listingMedia.thumbnailUrl,
            displayOrder: listingMedia.displayOrder,
            isPrimary: listingMedia.isPrimary,
            processingStatus: listingMedia.processingStatus,
            uploadedAt: listingMedia.uploadedAt,
          })
          .from(listingMedia)
          .where(eq(listingMedia.listingId, input.listingId))
          .orderBy(listingMedia.displayOrder, listingMedia.id),
        db
          .select({
            id: listingApprovalQueue.id,
            status: listingApprovalQueue.status,
            priority: listingApprovalQueue.priority,
            submittedBy: listingApprovalQueue.submittedBy,
            submittedAt: listingApprovalQueue.submittedAt,
            reviewedBy: listingApprovalQueue.reviewedBy,
            reviewedAt: listingApprovalQueue.reviewedAt,
            reviewNotes: listingApprovalQueue.reviewNotes,
            rejectionReason: listingApprovalQueue.rejectionReason,
          })
          .from(listingApprovalQueue)
          .where(eq(listingApprovalQueue.listingId, input.listingId))
          .orderBy(desc(listingApprovalQueue.submittedAt))
          .limit(20),
      ]);

      return {
        ...mapAgencyListingRow(row, agencyId),
        mediaItems: media.map(item => ({
          ...item,
          isPrimary: Boolean(item.isPrimary),
        })),
        reviewHistory,
      };
    }),

  assignListing: agencyAdminProcedure
    .input(
      z.object({
        listingId: z.number().int().positive(),
        agentId: z.number().int().positive().nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const agencyId = requireAgencyId(user);
      const listing = await requireAgencyListing(db, agencyId, input.listingId);
      rejectGenericAgencyCommercialWorkflow(listing);
      const assignedAgent = input.agentId
        ? await requireAgencyAgent(db, agencyId, input.agentId)
        : null;

      await updateListingAgentAssignment(input.listingId, assignedAgent?.id || null);

      await logAudit({
        userId: user.id,
        action: 'agency.listing_assignment_update',
        targetType: 'listing',
        targetId: input.listingId,
        metadata: {
          agencyId,
          previousAgentId: listing.agentId,
          nextAgentId: assignedAgent?.id || null,
          preservedOwnerId: listing.ownerId,
        },
        req: ctx.req,
      });

      return { success: true };
    }),

  submitListingForReview: agencyAdminProcedure
    .input(z.object({ listingId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const agencyId = requireAgencyId(user);
      const listing = await requireAgencyListing(db, agencyId, input.listingId);
      rejectGenericAgencyCommercialWorkflow(listing);
      const status = String(listing.status || 'draft');

      if (!['draft', 'rejected'].includes(status)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `Listing cannot be submitted from status "${status}"`,
        });
      }

      try {
        const originalListingId = Number((listing as any).revisionOfListingId || 0);
        await assertListingPublicationEntitled(db, {
          listingId: input.listingId,
          operation: 'submit',
          ...(originalListingId > 0 ? { excludeListingIds: [originalListingId] } : {}),
        });
      } catch (error) {
        if (error instanceof ListingPublicationEntitlementError) {
          throw new TRPCError({ code: 'PRECONDITION_FAILED', message: error.message });
        }
        throw error;
      }

      if (Number(listing.readinessScore || 0) < LISTING_SUBMISSION_READINESS_THRESHOLD) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message: `Listing is not ready for submission (${Number(listing.readinessScore || 0)}%).`,
        });
      }

      try {
        await submitListingForReviewById(input.listingId);
      } catch (error) {
        if (error instanceof ListingPublicationEntitlementError) {
          throw new TRPCError({ code: 'PRECONDITION_FAILED', message: error.message });
        }
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: error instanceof Error ? error.message : 'Failed to submit listing for review',
        });
      }

      await logAudit({
        userId: user.id,
        action: 'agency.listing_submitted_for_review',
        targetType: 'listing',
        targetId: input.listingId,
        metadata: {
          agencyId,
          previousStatus: status,
          readinessScore: listing.readinessScore,
        },
        req: ctx.req,
      });

      return { success: true, status: 'pending_review' };
    }),

  archiveListing: agencyAdminProcedure
    .input(z.object({ listingId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const user = requireUser(ctx);
      const agencyId = requireAgencyId(user);
      const listing = await requireAgencyListing(db, agencyId, input.listingId);
      rejectGenericAgencyCommercialWorkflow(listing);

      if (String(listing.status || '') === 'archived') {
        return { success: true, status: 'archived' };
      }

      await archiveListingById(input.listingId);

      await logAudit({
        userId: user.id,
        action: 'agency.listing_archived',
        targetType: 'listing',
        targetId: input.listingId,
        metadata: {
          agencyId,
          previousStatus: listing.status,
          preservedOwnerId: listing.ownerId,
        },
        req: ctx.req,
      });

      return { success: true, status: 'archived' };
    }),

  /**
   * Get all agents in the agency (for management)
   */
  listAgents: agencyAdminProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) {
      throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
    }

    const user = requireUser(ctx);
    if (!user.agencyId) {
      throw new Error('You must be part of an agency');
    }
    return await getAgencyTeamMembers(db, user.agencyId);
  }),

  listAssignableAgents: agencyAdminProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) {
      throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
    }

    const user = requireUser(ctx);
    if (!user.agencyId) {
      throw new TRPCError({
        code: 'FORBIDDEN',
        message: 'You must be part of an agency',
      });
    }

    const rows = await db
      .select({
        id: agents.id,
        userId: agents.userId,
        firstName: agents.firstName,
        lastName: agents.lastName,
        displayName: agents.displayName,
        email: agents.email,
        phone: agents.phone,
        status: agents.status,
      })
      .from(agents)
      .where(and(eq(agents.agencyId, user.agencyId), eq(agents.status, 'approved')))
      .orderBy(agents.displayName);

    // Only agents with a current canonical membership may receive
    // assignments; this is the same currency the assignment validators use.
    const currentMembershipAgentIds = await listCurrentActiveMembershipAgentIds(
      db,
      rows.map(agent => Number(agent.id)),
    );
    const assignableRows = rows.filter(agent => currentMembershipAgentIds.has(Number(agent.id)));

    return assignableRows.map(agent => ({
      id: agent.id,
      userId: agent.userId,
      name:
        agent.displayName ||
        [agent.firstName, agent.lastName].filter(Boolean).join(' ').trim() ||
        agent.email ||
        `Agent #${agent.id}`,
      email: agent.email,
      phone: agent.phone,
      status: agent.status,
    }));
  }),

  /**
   * Update agent role within agency
   */
  updateAgentRole: agencyAdminProcedure
    .input(
      z.object({
        userId: z.number(),
        role: z.enum(['agent', 'agency_admin']),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new Error('Database not available');
      }
      const authUser = requireUser(ctx);
      const agencyId = requireAgencyId(authUser);

      // Verify the user is in the same agency
      const targetUser = await requireAgencyMemberUser(db, agencyId, input.userId);
      if (targetUser.role === 'visitor') {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Reactivate this member before changing their role',
        });
      }

      // Prevent removing the final agency admin, regardless of who is being demoted.
      if (targetUser.role === 'agency_admin' && input.role !== 'agency_admin') {
        const agencyAdmins = await countAgencyAdmins(db, agencyId);
        if (agencyAdmins <= 1) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Cannot demote the final agency admin',
          });
        }
      }

      await db
        .update(users)
        .set({
          role: input.role,
          updatedAt: new Date(),
        })
        .where(eq(users.id, input.userId));

      await logAudit({
        userId: authUser.id,
        action: 'agency.agent_role_update',
        targetType: 'user',
        targetId: input.userId,
        metadata: { oldRole: targetUser.role, newRole: input.role, agencyId },
        req: ctx.req,
      });

      return { success: true };
    }),

  setAgentMembershipStatus: agencyAdminProcedure
    .input(
      z.object({
        userId: z.number().int().positive(),
        status: z.enum(['active', 'suspended']),
        role: z.enum(['agent', 'agency_admin']).optional(),
        reassignToUserId: z.number().int().positive().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }

      const authUser = requireUser(ctx);
      const agencyId = requireAgencyId(authUser);
      const targetUser = await requireAgencyMemberUser(db, agencyId, input.userId);

      if (input.status === 'suspended') {
        if (targetUser.id === authUser.id) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Cannot deactivate your own agency membership',
          });
        }

        if (targetUser.role === 'agency_admin') {
          const agencyAdmins = await countAgencyAdmins(db, agencyId);
          if (agencyAdmins <= 1) {
            throw new TRPCError({
              code: 'BAD_REQUEST',
              message: 'Cannot deactivate the final agency admin',
            });
          }
        }

        const targetAgent = await getApprovedAgentProfileForUser(db, agencyId, targetUser.id);
        const workload = await getAgencyMemberWorkload({
          db,
          agencyId,
          userId: targetUser.id,
          agentId: targetAgent?.id || null,
        });

        let reassignTo: {
          user: typeof users.$inferSelect;
          agent: typeof agents.$inferSelect;
        } | null = null;

        if (input.reassignToUserId) {
          if (input.reassignToUserId === targetUser.id) {
            throw new TRPCError({
              code: 'BAD_REQUEST',
              message: 'Choose a different team member for reassignment',
            });
          }

          const reassignmentUser = await requireAgencyMemberUser(
            db,
            agencyId,
            input.reassignToUserId,
          );
          if (!ACTIVE_MEMBER_ROLES.has(String(reassignmentUser.role || ''))) {
            throw new TRPCError({
              code: 'BAD_REQUEST',
              message: 'Work can only be reassigned to an active agency member',
            });
          }

          const reassignmentAgent = await getApprovedAgentProfileForUser(
            db,
            agencyId,
            reassignmentUser.id,
          );
          if (!reassignmentAgent) {
            throw new TRPCError({
              code: 'BAD_REQUEST',
              message: 'The reassignment target needs an approved agent profile',
            });
          }

          await requireAgentCanReceiveAssignedLeads(Number(reassignmentUser.id));
          reassignTo = { user: reassignmentUser, agent: reassignmentAgent };
        }

        if (workload.hasActiveWork && !reassignTo) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message:
              'This member still owns active leads, listings, or viewings. Reassign their work before deactivation.',
          });
        }

        const now = nowAsDbTimestamp();
        if (reassignTo) {
          await db
            .update(leads)
            .set({
              agentId: reassignTo.agent.id,
              assignedTo: reassignTo.user.id,
              assignedAt: now,
              updatedAt: now,
            })
            .where(
              and(
                eq(leads.agencyId, agencyId),
                leadOwnerCondition(targetUser.id, targetAgent?.id || null),
                inArray(leads.status, ACTIVE_WORK_LEAD_STATUSES as any),
              ),
            );

          // `upcomingViewings` are counted as active work above. Reassign the
          // same exact workload before revoking the departing agent's
          // membership, otherwise an accepted customer appointment would be
          // left attached to an account that can no longer operate it.
          if (targetAgent) {
            await db
              .update(showings)
              .set({
                agentId: reassignTo.agent.id,
                updatedAt: now,
              })
              .where(
                and(
                  eq(showings.agentId, targetAgent.id),
                  inArray(showings.status, ACTIVE_VIEWING_STATUSES as any),
                  sql`${showings.scheduledAt} >= NOW()`,
                ),
              );
          }

          const listingsToReassign = await db
            .select({ id: listings.id })
            .from(listings)
            .where(
              and(
                canonicalListingOwnerCondition(targetUser.id, targetAgent?.id || null),
                inArray(listings.status, [
                  ...ACTIVE_CANONICAL_LISTING_STATUSES,
                  ...PENDING_CANONICAL_LISTING_STATUSES,
                ] as any),
              ),
            );

          await updateListingAgentAssignments(
            listingsToReassign.map(listing => Number(listing.id)),
            reassignTo.agent.id,
          );

          if (workload.assignedActiveLeads > 0 || workload.upcomingViewings > 0) {
            await db.insert(notifications).values({
              userId: reassignTo.user.id,
              type: 'lead_assigned',
              title: 'Agency customer work reassigned to you',
              content:
                'A departing team member’s active customer work is now assigned to you. Review your leads and upcoming viewings.',
              data: JSON.stringify({
                agencyId,
                reassignedFromUserId: targetUser.id,
                activeLeadCount: workload.assignedActiveLeads,
                upcomingViewingCount: workload.upcomingViewings,
              }),
              isRead: 0,
            });
          }
        }

        await db
          .update(users)
          .set({
            role: 'visitor',
            isSubaccount: 1,
            updatedAt: new Date(),
          })
          .where(eq(users.id, targetUser.id));

        if (targetAgent) {
          await db
            .update(agents)
            .set({
              status: 'suspended',
              updatedAt: new Date(),
            })
            .where(eq(agents.id, targetAgent.id));

          await endCanonicalAgencyMembership({
            db,
            agencyId,
            agentId: targetAgent.id,
            terminalStatus: 'suspended',
            actorUserId: authUser.id,
          });
        }

        await logAudit({
          userId: authUser.id,
          action: 'agency.agent_deactivated',
          targetType: 'user',
          targetId: targetUser.id,
          metadata: {
            agencyId,
            workload,
            reassignToUserId: reassignTo?.user.id || null,
            reassignToAgentId: reassignTo?.agent.id || null,
          },
          req: ctx.req,
        });

        return { success: true };
      }

      const nextRole =
        input.role || (targetUser.role === 'agency_admin' ? 'agency_admin' : 'agent');
      const agentId = await ensureAgentProfileForAgencyMember(
        db,
        targetUser,
        agencyId,
        authUser.id,
      );

      if (agentId) {
        await establishCanonicalAgencyMembership({
          db,
          agencyId,
          agentId,
          actorUserId: authUser.id,
          role: 'agent',
        });
      }

      await db
        .update(users)
        .set({
          role: nextRole,
          agencyId,
          isSubaccount: 1,
          updatedAt: new Date(),
        })
        .where(eq(users.id, targetUser.id));

      await logAudit({
        userId: authUser.id,
        action: 'agency.agent_activated',
        targetType: 'user',
        targetId: targetUser.id,
        metadata: { agencyId, role: nextRole, agentId },
        req: ctx.req,
      });

      return { success: true };
    }),

  /**
   * Remove agent from agency
   */
  removeAgent: agencyAdminProcedure
    .input(z.object({ userId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new Error('Database not available');
      }
      const authUser = requireUser(ctx);
      const agencyId = requireAgencyId(authUser);

      // Verify the user is in the same agency
      const targetUser = await requireAgencyMemberUser(db, agencyId, input.userId);

      // Prevent removing yourself
      if (targetUser.id === authUser.id) {
        throw new Error('Cannot remove yourself from the agency');
      }

      if (targetUser.role === 'agency_admin') {
        const agencyAdmins = await countAgencyAdmins(db, agencyId);
        if (agencyAdmins <= 1) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Cannot deactivate the final agency admin',
          });
        }
      }

      const targetAgent = await getApprovedAgentProfileForUser(db, agencyId, targetUser.id);
      const workload = await getAgencyMemberWorkload({
        db,
        agencyId,
        userId: targetUser.id,
        agentId: targetAgent?.id || null,
      });

      if (workload.hasActiveWork) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message:
            'This member still owns active work. Reassign leads and listings before deactivation.',
        });
      }

      // Preserve the agency relationship for audit/history, but remove workspace access.
      await db
        .update(users)
        .set({
          isSubaccount: 1,
          role: 'visitor',
          updatedAt: new Date(),
        })
        .where(eq(users.id, input.userId));

      if (targetAgent) {
        await db
          .update(agents)
          .set({
            status: 'suspended',
            updatedAt: new Date(),
          })
          .where(eq(agents.id, targetAgent.id));

        await endCanonicalAgencyMembership({
          db,
          agencyId,
          agentId: targetAgent.id,
          terminalStatus: 'left',
          actorUserId: authUser.id,
        });
      }

      await logAudit({
        userId: authUser.id,
        action: 'agency.agent_deactivated',
        targetType: 'user',
        targetId: input.userId,
        metadata: { agencyId, workload },
        req: ctx.req,
      });

      return { success: true };
    }),

  /**
   * Get lead conversion statistics
   */
  getLeadConversionStats: agencyAdminProcedure
    .input(z.object({ months: z.number().default(6) }).optional())
    .query(async ({ ctx, input }) => {
      const user = requireUser(ctx);
      if (!user.agencyId) {
        throw new Error('You must be part of an agency');
      }
      return await getLeadConversionStats(user.agencyId, input?.months || 6);
    }),

  /**
   * Get commission and earnings statistics
   */
  getCommissionStats: agencyAdminProcedure
    .input(z.object({ months: z.number().default(6) }).optional())
    .query(async ({ ctx, input }) => {
      const user = requireUser(ctx);
      if (!user.agencyId) {
        throw new Error('You must be part of an agency');
      }
      return await getAgencyCommissionStats(user.agencyId, input?.months || 6);
    }),

  /**
   * Get agent performance leaderboard
   */
  getAgentLeaderboard: agencyAdminProcedure
    .input(z.object({ months: z.number().default(3) }).optional())
    .query(async ({ ctx, input }) => {
      const user = requireUser(ctx);
      if (!user.agencyId) {
        throw new Error('You must be part of an agency');
      }
      return await getAgentPerformanceLeaderboard(user.agencyId, input?.months || 3);
    }),

  /**
   * Get agency branding (public endpoint for theme customization)
   */
  getBranding: publicProcedure
    .input(z.object({ agencyId: z.number().optional() }).optional())
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) {
        // Return default branding if database is not available
        return {
          companyName: 'Real Estate Portal',
          primaryColor: '#1e40af',
          secondaryColor: '#3b82f6',
          logoUrl: null,
          tagline: 'Find Your Dream Home',
          isEnabled: true,
        };
      }

      try {
        // Try to get branding from user's agency or provided agencyId
        const targetAgencyId = input?.agencyId || ctx.user?.agencyId;

        if (!targetAgencyId) {
          // Return default branding if no agency
          return {
            companyName: 'Real Estate Portal',
            primaryColor: '#1e40af',
            secondaryColor: '#3b82f6',
            logoUrl: null,
            tagline: 'Find Your Dream Home',
            isEnabled: true,
          };
        }

        const [branding] = await db
          .select()
          .from(agencyBranding)
          .where(eq(agencyBranding.agencyId, targetAgencyId))
          .limit(1);

        if (!branding || !branding.isEnabled) {
          // Return default if no branding found or disabled
          return {
            companyName: 'Real Estate Portal',
            primaryColor: '#1e40af',
            secondaryColor: '#3b82f6',
            logoUrl: null,
            tagline: 'Find Your Dream Home',
            isEnabled: true,
          };
        }

        return {
          companyName: branding.companyName,
          primaryColor: branding.primaryColor,
          secondaryColor: branding.secondaryColor,
          logoUrl: branding.logoUrl,
          tagline: branding.tagline,
          isEnabled: Boolean(branding.isEnabled),
        };
      } catch (error) {
        console.error('[agency.getBranding] Error:', safeErrorSummary(error));
        // Return default on error
        return {
          companyName: 'Real Estate Portal',
          primaryColor: '#1e40af',
          secondaryColor: '#3b82f6',
          logoUrl: null,
          tagline: 'Find Your Dream Home',
          isEnabled: true,
        };
      }
    }),
});
