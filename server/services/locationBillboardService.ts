import { TRPCError } from '@trpc/server';
import { and, asc, desc, eq, inArray, like, or, sql } from 'drizzle-orm';
import {
  agencies,
  agents,
  billingInvoices,
  billingPayments,
  developerOrganisationMemberships,
  developerOrganisations,
  locationBillboardAdvertisers,
  locationBillboardCampaigns,
  locationBillboardClickEvents,
  locationBillboardSlots,
  managerialAuditLogs,
  place,
  users,
} from '../../drizzle/schema';
import { getDb } from '../db';
import { loadCanonicalPlaceSearchProjection } from './canonicalPlaceSearchService';
import { PLACE_ID_REGEX } from '../../shared/placeAuthority';
import { validateBillboardCtaUrl } from '../../shared/locationBillboardCta';
import {
  BILLBOARD_CLICK_PATH_PREFIX,
  BILLBOARD_CLICK_REPORT_LABEL,
  BILLBOARD_DISCLOSURE_LABEL,
  LOCATION_BILLBOARD_DEFAULT_PRICE_MINOR,
  LOCATION_BILLBOARD_HOLD_BUSINESS_DAYS,
  addBusinessDaysSast,
  locationBillboardTierForScope,
  startOfSastDay,
  buildLocationBillboardWindow,
  canTransitionLocationBillboardCampaign,
  canUserReadLocationBillboardAdvertiser,
  effectiveLocationBillboardStatus,
  fromLocationBillboardDbUtc,
  locationBillboardReadinessBlock,
  locationBillboardScheduleBlock,
  toLocationBillboardDbUtc,
  type LocationBillboardAdvertiserStatus,
  type LocationBillboardCampaignStatus,
} from '../../shared/locationBillboardPolicy';
import {
  LOCATION_BILLBOARD_HOLDING_STATUSES,
  findLocationBillboardReservationConflicts,
  toLocationBillboardReservation,
} from '../../shared/locationBillboardReservationPolicy';
import {
  createLocationBillboardInvoice,
  getManualEftBankDetails,
} from './billingFoundationService';
import {
  isLocationBillboardEnabled,
  requireLocationBillboardSalesOpen,
} from './commercialActivationPolicy';
import {
  advertiserMatchesContext,
  resolveAdvertisingContexts,
  type AdvertisingOwnerContext,
  type AdvertisingUser,
} from './advertisingOwnerAccess';
import { resolveCurrentAgencyMembershipForAgent } from './agencyMembershipService';
import { promoteStartedSelfServe } from './locationBillboardPromotion';
import {
  listDestinationOptions,
  ownerMayLinkDestination,
  resolveDestinationPath,
  type BillboardDestinationEntityType,
  type BillboardDestinationOwner,
} from './locationBillboardDestination';
import { isBillboardMediaKey } from '../_core/mediaStorage';
import { resolveBillboardImageUrl } from './locationBillboardMedia';

type Actor = { id: number; role?: string | null };
type Tx = any;

export const LOCATION_BILLBOARD_ADVERTISER_CATEGORIES = [
  'developer',
  'agency',
  'agent',
  'property_services',
  'finance',
  'home_improvement',
  'security',
  'lifestyle_other',
] as const;
export type LocationBillboardAdvertiserCategory =
  (typeof LOCATION_BILLBOARD_ADVERTISER_CATEGORIES)[number];

export const MAX_QUOTE_AMOUNT_CENTS = 2_000_000_000;

function fail(code: TRPCError['code'], message: string): never {
  throw new TRPCError({ code, message });
}

function assertOperator(actor: Actor) {
  if (!actor || actor.role !== 'super_admin') {
    fail('FORBIDDEN', 'Operator privileges required.');
  }
}

const LOCK_CONFLICT_MESSAGE = 'Another change to this billboard was in progress. Please try again.';

/** MySQL deadlock (1213) or lock wait timeout (1205), possibly wrapped as a cause. */
export function isLockConflictError(error: unknown): boolean {
  let current: any = error;
  for (let depth = 0; current && depth < 4; depth += 1) {
    if (
      current.errno === 1213 ||
      current.errno === 1205 ||
      current.code === 'ER_LOCK_DEADLOCK' ||
      current.code === 'ER_LOCK_WAIT_TIMEOUT'
    ) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

/**
 * Run a whole write transaction; on a deadlock or lock wait timeout retry the
 * entire transaction once, then surface a retryable CONFLICT.
 */
export async function runWithLockRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!isLockConflictError(error)) throw error;
  }
  try {
    return await run();
  } catch (error) {
    if (isLockConflictError(error)) fail('CONFLICT', LOCK_CONFLICT_MESSAGE);
    throw error;
  }
}

async function requireDb() {
  const db = await getDb();
  if (!db) fail('INTERNAL_SERVER_ERROR', 'Database not available');
  // Every write transaction in this service retries once on a lock conflict.
  return new Proxy(db, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (prop === 'transaction' && typeof value === 'function') {
        return (...args: unknown[]) =>
          runWithLockRetry(() =>
            (value as (...a: unknown[]) => Promise<unknown>).apply(target, args),
          );
      }
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as typeof db;
}

async function audit(
  tx: Tx,
  input: {
    actorUserId: number;
    action: string;
    targetType: string;
    targetId: number;
    before?: unknown;
    after?: unknown;
    metadata?: Record<string, unknown>;
  },
) {
  await tx.insert(managerialAuditLogs).values({
    actorUserId: input.actorUserId,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    beforeData: input.before ?? null,
    afterData: input.after ?? null,
    metadata: input.metadata ?? null,
  });
}

function pickCampaignAudit(row: typeof locationBillboardCampaigns.$inferSelect) {
  return {
    status: row.status,
    creativeStatus: row.creativeStatus,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    quoteAmountCents: row.quoteAmountCents,
    holdExpiresAt: row.holdExpiresAt,
    invoiceId: row.invoiceId,
  };
}

// ---------------------------------------------------------------------------
// Advertisers
// ---------------------------------------------------------------------------

type OwnerRef = { kind: 'agency' | 'agent' | 'developer'; ownerId: number };

/** Name, category and primary user for an owner, read from the owner's own records. */
async function deriveOwnerIdentity(tx: Tx, owner: OwnerRef) {
  if (owner.kind === 'agency') {
    const [agency] = await tx
      .select({ name: agencies.name })
      .from(agencies)
      .where(eq(agencies.id, owner.ownerId))
      .limit(1);
    if (!agency) fail('NOT_FOUND', 'Agency not found.');
    const [admin] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.agencyId, owner.ownerId), eq(users.role, 'agency_admin')))
      .orderBy(asc(users.id))
      .limit(1);
    if (!admin) fail('PRECONDITION_FAILED', 'The agency has no admin user.');
    return {
      businessName: String(agency.name),
      category: 'agency' as const,
      primaryUserId: Number(admin.id),
    };
  }
  if (owner.kind === 'agent') {
    const [agent] = await tx
      .select({
        userId: agents.userId,
        firstName: agents.firstName,
        lastName: agents.lastName,
        displayName: agents.displayName,
      })
      .from(agents)
      .where(eq(agents.id, owner.ownerId))
      .limit(1);
    if (!agent || !agent.userId) fail('NOT_FOUND', 'Agent not found.');
    return {
      businessName: agent.displayName || `${agent.firstName} ${agent.lastName}`.trim(),
      category: 'agent' as const,
      primaryUserId: Number(agent.userId),
    };
  }
  const [organisation] = await tx
    .select({ name: developerOrganisations.name })
    .from(developerOrganisations)
    .where(eq(developerOrganisations.id, owner.ownerId))
    .limit(1);
  if (!organisation) fail('NOT_FOUND', 'Developer organisation not found.');
  const [member] = await tx
    .select({ userId: developerOrganisationMemberships.userId })
    .from(developerOrganisationMemberships)
    .where(
      and(
        eq(developerOrganisationMemberships.organisationId, owner.ownerId),
        eq(developerOrganisationMemberships.status, 'active'),
      ),
    )
    .orderBy(asc(developerOrganisationMemberships.id))
    .limit(1);
  if (!member) fail('PRECONDITION_FAILED', 'The developer organisation has no active member.');
  return {
    businessName: String(organisation.name),
    category: 'developer' as const,
    primaryUserId: Number(member.userId),
  };
}

function ownerColumns(owner: OwnerRef) {
  return {
    ownerKind: owner.kind,
    agencyId: owner.kind === 'agency' ? owner.ownerId : null,
    agentId: owner.kind === 'agent' ? owner.ownerId : null,
    developerOrganisationId: owner.kind === 'developer' ? owner.ownerId : null,
  };
}

function ownerPredicate(owner: OwnerRef) {
  return owner.kind === 'agency'
    ? eq(locationBillboardAdvertisers.agencyId, owner.ownerId)
    : owner.kind === 'agent'
      ? eq(locationBillboardAdvertisers.agentId, owner.ownerId)
      : eq(locationBillboardAdvertisers.developerOrganisationId, owner.ownerId);
}

/** Operator create: the advertiser is the owner (agency, agent or developer org). */
export async function createAdvertiser(input: {
  actor: Actor;
  ownerKind: 'agency' | 'agent' | 'developer';
  ownerId: number;
}) {
  assertOperator(input.actor);
  const owner: OwnerRef = { kind: input.ownerKind, ownerId: input.ownerId };
  const db = await requireDb();
  return db.transaction(async tx => {
    const [existing] = await tx
      .select({ id: locationBillboardAdvertisers.id })
      .from(locationBillboardAdvertisers)
      .where(ownerPredicate(owner))
      .limit(1);
    if (existing) return { id: Number(existing.id), created: false };
    const identity = await deriveOwnerIdentity(tx, owner);
    const [insert] = await tx
      .insert(locationBillboardAdvertisers)
      .values({
        ...ownerColumns(owner),
        businessName: identity.businessName,
        category: identity.category,
        primaryUserId: identity.primaryUserId,
        status: 'pending_review',
        createdByUserId: input.actor.id,
      })
      .$returningId();
    const advertiserId = Number(insert.id);
    await audit(tx, {
      actorUserId: input.actor.id,
      action: 'location_billboard.advertiser_created',
      targetType: 'location_billboard_advertiser',
      targetId: advertiserId,
      before: null,
      after: { ...owner, ...identity, status: 'pending_review' },
    });
    return { id: advertiserId, created: true };
  });
}

/**
 * Self-serve: find or create the advertiser for the caller's owner context.
 * Approved immediately for an active/verified owner; otherwise pending_review.
 * An existing advertiser keeps its status (suspended or rejected stays so).
 */
