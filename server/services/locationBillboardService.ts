import { TRPCError } from '@trpc/server';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  billingInvoices,
  billingPayments,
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
import { createLocationBillboardInvoice } from './billingFoundationService';
import {
  isLocationBillboardEnabled,
  requireLocationBillboardSalesOpen,
} from './commercialActivationPolicy';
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
    quoteExpiresAt: row.quoteExpiresAt,
    invoiceId: row.invoiceId,
  };
}

// ---------------------------------------------------------------------------
// Advertisers
// ---------------------------------------------------------------------------

export async function createAdvertiser(input: {
  actor: Actor;
  businessName: string;
  category: LocationBillboardAdvertiserCategory;
  userId?: number;
  email?: string;
}) {
  assertOperator(input.actor);
  const businessName = input.businessName.trim();
  if (!businessName || businessName.length > 255) fail('BAD_REQUEST', 'Business name is required.');
  if (!(LOCATION_BILLBOARD_ADVERTISER_CATEGORIES as readonly string[]).includes(input.category)) {
    fail('BAD_REQUEST', 'Unknown advertiser category.');
  }
  if (input.userId === undefined && !input.email?.trim()) {
    fail('BAD_REQUEST', 'Provide an existing user id or email.');
  }
  const db = await requireDb();
  return db.transaction(async tx => {
    const [user] =
      input.userId !== undefined
        ? await tx.select({ id: users.id }).from(users).where(eq(users.id, input.userId)).limit(1)
        : await tx
            .select({ id: users.id })
            .from(users)
            .where(sql`LOWER(${users.email}) = ${input.email!.trim().toLowerCase()}`)
            .limit(1);
    if (!user)
      fail('NOT_FOUND', 'No existing user matches. The advertiser user must already exist.');
    const [insert] = await tx
      .insert(locationBillboardAdvertisers)
      .values({
        businessName,
        category: input.category,
        primaryUserId: user.id,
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
      after: {
        businessName,
        category: input.category,
        primaryUserId: user.id,
        status: 'pending_review',
      },
    });
    return { id: advertiserId };
  });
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
}) {
  assertOperator(input.actor);
  if (!PLACE_ID_REGEX.test(input.canonicalPlaceId)) fail('BAD_REQUEST', 'Invalid place id.');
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
    if (!slot) {
      await tx.insert(locationBillboardSlots).values({
        canonicalPlaceId: input.canonicalPlaceId,
        status,
        createdByUserId: input.actor.id,
      });
    } else if (slot.status !== status) {
      await tx
        .update(locationBillboardSlots)
        .set({ status })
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
      before: { status: slot?.status ?? null },
      after: { status },
      metadata: { canonicalPlaceId: input.canonicalPlaceId },
    });
    return { canonicalPlaceId: input.canonicalPlaceId, status };
  });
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
  quoteExpiresAt: Date;
  now?: Date;
}) {
  assertOperator(input.actor);
  requireLocationBillboardSalesOpen('Location billboard quoting');
  const now = input.now ?? new Date();
  if (
    !Number.isSafeInteger(input.amountCents) ||
    input.amountCents <= 0 ||
    input.amountCents > MAX_QUOTE_AMOUNT_CENTS
  ) {
    fail('BAD_REQUEST', 'The quote amount must be a positive whole number of cents.');
  }
  if (!Number.isFinite(input.quoteExpiresAt.getTime()) || input.quoteExpiresAt <= now) {
    fail('BAD_REQUEST', 'The quote expiry must be in the future.');
  }
  const db = await requireDb();

  // Unlocked pre-read, only to learn which slot to lock. Everything that
  // decides the outcome is re-read under the locks below.
  const [pre] = await db
    .select({ placeId: locationBillboardCampaigns.canonicalPlaceId })
    .from(locationBillboardCampaigns)
    .where(eq(locationBillboardCampaigns.id, input.campaignId))
    .limit(1);
  if (!pre) fail('NOT_FOUND', 'Campaign not found.');

  return db.transaction(async tx => {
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
        quoteExpiresAt: locationBillboardCampaigns.quoteExpiresAt,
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
        quoteExpiresAt: toLocationBillboardDbUtc(input.quoteExpiresAt),
      },
    });
    return { id: campaign.id, status: 'quoted' as const };
  });
}

export async function issueInvoice(input: { actor: Actor; campaignId: number }) {
  assertOperator(input.actor);
  const db = await requireDb();
  return db.transaction(async tx => {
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
    });
    await transition(tx, {
      actor: input.actor,
      campaign: { ...campaign, invoiceId: invoice.id },
      to: 'invoiced',
      action: 'location_billboard.campaign_invoiced',
      metadata: { invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber },
    });
    return { campaignId: campaign.id, invoiceId: invoice.id, created };
  });
}

