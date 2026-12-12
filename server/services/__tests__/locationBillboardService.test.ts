import { beforeEach, describe, expect, it, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/mysql2';
import {
  billingInvoices,
  locationBillboardAdvertisers,
  locationBillboardCampaigns,
  managerialAuditLogs,
} from '../../../drizzle/schema';

type Op = { kind: 'insert' | 'update'; table: unknown; values: any };

const harness = vi.hoisted(() => ({
  db: null as any,
  enabled: true,
  getDbCalls: 0,
  contexts: [] as any[],
}));

vi.mock('../../db', () => ({
  getDb: async () => {
    harness.getDbCalls += 1;
    return harness.db;
  },
}));
const placeProjection = vi.hoisted(() => ({ labels: new Map<string, { label: string }>() }));
vi.mock('../canonicalPlaceSearchService', () => ({
  loadCanonicalPlaceSearchProjection: async () => ({
    labels: placeProjection.labels,
    executions: new Map(),
  }),
}));
vi.mock('../commercialActivationPolicy', async importOriginal => ({
  ...(await importOriginal<typeof import('../commercialActivationPolicy')>()),
  isLocationBillboardEnabled: () => harness.enabled,
  requireLocationBillboardSalesOpen: () => undefined,
}));
vi.mock('../billingFoundationService', () => ({
  createLocationBillboardInvoice: vi.fn(async () => ({
    invoice: { id: 501, invoiceNumber: 'PLI-TEST' },
    created: true,
  })),
  getManualEftBankDetails: () => ({ configured: true }),
}));
// The lazy promote is exercised on the real DB (advertising.selfServe.integration);
// here it must not consume scripted query results.
vi.mock('../locationBillboardPromotion', () => ({ promoteStartedSelfServe: async () => 0 }));
vi.mock('../advertisingOwnerAccess', async importOriginal => ({
  ...(await importOriginal<typeof import('../advertisingOwnerAccess')>()),
  resolveAdvertisingContexts: async () => harness.contexts,
}));

import { createLocationBillboardInvoice } from '../billingFoundationService';
import {
  activateCampaign,
  approveCreative,
  bookAdvertising,
  cancelAdvertisingBooking,
  cancelCampaign,
  createDraft,
  expireStaleHolds,
  getAdvertisingAvailability,
  submitAdvertisingCreative,
  toPublicBillboard,
  getDeliverableCampaign,
  getMyCampaign,
  listMyCampaigns,
  pauseCampaign,
  quoteCampaign,
  resumeCampaign,
  scheduleCampaign,
  setCreative,
} from '../locationBillboardService';

const PLACE = 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER_PLACE = 'pl-place-01-bbbbbbbbbbbbbbbbbbbbbbbb';
const IMAGE_KEY = 'properties/billboard/1760000000000-3f2b8c1e-1111-4222-8333-444455556666.jpg';
const admin = { id: 1, role: 'super_admin' };

/** A chainable stand-in for a drizzle handle: each awaited chain consumes one scripted result. */
function fakeDb(script: unknown[]) {
  const ops: Op[] = [];
  const makeChain = (kind: Op['kind'] | null, table: unknown) => {
    const op: Op | null = kind ? { kind, table, values: undefined } : null;
    if (op) ops.push(op);
    const chain: any = new Proxy(() => undefined, {
      get(_target, prop) {
        if (prop === 'then') {
          const next = script.shift();
          return (resolve: any, reject: any) =>
            next instanceof Error ? reject(next) : resolve(next === undefined ? [] : next);
        }
        if ((prop === 'values' || prop === 'set') && op) {
          return (value: any) => {
            op.values = value;
            return chain;
          };
        }
        return () => chain;
      },
    });
    return chain;
  };
  const db: any = {
    select: () => makeChain(null, null),
    insert: (table: unknown) => makeChain('insert', table),
    update: (table: unknown) => makeChain('update', table),
    execute: () => makeChain(null, null),
    transaction: async (fn: (tx: any) => Promise<unknown>) => fn(db),
  };
  return { db, ops };
}

const baseCampaign = {
  id: 10,
  advertiserId: 3,
  canonicalPlaceId: PLACE,
  status: 'invoiced',
  startsAt: '2026-12-01 00:00:00',
  endsAt: '2026-12-31 00:00:00',
  quoteAmountCents: 500000,
  quoteCurrency: 'ZAR',
  holdExpiresAt: '2026-11-30 00:00:00',
  bookingSource: 'operator',
  invoiceId: 501,
  creativeType: 'artwork',
  creative: { imageKey: IMAGE_KEY, altText: 'x' },
  creativeStatus: 'approved',
  ctaUrl: 'https://example.co.za/offer',
};

const auditInserts = (ops: Op[]) =>
  ops.filter(o => o.kind === 'insert' && o.table === managerialAuditLogs);

beforeEach(() => {
  harness.enabled = true;
  harness.getDbCalls = 0;
  harness.db = null;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('getDeliverableCampaign (single gate)', () => {
  const goodRow = {
    id: 10,
    placeId: PLACE,
    creativeType: 'artwork',
    creative: { imageKey: IMAGE_KEY, altText: 'Sandton office' },
    ctaUrl: 'https://example.co.za/offer',
    advertiserName: 'Acme Realty',
  };

  it('returns null without touching the database when the product key is off', async () => {
    harness.enabled = false;
    harness.db = fakeDb([[goodRow]]).db;
    expect(await getDeliverableCampaign(PLACE)).toBeNull();
    expect(harness.getDbCalls).toBe(0);
  });

  it('returns null for a malformed place id (wrong place id)', async () => {
    harness.db = fakeDb([[goodRow]]).db;
    expect(await getDeliverableCampaign('sandton')).toBeNull();
    expect(await getDeliverableCampaign(`${PLACE}x`)).toBeNull();
    expect(harness.getDbCalls).toBe(0);
  });

  it('returns null when nothing satisfies the gate', async () => {
    harness.db = fakeDb([[]]).db;
    expect(await getDeliverableCampaign(PLACE)).toBeNull();
  });

  it('fails closed on a database error', async () => {
    harness.db = fakeDb([new Error('connection lost')]).db;
    expect(await getDeliverableCampaign(PLACE)).toBeNull();
  });

  it('fails closed on ambiguity (two eligible campaigns)', async () => {
    harness.db = fakeDb([[goodRow, { ...goodRow, id: 11 }]]).db;
    expect(await getDeliverableCampaign(PLACE)).toBeNull();
  });

  const internalRow = {
    ...goodRow,
    ctaUrl: null,
    destinationKind: 'internal',
    destinationEntityType: 'development',
    destinationEntityId: 12,
    creative: { imageKey: IMAGE_KEY, mobileImageKey: IMAGE_KEY, altText: 'Sandton office' },
    ownerKind: 'developer',
    agencyId: null,
    agentId: null,
    developerOrganisationId: 9,
  };

  it('resolves an internal destination to the development URL at delivery time', async () => {
    harness.db = fakeDb([
      [internalRow],
      [{ id: 12, name: 'Sandton Towers', slug: 'sandton-towers' }], // entity published
      [{ id: 12, name: 'Sandton Towers', slug: 'sandton-towers' }], // still the owner's page
    ]).db;
    const deliverable = await getDeliverableCampaign(PLACE);
    expect(deliverable).toMatchObject({
      destinationKind: 'internal',
      ctaUrl: '/development/sandton-towers',
    });
    expect(deliverable?.mobileImageUrl).toBeTruthy();
    // The browser gets only the click path and an "internal" flag, never the page path.
    const publicShape = toPublicBillboard(deliverable!);
    expect(publicShape.external).toBe(false);
    expect(publicShape.clickHref).toBe('/api/billboard/click/10');
    expect(JSON.stringify(publicShape)).not.toContain('sandton-towers');
  });

  it('does not render once the advertiser can no longer link that entity (agent left the agency)', async () => {
    const agencyListing = {
      ...internalRow,
      destinationEntityType: 'listing',
      destinationEntityId: 70,
      ownerKind: 'agency',
      agencyId: 5,
      developerOrganisationId: null,
    };
    // Still published, and the agency's active agents still list it: renders.
    harness.db = fakeDb([
      [agencyListing],
      [{ id: 70, title: 'Garden flat' }],
      [{ id: 70, title: 'Garden flat' }],
    ]).db;
    expect(await getDeliverableCampaign(PLACE)).toMatchObject({ ctaUrl: '/property/70' });
    // The listing is still published, but its agent left: the agency's options no
    // longer include it, so it is treated like an unpublished page.
    harness.db = fakeDb([[agencyListing], [{ id: 70, title: 'Garden flat' }], []]).db;
    expect(await getDeliverableCampaign(PLACE)).toBeNull();
  });

  it('does not render when the linked development is no longer published', async () => {
    harness.db = fakeDb([[internalRow], []]).db;
    expect(await getDeliverableCampaign(PLACE)).toBeNull();
  });

  it('does not render an internal destination without an entity reference', async () => {
    harness.db = fakeDb([[{ ...internalRow, destinationEntityId: null }]]).db;
    expect(await getDeliverableCampaign(PLACE)).toBeNull();
  });

  it('fails closed when the stored destination is no longer valid', async () => {
    harness.db = fakeDb([[{ ...goodRow, ctaUrl: 'javascript:alert(1)' }]]).db;
    expect(await getDeliverableCampaign(PLACE)).toBeNull();
    harness.db = fakeDb([[{ ...goodRow, ctaUrl: 'https://u:p@example.com' }]]).db;
    expect(await getDeliverableCampaign(PLACE)).toBeNull();
  });

  it('fails closed when artwork has no image from the billboard upload path', async () => {
    harness.db = fakeDb([
      [{ ...goodRow, creative: { imageKey: 'https://evil.example/x.png' } }],
    ]).db;
    expect(await getDeliverableCampaign(PLACE)).toBeNull();
  });

  it('returns the render fields and the validated destination for the one eligible campaign', async () => {
    harness.db = fakeDb([[goodRow]]).db;
    const result = await getDeliverableCampaign(PLACE);
    expect(result).toMatchObject({
      campaignId: 10,
      canonicalPlaceId: PLACE,
      advertiserName: 'Acme Realty',
      disclosureLabel: 'Sponsored',
      ctaUrl: 'https://example.co.za/offer',
    });
    expect(result?.imageUrl).toContain('billboard');
  });

  it('encodes every B0 delivery condition in one query', async () => {
    const statements: Array<{ sql: string; params: unknown[] }> = [];
    const client: any = {
      query: async (options: any, params?: unknown[]) => {
        statements.push({
          sql: typeof options === 'string' ? options : options.sql,
          params: (typeof options === 'string' ? params : (options.values ?? params)) ?? [],
        });
        return [[], []];
      },
    };
    harness.db = drizzle({ client } as any);
    expect(await getDeliverableCampaign(PLACE, new Date('2026-12-10T10:00:00Z'))).toBeNull();
    expect(statements).toHaveLength(1);
    const { sql, params } = statements[0];
    expect(sql).toContain('`location_billboard_slots`');
    expect(sql).toContain('`location_billboard_advertisers`');
    expect(sql).toContain('`billing_invoices`');
    expect(sql).toContain('billing_payments');
    expect(sql).toContain("bp.state = 'verified'");
    expect(sql).toMatch(/starts_at.*<=/);
    expect(sql).toMatch(/ends_at.*>/);
    for (const value of ['enabled', 'approved', 'paid', 'active', PLACE, '2026-12-10 10:00:00']) {
      expect(params).toContain(value);
    }
    // creative_status = 'approved' and advertiser status = 'approved' are both bound.
    expect(params.filter(value => value === 'approved')).toHaveLength(2);
  });
});

describe('scheduleCampaign', () => {
  const ready = {
    advertiser: [{ status: 'approved' }],
    invoice: [{ id: 501, status: 'paid' }],
    verified: [{ n: 1 }],
  };
  const script = (campaign: object, r: typeof ready) => [
    [campaign],
    r.advertiser,
    r.invoice,
    r.verified,
    [],
    [],
  ];
  const now = new Date('2026-12-02T00:00:00Z');

  it('schedules when paid, verified, approved and the advertiser is approved, with an audit row', async () => {
    const { db, ops } = fakeDb(script(baseCampaign, ready));
    harness.db = db;
    await expect(scheduleCampaign({ actor: admin, campaignId: 10, now })).resolves.toMatchObject({
      status: 'scheduled',
    });
    const [audit] = auditInserts(ops);
    expect(audit.values).toMatchObject({
      actorUserId: 1,
      action: 'location_billboard.campaign_scheduled',
      targetType: 'location_billboard_campaign',
      targetId: 10,
    });
    expect(audit.values.beforeData).toMatchObject({ status: 'invoiced' });
    expect(audit.values.afterData).toMatchObject({ status: 'scheduled' });
  });

  it.each([
    [
      'unpaid invoice',
      { ...ready, invoice: [{ id: 501, status: 'submitted' }] },
      {},
      /invoice_not_paid/,
    ],
    [
      'invoice paid but payment unverified',
      { ...ready, verified: [{ n: 0 }] },
      {},
      /payment_not_verified/,
    ],
    ['creative not approved', ready, { creativeStatus: 'submitted' }, /creative_not_approved/],
    [
      'suspended advertiser',
      { ...ready, advertiser: [{ status: 'suspended' }] },
      {},
      /advertiser_not_approved/,
    ],
    ['not yet invoiced', ready, { status: 'quoted' }, /not_invoiced/],
    ['window already ended', ready, { endsAt: '2026-12-01 12:00:00' }, /window_already_ended/],
  ])('refuses: %s', async (_label, r, patch, message) => {
    const { db, ops } = fakeDb(script({ ...baseCampaign, ...patch }, r as typeof ready));
    harness.db = db;
    await expect(scheduleCampaign({ actor: admin, campaignId: 10, now })).rejects.toThrow(message);
    expect(auditInserts(ops)).toHaveLength(0);
  });

  it('refuses when the product key is off', async () => {
    harness.enabled = false;
    harness.db = fakeDb([]).db;
    await expect(scheduleCampaign({ actor: admin, campaignId: 10, now })).rejects.toThrow(
      /not enabled/,
    );
  });

  it('refuses a non-operator', async () => {
    harness.db = fakeDb([]).db;
    await expect(
      scheduleCampaign({ actor: { id: 9, role: 'agent' }, campaignId: 10, now }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('transition table is enforced', () => {
  it('cannot pause a scheduled, ended or draft campaign', async () => {
    for (const status of ['scheduled', 'ended', 'draft']) {
      harness.db = fakeDb([[{ ...baseCampaign, status }]]).db;
      await expect(pauseCampaign({ actor: admin, campaignId: 10 })).rejects.toMatchObject({
        code: 'CONFLICT',
      });
    }
  });

  it('cannot cancel a terminal campaign, and cancelling records a reason in the audit row', async () => {
    harness.db = fakeDb([[{ ...baseCampaign, status: 'ended' }]]).db;
    await expect(
      cancelCampaign({ actor: admin, campaignId: 10, reason: 'x' }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const { db, ops } = fakeDb([[{ ...baseCampaign, status: 'active' }], [], []]);
    harness.db = db;
    await cancelCampaign({ actor: admin, campaignId: 10, reason: 'advertiser withdrew' });
    expect(auditInserts(ops)[0].values.metadata).toEqual({ reason: 'advertiser withdrew' });
  });

  it('will not activate a scheduled campaign whose window has ended (expired)', async () => {
    harness.db = fakeDb([[{ ...baseCampaign, status: 'scheduled' }]]).db;
    await expect(
      activateCampaign({ actor: admin, campaignId: 10, now: new Date('2027-02-01T00:00:00Z') }),
    ).rejects.toThrow(/window has ended/);
  });
});

describe('resumeCampaign readiness', () => {
  const now = new Date('2026-12-02T00:00:00Z');
  const paused = { ...baseCampaign, status: 'paused' };

  it('resumes a paused campaign that is still paid, verified and approved', async () => {
    const { db } = fakeDb([
      [paused],
      [{ status: 'approved' }],
      [{ id: 501, status: 'paid' }],
      [{ n: 1 }],
      [],
      [],
    ]);
    harness.db = db;
    await expect(resumeCampaign({ actor: admin, campaignId: 10, now })).resolves.toMatchObject({
      status: 'active',
    });
  });

  it('refuses to resume when the real campaign is no longer ready', async () => {
    harness.db = fakeDb([
      [paused],
      [{ status: 'approved' }],
      [{ id: 501, status: 'submitted' }],
      [{ n: 0 }],
    ]).db;
    await expect(resumeCampaign({ actor: admin, campaignId: 10, now })).rejects.toThrow(
      /invoice_not_paid/,
    );
  });
});

describe('lock conflict retry', () => {
  const deadlock = () => Object.assign(new Error('Deadlock found'), { errno: 1213 });
  const draftInput = {
    actor: admin,
    advertiserId: 3,
    canonicalPlaceId: PLACE,
    startsAt: new Date(Date.UTC(2099, 0, 1)),
  };

  it('retries the whole transaction once on a deadlock and then succeeds', async () => {
    const real = fakeDb([
      [{ id: 3, status: 'approved' }],
      [{ canonicalPlaceId: PLACE }],
      [{ id: 77 }],
      [],
    ]).db;
    let calls = 0;
    harness.db = {
      ...real,
      transaction: async (fn: (tx: any) => Promise<unknown>) => {
        calls += 1;
        if (calls === 1) throw deadlock();
        return real.transaction(fn);
      },
    };
    await expect(createDraft(draftInput)).resolves.toMatchObject({ id: 77 });
    expect(calls).toBe(2);
  });

  it('surfaces a CONFLICT after a second lock failure (also for a wrapped cause and 1205)', async () => {
    for (const make of [
      deadlock,
      () => Object.assign(new Error('wrapped'), { cause: { code: 'ER_LOCK_WAIT_TIMEOUT' } }),
      () => Object.assign(new Error('timeout'), { errno: 1205 }),
    ]) {
      let calls = 0;
      harness.db = {
        transaction: async () => {
          calls += 1;
          throw make();
        },
      };
      await expect(createDraft(draftInput)).rejects.toMatchObject({
        code: 'CONFLICT',
        message: 'Another change to this billboard was in progress. Please try again.',
      });
      expect(calls).toBe(2);
    }
  });

  it('does not retry other errors', async () => {
    let calls = 0;
    harness.db = {
      transaction: async () => {
        calls += 1;
        throw new Error('boom');
      },
    };
    await expect(createDraft(draftInput)).rejects.toThrow('boom');
    expect(calls).toBe(1);
  });
});

describe('createDraft', () => {
  it('ends the window exactly 30 days after the start (UTC, half-open)', async () => {
    const { db, ops } = fakeDb([
      [{ id: 3, status: 'approved' }],
      [{ canonicalPlaceId: PLACE }],
      [{ id: 77 }],
      [],
    ]);
    harness.db = db;
    // Relative to today (UTC): a hardcoded start date eventually falls in
    // the past and createDraft correctly rejects it.
    const now = new Date();
    const startsAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const endsAt = new Date(startsAt.getTime() + 30 * 24 * 60 * 60 * 1000);
    const result = await createDraft({
      actor: admin,
      advertiserId: 3,
      canonicalPlaceId: PLACE,
      startsAt,
    });
    expect(result.endsAt.toISOString()).toBe(endsAt.toISOString());
    const insert = ops.find(o => o.kind === 'insert' && o.table !== managerialAuditLogs);
    expect(insert?.values).toMatchObject({
      startsAt: startsAt.toISOString().slice(0, 19).replace('T', ' '),
      endsAt: endsAt.toISOString().slice(0, 19).replace('T', ' '),
      status: 'draft',
    });
  });

  it('rejects a start earlier than the start of the current UTC day', async () => {
    harness.db = fakeDb([]).db;
    const now = new Date();
    const startOfDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    await expect(
      createDraft({
        actor: admin,
        advertiserId: 3,
        canonicalPlaceId: PLACE,
        startsAt: new Date(startOfDay - 1000),
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects a suspended advertiser and a malformed place', async () => {
    harness.db = fakeDb([[{ id: 3, status: 'suspended' }]]).db;
    await expect(
      createDraft({ actor: admin, advertiserId: 3, canonicalPlaceId: PLACE, startsAt: new Date() }),
    ).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
    await expect(
      createDraft({ actor: admin, advertiserId: 3, canonicalPlaceId: 'x', startsAt: new Date() }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('quoteCampaign (reserve)', () => {
  const now = new Date('2026-11-28T00:00:00Z');
  const draft = {
    ...baseCampaign,
    status: 'draft',
    invoiceId: null,
    quoteAmountCents: null,
    holdExpiresAt: null,
  };
  const slotEnabled = [{ canonicalPlaceId: PLACE, status: 'enabled' }];
  const input = {
    actor: admin,
    campaignId: 10,
    amountCents: 500000,
    holdExpiresAt: new Date('2026-12-05T00:00:00Z'),
    now,
  };

  it('quotes when the slot is enabled and nothing overlaps, auditing before/after', async () => {
    const { db, ops } = fakeDb([
      [{ placeId: PLACE }],
      slotEnabled,
      [draft],
      [{ status: 'approved' }],
      [],
      [],
      [],
    ]);
    harness.db = db;
    await expect(quoteCampaign(input)).resolves.toMatchObject({ status: 'quoted' });
    const [audit] = auditInserts(ops);
    expect(audit.values.beforeData).toMatchObject({ status: 'draft', quoteAmountCents: null });
    expect(audit.values.afterData).toMatchObject({ status: 'quoted', quoteAmountCents: 500000 });
  });

  it.each(['quoted', 'invoiced', 'scheduled', 'active', 'paused'] as const)(
    'refuses when an overlapping campaign is %s',
    async status => {
      const holder = {
        id: 99,
        canonicalPlaceId: PLACE,
        status,
        startsAt: '2026-12-15 00:00:00',
        endsAt: '2027-01-14 00:00:00',
        holdExpiresAt: '2026-12-20 00:00:00',
      };
      harness.db = fakeDb([
        [{ placeId: PLACE }],
        slotEnabled,
        [draft],
        [{ status: 'approved' }],
        [holder],
      ]).db;
      await expect(quoteCampaign(input)).rejects.toMatchObject({ code: 'CONFLICT' });
    },
  );

  it('an expired quote and a cancelled campaign no longer block', async () => {
    const expired = {
      id: 98,
      canonicalPlaceId: PLACE,
      status: 'quoted',
      startsAt: '2026-12-15 00:00:00',
      endsAt: '2027-01-14 00:00:00',
      holdExpiresAt: '2026-11-27 00:00:00',
    };
    harness.db = fakeDb([
      [{ placeId: PLACE }],
      slotEnabled,
      [draft],
      [{ status: 'approved' }],
      [expired, { ...expired, id: 97, status: 'cancelled', holdExpiresAt: null }],
      [],
      [],
    ]).db;
    await expect(quoteCampaign(input)).resolves.toMatchObject({ status: 'quoted' });
  });

  it('refuses a disabled slot, a non-draft campaign and bad amounts or expiry', async () => {
    harness.db = fakeDb([
      [{ placeId: PLACE }],
      [{ canonicalPlaceId: PLACE, status: 'disabled' }],
    ]).db;
    await expect(quoteCampaign(input)).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
    harness.db = fakeDb([[{ placeId: PLACE }], slotEnabled, [{ ...draft, status: 'quoted' }]]).db;
    await expect(quoteCampaign(input)).rejects.toMatchObject({ code: 'CONFLICT' });
    for (const amountCents of [0, -1, 1.5, 2_000_000_001]) {
      await expect(quoteCampaign({ ...input, amountCents })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
    }
    await expect(quoteCampaign({ ...input, holdExpiresAt: now })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });
});

describe('creative', () => {
  it('rejects an unsafe destination and an image that did not come from the billboard upload', async () => {
    harness.db = fakeDb([]).db;
    const artwork = { type: 'artwork' as const, imageKey: IMAGE_KEY, altText: 'x' };
    for (const ctaUrl of [
      'javascript:alert(1)',
      'http://example.com',
      '/\\evil.example',
      'https://u:p@example.com',
    ]) {
      await expect(
        setCreative({ actor: admin, campaignId: 10, creative: artwork, ctaUrl }),
      ).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
    }
    await expect(
      setCreative({
        actor: admin,
        campaignId: 10,
        creative: { ...artwork, imageKey: 'https://evil.example/x.png' },
        ctaUrl: 'https://example.com',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it.each([
    ['headline over 70', { headline: 'h'.repeat(71) }],
    ['body over 160', { body: 'b'.repeat(161) }],
    ['empty body', { body: '   ' }],
    ['label over 30', { ctaLabel: 'c'.repeat(31) }],
  ])('rejects a structured creative with %s', async (_label, patch) => {
    harness.db = fakeDb([]).db;
    await expect(
      setCreative({
        actor: admin,
        campaignId: 10,
        creative: { type: 'structured', headline: 'H', body: 'B', ctaLabel: 'Go', ...patch },
        ctaUrl: 'https://example.com',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('changing an approved creative sends it back to submitted and clears the approver', async () => {
    const { db, ops } = fakeDb([[{ ...baseCampaign }], [], []]);
    harness.db = db;
    await setCreative({
      actor: admin,
      campaignId: 10,
      creative: { type: 'artwork', imageKey: IMAGE_KEY, altText: 'new' },
      ctaUrl: 'https://example.com/new',
    });
    const update = ops.find(o => o.kind === 'update');
    expect(update?.values).toMatchObject({
      creativeStatus: 'submitted',
      creativeReviewedByUserId: null,
      creativeReviewedAt: null,
      ctaUrl: 'https://example.com/new',
    });
    expect(auditInserts(ops)[0].values.beforeData).toMatchObject({ creativeStatus: 'approved' });
  });

  it('approves only a submitted creative, stamping the reviewer', async () => {
    harness.db = fakeDb([[{ ...baseCampaign, creativeStatus: 'none' }]]).db;
    await expect(approveCreative({ actor: admin, campaignId: 10 })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    // Locked campaign, update, audit, then the auto-advance re-lock (an operator
    // campaign is left alone).
    const { db, ops } = fakeDb([
      [{ ...baseCampaign, creativeStatus: 'submitted' }],
      [],
      [],
      [{ ...baseCampaign, creativeStatus: 'approved', bookingSource: 'operator' }],
    ]);
    harness.db = db;
    await approveCreative({ actor: { id: 5, role: 'super_admin' }, campaignId: 10 });
    expect(ops.find(o => o.kind === 'update')?.values).toMatchObject({
      creativeStatus: 'approved',
      creativeReviewedByUserId: 5,
    });
  });
});

describe('advertiser access (IDOR)', () => {
  const userA = { id: 7, role: 'agency_admin', agencyId: 5 };
  const userB = { id: 8, role: 'agent' };
  const advertiserA = {
    id: 3,
    ownerKind: 'agency',
    agencyId: 5,
    agentId: null,
    developerOrganisationId: null,
    primaryUserId: 7,
    status: 'approved',
  };
  beforeEach(() => {
    // Only user A (an admin of agency 5) holds an owner context.
    harness.contexts = [
      { kind: 'agency', ownerId: 5, userId: null, label: 'Acme', eligible: true },
    ];
  });
  const campaignRow = (campaignId: number, advertiserId: number) => ({
    campaign: { ...baseCampaign, id: campaignId, advertiserId },
    invoice: null,
    advertiserName: 'Acme',
  });

  it("user B cannot read user A's campaign: a foreign or unknown id is NOT_FOUND", async () => {
    // User B holds no owner context, so there is nothing to read.
    harness.contexts = [];
    harness.db = fakeDb([]).db;
    await expect(getMyCampaign({ user: userB, campaignId: 10 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    harness.contexts = [
      { kind: 'agency', ownerId: 5, userId: null, label: 'Acme', eligible: true },
    ];
    // User A asking for a campaign id that is not among A's own rows.
    harness.db = fakeDb([[advertiserA], [campaignRow(10, 3)]]).db;
    await expect(getMyCampaign({ user: userA, campaignId: 999 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    harness.db = fakeDb([[advertiserA], [campaignRow(10, 3)]]).db;
    await expect(getMyCampaign({ user: userA, campaignId: 10 })).resolves.toMatchObject({ id: 10 });
  });

  it('resolves the place name and flags a proof that is awaiting review', async () => {
    placeProjection.labels = new Map([[PLACE, { label: 'Sandton' }]]);
    const withInvoice = {
      ...campaignRow(10, 3),
      invoice: { id: 501, invoiceNumber: 'PLI-1', amountDue: 1, amountPaid: 0, status: 'issued' },
    };
    harness.db = fakeDb([[advertiserA], [withInvoice], [{ invoiceId: 501 }]]).db;
    const pending = await listMyCampaigns({ user: userA });
    expect(pending[0]).toMatchObject({ placeName: 'Sandton', proofPending: true });

    placeProjection.labels = new Map();
    harness.db = fakeDb([[advertiserA], [withInvoice], []]).db;
    const none = await listMyCampaigns({ user: userA });
    expect(none[0]).toMatchObject({ placeName: null, proofPending: false });
  });

  it('a suspended or rejected advertiser sees nothing', async () => {
    for (const status of ['suspended', 'rejected']) {
      harness.db = fakeDb([[{ ...advertiserA, status }]]).db;
      expect(await listMyCampaigns({ user: userA })).toEqual([]);
    }
  });

  it('an advertiser of a different owner is excluded even if the row is returned', async () => {
    harness.db = fakeDb([[{ ...advertiserA, agencyId: 99 }]]).db;
    expect(await listMyCampaigns({ user: userA })).toEqual([]);
  });

  it('another member of the same agency can read it (owner membership, not primary user)', async () => {
    harness.db = fakeDb([[advertiserA], [campaignRow(10, 3)]]).db;
    const rows = await listMyCampaigns({ user: { id: 99, role: 'agency_admin', agencyId: 5 } });
    expect(rows).toHaveLength(1);
  });

  it('scopes the advertiser lookup to the caller in SQL', async () => {
    const statements: Array<{ sql: string; params: unknown[] }> = [];
    const client: any = {
      query: async (options: any, params?: unknown[]) => {
        statements.push({
          sql: typeof options === 'string' ? options : options.sql,
          params: (typeof options === 'string' ? params : (options.values ?? params)) ?? [],
        });
        return [[], []];
      },
    };
    harness.db = drizzle({ client } as any);
    await listMyCampaigns({ user: userA });
    expect(statements[0].sql).toContain('`agency_id` = ?');
    expect(statements[0].params).toEqual([5]);
  });

  it('reports a time-expired active campaign as ended', async () => {
    harness.db = fakeDb([[advertiserA], [campaignRow(10, 3)]]).db;
    const rows = await listMyCampaigns({ user: userA, now: new Date('2027-03-01T00:00:00Z') });
    expect(rows[0]).toMatchObject({ status: 'invoiced', effectiveStatus: 'invoiced' });
    harness.db = fakeDb([
      [advertiserA],
      [{ ...campaignRow(10, 3), campaign: { ...baseCampaign, status: 'active' } }],
    ]).db;
    const later = await listMyCampaigns({ user: userA, now: new Date('2027-03-01T00:00:00Z') });
    expect(later[0]).toMatchObject({ status: 'active', effectiveStatus: 'ended' });
  });
});

describe('self-serve booking', () => {
  // Wednesday 2026-12-02 10:00 SAST.
  const now = new Date('2026-12-02T08:00:00Z');
  const user = { id: 7, role: 'agency_admin', agencyId: 5 };
  const ownerContext = { kind: 'agency' as const, ownerId: 5 };
  const agencyContext = { kind: 'agency', ownerId: 5, userId: null, label: 'Acme', eligible: true };
  const approvedAdvertiser = {
    id: 3,
    ownerKind: 'agency',
    agencyId: 5,
    agentId: null,
    developerOrganisationId: null,
    primaryUserId: 7,
    status: 'approved',
  };
  const slot = { canonicalPlaceId: PLACE, status: 'enabled', priceMinor: 450000, currency: 'ZAR' };
  const draftRow = {
    ...baseCampaign,
    status: 'draft',
    invoiceId: null,
    quoteAmountCents: null,
    holdExpiresAt: null,
    bookingSource: 'self_serve',
  };
  const quotedRow = { ...draftRow, status: 'quoted', quoteAmountCents: 450000 };
  const booking = {
    user,
    ownerContext,
    canonicalPlaceId: PLACE,
    startsAt: new Date('2026-12-15T00:00:00Z'),
    now,
  };
  /** Script from the stale sweep through to the invoice, parameterised by the holding rows. */
  const happyScript = (holding: unknown[] = []) => [
    [], // stale sweep
    [approvedAdvertiser], // ensure advertiser
    [slot], // slot lock
    [{ id: 10 }], // campaign insert
    [], // draft audit
    [{ placeId: PLACE }], // quote pre-read
    [slot],
    [draftRow],
    [{ status: 'approved' }],
    holding,
    [], // quote transition update
    [], // quote audit
    [quotedRow], // invoice: campaign lock
    [], // invoice transition update
    [], // invoice audit
    [approvedAdvertiser], // getMyCampaign: advertisers
    [
      {
        campaign: { ...quotedRow, status: 'invoiced', invoiceId: 501 },
        invoice: null,
        advertiserName: 'Acme',
      },
    ],
  ];

  beforeEach(() => {
    harness.contexts = [agencyContext];
    vi.mocked(createLocationBillboardInvoice).mockClear();
  });

  it('books: reserves, snapshots the slot price, holds 3 business days and invoices the owner', async () => {
    const { db, ops } = fakeDb(happyScript());
    harness.db = db;
    const result = await bookAdvertising(booking);
    expect(result.campaign).toMatchObject({ id: 10 });
    const campaignInsert = ops.find(
      o => o.kind === 'insert' && o.table === locationBillboardCampaigns,
    );
    expect(campaignInsert?.values).toMatchObject({
      advertiserId: 3,
      bookingSource: 'self_serve',
      // 15 Dec means 00:00 SAST, stored as 22:00 UTC the day before.
      startsAt: '2026-12-14 22:00:00',
      endsAt: '2027-01-13 22:00:00',
    });
    const quote = ops.find(o => o.kind === 'update' && o.values?.status === 'quoted');
    // Price snapshot = slot price; hold = Wed 2 Dec + 3 business days = Mon 7 Dec (same time).
    expect(quote?.values).toMatchObject({
      quoteAmountCents: 450000,
      holdExpiresAt: '2026-12-07 08:00:00',
    });
    expect(createLocationBillboardInvoice).toHaveBeenCalledWith(
      expect.objectContaining({ campaignId: 10, ownerBooked: true }),
    );
  });

  it('refuses an overlapping booking and rolls back', async () => {
    const holder = {
      id: 99,
      canonicalPlaceId: PLACE,
      status: 'active',
      startsAt: '2026-12-20 00:00:00',
      endsAt: '2027-01-19 00:00:00',
      holdExpiresAt: null,
      bookingSource: 'operator',
    };
    harness.db = fakeDb(happyScript([holder])).db;
    await expect(bookAdvertising(booking)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(createLocationBillboardInvoice).not.toHaveBeenCalled();
  });

  it('an expired unpaid hold frees the slot', async () => {
    const stale = {
      id: 98,
      canonicalPlaceId: PLACE,
      status: 'invoiced',
      startsAt: '2026-12-20 00:00:00',
      endsAt: '2027-01-19 00:00:00',
      holdExpiresAt: '2026-12-01 00:00:00',
      bookingSource: 'self_serve',
    };
    harness.db = fakeDb(happyScript([stale])).db;
    await expect(bookAdvertising(booking)).resolves.toMatchObject({ campaign: { id: 10 } });
    // ...but an unexpired one blocks.
    harness.db = fakeDb(happyScript([{ ...stale, holdExpiresAt: '2026-12-04 00:00:00' }])).db;
    await expect(bookAdvertising(booking)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('is refused while the product is off', async () => {
    harness.enabled = false;
    harness.db = fakeDb([]).db;
    await expect(bookAdvertising(booking)).rejects.toMatchObject({
      code: 'FORBIDDEN',
      message: 'Advertising is not available yet',
    });
  });

  it('is refused for a user who is not a member of the owner', async () => {
    harness.contexts = [{ ...agencyContext, ownerId: 6 }];
    harness.db = fakeDb([[]]).db;
    await expect(bookAdvertising(booking)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    harness.contexts = [];
    harness.db = fakeDb([[]]).db;
    await expect(bookAdvertising(booking)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('keeps a pending_review advertiser for an unverified owner and refuses the booking', async () => {
    harness.contexts = [{ ...agencyContext, eligible: false }];
    const { db, ops } = fakeDb([
      [], // stale sweep
      [], // no advertiser yet
      [{ id: 4 }], // advertiser insert
      [], // audit
      [{ ...approvedAdvertiser, id: 4, status: 'pending_review' }],
    ]);
    harness.db = db;
    await expect(bookAdvertising(booking)).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message: expect.stringMatching(/awaiting approval/),
    });
    const insert = ops.find(o => o.kind === 'insert' && o.table === locationBillboardAdvertisers);
    expect(insert?.values).toMatchObject({
      ownerKind: 'agency',
      agencyId: 5,
      status: 'pending_review',
    });
    expect(ops.some(o => o.kind === 'insert' && o.table === locationBillboardCampaigns)).toBe(
      false,
    );
  });

  it('auto-approves a verified owner on first booking', async () => {
    const { db, ops } = fakeDb([
      [], // stale sweep
      [], // no advertiser yet
      [{ id: 4 }], // advertiser insert
      [], // audit
      [{ ...approvedAdvertiser, id: 4 }],
      [], // slot missing -> stops
    ]);
    harness.db = db;
    await expect(bookAdvertising(booking)).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
    const insert = ops.find(o => o.kind === 'insert' && o.table === locationBillboardAdvertisers);
    expect(insert?.values).toMatchObject({ status: 'approved', primaryUserId: 7 });
  });

  it('rejects a start in the past or more than 12 months ahead', async () => {
    harness.db = fakeDb([]).db;
    await expect(
      bookAdvertising({ ...booking, startsAt: new Date('2026-12-01T00:00:00Z') }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      bookAdvertising({ ...booking, startsAt: new Date('2028-01-01T00:00:00Z') }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('expireStaleHolds', () => {
  const now = new Date('2026-12-08T00:00:00Z');
  const held = {
    ...baseCampaign,
    status: 'invoiced',
    bookingSource: 'self_serve',
    holdExpiresAt: '2026-12-07 08:00:00',
    createdByUserId: 7,
  };

  it('cancels an expired unpaid self-serve hold with reason hold_expired and leaves the invoice', async () => {
    const { db, ops } = fakeDb([[{ id: 10 }], [held], [], []]);
    harness.db = db;
    await expect(expireStaleHolds({ now })).resolves.toEqual({ expired: 1 });
    expect(ops.find(o => o.kind === 'update')?.values).toMatchObject({ status: 'cancelled' });
    expect(auditInserts(ops)[0].values).toMatchObject({
      action: 'location_billboard.hold_expired',
      metadata: { reason: 'hold_expired', invoiceId: 501 },
    });
    // No billing void/cancel function exists: the invoice row is never touched.
    expect(ops.some(o => o.table === billingInvoices)).toBe(false);
  });

  it('is idempotent: a campaign whose hold was cleared or that already moved on is skipped', async () => {
    harness.db = fakeDb([[{ id: 10 }], [{ ...held, holdExpiresAt: null }]]).db;
    await expect(expireStaleHolds({ now })).resolves.toEqual({ expired: 0 });
    harness.db = fakeDb([[{ id: 10 }], [{ ...held, status: 'cancelled' }]]).db;
    await expect(expireStaleHolds({ now })).resolves.toEqual({ expired: 0 });
    harness.db = fakeDb([[]]).db;
    await expect(expireStaleHolds({ now })).resolves.toEqual({ expired: 0 });
  });
});

describe('self-serve availability, cancel and creative', () => {
  const now = new Date('2026-12-02T08:00:00Z');
  const user = { id: 7, role: 'agency_admin', agencyId: 5 };
  const advertiserA = {
    id: 3,
    ownerKind: 'agency',
    agencyId: 5,
    agentId: null,
    developerOrganisationId: null,
    status: 'approved',
  };
  beforeEach(() => {
    harness.contexts = [
      { kind: 'agency', ownerId: 5, userId: null, label: 'Acme', eligible: true },
    ];
  });

  it('returns the slot, price, tier and booked/held ranges; expired holds are free', async () => {
    placeProjection.labels = new Map([[PLACE, { label: 'Sandton' }]]);
    const row = (patch: object) => ({
      id: 1,
      canonicalPlaceId: PLACE,
      status: 'active',
      startsAt: '2026-12-20 00:00:00',
      endsAt: '2027-01-19 00:00:00',
      holdExpiresAt: null,
      bookingSource: 'operator',
      ...patch,
    });
    harness.db = fakeDb([
      [], // stale sweep
      [{ status: 'enabled', priceMinor: 450000, currency: 'ZAR', searchScope: 'locality' }],
      [
        row({}),
        row({
          id: 2,
          status: 'invoiced',
          bookingSource: 'self_serve',
          startsAt: '2027-02-01 00:00:00',
          endsAt: '2027-03-03 00:00:00',
          holdExpiresAt: '2026-12-05 00:00:00',
        }),
        row({
          id: 3,
          status: 'invoiced',
          bookingSource: 'self_serve',
          startsAt: '2027-04-01 00:00:00',
          endsAt: '2027-05-01 00:00:00',
          holdExpiresAt: '2026-12-01 00:00:00',
        }),
      ],
    ]).db;
    const result = await getAdvertisingAvailability({ canonicalPlaceId: PLACE, now });
    expect(result).toMatchObject({
      placeName: 'Sandton',
      tier: 'suburb',
      priceCents: 450000,
      currency: 'ZAR',
    });
    expect(result.booked.map(b => b.kind)).toEqual(['booked', 'held']);
  });

  it('is not available for a place with no enabled priced slot, or when the product is off', async () => {
    harness.db = fakeDb([[], []]).db;
    await expect(
      getAdvertisingAvailability({ canonicalPlaceId: PLACE, now }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    harness.enabled = false;
    await expect(
      getAdvertisingAvailability({ canonicalPlaceId: PLACE, now }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('cancels an unpaid booking for an owner member', async () => {
    const { db, ops } = fakeDb([
      [{ ...baseCampaign, status: 'invoiced', createdByUserId: 7 }], // campaign lock
      [advertiserA],
      [{ n: 0 }], // payments under review
      [{ status: 'issued' }], // invoice
      [{ n: 0 }], // payments in progress
      [],
      [],
    ]);
    harness.db = db;
    await expect(cancelAdvertisingBooking({ user, campaignId: 10 })).resolves.toMatchObject({
      status: 'cancelled',
    });
    expect(ops.find(o => o.kind === 'update')?.values).toMatchObject({ status: 'cancelled' });
  });

  it('refuses to cancel while a payment is being reviewed (advertiser and admin)', async () => {
    harness.db = fakeDb([
      [{ ...baseCampaign, status: 'invoiced' }],
      [advertiserA],
      [{ n: 1 }], // a payment is submitted / under review
    ]).db;
    await expect(cancelAdvertisingBooking({ user, campaignId: 10 })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'A payment is being reviewed; resolve it first.',
    });
    // The operator cancel is guarded the same way and does not transition.
    const { db, ops } = fakeDb([[{ ...baseCampaign, status: 'invoiced' }], [{ n: 1 }]]);
    harness.db = db;
    await expect(
      cancelCampaign({ actor: admin, campaignId: 10, reason: 'customer asked' }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'A payment is being reviewed; resolve it first.',
    });
    expect(ops.find(o => o.kind === 'update')).toBeUndefined();
    // With nothing pending the operator cancel goes through.
    const ok = fakeDb([[{ ...baseCampaign, status: 'invoiced' }], [{ n: 0 }], [], []]);
    harness.db = ok.db;
    await expect(
      cancelCampaign({ actor: admin, campaignId: 10, reason: 'customer asked' }),
    ).resolves.toMatchObject({ status: 'cancelled' });
  });

  it('refuses to cancel once a proof or payment exists, or for a non-member', async () => {
    harness.db = fakeDb([
      [{ ...baseCampaign, status: 'invoiced' }],
      [advertiserA],
      [{ n: 0 }],
      [{ status: 'submitted' }],
      [{ n: 1 }],
    ]).db;
    await expect(cancelAdvertisingBooking({ user, campaignId: 10 })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    harness.contexts = [];
    harness.db = fakeDb([[{ ...baseCampaign, status: 'invoiced' }], [advertiserA]]).db;
    await expect(cancelAdvertisingBooking({ user, campaignId: 10 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('owner creative submission goes to review; a non-member is refused', async () => {
    const creative = { type: 'artwork' as const, imageKey: IMAGE_KEY, altText: 'x' };
    const { db, ops } = fakeDb([
      [{ ...baseCampaign, status: 'invoiced', creativeStatus: 'rejected' }],
      [advertiserA],
      [],
      [],
    ]);
    harness.db = db;
    await expect(
      submitAdvertisingCreative({
        user,
        campaignId: 10,
        creative,
        ctaUrl: 'https://example.com/x',
      }),
    ).resolves.toMatchObject({ creativeStatus: 'submitted' });
    expect(ops.find(o => o.kind === 'update')?.values).toMatchObject({
      creativeStatus: 'submitted',
      creativeRejectionReason: null,
    });
    harness.contexts = [];
    harness.db = fakeDb([[{ ...baseCampaign, status: 'invoiced' }], [advertiserA]]).db;
    await expect(
      submitAdvertisingCreative({
        user,
        campaignId: 10,
        creative,
        ctaUrl: 'https://example.com/x',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('a resubmitted creative demotes a live self-serve campaign to scheduled (system audit)', async () => {
    const creative = { type: 'artwork' as const, imageKey: IMAGE_KEY, altText: 'x' };
    const { db, ops } = fakeDb([
      [
        {
          ...baseCampaign,
          status: 'active',
          bookingSource: 'self_serve',
          creativeStatus: 'approved',
          createdByUserId: 7,
        },
      ],
      [advertiserA],
      [],
      [],
      [],
      [],
    ]);
    harness.db = db;
    await submitAdvertisingCreative({
      user,
      campaignId: 10,
      creative,
      ctaUrl: 'https://example.com/x',
    });
    expect(ops.some(o => o.kind === 'update' && o.values?.creativeStatus === 'submitted')).toBe(
      true,
    );
    expect(ops.some(o => o.kind === 'update' && o.values?.status === 'scheduled')).toBe(true);
    const demoted = auditInserts(ops).find(
      o => o.values?.action === 'location_billboard.campaign_demoted',
    );
    expect(demoted?.values).toMatchObject({
      actorUserId: 7,
      metadata: { system: true, automatic: true, reason: 'creative_resubmitted' },
    });
  });

  it('an operator campaign is never demoted by a creative change', async () => {
    const creative = { type: 'artwork' as const, imageKey: IMAGE_KEY, altText: 'x' };
    const { db, ops } = fakeDb([
      [
        {
          ...baseCampaign,
          status: 'active',
          bookingSource: 'operator',
          creativeStatus: 'approved',
        },
      ],
      [advertiserA],
      [],
      [],
    ]);
    harness.db = db;
    await submitAdvertisingCreative({
      user,
      campaignId: 10,
      creative,
      ctaUrl: 'https://example.com/x',
    });
    expect(ops.some(o => o.kind === 'update' && o.values?.status === 'scheduled')).toBe(false);
  });

  it('self-serve accepts only an image (artwork) creative; no text card is created', async () => {
    harness.db = fakeDb([]).db;
    await expect(
      submitAdvertisingCreative({
        user,
        campaignId: 10,
        creative: { type: 'structured', headline: 'h', body: 'b', ctaLabel: 'c' },
        ctaUrl: 'https://example.com/x',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('stores an internal destination as an entity reference, with no path or link', async () => {
    const creative = { type: 'artwork' as const, imageKey: IMAGE_KEY, altText: 'x' };
    const { db, ops } = fakeDb([
      [{ ...baseCampaign, status: 'invoiced', creativeStatus: 'none' }],
      [advertiserA],
      // internal: advertiser re-read, then the agency's own published listings
      [advertiserA],
      [{ id: 70, title: 'Garden flat' }],
      [],
      [],
    ]);
    harness.db = db;
    await submitAdvertisingCreative({
      user,
      campaignId: 10,
      creative,
      destination: { kind: 'internal', entityType: 'listing', entityId: 70 },
    });
    expect(ops.find(o => o.kind === 'update')?.values).toMatchObject({
      ctaUrl: null,
      destinationKind: 'internal',
      destinationEntityType: 'listing',
      destinationEntityId: 70,
    });
  });

  it('refuses an internal destination that is not one of the owner’s published pages', async () => {
    const creative = { type: 'artwork' as const, imageKey: IMAGE_KEY, altText: 'x' };
    harness.db = fakeDb([
      [{ ...baseCampaign, status: 'invoiced', creativeStatus: 'none' }],
      [advertiserA],
      [advertiserA],
      [{ id: 70, title: 'Garden flat' }],
    ]).db;
    await expect(
      submitAdvertisingCreative({
        user,
        campaignId: 10,
        creative,
        destination: { kind: 'internal', entityType: 'listing', entityId: 999 },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});
