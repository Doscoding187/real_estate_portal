/**
 * Location billboard lifecycle policy (B0 section 6). Pure and server-agnostic:
 * the transition table, the exact 30-day term and the readiness rules live
 * here so the service, the delivery gate and the tests share one definition.
 */
export const LOCATION_BILLBOARD_TERM_DAYS = 30;
export const LOCATION_BILLBOARD_TERM_MS = LOCATION_BILLBOARD_TERM_DAYS * 24 * 60 * 60 * 1000;

export const LOCATION_BILLBOARD_CAMPAIGN_STATUSES = [
  'draft',
  'quoted',
  'invoiced',
  'scheduled',
  'active',
  'paused',
  'ended',
  'cancelled',
] as const;
export type LocationBillboardCampaignStatus = (typeof LOCATION_BILLBOARD_CAMPAIGN_STATUSES)[number];

export const LOCATION_BILLBOARD_CREATIVE_STATUSES = [
  'none',
  'submitted',
  'approved',
  'rejected',
] as const;
export type LocationBillboardCreativeStatus = (typeof LOCATION_BILLBOARD_CREATIVE_STATUSES)[number];

export const LOCATION_BILLBOARD_ADVERTISER_STATUSES = [
  'pending_review',
  'approved',
  'suspended',
  'rejected',
] as const;
export type LocationBillboardAdvertiserStatus =
  (typeof LOCATION_BILLBOARD_ADVERTISER_STATUSES)[number];

/** The only legal lifecycle moves. Anything absent is forbidden. */
export const LOCATION_BILLBOARD_TRANSITIONS: Readonly<
  Record<LocationBillboardCampaignStatus, readonly LocationBillboardCampaignStatus[]>
> = Object.freeze({
  draft: ['quoted', 'cancelled'],
  quoted: ['invoiced', 'cancelled'],
  invoiced: ['scheduled', 'cancelled'],
  scheduled: ['active', 'cancelled'],
  active: ['paused', 'ended', 'cancelled'],
  paused: ['active', 'ended', 'cancelled'],
  ended: [],
  cancelled: [],
});