async function ensureAdvertiserForContext(
  tx: Tx,
  user: { id: number },
  context: AdvertisingOwnerContext,
) {
  const owner: OwnerRef = { kind: context.kind, ownerId: context.ownerId };
  const [existing] = await tx
    .select()
    .from(locationBillboardAdvertisers)
    .where(ownerPredicate(owner))
    .limit(1)
    .for('update');
  if (existing) {
    if (existing.status === 'pending_review' && context.eligible) {
      await tx
        .update(locationBillboardAdvertisers)
        .set({
          status: 'approved',
          statusReason: null,
          reviewedAt: toLocationBillboardDbUtc(new Date()),
        })
        .where(eq(locationBillboardAdvertisers.id, existing.id));
      return { ...existing, status: 'approved' as const };
    }
    return existing;
  }
  const status = context.eligible ? ('approved' as const) : ('pending_review' as const);
  const [insert] = await tx
    .insert(locationBillboardAdvertisers)
    .values({
      ...ownerColumns(owner),
      businessName: context.label.slice(0, 255),
      category: context.kind,
      primaryUserId: user.id,
      status,
      reviewedAt: context.eligible ? toLocationBillboardDbUtc(new Date()) : null,
      createdByUserId: user.id,
    })
    .$returningId();
  const advertiserId = Number(insert.id);
  await audit(tx, {
    actorUserId: user.id,
    action: 'location_billboard.advertiser_created',
    targetType: 'location_billboard_advertiser',
    targetId: advertiserId,
    before: null,
    after: { ...owner, businessName: context.label, status, source: 'self_serve' },
  });
  const [row] = await tx
    .select()
    .from(locationBillboardAdvertisers)
    .where(eq(locationBillboardAdvertisers.id, advertiserId))
    .limit(1);
  return row as typeof locationBillboardAdvertisers.$inferSelect;
}

async function setAdvertiserStatus(input: {
  actor: Actor;
  advertiserId: number;
  to: LocationBillboardAdvertiserStatus;
  from: readonly LocationBillboardAdvertiserStatus[];
  reason?: string;
  action: string;
}) {
  assertOperator(input.actor);
  const reason = input.reason?.trim() || null;
  if ((input.to === 'suspended' || input.to === 'rejected') && !reason) {
    fail('BAD_REQUEST', 'A reason is required.');
  }
  const db = await requireDb();
  return db.transaction(async tx => {
    const [row] = await tx
      .select()
      .from(locationBillboardAdvertisers)
      .where(eq(locationBillboardAdvertisers.id, input.advertiserId))
      .limit(1)
      .for('update');
    if (!row) fail('NOT_FOUND', 'Advertiser not found.');
    if (!input.from.includes(row.status as LocationBillboardAdvertiserStatus)) {
      fail('CONFLICT', `An advertiser that is ${row.status} cannot become ${input.to}.`);
    }
    await tx
      .update(locationBillboardAdvertisers)
      .set({
        status: input.to,
        statusReason: reason,
        reviewedByUserId: input.actor.id,
        reviewedAt: toLocationBillboardDbUtc(new Date()),
      })
      .where(eq(locationBillboardAdvertisers.id, row.id));
    await audit(tx, {
      actorUserId: input.actor.id,
      action: input.action,
      targetType: 'location_billboard_advertiser',
      targetId: row.id,
      before: { status: row.status, statusReason: row.statusReason },
      after: { status: input.to, statusReason: reason },
    });
    return { id: row.id, status: input.to };
  });
}

export const approveAdvertiser = (input: { actor: Actor; advertiserId: number }) =>
  setAdvertiserStatus({
    ...input,
    to: 'approved',
    from: ['pending_review', 'suspended'],
    action: 'location_billboard.advertiser_approved',
  });

export const suspendAdvertiser = (input: { actor: Actor; advertiserId: number; reason: string }) =>
  setAdvertiserStatus({
    ...input,
    to: 'suspended',
    from: ['approved'],
    action: 'location_billboard.advertiser_suspended',
  });

export const rejectAdvertiser = (input: { actor: Actor; advertiserId: number; reason: string }) =>
  setAdvertiserStatus({
    ...input,
    to: 'rejected',
    from: ['pending_review'],
    action: 'location_billboard.advertiser_rejected',
  });

export async function listAdvertisers(input: { actor: Actor }) {
  assertOperator(input.actor);
  const db = await requireDb();
  return db
    .select()
    .from(locationBillboardAdvertisers)
    .orderBy(desc(locationBillboardAdvertisers.id))
    .limit(200);
}

// ---------------------------------------------------------------------------
// Slots
// ---------------------------------------------------------------------------

export async function setSlotEnabled(input: {
  actor: Actor;
  canonicalPlaceId: string;
  enabled: boolean;
  /** 30-day price in cents. Required to enable unless the slot already has one. */
  priceMinor?: number;
}) {
  assertOperator(input.actor);
  if (!PLACE_ID_REGEX.test(input.canonicalPlaceId)) fail('BAD_REQUEST', 'Invalid place id.');
  if (
    input.priceMinor !== undefined &&
    (!Number.isSafeInteger(input.priceMinor) ||
      input.priceMinor <= 0 ||
      input.priceMinor > MAX_QUOTE_AMOUNT_CENTS)
  ) {
    fail('BAD_REQUEST', 'The price must be a positive whole number of cents.');
  }
  const db = await requireDb();
  const status = input.enabled ? 'enabled' : 'disabled';
  return db.transaction(async tx => {
    const [exists] = await tx
      .select({ placeId: place.placeId })
      .from(place)
      .where(eq(place.placeId, input.canonicalPlaceId))
      .limit(1);
    if (!exists) fail('NOT_FOUND', 'That place does not exist in the canonical place table.');
    const [slot] = await tx
      .select()
      .from(locationBillboardSlots)
      .where(eq(locationBillboardSlots.canonicalPlaceId, input.canonicalPlaceId))
      .limit(1)
      .for('update');
    const priceMinor = input.priceMinor ?? slot?.priceMinor ?? null;
    if (input.enabled && !(Number(priceMinor) > 0)) {
      fail('BAD_REQUEST', 'A price is required to enable a billboard slot.');
    }
    if (!slot) {
      await tx.insert(locationBillboardSlots).values({
        canonicalPlaceId: input.canonicalPlaceId,
        status,
        priceMinor,
        createdByUserId: input.actor.id,
      });
    } else if (slot.status !== status || slot.priceMinor !== priceMinor) {
      await tx
        .update(locationBillboardSlots)
        .set({ status, priceMinor })
        .where(eq(locationBillboardSlots.canonicalPlaceId, input.canonicalPlaceId));
    }
    // managerial_audit_logs.target_id is an integer; a slot is keyed by a
    // string place id, so the place id travels in metadata (target_id = 0).
    await audit(tx, {
      actorUserId: input.actor.id,
      action: input.enabled
        ? 'location_billboard.slot_enabled'
        : 'location_billboard.slot_disabled',
      targetType: 'location_billboard_slot',
      targetId: 0,
      before: { status: slot?.status ?? null, priceMinor: slot?.priceMinor ?? null },
      after: { status, priceMinor },
      metadata: { canonicalPlaceId: input.canonicalPlaceId },
    });
    return { canonicalPlaceId: input.canonicalPlaceId, status, priceMinor };
  });
}

/** Tier and default 30-day price (cents) for a place, to prefill the admin price field. */
export async function getSlotPriceDefault(input: { actor: Actor; canonicalPlaceId: string }) {
  assertOperator(input.actor);
  if (!PLACE_ID_REGEX.test(input.canonicalPlaceId)) fail('BAD_REQUEST', 'Invalid place id.');
  const db = await requireDb();
  const [row] = await db
    .select({ searchScope: place.searchScope })
    .from(place)
    .where(eq(place.placeId, input.canonicalPlaceId))
    .limit(1);
  if (!row) fail('NOT_FOUND', 'That place does not exist in the canonical place table.');
  const tier = locationBillboardTierForScope(row.searchScope);
  return {
    tier,
    defaultPriceMinor: tier ? LOCATION_BILLBOARD_DEFAULT_PRICE_MINOR[tier] : null,
  };
}

export async function listSlots(input: { actor: Actor }) {
  assertOperator(input.actor);
  const db = await requireDb();
  return db
    .select()
    .from(locationBillboardSlots)
    .orderBy(asc(locationBillboardSlots.canonicalPlaceId));
}

// ---------------------------------------------------------------------------
// Campaign lifecycle
// ---------------------------------------------------------------------------

async function lockCampaign(tx: Tx, campaignId: number) {
  const [row] = await tx
    .select()
    .from(locationBillboardCampaigns)
    .where(eq(locationBillboardCampaigns.id, campaignId))
    .limit(1)
    .for('update');
  if (!row) fail('NOT_FOUND', 'Campaign not found.');
  return row as typeof locationBillboardCampaigns.$inferSelect;
}

async function transition(
  tx: Tx,
  input: {
    actor: Actor;
    campaign: typeof locationBillboardCampaigns.$inferSelect;
    to: LocationBillboardCampaignStatus;
    action: string;
    set?: Partial<typeof locationBillboardCampaigns.$inferInsert>;
    metadata?: Record<string, unknown>;
  },
) {
  const from = input.campaign.status as LocationBillboardCampaignStatus;
  if (!canTransitionLocationBillboardCampaign(from, input.to)) {
    fail('CONFLICT', `A ${from} campaign cannot become ${input.to}.`);
  }
  await tx
    .update(locationBillboardCampaigns)
    .set({
      ...input.set,
      status: input.to,
      statusChangedByUserId: input.actor.id,
      statusChangedAt: toLocationBillboardDbUtc(new Date()),
    })
    .where(eq(locationBillboardCampaigns.id, input.campaign.id));
  const after = { ...input.campaign, ...input.set, status: input.to };
  await audit(tx, {
    actorUserId: input.actor.id,
    action: input.action,
    targetType: 'location_billboard_campaign',
    targetId: input.campaign.id,
    before: pickCampaignAudit(input.campaign),
    after: pickCampaignAudit(after as typeof input.campaign),
    metadata: input.metadata,
  });
}

export async function createDraft(input: {
  actor: Actor;
  advertiserId: number;
  canonicalPlaceId: string;
  startsAt: Date;
}) {
  assertOperator(input.actor);
  if (!PLACE_ID_REGEX.test(input.canonicalPlaceId)) fail('BAD_REQUEST', 'Invalid place id.');
  if (!Number.isFinite(input.startsAt.getTime())) fail('BAD_REQUEST', 'Invalid start date.');
  const now = new Date();
  const startOfTodayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (input.startsAt.getTime() < startOfTodayUtc) {
    fail('BAD_REQUEST', 'The start date cannot be in the past.');
  }
  const window = buildLocationBillboardWindow(input.startsAt);
  const db = await requireDb();
  return db.transaction(async tx => {
    const [advertiser] = await tx
      .select()
      .from(locationBillboardAdvertisers)
      .where(eq(locationBillboardAdvertisers.id, input.advertiserId))
      .limit(1)
      .for('update');
    if (!advertiser) fail('NOT_FOUND', 'Advertiser not found.');
    if (advertiser.status !== 'approved' && advertiser.status !== 'pending_review') {
      fail('PRECONDITION_FAILED', 'The advertiser cannot take new campaigns.');
    }
    const [slot] = await tx
      .select()
      .from(locationBillboardSlots)
      .where(eq(locationBillboardSlots.canonicalPlaceId, input.canonicalPlaceId))
      .limit(1);
    if (!slot) fail('PRECONDITION_FAILED', 'That place has no billboard slot.');
    const [insert] = await tx
      .insert(locationBillboardCampaigns)
      .values({
        advertiserId: advertiser.id,
        canonicalPlaceId: input.canonicalPlaceId,
        status: 'draft',
        startsAt: toLocationBillboardDbUtc(window.startsAt),
        endsAt: toLocationBillboardDbUtc(window.endsAt),
        createdByUserId: input.actor.id,
        statusChangedByUserId: input.actor.id,
        statusChangedAt: toLocationBillboardDbUtc(new Date()),
      })
      .$returningId();
    const id = Number(insert.id);
    await audit(tx, {
      actorUserId: input.actor.id,
      action: 'location_billboard.campaign_drafted',
      targetType: 'location_billboard_campaign',
      targetId: id,
      before: null,
      after: {
        status: 'draft',
        advertiserId: advertiser.id,
        canonicalPlaceId: input.canonicalPlaceId,
        startsAt: toLocationBillboardDbUtc(window.startsAt),
        endsAt: toLocationBillboardDbUtc(window.endsAt),
      },
    });
    return { id, startsAt: window.startsAt, endsAt: window.endsAt };
  });
}

