import { describe, expect, it } from 'vitest';
import {
  LOCATION_BILLBOARD_CAMPAIGN_STATUSES,
  LOCATION_BILLBOARD_TERM_MS,
  buildLocationBillboardWindow,
  canTransitionLocationBillboardCampaign,
  canUserReadLocationBillboardAdvertiser,
  effectiveLocationBillboardStatus,
  fromLocationBillboardDbUtc,
  isTerminalLocationBillboardStatus,
  locationBillboardScheduleBlock,
  toLocationBillboardDbUtc,
} from './locationBillboardPolicy';

const now = new Date('2026-12-01T10:00:00Z');
const ready = {
  status: 'invoiced' as const,
  invoiceStatus: 'paid',
  verifiedPaymentCount: 1,
  creativeStatus: 'approved' as const,
  advertiserStatus: 'approved' as const,
  endsAt: new Date('2026-12-30T00:00:00Z'),
  now,
};

describe('location billboard transitions', () => {
  it('allows the B0 lifecycle and nothing else', () => {
    const allowed = [
      ['draft', 'quoted'],
      ['quoted', 'invoiced'],
      ['invoiced', 'scheduled'],
      ['scheduled', 'active'],
      ['active', 'paused'],
      ['paused', 'active'],
      ['active', 'ended'],
      ['paused', 'ended'],
      ['draft', 'cancelled'],
      ['quoted', 'cancelled'],
      ['invoiced', 'cancelled'],
      ['scheduled', 'cancelled'],
      ['active', 'cancelled'],
      ['paused', 'cancelled'],
    ] as const;
    const allowedKeys = new Set(allowed.map(([a, b]) => `${a}>${b}`));
    for (const from of LOCATION_BILLBOARD_CAMPAIGN_STATUSES) {
      for (const to of LOCATION_BILLBOARD_CAMPAIGN_STATUSES) {
        expect(canTransitionLocationBillboardCampaign(from, to), `${from}>${to}`).toBe(
          allowedKeys.has(`${from}>${to}`),
        );
      }
    }
  });

  it('treats ended and cancelled as terminal', () => {
    expect(isTerminalLocationBillboardStatus('ended')).toBe(true);
    expect(isTerminalLocationBillboardStatus('cancelled')).toBe(true);
    expect(isTerminalLocationBillboardStatus('active')).toBe(false);
  });
});

describe('location billboard window and time-derived expiry', () => {
  it('ends exactly 30 days after start', () => {
    const w = buildLocationBillboardWindow(new Date('2026-12-01T00:00:00Z'));
    expect(w.endsAt.getTime() - w.startsAt.getTime()).toBe(LOCATION_BILLBOARD_TERM_MS);
    expect(w.endsAt.toISOString()).toBe('2026-12-31T00:00:00.000Z');
  });

  it('round-trips DB UTC strings', () => {
    const d = new Date('2026-12-01T08:30:15Z');
    expect(toLocationBillboardDbUtc(d)).toBe('2026-12-01 08:30:15');
    expect(fromLocationBillboardDbUtc('2026-12-01 08:30:15')?.toISOString()).toBe(
      '2026-12-01T08:30:15.000Z',
    );
    expect(fromLocationBillboardDbUtc('garbage')).toBeNull();
  });

  it('reports an active campaign as ended at or past endsAt', () => {
    const endsAt = new Date('2026-12-30T00:00:00Z');
    expect(effectiveLocationBillboardStatus({ status: 'active', endsAt, now: endsAt })).toBe(
      'ended',
    );
    expect(
      effectiveLocationBillboardStatus({
        status: 'active',
        endsAt,
        now: new Date(endsAt.getTime() - 1),
      }),
    ).toBe('active');
    expect(effectiveLocationBillboardStatus({ status: 'cancelled', endsAt, now: endsAt })).toBe(
      'cancelled',
    );
  });
});

describe('schedule readiness', () => {
  it('is clear when everything is satisfied', () => {
    expect(locationBillboardScheduleBlock(ready)).toBeNull();
  });
  it('blocks each missing prerequisite', () => {
    expect(locationBillboardScheduleBlock({ ...ready, status: 'quoted' })).toBe('not_invoiced');
    expect(locationBillboardScheduleBlock({ ...ready, invoiceStatus: 'submitted' })).toBe(
      'invoice_not_paid',
    );
    expect(locationBillboardScheduleBlock({ ...ready, verifiedPaymentCount: 0 })).toBe(
      'payment_not_verified',
    );
    expect(locationBillboardScheduleBlock({ ...ready, creativeStatus: 'submitted' })).toBe(
      'creative_not_approved',
    );
    expect(locationBillboardScheduleBlock({ ...ready, advertiserStatus: 'suspended' })).toBe(
      'advertiser_not_approved',
    );
    expect(locationBillboardScheduleBlock({ ...ready, endsAt: null })).toBe('window_missing');
  });
  it('allows a past start but not a finished window', () => {
    expect(
      locationBillboardScheduleBlock({ ...ready, endsAt: new Date(now.getTime() + 1000) }),
    ).toBeNull();
    expect(locationBillboardScheduleBlock({ ...ready, endsAt: now })).toBe('window_already_ended');
  });
});

describe('advertiser read access', () => {
  it('requires the primary user and a pending or approved advertiser', () => {
    expect(
      canUserReadLocationBillboardAdvertiser({ userId: 1, primaryUserId: 1, status: 'approved' }),
    ).toBe(true);
    expect(
      canUserReadLocationBillboardAdvertiser({
        userId: 1,
        primaryUserId: 1,
        status: 'pending_review',
      }),
    ).toBe(true);
    expect(
      canUserReadLocationBillboardAdvertiser({ userId: 2, primaryUserId: 1, status: 'approved' }),
    ).toBe(false);
    expect(
      canUserReadLocationBillboardAdvertiser({ userId: 1, primaryUserId: 1, status: 'suspended' }),
    ).toBe(false);
    expect(
      canUserReadLocationBillboardAdvertiser({ userId: 1, primaryUserId: 1, status: 'rejected' }),
    ).toBe(false);
  });
});