export function canTransitionLocationBillboardCampaign(
  from: LocationBillboardCampaignStatus,
  to: LocationBillboardCampaignStatus,
): boolean {
  return LOCATION_BILLBOARD_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isTerminalLocationBillboardStatus(status: LocationBillboardCampaignStatus) {
  return LOCATION_BILLBOARD_TRANSITIONS[status]?.length === 0;
}

/** Wire format for DATETIME columns: UTC, 'YYYY-MM-DD HH:MM:SS'. */
export function toLocationBillboardDbUtc(value: Date): string {
  if (!Number.isFinite(value.getTime())) throw new Error('Invalid date.');
  return value.toISOString().slice(0, 19).replace('T', ' ');
}

export function fromLocationBillboardDbUtc(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null;
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:Z)?$/.exec(value);
  if (!match) return null;
  const parsed = new Date(`${match[1]}T${match[2]}Z`);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

/** Self-serve unpaid hold: 3 business days (Mon-Fri, South Africa Standard Time). */
export const LOCATION_BILLBOARD_HOLD_BUSINESS_DAYS = 3;
const SAST_OFFSET_MS = 2 * 60 * 60 * 1000;

/**
 * 00:00 Africa/Johannesburg (UTC+2, no DST) of the SAST calendar day that
 * contains `value`. A self-serve start date means this instant, so a booking
 * for 28 Nov is stored as 22:00 UTC on 27 Nov.
 */
export function startOfSastDay(value: Date): Date {
  if (!Number.isFinite(value.getTime())) throw new Error('Invalid date.');
  const local = value.getTime() + SAST_OFFSET_MS;
  const dayStart = local - (((local % 86_400_000) + 86_400_000) % 86_400_000);
  return new Date(dayStart - SAST_OFFSET_MS);
}

/**
 * Adds whole business days (Mon-Fri) in SAST (UTC+2, no DST), keeping the time
 * of day. Public holidays are not modelled. Booked on a weekend, the first
 * business day counted is the following Monday.
 */
export function addBusinessDaysSast(from: Date, businessDays: number): Date {
  if (!Number.isFinite(from.getTime())) throw new Error('Invalid date.');
  const local = new Date(from.getTime() + SAST_OFFSET_MS);
  let remaining = businessDays;
  while (remaining > 0) {
    local.setUTCDate(local.getUTCDate() + 1);
    const day = local.getUTCDay();
    if (day !== 0 && day !== 6) remaining -= 1;
  }
  return new Date(local.getTime() - SAST_OFFSET_MS);
}

/** Default 30-day price by place tier, in cents (admin can edit per slot). */
export const LOCATION_BILLBOARD_DEFAULT_PRICE_MINOR = Object.freeze({
  suburb: 450000,
  city: 900000,
  province: 1500000,
} as const);

export type LocationBillboardTier = keyof typeof LOCATION_BILLBOARD_DEFAULT_PRICE_MINOR;

/** place.search_scope -> billboard tier (locality is the suburb tier). */
export function locationBillboardTierForScope(scope: string | null | undefined) {
  if (scope === 'province') return 'province' as const;
  if (scope === 'metro_city') return 'city' as const;
  if (scope === 'locality') return 'suburb' as const;
  return null;
}

/** End of the half-open [start, end) window: exactly 30 days after start. */
export function buildLocationBillboardWindow(startsAt: Date): { startsAt: Date; endsAt: Date } {
  if (!Number.isFinite(startsAt.getTime())) throw new Error('Invalid start date.');
  return { startsAt, endsAt: new Date(startsAt.getTime() + LOCATION_BILLBOARD_TERM_MS) };
}

export function hasExactLocationBillboardTerm(startsAt: Date, endsAt: Date): boolean {
  return endsAt.getTime() - startsAt.getTime() === LOCATION_BILLBOARD_TERM_MS;
}

/** True when `now` lies inside the half-open delivery window. */
export function isInsideLocationBillboardWindow(input: {
  startsAt: Date;
  endsAt: Date;
  now: Date;
}): boolean {
  return (
    input.startsAt.getTime() <= input.now.getTime() && input.now.getTime() < input.endsAt.getTime()
  );
}

/** Expiry is time-derived: past endsAt a non-terminal campaign is reported as ended. */
export function effectiveLocationBillboardStatus(input: {
  status: LocationBillboardCampaignStatus;
  endsAt: Date | null;
  now: Date;
}): LocationBillboardCampaignStatus {
  if (
    input.endsAt &&
    input.now.getTime() >= input.endsAt.getTime() &&
    (input.status === 'scheduled' || input.status === 'active' || input.status === 'paused')
  ) {
    return 'ended';
  }
  return input.status;
}

export type LocationBillboardScheduleBlock =
  | 'not_invoiced'
  | 'invoice_not_paid'
  | 'payment_not_verified'
  | 'creative_not_approved'
  | 'advertiser_not_approved'
  | 'window_missing'
  | 'window_already_ended';

/**
 * Scheduling readiness. A past start is tolerated only while the window has
 * not yet ended, so a late-verified payment can still be scheduled.
 */
export function locationBillboardScheduleBlock(input: {
  status: LocationBillboardCampaignStatus;
  invoiceStatus: string | null;
  verifiedPaymentCount: number;
  creativeStatus: LocationBillboardCreativeStatus;
  advertiserStatus: LocationBillboardAdvertiserStatus;
  endsAt: Date | null;
  now: Date;
}): LocationBillboardScheduleBlock | null {
  if (input.status !== 'invoiced') return 'not_invoiced';
  return locationBillboardReadinessBlock(input);
}

/** Readiness only (payment, creative, advertiser, window); the caller checks the status transition. */
export function locationBillboardReadinessBlock(input: {
  invoiceStatus: string | null;
  verifiedPaymentCount: number;
  creativeStatus: LocationBillboardCreativeStatus;
  advertiserStatus: LocationBillboardAdvertiserStatus;
  endsAt: Date | null;
  now: Date;
}): Exclude<LocationBillboardScheduleBlock, 'not_invoiced'> | null {
  if (input.invoiceStatus !== 'paid') return 'invoice_not_paid';
  if (input.verifiedPaymentCount < 1) return 'payment_not_verified';
  if (input.creativeStatus !== 'approved') return 'creative_not_approved';
  if (input.advertiserStatus !== 'approved') return 'advertiser_not_approved';
  if (!input.endsAt) return 'window_missing';
  if (input.endsAt.getTime() <= input.now.getTime()) return 'window_already_ended';
  return null;
}

/**
 * Advertiser access. Read: a member of the advertiser's owner (checked by the
 * caller) while the advertiser is pending_review or approved. Delivery
 * additionally requires approved.
 */
export function canUserReadLocationBillboardAdvertiser(input: {
  isOwnerMember: boolean;
  status: LocationBillboardAdvertiserStatus;
}): boolean {
  return input.isOwnerMember && (input.status === 'pending_review' || input.status === 'approved');
}

export function canLocationBillboardAdvertiserDeliver(status: LocationBillboardAdvertiserStatus) {
  return status === 'approved';
}

export const BILLBOARD_DISCLOSURE_LABEL = 'Sponsored';
export const BILLBOARD_CLICK_REPORT_LABEL =
  'Server-counted clicks, deduplicated per visitor per day; not unique people.';
export const BILLBOARD_CLICK_PATH_PREFIX = '/api/billboard/click/';