/**
 * Quote = RESERVE. One transaction: lock the slot row first, then re-read
 * holding campaigns with locking reads, so two concurrent quotes for an
 * overlapping window on the same place serialise and exactly one wins.
 */
export async function quoteCampaign(input: {
  actor: Actor;
  campaignId: number;
  amountCents: number;
  holdExpiresAt: Date;
  now?: Date;
  /**
   * Internal: set by the self-serve booking, which has already authorised the
   * caller, to run the same reservation inside its own transaction.
   */
  tx?: Tx;
  selfServe?: boolean;
}) {
  if (!input.selfServe) assertOperator(input.actor);
  requireLocationBillboardSalesOpen('Location billboard quoting');
  const now = input.now ?? new Date();
  if (
    !Number.isSafeInteger(input.amountCents) ||
    input.amountCents <= 0 ||
    input.amountCents > MAX_QUOTE_AMOUNT_CENTS
  ) {
    fail('BAD_REQUEST', 'The quote amount must be a positive whole number of cents.');
  }
  if (!Number.isFinite(input.holdExpiresAt.getTime()) || input.holdExpiresAt <= now) {
    fail('BAD_REQUEST', 'The quote expiry must be in the future.');
  }
  const db = input.tx ?? (await requireDb());

  // Unlocked pre-read, only to learn which slot to lock. Everything that
  // decides the outcome is re-read under the locks below.
  const [pre] = await db
    .select({ placeId: locationBillboardCampaigns.canonicalPlaceId })
    .from(locationBillboardCampaigns)
    .where(eq(locationBillboardCampaigns.id, input.campaignId))
    .limit(1);
  if (!pre) fail('NOT_FOUND', 'Campaign not found.');

  const run = async (tx: Tx) => {
    const [slot] = await tx
      .select()
      .from(locationBillboardSlots)
      .where(eq(locationBillboardSlots.canonicalPlaceId, pre.placeId))
      .limit(1)
      .for('update');
    if (!slot) fail('PRECONDITION_FAILED', 'That place has no billboard slot.');
    if (slot.status !== 'enabled')
      fail('PRECONDITION_FAILED', 'That billboard slot is not enabled.');

    const campaign = await lockCampaign(tx, input.campaignId);
    if (campaign.canonicalPlaceId !== pre.placeId) fail('CONFLICT', 'Campaign place changed.');
    if (campaign.status !== 'draft')
      fail('CONFLICT', `A ${campaign.status} campaign cannot be quoted.`);
    const startsAt = fromLocationBillboardDbUtc(campaign.startsAt);
    const endsAt = fromLocationBillboardDbUtc(campaign.endsAt);
    if (!startsAt || !endsAt) fail('PRECONDITION_FAILED', 'The campaign has no window.');
    if (endsAt <= now) fail('PRECONDITION_FAILED', 'The campaign window has already ended.');

    const [advertiser] = await tx
      .select({ status: locationBillboardAdvertisers.status })
      .from(locationBillboardAdvertisers)
      .where(eq(locationBillboardAdvertisers.id, campaign.advertiserId))
      .limit(1)
      .for('update');
    if (
      !advertiser ||
      (advertiser.status !== 'approved' && advertiser.status !== 'pending_review')
    ) {
      fail('PRECONDITION_FAILED', 'The advertiser cannot be quoted.');
    }

    const holding = await tx
      .select({
        id: locationBillboardCampaigns.id,
        canonicalPlaceId: locationBillboardCampaigns.canonicalPlaceId,
        status: locationBillboardCampaigns.status,
        startsAt: locationBillboardCampaigns.startsAt,
        endsAt: locationBillboardCampaigns.endsAt,
        holdExpiresAt: locationBillboardCampaigns.holdExpiresAt,
        bookingSource: locationBillboardCampaigns.bookingSource,
      })
      .from(locationBillboardCampaigns)
      .where(
        and(
          eq(locationBillboardCampaigns.canonicalPlaceId, campaign.canonicalPlaceId),
          inArray(locationBillboardCampaigns.status, [...LOCATION_BILLBOARD_HOLDING_STATUSES]),
          sql`${locationBillboardCampaigns.id} <> ${campaign.id}`,
        ),
      )
      .for('update');
    const conflicts = findLocationBillboardReservationConflicts({
      candidatePlaceId: campaign.canonicalPlaceId,
      candidate: { startsAt, endsAt },
      now,
      reservations: holding.map(toLocationBillboardReservation),
    });
    if (conflicts.length > 0) {
      fail('CONFLICT', 'That place is already reserved for an overlapping period.');
    }

    await transition(tx, {
      actor: input.actor,
      campaign,
      to: 'quoted',
      action: 'location_billboard.campaign_quoted',
      set: {
        quoteAmountCents: input.amountCents,
        quoteCurrency: 'ZAR',
        holdExpiresAt: toLocationBillboardDbUtc(input.holdExpiresAt),
      },
    });
    return { id: campaign.id, status: 'quoted' as const };
  };
  return input.tx ? run(input.tx) : db.transaction(run);
}

export async function issueInvoice(input: {
  actor: Actor;
  campaignId: number;
  /** Internal: the self-serve booking runs this inside its own transaction. */
  tx?: Tx;
  ownerBooked?: boolean;
}) {
  if (!input.ownerBooked) assertOperator(input.actor);
  const db = input.tx ?? (await requireDb());
  const run = async (tx: Tx) => {
    const campaign = await lockCampaign(tx, input.campaignId);
    if (campaign.invoiceId && campaign.status !== 'quoted') {
      // Replay after the campaign already moved on: return the existing invoice.
      return { campaignId: campaign.id, invoiceId: campaign.invoiceId, created: false };
    }
    if (campaign.status !== 'quoted') {
      fail('CONFLICT', `A ${campaign.status} campaign cannot be invoiced.`);
    }
    const { invoice, created } = await createLocationBillboardInvoice({
      actorUser: input.actor,
      campaignId: campaign.id,
      tx,
      ownerBooked: input.ownerBooked,
    });
    await transition(tx, {
      actor: input.actor,
      campaign: { ...campaign, invoiceId: invoice.id },
      to: 'invoiced',
      action: 'location_billboard.campaign_invoiced',
      metadata: { invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber },
    });
    return { campaignId: campaign.id, invoiceId: invoice.id, created };
  };
  return input.tx ? run(input.tx) : db.transaction(run);
}

// ---------------------------------------------------------------------------
// Creative
// ---------------------------------------------------------------------------

export type BillboardCreativeInput =
  | { type: 'artwork'; imageKey: string; altText: string; mobileImageKey?: string | null }
  | {
      type: 'structured';
      headline: string;
      body: string;
      ctaLabel: string;
      imageKey?: string | null;
    };

function boundedText(value: unknown, label: string, max: number, required = true): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (required && !text) fail('BAD_REQUEST', `${label} is required.`);
  if (text.length > max) fail('BAD_REQUEST', `${label} must be at most ${max} characters.`);
  return text;
}

function normaliseCreative(input: BillboardCreativeInput) {
  if (input.type === 'artwork') {
    if (!isBillboardMediaKey(input.imageKey)) {
      fail('BAD_REQUEST', 'The image must be uploaded through the billboard upload.');
    }
    if (input.mobileImageKey && !isBillboardMediaKey(input.mobileImageKey)) {
      fail('BAD_REQUEST', 'The mobile image must be uploaded through the billboard upload.');
    }
    return {
      type: 'artwork' as const,
      value: {
        imageKey: input.imageKey,
        mobileImageKey: input.mobileImageKey || null,
        altText: boundedText(input.altText, 'Alt text', 200),
      },
    };
  }
  if (input.imageKey && !isBillboardMediaKey(input.imageKey)) {
    fail('BAD_REQUEST', 'The image must be uploaded through the billboard upload.');
  }
  return {
    type: 'structured' as const,
    value: {
      headline: boundedText(input.headline, 'Headline', 70),
      body: boundedText(input.body, 'Body', 160),
      ctaLabel: boundedText(input.ctaLabel, 'Button label', 30),
      imageKey: input.imageKey || null,
    },
  };
}

const AUTOMATIC = { system: true, automatic: true } as const;

/** The destination-owner reference for an advertiser row. */
function destinationOwnerOf(advertiser: {
  ownerKind: string;
  agencyId: number | null;
  agentId: number | null;
  developerOrganisationId: number | null;
}): BillboardDestinationOwner {
  return advertiser.ownerKind === 'agency'
    ? { kind: 'agency', ownerId: Number(advertiser.agencyId) }
    : advertiser.ownerKind === 'agent'
      ? { kind: 'agent', ownerId: Number(advertiser.agentId) }
      : { kind: 'developer', ownerId: Number(advertiser.developerOrganisationId) };
}

