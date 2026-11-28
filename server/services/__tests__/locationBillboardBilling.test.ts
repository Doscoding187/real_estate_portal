import { beforeEach, describe, expect, it, vi } from 'vitest';
import { billingInvoices, locationBillboardCampaigns } from '../../../drizzle/schema';

const harness = vi.hoisted(() => ({
  db: null as any,
  enabled: true,
  /** Optional per-call answers for isLocationBillboardEnabled, consumed first. */
  enabledSequence: [] as boolean[],
  settlementAdmission: vi.fn(),
}));

vi.mock('../../db', () => ({ getDb: async () => harness.db }));
vi.mock('../commercialActivationPolicy', async importOriginal => {
  const original = await importOriginal<typeof import('../commercialActivationPolicy')>();
  return {
    ...original,
    isLocationBillboardEnabled: () =>
      harness.enabledSequence.length ? harness.enabledSequence.shift()! : harness.enabled,
    requireLocationBillboardSalesOpen: () => undefined,
    requirePaidMvpOwnerAdmissionForSettlement: (...args: unknown[]) =>
      harness.settlementAdmission(...args),
  };
});

import {
  createLocationBillboardInvoice,
  reviewManualPayment,
  submitLocationBillboardPaymentProof,
} from '../billingFoundationService';

type Op = { kind: 'insert' | 'update'; table: unknown; values: any };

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

const admin = { id: 1, role: 'super_admin' };
const future = () =>
  new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
const campaign = (patch: object = {}) => ({
  id: 10,
  advertiserId: 3,
  canonicalPlaceId: 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa',
  status: 'quoted',
  startsAt: '2026-12-01 00:00:00',
  endsAt: '2026-12-31 00:00:00',
  quoteAmountCents: 750000,
  quoteCurrency: 'ZAR',
  quoteExpiresAt: future(),
  invoiceId: null,
  ...patch,
});
const advertiser = { id: 3, status: 'approved' };

beforeEach(() => {
  harness.enabled = true;
  harness.enabledSequence = [];
  harness.settlementAdmission.mockReset();
  harness.db = null;
});

describe('reviewManualPayment: advertiser invoice gating', () => {
  const invoiceRow = (patch: object = {}) => ({
    id: 501,
    ownerType: 'advertiser',
    ownerId: 3,
    billableAccountId: 9,
    planId: null,
    subscriptionId: null,
    commercialTermKind: 'location_billboard',
    status: 'submitted',
    amountDue: 100000,
    amountPaid: 0,
    ...patch,
  });
  const paymentRow = { id: 7, invoiceId: 501, state: 'under_review', amount: 100000 };
  const script = (invoice: object) => [
    [{ ownerType: 'advertiser', ownerId: 3 }], // payment lookup
    [], // advertiser lock
    [{ id: 9 }], // billable account
    [{ payment: paymentRow, invoice }], // payment + invoice
    [], // invoice lock
    [invoice], // invoice re-read
    [], // payment lock
    [paymentRow], // payment re-read
  ];
  const approve = () =>
    reviewManualPayment({
      actorUser: admin,
      paymentId: 7,
      decision: 'approve',
      note: 'checked',
      verifiedAmount: 100000,
    });

  it('(a) refuses a billboard invoice when the billboard product is disabled', async () => {
    // Passes the early gate once, then reports disabled at the product check.
    harness.enabledSequence = [true, false];
    harness.db = fakeDb(script(invoiceRow())).db;
    await expect(approve()).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message: expect.stringMatching(/billboard product is not enabled/),
    });
    expect(harness.settlementAdmission).not.toHaveBeenCalled();
  });

  it('(b) does not apply Launch Access owner admission to an enabled billboard invoice', async () => {
    harness.db = fakeDb(script(invoiceRow())).db;
    // The scripted data stops short of a full settlement; only the gate matters.
    const outcome = await approve().then(
      () => null,
      error => error as { message?: string },
    );
    expect(harness.settlementAdmission).not.toHaveBeenCalled();
    expect(outcome?.message ?? '').not.toMatch(
      /not enabled|limited to the location billboard|Launch Access/,
    );
  });

  it('(c) refuses an advertiser invoice that is not a location billboard invoice', async () => {
    harness.db = fakeDb(script(invoiceRow({ commercialTermKind: 'paid_launch_access' }))).db;
    await expect(approve()).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message: 'Advertiser invoices are limited to the location billboard product.',
    });
    expect(harness.settlementAdmission).not.toHaveBeenCalled();
  });

  it.each([
    ['a plan', { planId: 4 }],
    ['a subscription', { subscriptionId: 8 }],
  ])('fails closed when a billboard invoice carries %s', async (_label, patch) => {
    harness.db = fakeDb(script(invoiceRow(patch))).db;
    await expect(approve()).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message: 'Advertiser invoices are limited to the location billboard product.',
    });
    expect(harness.settlementAdmission).not.toHaveBeenCalled();
  });
});