// ---------------------------------------------------------------------------
// Creative
// ---------------------------------------------------------------------------

export type BillboardCreativeInput =
  | { type: 'artwork'; imageKey: string; altText: string }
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
    return {
      type: 'artwork' as const,
      value: { imageKey: input.imageKey, altText: boundedText(input.altText, 'Alt text', 200) },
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

export async function setCreative(input: {
  actor: Actor;
  campaignId: number;
  creative: BillboardCreativeInput;
  ctaUrl: string;
}) {
  assertOperator(input.actor);
  const creative = normaliseCreative(input.creative);
  const cta = validateBillboardCtaUrl(input.ctaUrl);
  if (!cta.ok) fail('BAD_REQUEST', `The destination link is not allowed (${cta.reason}).`);
  const db = await requireDb();
  return db.transaction(async tx => {
    const campaign = await lockCampaign(tx, input.campaignId);
    if (campaign.status === 'ended' || campaign.status === 'cancelled') {
      fail('CONFLICT', `A ${campaign.status} campaign cannot be edited.`);
    }
    await tx
      .update(locationBillboardCampaigns)
      .set({
        creativeType: creative.type,
        creative: creative.value,
        ctaUrl: cta.url,
        // Any change, including after approval, goes back to review.
        creativeStatus: 'submitted',
        creativeReviewedByUserId: null,
        creativeReviewedAt: null,
        creativeRejectionReason: null,
      })
      .where(eq(locationBillboardCampaigns.id, campaign.id));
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
      after: { creativeStatus: 'submitted', ctaUrl: cta.url, creative: creative.value },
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
    const cta = validateBillboardCtaUrl(campaign.ctaUrl);
    if (!cta.ok) fail('PRECONDITION_FAILED', 'The stored destination link is not valid.');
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
  });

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
    const nowDb = toLocationBillboardDbUtc(now);
    const rows = await db
      .select({
        id: locationBillboardCampaigns.id,
        placeId: locationBillboardCampaigns.canonicalPlaceId,
        creativeType: locationBillboardCampaigns.creativeType,
        creative: locationBillboardCampaigns.creative,
        ctaUrl: locationBillboardCampaigns.ctaUrl,
        advertiserName: locationBillboardAdvertisers.businessName,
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
    const cta = validateBillboardCtaUrl(row.ctaUrl);
    if (!cta.ok || !row.creative || !row.creativeType) return null;
    const creative = row.creative as Record<string, unknown>;
    const imageKey = typeof creative.imageKey === 'string' ? creative.imageKey : null;
    const imageUrl = imageKey ? resolveBillboardImageUrl(imageKey) : null;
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
      ctaUrl: cta.url,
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
    quoteExpiresAt: c.quoteExpiresAt,
    creativeStatus: c.creativeStatus,
    creativeRejectionReason: c.creativeRejectionReason,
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
  userId: number;
  now?: Date;
  /** Narrow to one campaign (still scoped to this user's advertisers in SQL). */
  campaignId?: number;
}) {
  const db = await requireDb();
  const advertisers = await db
    .select()
    .from(locationBillboardAdvertisers)
    .where(eq(locationBillboardAdvertisers.primaryUserId, input.userId));
  const readable = advertisers.filter(a =>
    canUserReadLocationBillboardAdvertiser({
      userId: input.userId,
      primaryUserId: a.primaryUserId,
      status: a.status,
    }),
  );
  if (readable.length === 0) return [];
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

  return rows.map(row => ({
    ...projectCampaignRow(row, now),
    placeName: placeNames.get(row.campaign.canonicalPlaceId) ?? null,
    proofPending: row.invoice ? pendingInvoiceIds.has(Number(row.invoice.id)) : false,
  }));
}

export async function getMyCampaign(input: { userId: number; campaignId: number; now?: Date }) {
  // Fetch only this campaign (and resolve its place name and proof state only).
  const mine = await listMyCampaigns({
    userId: input.userId,
    now: input.now,
    campaignId: input.campaignId,
  });
  const found = mine.find(row => row.id === input.campaignId);
  if (!found) fail('NOT_FOUND', 'Campaign not found.');
  return found;
}

export async function getMyCampaignReport(input: { userId: number; campaignId: number }) {
  await getMyCampaign(input);
  return getCampaignReport(input.campaignId);
}