export async function setCreative(input: {
  actor: Actor;
  campaignId: number;
  creative: BillboardCreativeInput;
  /** External https destination. Ignored when `destination` is an internal page. */
  ctaUrl?: string;
  /** Internal page: an entity reference, never a path (resolved at delivery). */
  destination?: { kind: 'internal'; entityType: BillboardDestinationEntityType; entityId: number };
  /** Owner (self-serve) submission: replaces the operator check. */
  authorise?: (tx: Tx, campaign: typeof locationBillboardCampaigns.$inferSelect) => Promise<void>;
}) {
  if (!input.authorise) assertOperator(input.actor);
  const creative = normaliseCreative(input.creative);
  const internal = input.destination?.kind === 'internal' ? input.destination : null;
  const cta = internal ? null : validateBillboardCtaUrl(input.ctaUrl ?? '');
  if (cta && !cta.ok) fail('BAD_REQUEST', `The destination link is not allowed (${cta.reason}).`);
  const db = await requireDb();
  return db.transaction(async tx => {
    const campaign = await lockCampaign(tx, input.campaignId);
    if (input.authorise) await input.authorise(tx, campaign);
    if (campaign.status === 'ended' || campaign.status === 'cancelled') {
      fail('CONFLICT', `A ${campaign.status} campaign cannot be edited.`);
    }
    if (internal) {
      const [advertiser] = await tx
        .select()
        .from(locationBillboardAdvertisers)
        .where(eq(locationBillboardAdvertisers.id, campaign.advertiserId))
        .limit(1);
      const owner = advertiser ? destinationOwnerOf(advertiser) : null;
      if (
        !owner ||
        !(await ownerMayLinkDestination(tx, owner, internal.entityType, internal.entityId))
      ) {
        fail('BAD_REQUEST', 'Choose one of your own published pages.');
      }
    }
    await tx
      .update(locationBillboardCampaigns)
      .set({
        creativeType: creative.type,
        creative: creative.value,
        ctaUrl: internal ? null : cta!.ok ? cta!.url : null,
        destinationKind: internal ? 'internal' : 'external',
        destinationEntityType: internal ? internal.entityType : null,
        destinationEntityId: internal ? internal.entityId : null,
        // Any change, including after approval, goes back to review.
        creativeStatus: 'submitted',
        creativeReviewedByUserId: null,
        creativeReviewedAt: null,
        creativeRejectionReason: null,
      })
      .where(eq(locationBillboardCampaigns.id, campaign.id));
    // A self-serve campaign must not stay live with an unapproved creative:
    // demote it to scheduled (system audit). Approval re-promotes it.
    if (campaign.bookingSource === 'self_serve' && campaign.status === 'active') {
      await tx
        .update(locationBillboardCampaigns)
        .set({
          status: 'scheduled',
          statusChangedByUserId: input.actor.id,
          statusChangedAt: toLocationBillboardDbUtc(new Date()),
        })
        .where(
          and(
            eq(locationBillboardCampaigns.id, campaign.id),
            eq(locationBillboardCampaigns.status, 'active'),
          ),
        );
      await audit(tx, {
        actorUserId: campaign.createdByUserId,
        action: 'location_billboard.campaign_demoted',
        targetType: 'location_billboard_campaign',
        targetId: campaign.id,
        before: { status: 'active' },
        after: { status: 'scheduled' },
        metadata: { ...AUTOMATIC, reason: 'creative_resubmitted' },
      });
    }
    await audit(tx, {
      actorUserId: input.actor.id,
      action: 'location_billboard.creative_submitted',
      targetType: 'location_billboard_campaign',
      targetId: campaign.id,
      before: {
        creativeStatus: campaign.creativeStatus,
        ctaUrl: campaign.ctaUrl,
        creative: campaign.creative,
      },
      after: {
        creativeStatus: 'submitted',
        ctaUrl: internal ? null : cta!.ok ? cta!.url : null,
        destination: internal ?? { kind: 'external' },
        creative: creative.value,
      },
    });
    return { id: campaign.id, creativeStatus: 'submitted' as const };
  });
}

export async function approveCreative(input: { actor: Actor; campaignId: number }) {
  assertOperator(input.actor);
  const db = await requireDb();
  return db.transaction(async tx => {
    const campaign = await lockCampaign(tx, input.campaignId);
    if (campaign.creativeStatus !== 'submitted') {
      fail('CONFLICT', 'Only a submitted creative can be approved.');
    }
    if (!campaign.creative || !campaign.creativeType) fail('PRECONDITION_FAILED', 'No creative.');
    if (campaign.destinationKind === 'internal') {
      if (!campaign.destinationEntityType || !campaign.destinationEntityId) {
        fail('PRECONDITION_FAILED', 'The stored destination page is not valid.');
      }
      const resolved = await resolveDestinationPath(
        tx,
        campaign.destinationEntityType,
        Number(campaign.destinationEntityId),
      );
      if (!resolved) fail('PRECONDITION_FAILED', 'The destination page is not published.');
    } else {
      const cta = validateBillboardCtaUrl(campaign.ctaUrl);
      if (!cta.ok) fail('PRECONDITION_FAILED', 'The stored destination link is not valid.');
    }
    await tx
      .update(locationBillboardCampaigns)
      .set({
        creativeStatus: 'approved',
        creativeReviewedByUserId: input.actor.id,
        creativeReviewedAt: toLocationBillboardDbUtc(new Date()),
        creativeRejectionReason: null,
      })
      .where(eq(locationBillboardCampaigns.id, campaign.id));
    await audit(tx, {
      actorUserId: input.actor.id,
      action: 'location_billboard.creative_approved',
      targetType: 'location_billboard_campaign',
      targetId: campaign.id,
      before: { creativeStatus: campaign.creativeStatus },
      after: { creativeStatus: 'approved' },
    });
    // Self-serve: if payment is already verified, go live without admin clicks.
    await autoAdvanceSelfServeCampaign(tx, campaign.id);
    return { id: campaign.id, creativeStatus: 'approved' as const };
  });
}

export async function rejectCreative(input: { actor: Actor; campaignId: number; reason: string }) {
  assertOperator(input.actor);
  const reason = boundedText(input.reason, 'Reason', 1000);
  const db = await requireDb();
  return db.transaction(async tx => {
    const campaign = await lockCampaign(tx, input.campaignId);
    if (campaign.creativeStatus !== 'submitted' && campaign.creativeStatus !== 'approved') {
      fail('CONFLICT', 'There is no creative to reject.');
    }
    await tx
      .update(locationBillboardCampaigns)
      .set({
        creativeStatus: 'rejected',
        creativeReviewedByUserId: input.actor.id,
        creativeReviewedAt: toLocationBillboardDbUtc(new Date()),
        creativeRejectionReason: reason,
      })
      .where(eq(locationBillboardCampaigns.id, campaign.id));
    await audit(tx, {
      actorUserId: input.actor.id,
      action: 'location_billboard.creative_rejected',
      targetType: 'location_billboard_campaign',
      targetId: campaign.id,
      before: { creativeStatus: campaign.creativeStatus },
      after: { creativeStatus: 'rejected', reason },
    });
    return { id: campaign.id, creativeStatus: 'rejected' as const };
  });
}

// ---------------------------------------------------------------------------
// Schedule / run state
// ---------------------------------------------------------------------------

async function readinessFor(
  tx: Tx,
  campaign: typeof locationBillboardCampaigns.$inferSelect,
  now: Date,
) {
  const [advertiser] = await tx
    .select({ status: locationBillboardAdvertisers.status })
    .from(locationBillboardAdvertisers)
    .where(eq(locationBillboardAdvertisers.id, campaign.advertiserId))
    .limit(1);
  const [invoice] = campaign.invoiceId
    ? await tx
        .select({ id: billingInvoices.id, status: billingInvoices.status })
        .from(billingInvoices)
        .where(eq(billingInvoices.id, campaign.invoiceId))
        .limit(1)
    : [];
  const [verified] = campaign.invoiceId
    ? await tx
        .select({ n: sql<number>`COUNT(*)` })
        .from(billingPayments)
        .where(
          and(
            eq(billingPayments.invoiceId, campaign.invoiceId),
            eq(billingPayments.state, 'verified'),
          ),
        )
    : [{ n: 0 }];
  return {
    advertiserStatus: (advertiser?.status ?? 'rejected') as LocationBillboardAdvertiserStatus,
    invoiceStatus: (invoice?.status as string | undefined) ?? null,
    verifiedPaymentCount: Number(verified?.n ?? 0),
    endsAt: fromLocationBillboardDbUtc(campaign.endsAt),
    now,
  };
}

function requireEnabled(operation: string) {
  if (!isLocationBillboardEnabled()) {
    fail(
      'PRECONDITION_FAILED',
      `${operation} is unavailable: the location billboard product is not enabled.`,
    );
  }
}

export async function scheduleCampaign(input: { actor: Actor; campaignId: number; now?: Date }) {
  assertOperator(input.actor);
  requireEnabled('Scheduling');
  const now = input.now ?? new Date();
  const db = await requireDb();
  return db.transaction(async tx => {
    const campaign = await lockCampaign(tx, input.campaignId);
    const readiness = await readinessFor(tx, campaign, now);
    const block = locationBillboardScheduleBlock({
      status: campaign.status as LocationBillboardCampaignStatus,
      creativeStatus: campaign.creativeStatus,
      ...readiness,
    });
    if (block) fail('PRECONDITION_FAILED', `This campaign cannot be scheduled yet (${block}).`);
    await transition(tx, {
      actor: input.actor,
      campaign,
      to: 'scheduled',
      action: 'location_billboard.campaign_scheduled',
    });
    return { id: campaign.id, status: 'scheduled' as const };
  });
}

async function runStateChange(input: {
  actor: Actor;
  campaignId: number;
  to: LocationBillboardCampaignStatus;
  action: string;
  requireReady?: boolean;
  requireWindowOpen?: boolean;
  reason?: string;
  now?: Date;
  /** Extra guard run under the campaign lock, before the transition. */
  beforeTransition?: (
    tx: Tx,
    campaign: typeof locationBillboardCampaigns.$inferSelect,
  ) => Promise<void>;
}) {
  assertOperator(input.actor);
  const now = input.now ?? new Date();
  const db = await requireDb();
  return db.transaction(async tx => {
    const campaign = await lockCampaign(tx, input.campaignId);
    if (
      !canTransitionLocationBillboardCampaign(
        campaign.status as LocationBillboardCampaignStatus,
        input.to,
      )
    ) {
      fail('CONFLICT', `A ${campaign.status} campaign cannot become ${input.to}.`);
    }
    if (input.requireWindowOpen) {
      const endsAt = fromLocationBillboardDbUtc(campaign.endsAt);
      if (!endsAt || endsAt <= now) fail('PRECONDITION_FAILED', 'The campaign window has ended.');
    }
    if (input.requireReady) {
      requireEnabled('Activation');
      const readiness = await readinessFor(tx, campaign, now);
      const block = locationBillboardReadinessBlock({
        creativeStatus: campaign.creativeStatus,
        ...readiness,
      });
      if (block) fail('PRECONDITION_FAILED', `This campaign is not ready (${block}).`);
    }
    if (input.beforeTransition) await input.beforeTransition(tx, campaign);
    await transition(tx, {
      actor: input.actor,
      campaign,
      to: input.to,
      action: input.action,
      metadata: input.reason ? { reason: input.reason } : undefined,
    });
    return { id: campaign.id, status: input.to };
  });
}

export const activateCampaign = (input: { actor: Actor; campaignId: number; now?: Date }) =>
  runStateChange({
    ...input,
    to: 'active',
    action: 'location_billboard.campaign_activated',
    requireReady: true,
    requireWindowOpen: true,
  });

/**
 * Self-serve only. Called inside the transaction of whichever step completes
 * the pair (payment verified, creative approved): invoiced -> scheduled when
 * every readiness rule holds, then scheduled -> active when the window has
 * started. A future start stays scheduled until promoteStartedSelfServeCampaigns
 * runs. Operator campaigns are never touched. Audited as a system action.
 */