describe('createLocationBillboardInvoice', () => {
  it('requires finance (super admin) and the product to be enabled', async () => {
    harness.db = fakeDb([]).db;
    await expect(
      createLocationBillboardInvoice({ actorUser: { id: 2, role: 'agent' }, campaignId: 10 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('issues one invoice from the quote: advertiser owner, no plan, product metadata', async () => {
    const created = { id: 501, invoiceNumber: 'PLI-X', currency: 'ZAR' };
    const { db, ops } = fakeDb([
      [], // campaign lock
      [{ campaign: campaign(), advertiser }],
      [{ id: 9 }], // billable account exists
      [{ id: 501 }], // invoice insert id
      [], // campaign.invoice_id update
      [created],
      [{ id: 9 }],
      [], // billing audit
    ]);
    harness.db = db;
    const result = await createLocationBillboardInvoice({ actorUser: admin, campaignId: 10 });
    expect(result).toMatchObject({ created: true, invoice: { id: 501 } });
    const insert = ops.find(o => o.kind === 'insert' && o.table === billingInvoices);
    expect(insert?.values).toMatchObject({
      ownerType: 'advertiser',
      ownerId: 3,
      planId: null,
      subscriptionId: null,
      amountDue: 750000,
      amountPaid: 0,
      status: 'issued',
      currency: 'ZAR',
      commercialTermKind: 'location_billboard',
      metadata: {
        product: 'location_billboard',
        campaignId: 10,
        placeId: 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa',
        startsAt: '2026-12-01 00:00:00',
        endsAt: '2026-12-31 00:00:00',
      },
    });
    expect(insert?.values.lineItems).toHaveLength(1);
    expect(insert?.values.invoiceNumber).toMatch(/^PLI-\d{6}-AD3-[0-9A-F]{6}$/);
    const link = ops.find(o => o.kind === 'update' && o.table === locationBillboardCampaigns);
    expect(link?.values).toEqual({ invoiceId: 501 });
  });

  it('is idempotent per campaign: a replay returns the existing invoice without inserting', async () => {
    const existing = { id: 501, invoiceNumber: 'PLI-X' };
    const { db, ops } = fakeDb([
      [],
      [{ campaign: campaign({ invoiceId: 501 }), advertiser }],
      [existing],
    ]);
    harness.db = db;
    const result = await createLocationBillboardInvoice({ actorUser: admin, campaignId: 10 });
    expect(result).toMatchObject({ created: false, invoice: { id: 501 } });
    expect(ops.filter(o => o.kind === 'insert')).toHaveLength(0);
  });

  it.each([
    ['not quoted', { status: 'draft' }],
    ['no amount', { quoteAmountCents: null }],
    ['zero amount', { quoteAmountCents: 0 }],
    ['expired quote', { quoteExpiresAt: '2020-01-01 00:00:00' }],
  ])('refuses a campaign that is %s', async (_label, patch) => {
    harness.db = fakeDb([[], [{ campaign: campaign(patch), advertiser }]]).db;
    await expect(
      createLocationBillboardInvoice({ actorUser: admin, campaignId: 10 }),
    ).rejects.toBeTruthy();
  });

  it('refuses a suspended advertiser', async () => {
    harness.db = fakeDb([
      [],
      [{ campaign: campaign(), advertiser: { id: 3, status: 'suspended' } }],
    ]).db;
    await expect(
      createLocationBillboardInvoice({ actorUser: admin, campaignId: 10 }),
    ).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
    });
  });
});

describe('submitLocationBillboardPaymentProof', () => {
  const proof = {
    user: { id: 7, role: 'agent' },
    invoiceId: 501,
    amount: 750000,
    file: {
      filename: 'p.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 4,
      contentBase64: 'JVBERg==',
    },
  };

  it('is unavailable while the product is off', async () => {
    harness.enabled = false;
    harness.db = fakeDb([]).db;
    await expect(submitLocationBillboardPaymentProof(proof)).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
    });
  });

  it('reuses the shared proof validation (type, size mismatch, amount)', async () => {
    harness.db = fakeDb([]).db;
    await expect(
      submitLocationBillboardPaymentProof({
        ...proof,
        file: { ...proof.file, mimeType: 'text/html' },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      submitLocationBillboardPaymentProof({ ...proof, file: { ...proof.file, sizeBytes: 99 } }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      submitLocationBillboardPaymentProof({ ...proof, amount: 0 }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it("cannot submit against another advertiser's invoice (IDOR): same NOT_FOUND as a missing invoice", async () => {
    // The ownership join (invoice -> advertiser billable account -> primary user) returns nothing.
    const { db, ops } = fakeDb([[], []]);
    harness.db = db;
    await expect(submitLocationBillboardPaymentProof(proof)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Invoice not found.',
    });
    expect(ops).toHaveLength(0);
  });

  it('rejects a future or malformed payment date', async () => {
    harness.db = fakeDb([]).db;
    await expect(
      submitLocationBillboardPaymentProof({ ...proof, paymentDate: '2999-01-01' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      submitLocationBillboardPaymentProof({ ...proof, paymentDate: 'garbage' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects a second proof while one is submitted or under review', async () => {
    const { db, ops } = fakeDb([
      [],
      [
        {
          invoice: { id: 501, commercialTermKind: 'location_billboard', status: 'issued' },
          advertiserId: 3,
        },
      ],
      [{ id: 900 }],
    ]);
    harness.db = db;
    await expect(submitLocationBillboardPaymentProof(proof)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(ops).toHaveLength(0);
  });

  it('refuses an invoice that is not a billboard invoice, or that cannot take proof', async () => {
    harness.db = fakeDb([
      [],
      [
        {
          invoice: { id: 501, commercialTermKind: 'paid_launch_access', status: 'issued' },
          advertiserId: 3,
        },
      ],
    ]).db;
    await expect(submitLocationBillboardPaymentProof(proof)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    harness.db = fakeDb([
      [],
      [
        {
          invoice: { id: 501, commercialTermKind: 'location_billboard', status: 'paid' },
          advertiserId: 3,
        },
      ],
    ]).db;
    await expect(submitLocationBillboardPaymentProof(proof)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });
});
