import { LOCATION_BILLBOARD_TERM_DAYS } from '@shared/locationBillboardPolicy';

export type AdvertisingOwnerKind = 'agency' | 'agent' | 'developer';

export const CLICK_REPORT_LABEL =
  'Server-counted clicks, deduplicated per visitor per day. Not unique people. Impressions not measured.';

export const HOLD_RULE_TEXT = "We'll hold it for 3 business days while you pay.";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Rand with thousands separators: 450000 cents -> "R4,500". Cents shown only when not whole. */
export function formatRand(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return '';
  const negative = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100);
  const fraction = abs % 100;
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const tail = fraction ? `.${String(fraction).padStart(2, '0')}` : '';
  return `${negative ? '-' : ''}R${grouped}${tail}`;
}

/** DB datetimes are UTC 'YYYY-MM-DD HH:MM:SS' without a zone suffix. */
export function parseDbUtc(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null;
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(' ', 'T')}Z`;
  const parsed = new Date(iso);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

const SAST_OFFSET_MS = 2 * 60 * 60 * 1000;

/** 'YYYY-MM-DD' (SAST calendar day, Africa/Johannesburg) for a Date. */
export function toDayKey(date: Date): string {
  return new Date(date.getTime() + SAST_OFFSET_MS).toISOString().slice(0, 10);
}

/** The instant a SAST day starts: 00:00 Africa/Johannesburg, i.e. 22:00 UTC the day before. */
export function dayKeyToDate(dayKey: string): Date {
  return new Date(`${dayKey}T00:00:00.000+02:00`);
}

/** The ISO instant the server stores for a self-serve start day. */
export function startsAtIsoFor(dayKey: string): string {
  return dayKeyToDate(dayKey).toISOString();
}

/** The auto end date: start + 30 days (the term is a fixed 30 days). */
export function endDayKeyFor(startDayKey: string): string {
  return toDayKey(
    new Date(dayKeyToDate(startDayKey).getTime() + LOCATION_BILLBOARD_TERM_DAYS * DAY_MS),
  );
}

export type BookedRange = { startsAt: string; endsAt: string; kind: 'booked' | 'held' };

/** Which kind of range covers this UTC day (half-open [start, end)), booked winning over held. */
export function dayStatus(dayKey: string, booked: BookedRange[]): 'booked' | 'held' | null {
  const dayStart = dayKeyToDate(dayKey).getTime();
  const dayEnd = dayStart + DAY_MS;
  let result: 'booked' | 'held' | null = null;
  for (const range of booked) {
    const start = parseDbUtc(range.startsAt)?.getTime();
    const end = parseDbUtc(range.endsAt)?.getTime();
    if (start === undefined || end === undefined || start === null || end === null) continue;
    if (start < dayEnd && end > dayStart) {
      if (range.kind === 'booked') return 'booked';
      result = 'held';
    }
  }
  return result;
}

/** True when a 30-day window starting on this day overlaps any booked or held range. */
export function windowOverlaps(startDayKey: string, booked: BookedRange[]): boolean {
  const start = dayKeyToDate(startDayKey).getTime();
  const end = start + LOCATION_BILLBOARD_TERM_DAYS * DAY_MS;
  return booked.some(range => {
    const rangeStart = parseDbUtc(range.startsAt)?.getTime();
    const rangeEnd = parseDbUtc(range.endsAt)?.getTime();
    if (rangeStart == null || rangeEnd == null) return false;
    return rangeStart < end && rangeEnd > start;
  });
}

export function formatDayLong(value: string | Date | null | undefined): string {
  const date = parseDbUtc(value);
  if (!date) return '';
  return date.toLocaleDateString('en-ZA', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Africa/Johannesburg',
  });
}

export type AdvertForTimeline = {
  status: string;
  effectiveStatus: string;
  creativeStatus: string;
  bookingSource?: string | null;
  holdExpiresAt?: string | Date | null;
  cancelReason?: 'hold_expired' | 'cancelled_by_advertiser' | 'cancelled_by_admin' | null;
  invoice: { status: string } | null;
};

export type TimelineStepState = 'done' | 'current' | 'pending' | 'failed';
export type TimelineStep = { key: string; label: string; state: TimelineStepState; note?: string };

/** Booked, Paid (verified), Advert approved, Live, then Ended / Cancelled / Hold expired. */
export function buildAdvertTimeline(
  advert: AdvertForTimeline,
  now: Date = new Date(),
): TimelineStep[] {
  const paid = advert.invoice?.status === 'paid';
  const approved = advert.creativeStatus === 'approved';
  const live = advert.effectiveStatus === 'active' || advert.effectiveStatus === 'paused';
  const ended = advert.effectiveStatus === 'ended';
  const cancelled = advert.status === 'cancelled';
  void now;
  // The server records why a booking was cancelled; no inference.
  const holdExpired = cancelled && advert.cancelReason === 'hold_expired';
  const cancelLabel =
    advert.cancelReason === 'cancelled_by_admin'
      ? 'Cancelled by Listify'
      : advert.cancelReason === 'cancelled_by_advertiser'
        ? 'Cancelled by you'
        : 'Cancelled';

  const steps: TimelineStep[] = [
    { key: 'booked', label: 'Booked', state: 'done' },
    {
      key: 'paid',
      label: 'Paid (verified)',
      state: paid ? 'done' : cancelled || ended ? 'pending' : 'current',
    },
    {
      key: 'approved',
      label: 'Advert approved',
      state: approved
        ? 'done'
        : advert.creativeStatus === 'rejected'
          ? 'failed'
          : paid && !cancelled && !ended
            ? 'current'
            : 'pending',
      note:
        advert.creativeStatus === 'submitted'
          ? 'In review'
          : advert.creativeStatus === 'rejected'
            ? 'Changes requested'
            : undefined,
    },
    {
      key: 'live',
      label: 'Live',
      state: live || ended ? 'done' : paid && approved && !cancelled ? 'current' : 'pending',
    },
  ];
  if (cancelled) {
    steps.push({
      key: 'cancelled',
      label: holdExpired ? 'Hold expired' : cancelLabel,
      state: 'failed',
    });
  } else {
    steps.push({ key: 'ended', label: 'Ended', state: ended ? 'done' : 'pending' });
  }
  return steps;
}

/** One-line next action for the advert card. */
export function advertNextAction(advert: AdvertForTimeline & { proofPending?: boolean }): string {
  if (advert.status === 'cancelled') return 'Cancelled';
  if (advert.effectiveStatus === 'ended') return 'Ended';
  const paid = advert.invoice?.status === 'paid';
  if (!paid)
    return advert.proofPending ? 'Waiting for payment to be verified' : 'Pay and upload proof';
  if (advert.creativeStatus === 'none') return 'Add your advert';
  if (advert.creativeStatus === 'rejected') return 'Update your advert';
  if (advert.creativeStatus === 'submitted') return 'Advert in review';
  if (advert.effectiveStatus === 'active') return 'Live';
  return 'Scheduled to go live';
}

export const OWNER_BASE_PATH: Record<AdvertisingOwnerKind, string> = {
  agent: '/agent/advertising',
  agency: '/agency/advertising',
  developer: '/developer/advertising',
};