export async function autoAdvanceSelfServeCampaign(tx: Tx, campaignId: number, now = new Date()) {
  if (!isLocationBillboardEnabled()) return null;
  const campaign = await lockCampaign(tx, campaignId);
  if (campaign.bookingSource !== 'self_serve') return null;
  const system = { id: campaign.createdByUserId };
  let current = campaign;
  if (current.status === 'invoiced') {
    const readiness = await readinessFor(tx, current, now);
    const block = locationBillboardScheduleBlock({
      status: 'invoiced',
      creativeStatus: current.creativeStatus,
      ...readiness,
    });
    if (block) return { status: current.status };
    await transition(tx, {
      actor: system,
      campaign: current,
      to: 'scheduled',
      action: 'location_billboard.campaign_scheduled',
      metadata: { ...AUTOMATIC },
    });
    current = { ...current, status: 'scheduled' };
  }
  if (current.status === 'scheduled') {
    const startsAt = fromLocationBillboardDbUtc(current.startsAt);
    const endsAt = fromLocationBillboardDbUtc(current.endsAt);
    if (startsAt && endsAt && startsAt <= now && endsAt > now) {
      const readiness = await readinessFor(tx, current, now);
      const block = locationBillboardReadinessBlock({
        creativeStatus: current.creativeStatus,
        ...readiness,
      });
      if (!block) {
        await transition(tx, {
          actor: system,
          campaign: current,
          to: 'active',
          action: 'location_billboard.campaign_activated',
          metadata: { ...AUTOMATIC },
        });
        current = { ...current, status: 'active' };
      }
    }
  }
  return { status: current.status };
}

/**
 * Lazy, idempotent, race-safe promote of scheduled self-serve campaigns whose
 * window has started. A conditional UPDATE decides the winner, so concurrent
 * readers promote and audit each campaign once.
 */
export async function promoteStartedSelfServeCampaigns(
  input: { now?: Date; canonicalPlaceId?: string; campaignId?: number; advertiserIds?: number[] } = {},
) {
  if (!isLocationBillboardEnabled()) return 0;
  return promoteStartedSelfServe(await requireDb(), input);
}

export const pauseCampaign = (input: { actor: Actor; campaignId: number }) =>
  runStateChange({ ...input, to: 'paused', action: 'location_billboard.campaign_paused' });

export const resumeCampaign = (input: { actor: Actor; campaignId: number; now?: Date }) =>
  runStateChange({
    ...input,
    to: 'active',
    action: 'location_billboard.campaign_resumed',
    requireReady: true,
    requireWindowOpen: true,
  });

export const endCampaign = (input: { actor: Actor; campaignId: number }) =>
  runStateChange({ ...input, to: 'ended', action: 'location_billboard.campaign_ended' });

/** Cancelling releases the reservation: a cancelled campaign is not a holding status. */
export const cancelCampaign = (input: { actor: Actor; campaignId: number; reason: string }) =>
  runStateChange({
    ...input,
    to: 'cancelled',
    action: 'location_billboard.campaign_cancelled',
    reason: boundedText(input.reason, 'Reason', 1000),
    beforeTransition: assertNoPaymentUnderReview,
  });

/**
 * A cancel must not race a payment that finance is reviewing: finance would
 * approve money for a booking that no longer exists. Resolve the payment first.
 */
async function assertNoPaymentUnderReview(
  tx: Tx,
  campaign: typeof locationBillboardCampaigns.$inferSelect,
) {
  if (!campaign.invoiceId) return;
  const [pending] = await tx
    .select({ n: sql<number>`COUNT(*)` })
    .from(billingPayments)
    .where(
      and(
        eq(billingPayments.invoiceId, campaign.invoiceId),
        inArray(billingPayments.state, ['submitted', 'under_review']),
      ),
    );
  if (Number(pending?.n ?? 0) > 0) {
    fail('CONFLICT', 'A payment is being reviewed; resolve it first.');
  }
}

// ---------------------------------------------------------------------------
// Delivery (single gate) and reporting
// ---------------------------------------------------------------------------

export type DeliverableBillboard = {
  campaignId: number;
  canonicalPlaceId: string;
  advertiserName: string;
  disclosureLabel: string;
  creativeType: 'artwork' | 'structured';
  headline: string | null;
  body: string | null;
  ctaLabel: string | null;
  altText: string | null;
  imageUrl: string | null;
  mobileImageUrl: string | null;
  /** 'internal' destinations are same-origin paths resolved from the entity at read time. */
  destinationKind: 'external' | 'internal';
  /** Internal only: used by the click route, never serialised to the browser. */
  ctaUrl: string;
};

/**
 * The one delivery gate (B0 section 7). Product on AND slot enabled AND
 * advertiser approved AND campaign active AND creative approved AND invoice
 * paid AND a verified payment AND starts_at <= now < ends_at, for exactly this
 * place. Any error or ambiguity returns null (fail closed).
 */
export async function getDeliverableCampaign(
  canonicalPlaceId: string,
  now: Date = new Date(),
): Promise<DeliverableBillboard | null> {
  try {
    if (!isLocationBillboardEnabled()) return null;
    if (typeof canonicalPlaceId !== 'string' || !PLACE_ID_REGEX.test(canonicalPlaceId)) return null;
    const db = await getDb();
    if (!db) return null;
    // A scheduled self-serve campaign whose window has opened goes live here.
    await promoteStartedSelfServeCampaigns({ now, canonicalPlaceId });
    const nowDb = toLocationBillboardDbUtc(now);
    const rows = await db
      .select({
        id: locationBillboardCampaigns.id,
        placeId: locationBillboardCampaigns.canonicalPlaceId,
        creativeType: locationBillboardCampaigns.creativeType,
        creative: locationBillboardCampaigns.creative,
        ctaUrl: locationBillboardCampaigns.ctaUrl,
        destinationKind: locationBillboardCampaigns.destinationKind,
        destinationEntityType: locationBillboardCampaigns.destinationEntityType,
        destinationEntityId: locationBillboardCampaigns.destinationEntityId,
        advertiserName: locationBillboardAdvertisers.businessName,
        ownerKind: locationBillboardAdvertisers.ownerKind,
        agencyId: locationBillboardAdvertisers.agencyId,
        agentId: locationBillboardAdvertisers.agentId,
        developerOrganisationId: locationBillboardAdvertisers.developerOrganisationId,
      })
      .from(locationBillboardCampaigns)
      .innerJoin(
        locationBillboardSlots,
        and(
          eq(locationBillboardSlots.canonicalPlaceId, locationBillboardCampaigns.canonicalPlaceId),
          eq(locationBillboardSlots.status, 'enabled'),
        ),
      )
      .innerJoin(
        locationBillboardAdvertisers,
        and(
          eq(locationBillboardAdvertisers.id, locationBillboardCampaigns.advertiserId),
          eq(locationBillboardAdvertisers.status, 'approved'),
        ),
      )
      .innerJoin(
        billingInvoices,
        and(
          eq(billingInvoices.id, locationBillboardCampaigns.invoiceId),
          eq(billingInvoices.status, 'paid'),
        ),
      )
      .where(
        and(
          eq(locationBillboardCampaigns.canonicalPlaceId, canonicalPlaceId),
          eq(locationBillboardCampaigns.status, 'active'),
          eq(locationBillboardCampaigns.creativeStatus, 'approved'),
          sql`EXISTS (SELECT 1 FROM billing_payments bp WHERE bp.invoice_id = ${billingInvoices.id} AND bp.state = 'verified')`,
          sql`${locationBillboardCampaigns.startsAt} <= ${nowDb}`,
          sql`${locationBillboardCampaigns.endsAt} > ${nowDb}`,
        ),
      )
      .limit(2);
    if (rows.length !== 1) {
      if (rows.length > 1) {
        console.error('[Billboard] Ambiguous delivery: more than one eligible campaign', {
          canonicalPlaceId,
        });
      }
      return null;
    }
    const row = rows[0];
    if (!row.creative || !row.creativeType) return null;
    // External: the stored, validated https link. Internal: the path is rebuilt
    // from the entity now, and the billboard does not render once it is unpublished.
    let destinationUrl: string;
    if (row.destinationKind === 'internal') {
      if (!row.destinationEntityType || !row.destinationEntityId) return null;
      const resolved = await resolveDestinationPath(
        db,
        row.destinationEntityType,
        Number(row.destinationEntityId),
      );
      if (!resolved) return null;
      // The advertiser's owner must STILL be allowed to link this entity (for
      // example an agent who left the agency no longer is): same rule as the
      // options list. Otherwise it is treated like an unpublished page.
      const stillOwned = await ownerMayLinkDestination(
        db,
        destinationOwnerOf(row),
        row.destinationEntityType,
        Number(row.destinationEntityId),
      );
      if (!stillOwned) return null;
      destinationUrl = resolved.path;
    } else {
      const cta = validateBillboardCtaUrl(row.ctaUrl);
      if (!cta.ok) return null;
      destinationUrl = cta.url;
    }
    const creative = row.creative as Record<string, unknown>;
    const imageKey = typeof creative.imageKey === 'string' ? creative.imageKey : null;
    const imageUrl = imageKey ? resolveBillboardImageUrl(imageKey) : null;
    const mobileKey = typeof creative.mobileImageKey === 'string' ? creative.mobileImageKey : null;
    const mobileImageUrl = mobileKey ? resolveBillboardImageUrl(mobileKey) : null;
    if (row.creativeType === 'artwork' && !imageUrl) return null;
    return {
      campaignId: row.id,
      canonicalPlaceId: row.placeId,
      advertiserName: row.advertiserName,
      disclosureLabel: BILLBOARD_DISCLOSURE_LABEL,
      creativeType: row.creativeType,
      headline: typeof creative.headline === 'string' ? creative.headline : null,
      body: typeof creative.body === 'string' ? creative.body : null,
      ctaLabel: typeof creative.ctaLabel === 'string' ? creative.ctaLabel : null,
      altText: typeof creative.altText === 'string' ? creative.altText : null,
      imageUrl,
      mobileImageUrl,
      destinationKind: row.destinationKind === 'internal' ? 'internal' : 'external',
      ctaUrl: destinationUrl,
    };
  } catch (error) {
    console.error('[Billboard] Delivery gate failed closed', {
      canonicalPlaceId,
      message: error instanceof Error ? error.message : 'unknown',
    });
    return null;
  }
}

/** Click gate: the campaign must still be the deliverable one for its own place. */
export async function getDeliverableCampaignById(
  campaignId: number,
  now: Date = new Date(),
): Promise<{ deliverable: DeliverableBillboard | null; canonicalPlaceId: string | null }> {
  try {
    if (!Number.isSafeInteger(campaignId) || campaignId <= 0) {
      return { deliverable: null, canonicalPlaceId: null };
    }
    const db = await getDb();
    if (!db) return { deliverable: null, canonicalPlaceId: null };
    // getDeliverableCampaign below promotes this place's campaigns (once per request).
    const [row] = await db
      .select({ placeId: locationBillboardCampaigns.canonicalPlaceId })
      .from(locationBillboardCampaigns)
      .where(eq(locationBillboardCampaigns.id, campaignId))
      .limit(1);
    if (!row) return { deliverable: null, canonicalPlaceId: null };
    const deliverable = await getDeliverableCampaign(row.placeId, now);
    return {
      deliverable: deliverable && deliverable.campaignId === campaignId ? deliverable : null,
      canonicalPlaceId: row.placeId,
    };
  } catch (error) {
    console.error('[Billboard] Click gate failed closed', {
      message: error instanceof Error ? error.message : 'unknown',
    });
    return { deliverable: null, canonicalPlaceId: null };
  }
}

