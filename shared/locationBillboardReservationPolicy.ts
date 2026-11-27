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
  quoteExpiresAt: Date | null;
};

export type LocationBillboardReservationDecision = {
  reserves: boolean;
  reason:
    | 'not_a_holding_status'
    | 'quote_expired'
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
 * holds only until its quote expires; invoiced and later statuses hold until
 * they leave the holding set. Malformed rows fail closed (they hold).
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
    if (!reservation.quoteExpiresAt) return { reserves: true, reason: 'invalid_fails_closed' };
    if (input.now.getTime() >= reservation.quoteExpiresAt.getTime()) {
      return { reserves: false, reason: 'quote_expired' };
    }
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
  quoteExpiresAt: string | Date | null;
}): LocationBillboardReservation {
  return {
    campaignId: row.id,
    canonicalPlaceId: row.canonicalPlaceId,
    status: row.status,
    startsAt: fromLocationBillboardDbUtc(row.startsAt),
    endsAt: fromLocationBillboardDbUtc(row.endsAt),
    quoteExpiresAt: fromLocationBillboardDbUtc(row.quoteExpiresAt),
  };
}
