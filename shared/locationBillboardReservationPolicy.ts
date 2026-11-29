import {
  fromLocationBillboardDbUtc,
  type LocationBillboardCampaignStatus,
} from './locationBillboardPolicy';

/** Statuses that hold a place for their window (B0 section 5). */
export const LOCATION_BILLBOARD_HOLDING_STATUSES = [
  'quoted',
  'invoiced',
  'scheduled',
  'active',
  'paused',
] as const satisfies readonly LocationBillboardCampaignStatus[];

export type LocationBillboardReservation = {
  campaignId: number;
  canonicalPlaceId: string;
  status: LocationBillboardCampaignStatus;
  startsAt: Date | null;
  endsAt: Date | null;
  holdExpiresAt: Date | null;
  /** 'self_serve' unpaid holds expire; operator invoices hold until cancelled. */
  bookingSource?: 'operator' | 'self_serve';
};

export type LocationBillboardReservationDecision = {
  reserves: boolean;
  reason:
    | 'not_a_holding_status'
    | 'hold_expired'
    | 'non_overlapping'
    | 'holding'
    | 'invalid_fails_closed';
};

/** Half-open interval overlap. Adjacent windows (end === start) do not overlap. */
export function locationBillboardWindowsOverlap(
  a: { startsAt: Date; endsAt: Date },
  b: { startsAt: Date; endsAt: Date },
): boolean {
  return a.startsAt.getTime() < b.endsAt.getTime() && a.endsAt.getTime() > b.startsAt.getTime();
}

/**
 * Whether an existing campaign blocks the candidate window. A quoted campaign
 * holds only until its hold expires. A self-serve invoiced campaign also holds
 * only until its hold expires, unless the hold was cleared (proof submitted or
 * payment verified). Other invoiced and later statuses hold until they leave
 * the holding set. Malformed rows fail closed (they hold).
 */
export function locationBillboardReservationDecision(input: {
  reservation: LocationBillboardReservation;
  candidate: { startsAt: Date; endsAt: Date };
  now: Date;
}): LocationBillboardReservationDecision {
  const { reservation } = input;
  if (!(LOCATION_BILLBOARD_HOLDING_STATUSES as readonly string[]).includes(reservation.status)) {
    return { reserves: false, reason: 'not_a_holding_status' };
  }
  if (!reservation.startsAt || !reservation.endsAt || reservation.endsAt <= reservation.startsAt) {
    return { reserves: true, reason: 'invalid_fails_closed' };
  }
  if (reservation.status === 'quoted') {
    if (!reservation.holdExpiresAt) return { reserves: true, reason: 'invalid_fails_closed' };
    if (input.now.getTime() >= reservation.holdExpiresAt.getTime()) {
      return { reserves: false, reason: 'hold_expired' };
    }
  }
  if (
    reservation.status === 'invoiced' &&
    reservation.bookingSource === 'self_serve' &&
    reservation.holdExpiresAt &&
    input.now.getTime() >= reservation.holdExpiresAt.getTime()
  ) {
    return { reserves: false, reason: 'hold_expired' };
  }
  const overlap = locationBillboardWindowsOverlap(
    { startsAt: reservation.startsAt, endsAt: reservation.endsAt },
    input.candidate,
  );
  return overlap
    ? { reserves: true, reason: 'holding' }
    : { reserves: false, reason: 'non_overlapping' };
}

export function findLocationBillboardReservationConflicts(input: {
  candidatePlaceId: string;
  candidate: { startsAt: Date; endsAt: Date };
  now: Date;
  reservations: readonly LocationBillboardReservation[];
}): number[] {
  return input.reservations
    .filter(row => row.canonicalPlaceId === input.candidatePlaceId)
    .filter(
      row =>
        locationBillboardReservationDecision({
          reservation: row,
          candidate: input.candidate,
          now: input.now,
        }).reserves,
    )
    .map(row => row.campaignId);
}

/** Maps a raw DB row to the policy shape. */
export function toLocationBillboardReservation(row: {
  id: number;
  canonicalPlaceId: string;
  status: LocationBillboardCampaignStatus;
  startsAt: string | Date | null;
  endsAt: string | Date | null;
  holdExpiresAt: string | Date | null;
  bookingSource?: string | null;
}): LocationBillboardReservation {
  return {
    campaignId: row.id,
    canonicalPlaceId: row.canonicalPlaceId,
    status: row.status,
    startsAt: fromLocationBillboardDbUtc(row.startsAt),
    endsAt: fromLocationBillboardDbUtc(row.endsAt),
    holdExpiresAt: fromLocationBillboardDbUtc(row.holdExpiresAt),
    bookingSource: row.bookingSource === 'self_serve' ? 'self_serve' : 'operator',
  };
}