/** Public projection: render fields and a click href; never the raw destination. */
export function toPublicBillboard(deliverable: DeliverableBillboard) {
  return {
    id: deliverable.campaignId,
    advertiserName: deliverable.advertiserName,
    disclosureLabel: deliverable.disclosureLabel,
    creativeType: deliverable.creativeType,
    headline: deliverable.headline,
    body: deliverable.body,
    ctaLabel: deliverable.ctaLabel,
    altText: deliverable.altText,
    imageUrl: deliverable.imageUrl,
    mobileImageUrl: deliverable.mobileImageUrl,
    /** True when the click leaves Property Listify (the link opens in a new tab). */
    external: deliverable.destinationKind === 'external',
    clickHref: `${BILLBOARD_CLICK_PATH_PREFIX}${deliverable.campaignId}`,
  };
}

export async function recordBillboardClick(input: {
  campaignId: number;
  visitorHash: string;
  dayBucket: string;
}) {
  const db = await requireDb();
  // INSERT IGNORE: the unique (campaign, visitor, day) key dedupes.
  await db.execute(sql`
    INSERT IGNORE INTO location_billboard_click_events (campaign_id, visitor_hash, day_bucket)
    VALUES (${input.campaignId}, ${input.visitorHash}, ${input.dayBucket})
  `);
}

export async function getCampaignReport(campaignId: number) {
  const db = await requireDb();
  const byDay = await db
    .select({
      day: locationBillboardClickEvents.dayBucket,
      clicks: sql<number>`COUNT(*)`,
    })
    .from(locationBillboardClickEvents)
    .where(eq(locationBillboardClickEvents.campaignId, campaignId))
    .groupBy(locationBillboardClickEvents.dayBucket)
    .orderBy(asc(locationBillboardClickEvents.dayBucket));
  const days = byDay.map(row => ({ day: String(row.day), clicks: Number(row.clicks) }));
  return {
    campaignId,
    totalClicks: days.reduce((sum, row) => sum + row.clicks, 0),
    byDay: days,
    label: BILLBOARD_CLICK_REPORT_LABEL,
  };
}

// ---------------------------------------------------------------------------
// Reads: operator and advertiser ("mine")
// ---------------------------------------------------------------------------

function projectCampaignRow(
  row: {
    campaign: typeof locationBillboardCampaigns.$inferSelect;
    invoice: typeof billingInvoices.$inferSelect | null;
    advertiserName: string;
  },
  now: Date,
) {
  const c = row.campaign;
  return {
    id: c.id,
    advertiserId: c.advertiserId,
    advertiserName: row.advertiserName,
    canonicalPlaceId: c.canonicalPlaceId,
    status: c.status,
    effectiveStatus: effectiveLocationBillboardStatus({
      status: c.status as LocationBillboardCampaignStatus,
      endsAt: fromLocationBillboardDbUtc(c.endsAt),
      now,
    }),
    startsAt: c.startsAt,
    endsAt: c.endsAt,
    quoteAmountCents: c.quoteAmountCents,
    quoteCurrency: c.quoteCurrency,
    holdExpiresAt: c.holdExpiresAt,
    bookingSource: c.bookingSource,
    creativeStatus: c.creativeStatus,
    creativeRejectionReason: c.creativeRejectionReason,
    creativeType: c.creativeType,
    creative: c.creative,
    ctaUrl: c.ctaUrl,
    destinationKind: c.destinationKind,
    destinationEntityType: c.destinationEntityType,
    destinationEntityId: c.destinationEntityId,
    invoice: row.invoice
      ? {
          id: row.invoice.id,
          invoiceNumber: row.invoice.invoiceNumber,
          paymentReference: row.invoice.paymentReference,
          status: row.invoice.status,
          amountDue: row.invoice.amountDue,
          amountPaid: row.invoice.amountPaid,
          currency: row.invoice.currency,
        }
      : null,
  };
}

export async function listCampaignsForOperator(input: { actor: Actor; now?: Date }) {
  assertOperator(input.actor);
  const db = await requireDb();
  const rows = await db
    .select({
      campaign: locationBillboardCampaigns,
      invoice: billingInvoices,
      advertiserName: locationBillboardAdvertisers.businessName,
    })
    .from(locationBillboardCampaigns)
    .innerJoin(
      locationBillboardAdvertisers,
      eq(locationBillboardAdvertisers.id, locationBillboardCampaigns.advertiserId),
    )
    .leftJoin(billingInvoices, eq(billingInvoices.id, locationBillboardCampaigns.invoiceId))
    .orderBy(desc(locationBillboardCampaigns.id))
    .limit(200);
  const now = input.now ?? new Date();
  return rows.map(row => projectCampaignRow(row, now));
}

/**
 * Campaigns of the advertisers this user is the primary user of, while the
 * advertiser is pending_review or approved. A user never sees another
 * advertiser's rows; an unknown or foreign campaign id is NOT_FOUND.
 */
export async function listMyCampaigns(input: {
  user: AdvertisingUser;
  now?: Date;
  /** Narrow to one campaign (still scoped to this user's owners in SQL). */
  campaignId?: number;
  /** Narrow to one owner context the user holds. */
  ownerContext?: { kind: 'agency' | 'agent' | 'developer'; ownerId: number };
}) {
  const db = await requireDb();
  const contexts = (await resolveAdvertisingContexts(db, input.user)).filter(
    context =>
      !input.ownerContext ||
      (context.kind === input.ownerContext.kind && context.ownerId === input.ownerContext.ownerId),
  );
  if (contexts.length === 0) return [];
  const advertisers = (
    await Promise.all(
      contexts.map(context =>
        db
          .select()
          .from(locationBillboardAdvertisers)
          .where(ownerPredicate({ kind: context.kind, ownerId: context.ownerId })),
      ),
    )
  ).flat();
  const readable = advertisers.filter(a =>
    canUserReadLocationBillboardAdvertiser({
      isOwnerMember: contexts.some(context => advertiserMatchesContext(a, context)),
      status: a.status,
    }),
  );
  if (readable.length === 0) return [];
  // Lazy go-live, scoped to the caller's own advertisers (never a global scan).
  try {
    await promoteStartedSelfServeCampaigns({
      now: input.now,
      advertiserIds: readable.map(a => a.id),
    });
  } catch (error) {
    console.error('[Billboard] Lazy promote failed', {
      message: error instanceof Error ? error.message : 'unknown',
    });
  }
  const rows = await db
    .select({
      campaign: locationBillboardCampaigns,
      invoice: billingInvoices,
      advertiserName: locationBillboardAdvertisers.businessName,
    })
    .from(locationBillboardCampaigns)
    .innerJoin(
      locationBillboardAdvertisers,
      eq(locationBillboardAdvertisers.id, locationBillboardCampaigns.advertiserId),
    )
    .leftJoin(billingInvoices, eq(billingInvoices.id, locationBillboardCampaigns.invoiceId))
    .where(
      and(
        inArray(
          locationBillboardCampaigns.advertiserId,
          readable.map(a => a.id),
        ),
        input.campaignId === undefined
          ? undefined
          : eq(locationBillboardCampaigns.id, input.campaignId),
      ),
    )
    .orderBy(desc(locationBillboardCampaigns.id));
  const now = input.now ?? new Date();

  // Place names: the same canonical search projection the place search uses.
  // A lookup failure leaves the name null (the page falls back to no name).
  const placeNames = new Map<string, string>();
  const placeIds: string[] = Array.from(
    new Set<string>(rows.map(row => String(row.campaign.canonicalPlaceId))),
  );
  if (placeIds.length) {
    try {
      const projection = await loadCanonicalPlaceSearchProjection(undefined, { placeIds });
      for (const placeId of placeIds) {
        const label = projection.labels.get(placeId)?.label;
        if (label) placeNames.set(placeId, label);
      }
    } catch (error) {
      console.error('[Billboard] Place name lookup failed', {
        message: error instanceof Error ? error.message : 'unknown',
      });
    }
  }

  // A proof already awaiting finance review (submitted or under review).
  const invoiceIds = rows.flatMap(row => (row.invoice ? [row.invoice.id] : []));
  const pendingInvoiceIds = new Set<number>();
  if (invoiceIds.length) {
    const pending = await db
      .select({ invoiceId: billingPayments.invoiceId })
      .from(billingPayments)
      .where(
        and(
          inArray(billingPayments.invoiceId, invoiceIds),
          inArray(billingPayments.state, ['submitted', 'under_review']),
        ),
      );
    for (const item of pending) pendingInvoiceIds.add(Number(item.invoiceId));
  }

  const cancelReasons = await loadCancellationReasons(
    db,
    rows.filter(row => row.campaign.status === 'cancelled').map(row => Number(row.campaign.id)),
  );

  // Internal destinations: label from the entity, and a warning when it is no
  // longer published (the billboard then does not render).
  const destinations = new Map<number, { label: string | null; unpublished: boolean }>();
  for (const row of rows) {
    const c = row.campaign;
    if (c.destinationKind !== 'internal' || !c.destinationEntityType || !c.destinationEntityId) {
      continue;
    }
    try {
      const resolved = await resolveDestinationPath(
        db,
        c.destinationEntityType,
        Number(c.destinationEntityId),
      );
      const advertiser = readable.find(a => a.id === c.advertiserId);
      // Unpublished OR no longer the owner's to link: the billboard does not render.
      const owned =
        resolved && advertiser
          ? await ownerMayLinkDestination(
              db,
              destinationOwnerOf(advertiser),
              c.destinationEntityType,
              Number(c.destinationEntityId),
            )
          : false;
      destinations.set(Number(c.id), {
        label: resolved?.label ?? null,
        unpublished: !resolved || !owned,
      });
    } catch {
      destinations.set(Number(c.id), { label: null, unpublished: false });
    }
  }

  return rows.map(row => ({
    ...projectCampaignRow(row, now),
    destinationLabel: destinations.get(Number(row.campaign.id))?.label ?? null,
    destinationUnpublished: destinations.get(Number(row.campaign.id))?.unpublished ?? false,
    cancelReason: cancelReasons.get(Number(row.campaign.id)) ?? null,
    placeName: placeNames.get(row.campaign.canonicalPlaceId) ?? null,
    proofPending: row.invoice ? pendingInvoiceIds.has(Number(row.invoice.id)) : false,
  }));
}

export async function getMyCampaign(input: {
  user: AdvertisingUser;
  campaignId: number;
  now?: Date;
}) {
  // Fetch only this campaign (and resolve its place name and proof state only).
  const mine = await listMyCampaigns({
    user: input.user,
    now: input.now,
    campaignId: input.campaignId,
  });
  const found = mine.find(row => row.id === input.campaignId);
  if (!found) fail('NOT_FOUND', 'Campaign not found.');
  return found;
}

export async function getMyCampaignReport(input: { user: AdvertisingUser; campaignId: number }) {
  await getMyCampaign(input);
  return getCampaignReport(input.campaignId);
}

// ---------------------------------------------------------------------------
// Self-serve advertising (workspace)
// ---------------------------------------------------------------------------

const ADVERTISING_UNAVAILABLE = 'Advertising is not available yet';
const AVAILABILITY_MONTHS = 12;

