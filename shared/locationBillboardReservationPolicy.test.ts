import { describe, expect, it } from 'vitest';
import {
  findLocationBillboardReservationConflicts,
  locationBillboardReservationDecision,
  locationBillboardWindowsOverlap,
  type LocationBillboardReservation,
} from './locationBillboardReservationPolicy';

const d = (iso: string) => new Date(iso);
const candidate = { startsAt: d('2026-12-01T00:00:00Z'), endsAt: d('2026-12-31T00:00:00Z') };
const now = d('2026-11-28T00:00:00Z');
const base: LocationBillboardReservation = {
  campaignId: 1,
  canonicalPlaceId: 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa',
  status: 'invoiced',
  startsAt: d('2026-12-15T00:00:00Z'),
  endsAt: d('2027-01-14T00:00:00Z'),
  quoteExpiresAt: null,
};

describe('window overlap', () => {
  it('is half-open: adjacent windows do not overlap', () => {
    expect(
      locationBillboardWindowsOverlap(candidate, {
        startsAt: candidate.endsAt,
        endsAt: d('2027-01-30T00:00:00Z'),
      }),
    ).toBe(false);
    expect(
      locationBillboardWindowsOverlap(candidate, {
        startsAt: d('2026-12-30T23:59:59Z'),
        endsAt: d('2027-01-30T00:00:00Z'),
      }),
    ).toBe(true);
  });
});

describe('reservation decision', () => {
  it.each(['invoiced', 'scheduled', 'active', 'paused'] as const)(
    '%s holds an overlapping window',
    status => {
      expect(
        locationBillboardReservationDecision({ reservation: { ...base, status }, candidate, now })
          .reserves,
      ).toBe(true);
    },
  );
  it.each(['draft', 'cancelled', 'ended'] as const)('%s never holds', status => {
    expect(
      locationBillboardReservationDecision({ reservation: { ...base, status }, candidate, now })
        .reserves,
    ).toBe(false);
  });
  it('quoted holds only until its quote expires', () => {
    const quoted = {
      ...base,
      status: 'quoted' as const,
      quoteExpiresAt: d('2026-12-05T00:00:00Z'),
    };
    expect(
      locationBillboardReservationDecision({ reservation: quoted, candidate, now }).reserves,
    ).toBe(true);
    expect(
      locationBillboardReservationDecision({
        reservation: quoted,
        candidate,
        now: d('2026-12-05T00:00:00Z'),
      }),
    ).toEqual({ reserves: false, reason: 'quote_expired' });
  });
  it('fails closed on a malformed holding row', () => {
    expect(
      locationBillboardReservationDecision({
        reservation: { ...base, endsAt: null },
        candidate,
        now,
      }),
    ).toEqual({ reserves: true, reason: 'invalid_fails_closed' });
    expect(
      locationBillboardReservationDecision({
        reservation: { ...base, status: 'quoted', quoteExpiresAt: null },
        candidate,
        now,
      }).reserves,
    ).toBe(true);
  });
  it('non-overlapping holding rows do not block', () => {
    const later = {
      ...base,
      startsAt: d('2027-02-01T00:00:00Z'),
      endsAt: d('2027-03-03T00:00:00Z'),
    };
    expect(
      locationBillboardReservationDecision({ reservation: later, candidate, now }).reserves,
    ).toBe(false);
  });
});

describe('conflicts', () => {
  it('only counts the same exact place', () => {
    const other = {
      ...base,
      campaignId: 2,
      canonicalPlaceId: 'pl-place-01-bbbbbbbbbbbbbbbbbbbbbbbb',
    };
    expect(
      findLocationBillboardReservationConflicts({
        candidatePlaceId: base.canonicalPlaceId,
        candidate,
        now,
        reservations: [base, other],
      }),
    ).toEqual([1]);
  });
});