function requireAdvertisingOn() {
  if (!isLocationBillboardEnabled()) fail('FORBIDDEN', ADVERTISING_UNAVAILABLE);
}

/** Owner contexts the user may advertise for, with the advertiser status if one exists. */
export async function getAdvertisingWorkspaceContext(input: { user: AdvertisingUser }) {
  const db = await requireDb();
  const contexts = await resolveAdvertisingContexts(db, input.user);
  const out: Array<{
    kind: AdvertisingOwnerContext['kind'];
    ownerId: number;
    label: string;
    eligible: boolean;
    advertiserStatus: LocationBillboardAdvertiserStatus | null;
  }> = [];
  for (const context of contexts) {
    const [advertiser] = await db
      .select({ id: locationBillboardAdvertisers.id, status: locationBillboardAdvertisers.status })
      .from(locationBillboardAdvertisers)
      .where(ownerPredicate({ kind: context.kind, ownerId: context.ownerId }))
      .limit(1);
    out.push({
      kind: context.kind,
      ownerId: context.ownerId,
      label: context.label,
      eligible: context.eligible,
      advertiserStatus: advertiser?.status ?? null,
    });
  }
  const reason = await explainAdvertisingUnavailable(db, input.user, out);
  return { contexts: out, ...reason };
}

export type AdvertisingUnavailableReason =
  | 'agency_managed'
  | 'no_business_profile'
  | 'not_eligible';

/** Why the caller cannot advertise, or null when at least one eligible context exists. */
async function explainAdvertisingUnavailable(
  db: any,
  user: AdvertisingUser,
  contexts: Array<{ eligible: boolean }>,
): Promise<{ reason: AdvertisingUnavailableReason | null; agencyName: string | null }> {
  if (contexts.length > 0) {
    return contexts.some(c => c.eligible)
      ? { reason: null, agencyName: null }
      : { reason: 'not_eligible', agencyName: null };
  }
  if (user.role === 'agent') {
    const [agent] = await db
      .select({ id: agents.id })
      .from(agents)
      .where(eq(agents.userId, user.id))
      .limit(1);
    if (agent) {
      const membership = await resolveCurrentAgencyMembershipForAgent(db, Number(agent.id));
      if (membership) {
        const [agency] = await db
          .select({ name: agencies.name })
          .from(agencies)
          .where(eq(agencies.id, Number(membership.agencyId)))
          .limit(1);
        return { reason: 'agency_managed', agencyName: agency?.name ?? null };
      }
    }
  }
  return { reason: 'no_business_profile', agencyName: null };
}

export async function getAdvertisingCatalogue() {
  const db = await requireDb();
  const [row] = await db
    .select({ minPrice: sql<number | null>`MIN(${locationBillboardSlots.priceMinor})` })
    .from(locationBillboardSlots)
    .where(
      and(
        eq(locationBillboardSlots.status, 'enabled'),
        sql`${locationBillboardSlots.priceMinor} > 0`,
      ),
    );
  return [
    {
      key: 'location_billboard' as const,
      title: 'Location billboard',
      description:
        'One sponsored placement on a suburb, city or province guide for 30 days. One advertiser per place.',
      fromPriceCents: row?.minPrice == null ? null : Number(row.minPrice),
      enabled: isLocationBillboardEnabled(),
    },
  ];
}

/**
 * Releases unpaid self-serve holds whose hold_expires_at has passed: the
 * campaign becomes cancelled (audit reason 'hold_expired'). Idempotent. The
 * invoice is left as issued: billing has no void/cancel function yet. A hold
 * with a proof under review has its hold cleared at submission, so it is
 * never swept here.
 */
export async function expireStaleHolds(input: { now?: Date } = {}) {
  const now = input.now ?? new Date();
  const db = await requireDb();
  const stale = await db
    .select({ id: locationBillboardCampaigns.id })
    .from(locationBillboardCampaigns)
    .where(
      and(
        eq(locationBillboardCampaigns.bookingSource, 'self_serve'),
        inArray(locationBillboardCampaigns.status, ['quoted', 'invoiced']),
        sql`${locationBillboardCampaigns.holdExpiresAt} IS NOT NULL`,
        sql`${locationBillboardCampaigns.holdExpiresAt} <= ${toLocationBillboardDbUtc(now)}`,
      ),
    )
    .limit(200);
  let expired = 0;
  for (const { id } of stale) {
    await db.transaction(async tx => {
      const campaign = await lockCampaign(tx, id);
      const hold = fromLocationBillboardDbUtc(campaign.holdExpiresAt);
      if (
        campaign.bookingSource !== 'self_serve' ||
        (campaign.status !== 'quoted' && campaign.status !== 'invoiced') ||
        !hold ||
        hold.getTime() > now.getTime()
      ) {
        return;
      }
      await transition(tx, {
        actor: { id: campaign.createdByUserId },
        campaign,
        to: 'cancelled',
        action: 'location_billboard.hold_expired',
        metadata: { reason: 'hold_expired', system: true, invoiceId: campaign.invoiceId },
      });
      expired += 1;
    });
  }
  return { expired };
}

export async function getAdvertisingAvailability(input: {
  canonicalPlaceId: string;
  from?: Date;
  now?: Date;
}) {
  requireAdvertisingOn();
  if (!PLACE_ID_REGEX.test(input.canonicalPlaceId)) fail('BAD_REQUEST', 'Invalid place id.');
  const now = input.now ?? new Date();
  await expireStaleHolds({ now });
  const db = await requireDb();
  const [slot] = await db
    .select({
      status: locationBillboardSlots.status,
      priceMinor: locationBillboardSlots.priceMinor,
      currency: locationBillboardSlots.currency,
      searchScope: place.searchScope,
    })
    .from(locationBillboardSlots)
    .innerJoin(place, eq(place.placeId, locationBillboardSlots.canonicalPlaceId))
    .where(eq(locationBillboardSlots.canonicalPlaceId, input.canonicalPlaceId))
    .limit(1);
  if (!slot || slot.status !== 'enabled' || !(Number(slot.priceMinor) > 0)) {
    fail('NOT_FOUND', 'Advertising is not available for this place.');
  }
  const from = input.from && Number.isFinite(input.from.getTime()) ? input.from : now;
  const to = new Date(from.getTime());
  to.setUTCMonth(to.getUTCMonth() + AVAILABILITY_MONTHS);
  const rows = await db
    .select({
      id: locationBillboardCampaigns.id,
      canonicalPlaceId: locationBillboardCampaigns.canonicalPlaceId,
      status: locationBillboardCampaigns.status,
      startsAt: locationBillboardCampaigns.startsAt,
      endsAt: locationBillboardCampaigns.endsAt,
      holdExpiresAt: locationBillboardCampaigns.holdExpiresAt,
      bookingSource: locationBillboardCampaigns.bookingSource,
    })
    .from(locationBillboardCampaigns)
    .where(
      and(
        eq(locationBillboardCampaigns.canonicalPlaceId, input.canonicalPlaceId),
        inArray(locationBillboardCampaigns.status, [...LOCATION_BILLBOARD_HOLDING_STATUSES]),
      ),
    );
  const window = { startsAt: from, endsAt: to };
  const booked: { startsAt: string; endsAt: string; kind: 'booked' | 'held' }[] = [];
  for (const row of rows) {
    const reservation = toLocationBillboardReservation(row);
    // An expired unpaid hold is already free (checked lazily, no cron needed).
    if (
      !findLocationBillboardReservationConflicts({
        candidatePlaceId: input.canonicalPlaceId,
        candidate: window,
        now,
        reservations: [reservation],
      }).length
    ) {
      continue;
    }
    const unpaidHold =
      row.status === 'quoted' ||
      (row.status === 'invoiced' && row.bookingSource === 'self_serve' && !!row.holdExpiresAt);
    booked.push({
      startsAt: String(row.startsAt),
      endsAt: String(row.endsAt),
      kind: unpaidHold ? 'held' : 'booked',
    });
  }
  let placeName: string | null = null;
  try {
    const projection = await loadCanonicalPlaceSearchProjection(undefined, {
      placeIds: [input.canonicalPlaceId],
    });
    placeName = projection.labels.get(input.canonicalPlaceId)?.label ?? null;
  } catch {
    placeName = null;
  }
  return {
    canonicalPlaceId: input.canonicalPlaceId,
    placeName,
    tier: locationBillboardTierForScope(slot.searchScope),
    priceCents: Number(slot.priceMinor),
    currency: slot.currency,
    termDays: 30,
    from: from.toISOString(),
    to: to.toISOString(),
    booked,
  };
}

async function assertUserOwnsCampaign(
  tx: Tx,
  user: AdvertisingUser,
  campaign: typeof locationBillboardCampaigns.$inferSelect,
) {
  const [advertiser] = await tx
    .select()
    .from(locationBillboardAdvertisers)
    .where(eq(locationBillboardAdvertisers.id, campaign.advertiserId))
    .limit(1);
  const contexts = await resolveAdvertisingContexts(tx, user);
  if (
    !advertiser ||
    !contexts.some(context => advertiserMatchesContext(advertiser, context)) ||
    (advertiser.status !== 'approved' && advertiser.status !== 'pending_review')
  ) {
    // Same response for "not yours" and "does not exist".
    fail('NOT_FOUND', 'Campaign not found.');
  }
  return advertiser;
}

/**
 * Book = find or create the advertiser for the owner, reserve the exact place
 * (slot row lock + overlap check), snapshot the slot price, set a 3 business
 * day unpaid hold, and issue the invoice, all in one transaction.
 */
export async function bookAdvertising(input: {
  user: AdvertisingUser;
  ownerContext: { kind: 'agency' | 'agent' | 'developer'; ownerId: number };
  canonicalPlaceId: string;
  startsAt: Date;
  now?: Date;
}) {
  requireAdvertisingOn();
  if (!PLACE_ID_REGEX.test(input.canonicalPlaceId)) fail('BAD_REQUEST', 'Invalid place id.');
  if (!Number.isFinite(input.startsAt.getTime())) fail('BAD_REQUEST', 'Invalid start date.');
  const now = input.now ?? new Date();
  // A self-serve start date means 00:00 Africa/Johannesburg of that SAST day.
  const sastStart = startOfSastDay(input.startsAt);
  if (sastStart.getTime() < startOfSastDay(now).getTime()) {
    fail('BAD_REQUEST', 'The start date cannot be in the past.');
  }
  const latestStart = new Date(now.getTime());
  latestStart.setUTCMonth(latestStart.getUTCMonth() + AVAILABILITY_MONTHS);
  if (sastStart.getTime() > latestStart.getTime()) {
    fail('BAD_REQUEST', `Bookings open up to ${AVAILABILITY_MONTHS} months ahead.`);
  }
  const window = buildLocationBillboardWindow(sastStart);
  await expireStaleHolds({ now });
  const db = await requireDb();

  // Step 1 (own transaction so a pending_review advertiser is kept even when
  // the booking is refused): authorise by owner membership, find or create.
  const advertiser = await db.transaction(async tx => {
    const contexts = await resolveAdvertisingContexts(tx, input.user);
    const context = contexts.find(
      c => c.kind === input.ownerContext.kind && c.ownerId === input.ownerContext.ownerId,
    );
    if (!context) fail('FORBIDDEN', 'You cannot advertise for that account.');
    return ensureAdvertiserForContext(tx, input.user, context);
  });
  if (advertiser.status === 'pending_review') {
    fail(
      'PRECONDITION_FAILED',
      'Your account is awaiting approval before you can book advertising. We will review it shortly.',
    );
  }
  if (advertiser.status !== 'approved') {
    fail('FORBIDDEN', 'Advertising is not available for this account.');
  }

  // Step 2: reserve + price snapshot + invoice, atomically.
  const campaignId = await db.transaction(async tx => {
    // Slot lock first, matching the operator quote's lock order.
    const [slot] = await tx
      .select()
      .from(locationBillboardSlots)
      .where(eq(locationBillboardSlots.canonicalPlaceId, input.canonicalPlaceId))
      .limit(1)
      .for('update');
    if (!slot || slot.status !== 'enabled' || !(Number(slot.priceMinor) > 0)) {
      fail('PRECONDITION_FAILED', 'Advertising is not available for this place.');
    }
    const [insert] = await tx
      .insert(locationBillboardCampaigns)
      .values({
        advertiserId: advertiser.id,
        canonicalPlaceId: input.canonicalPlaceId,
        status: 'draft',
        bookingSource: 'self_serve',
        startsAt: toLocationBillboardDbUtc(window.startsAt),
        endsAt: toLocationBillboardDbUtc(window.endsAt),
        createdByUserId: input.user.id,
        statusChangedByUserId: input.user.id,
        statusChangedAt: toLocationBillboardDbUtc(now),
      })
      .$returningId();
    const id = Number(insert.id);
    await audit(tx, {
      actorUserId: input.user.id,
      action: 'location_billboard.campaign_drafted',
      targetType: 'location_billboard_campaign',
      targetId: id,
      before: null,
      after: {
        status: 'draft',
        bookingSource: 'self_serve',
        advertiserId: advertiser.id,
        canonicalPlaceId: input.canonicalPlaceId,
      },
    });
    await quoteCampaign({
      actor: { id: input.user.id },
      campaignId: id,
      amountCents: Number(slot.priceMinor),
      holdExpiresAt: addBusinessDaysSast(now, LOCATION_BILLBOARD_HOLD_BUSINESS_DAYS),
      now,
      tx,
      selfServe: true,
    });
    await issueInvoice({ actor: { id: input.user.id }, campaignId: id, tx, ownerBooked: true });
    return id;
  });

  const campaign = await getMyCampaign({ user: input.user, campaignId, now });
  return { campaign, bankDetails: getManualEftBankDetails('location_billboard') };
}

/** Cancel an unpaid booking and release the slot. Refused once a proof or payment exists. */
export async function cancelAdvertisingBooking(input: {
  user: AdvertisingUser;
  campaignId: number;
}) {
  const db = await requireDb();
  return db.transaction(async tx => {
    const campaign = await lockCampaign(tx, input.campaignId);
    await assertUserOwnsCampaign(tx, input.user, campaign);
    if (campaign.status !== 'quoted' && campaign.status !== 'invoiced') {
      fail('CONFLICT', 'Only an unpaid booking can be cancelled.');
    }
    await assertNoPaymentUnderReview(tx, campaign);
    if (campaign.invoiceId) {
      const [invoice] = await tx
        .select({ status: billingInvoices.status })
        .from(billingInvoices)
        .where(eq(billingInvoices.id, campaign.invoiceId))
        .limit(1);
      const [payments] = await tx
        .select({ n: sql<number>`COUNT(*)` })
        .from(billingPayments)
        .where(
          and(
            eq(billingPayments.invoiceId, campaign.invoiceId),
            inArray(billingPayments.state, ['submitted', 'under_review', 'verified']),
          ),
        );
      if (
        Number(payments?.n ?? 0) > 0 ||
        !invoice ||
        (invoice.status !== 'issued' && invoice.status !== 'overdue')
      ) {
        fail('CONFLICT', 'This booking has a payment in progress and cannot be cancelled here.');
      }
    }
    await transition(tx, {
      actor: { id: input.user.id },
      campaign,
      to: 'cancelled',
      action: 'location_billboard.booking_cancelled_by_owner',
      metadata: { invoiceId: campaign.invoiceId },
    });
    return { id: campaign.id, status: 'cancelled' as const };
  });
}

/** Owner submit or update of the creative; always returns to review. */
export async function submitAdvertisingCreative(input: {
  user: AdvertisingUser;
  campaignId: number;
  creative: BillboardCreativeInput;
  ctaUrl?: string;
  destination?: { kind: 'internal'; entityType: BillboardDestinationEntityType; entityId: number };
}) {
  // The advertiser workspace sells a designed image billboard only; structured
  // (text card) creatives remain for the operator override and existing rows.
  if (input.creative.type !== 'artwork') {
    fail('BAD_REQUEST', 'Upload a designed image for your billboard.');
  }
  return setCreative({
    actor: { id: input.user.id },
    campaignId: input.campaignId,
    creative: input.creative,
    ctaUrl: input.ctaUrl,
    destination: input.destination,
    authorise: async (tx, campaign) => {
      await assertUserOwnsCampaign(tx, input.user, campaign);
      if (campaign.status === 'draft') fail('CONFLICT', 'Book this placement first.');
    },
  });
}

/** Published pages the caller's owner context may link a billboard to. */
export async function getAdvertisingDestinationOptions(input: {
  user: AdvertisingUser;
  ownerContext: { kind: 'agency' | 'agent' | 'developer'; ownerId: number };
}) {
  const db = await requireDb();
  const contexts = await resolveAdvertisingContexts(db, input.user);
  const context = contexts.find(
    c => c.kind === input.ownerContext.kind && c.ownerId === input.ownerContext.ownerId,
  );
  if (!context) fail('FORBIDDEN', 'You cannot advertise for that account.');
  return listDestinationOptions(db, { kind: context.kind, ownerId: context.ownerId });
}

const BOOKABLE_PLACES_LIMIT = 50;

/** Enabled, priced slots an owner can book, optionally filtered by place name. */
export async function getBookablePlaces(input: { query?: string }) {
  requireAdvertisingOn();
  const db = await requireDb();
  const slots = await db
    .select({
      canonicalPlaceId: locationBillboardSlots.canonicalPlaceId,
      priceMinor: locationBillboardSlots.priceMinor,
      currency: locationBillboardSlots.currency,
      searchScope: place.searchScope,
    })
    .from(locationBillboardSlots)
    .innerJoin(place, eq(place.placeId, locationBillboardSlots.canonicalPlaceId))
    .where(
      and(
        eq(locationBillboardSlots.status, 'enabled'),
        sql`${locationBillboardSlots.priceMinor} > 0`,
      ),
    )
    .orderBy(asc(locationBillboardSlots.canonicalPlaceId))
    .limit(1000);
  if (slots.length === 0) return [];
  const labels = new Map<string, string>();
  try {
    const projection = await loadCanonicalPlaceSearchProjection(undefined, {
      placeIds: slots.map(slot => String(slot.canonicalPlaceId)),
    });
    for (const slot of slots) {
      const label = projection.labels.get(String(slot.canonicalPlaceId))?.label;
      if (label) labels.set(String(slot.canonicalPlaceId), label);
    }
  } catch (error) {
    console.error('[Billboard] Bookable place name lookup failed', {
      message: error instanceof Error ? error.message : 'unknown',
    });
  }
  const needle = (input.query ?? '').trim().toLowerCase();
  return slots
    .flatMap(slot => {
      const name = labels.get(String(slot.canonicalPlaceId));
      if (!name) return []; // never show a bare place id
      if (needle && !name.toLowerCase().includes(needle)) return [];
      return [
        {
          canonicalPlaceId: String(slot.canonicalPlaceId),
          placeName: name,
          tier: locationBillboardTierForScope(slot.searchScope),
          priceCents: Number(slot.priceMinor),
          currency: slot.currency,
        },
      ];
    })
    .slice(0, BOOKABLE_PLACES_LIMIT);
}

export type CancellationReason = 'hold_expired' | 'cancelled_by_advertiser' | 'cancelled_by_admin';

const CANCEL_ACTION_REASON: Record<string, CancellationReason> = {
  'location_billboard.hold_expired': 'hold_expired',
  'location_billboard.booking_cancelled_by_owner': 'cancelled_by_advertiser',
  'location_billboard.campaign_cancelled': 'cancelled_by_admin',
};

/**
 * Why a campaign was cancelled, read from the audit action each cancel path
 * already writes (there is no reason column; no migration needed).
 */
async function loadCancellationReasons(
  db: Awaited<ReturnType<typeof requireDb>>,
  campaignIds: number[],
) {
  const reasons = new Map<number, CancellationReason>();
  if (campaignIds.length === 0) return reasons;
  const rows = await db
    .select({
      targetId: managerialAuditLogs.targetId,
      action: managerialAuditLogs.action,
    })
    .from(managerialAuditLogs)
    .where(
      and(
        eq(managerialAuditLogs.targetType, 'location_billboard_campaign'),
        inArray(managerialAuditLogs.targetId, campaignIds),
        inArray(managerialAuditLogs.action, Object.keys(CANCEL_ACTION_REASON)),
      ),
    )
    .orderBy(asc(managerialAuditLogs.id));
  // The last cancel audit row for a campaign wins.
  for (const row of rows) {
    const reason = CANCEL_ACTION_REASON[String(row.action)];
    if (reason) reasons.set(Number(row.targetId), reason);
  }
  return reasons;
}

/** Admin typeahead: id and display name for agencies, agents or developer organisations. */
export async function searchAdvertiserOwners(input: {
  actor: Actor;
  kind: 'agency' | 'agent' | 'developer';
  query: string;
}) {
  assertOperator(input.actor);
  const db = await requireDb();
  const query = input.query.trim();
  if (query.length < 2) return [];
  const pattern = `%${query.replace(/[\\%_]/g, match => `\\${match}`)}%`;
  if (input.kind === 'agency') {
    const rows = await db
      .select({ id: agencies.id, name: agencies.name })
      .from(agencies)
      .where(like(agencies.name, pattern))
      .orderBy(asc(agencies.name))
      .limit(20);
    return rows.map(row => ({ id: Number(row.id), name: String(row.name) }));
  }
  if (input.kind === 'agent') {
    const rows = await db
      .select({
        id: agents.id,
        firstName: agents.firstName,
        lastName: agents.lastName,
        displayName: agents.displayName,
      })
      .from(agents)
      .where(
        or(
          like(agents.displayName, pattern),
          like(agents.firstName, pattern),
          like(agents.lastName, pattern),
        ),
      )
      .orderBy(asc(agents.id))
      .limit(20);
    return rows.map(row => ({
      id: Number(row.id),
      name: row.displayName || `${row.firstName} ${row.lastName}`.trim(),
    }));
  }
  const rows = await db
    .select({ id: developerOrganisations.id, name: developerOrganisations.name })
    .from(developerOrganisations)
    .where(like(developerOrganisations.name, pattern))
    .orderBy(asc(developerOrganisations.name))
    .limit(20);
  return rows.map(row => ({ id: Number(row.id), name: String(row.name) }));
}
