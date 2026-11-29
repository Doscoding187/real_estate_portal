import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  billingInvoices,
  billingPayments,
  locationBillboardCampaigns,
  notifications,
  subscriptions,
} from '../../../drizzle/schema';

const harness = vi.hoisted(() => ({
  db: null as any,
  enabled: true,
  /** Optional per-call answers for isLocationBillboardEnabled, consumed first. */
  enabledSequence: [] as boolean[],
  settlementAdmission: vi.fn(),
  /** Launch Access activation gate (requireAnyPaidMvpLaunchAccessActivation). */
  launchGate: vi.fn(),
  canAct: true,
  activateLaunch: vi.fn(),
}));

vi.mock('../../db', () => ({ getDb: async () => harness.db }));
vi.mock('../commercialActivationPolicy', async importOriginal => {
  const original = await importOriginal<typeof import('../commercialActivationPolicy')>();
  return {
    ...original,
    isLocationBillboardEnabled: () =>
      harness.enabledSequence.length ? harness.enabledSequence.shift()! : harness.enabled,
    requireLocationBillboardSalesOpen: () => undefined,
    requireAnyPaidMvpLaunchAccessActivation: (...args: unknown[]) => harness.launchGate(...args),
    requirePaidMvpOwnerAdmissionForSettlement: (...args: unknown[]) =>
      harness.settlementAdmission(...args),
  };
});
vi.mock('../advertisingOwnerAccess', async importOriginal => ({
  ...(await importOriginal<typeof import('../advertisingOwnerAccess')>()),
  userCanActForAdvertiser: async () => harness.canAct,
}));
vi.mock('../planAccessService', async importOriginal => ({
  ...(await importOriginal<typeof import('../planAccessService')>()),
  activatePaidLaunchAccessForOwner: (...args: unknown[]) => harness.activateLaunch(...args),
}));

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
  holdExpiresAt: future(),
  bookingSource: 'self_serve',
  invoiceId: null,
  ...patch,
});
const advertiser = {
  id: 3,
  status: 'approved',
  ownerKind: 'agency',
  agencyId: 5,
  agentId: null,
  developerOrganisationId: null,
  primaryUserId: 7,
};

beforeEach(() => {
  harness.enabled = true;
  harness.enabledSequence = [];
  harness.settlementAdmission.mockReset();
  harness.launchGate.mockReset();
  harness.activateLaunch.mockReset();
  harness.canAct = true;
  harness.db = null;
});

describe('reviewManualPayment: location billboard settlement (agency-owned)', () => {
  const invoiceRow = (patch: object = {}) => ({
    id: 501,
    ownerType: 'agency',
    ownerId: 5,
    billableAccountId: 9,
    planId: null,
    subscriptionId: null,
    commercialTermKind: 'location_billboard',
    status: 'submitted',
    amountDue: 100000,
    amountPaid: 0,
    paymentReference: 'PLAG5-AAAAAA',
    ...patch,
  });
  const paymentRow = {
    id: 7,
    invoiceId: 501,
    state: 'under_review',
    amount: 100000,
    metadata: {},
  };
  /** Lookup, then the agency lock path (agency, subscription, invoice, payment). */
  const lockScript = (invoice: object, kind = 'location_billboard') => [
    [{ ownerType: 'agency', ownerId: 5, commercialTermKind: kind }], // payment lookup
    [], // agency lock
    [{ id: 9 }], // billable account
    [{ id: 5, name: 'Acme Realty' }], // agency
    [], // subscription lock
    [], // subscription (none)
    [{ payment: paymentRow, invoice }], // payment + invoice
    [{ id: 9 }], // invoice lock: billable account
    [], // invoice lock
    [{ id: 9 }], // owner invoice: billable account
    [invoice], // owner invoice
    [], // payment lock
    [paymentRow], // payment re-read
  ];
  /** Approve path after the locks: hold clear, prior total, payment, new total, invoice, audit. */
  const approveTail = [
    [{ status: 'invoiced' }], // linked campaign (locked): open, not cancelled or ended
    [], // hold clear (billboard only)
    [{ total: 0 }], // prior verified total
    [], // payment verified
    [{ total: 100000 }], // new verified total
    [], // invoice paid
    [{ id: 9 }], // audit: billable account
    [], // audit insert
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
    harness.db = fakeDb(lockScript(invoiceRow())).db;
    await expect(approve()).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message: expect.stringMatching(/billboard product is not enabled/),
    });
    expect(harness.settlementAdmission).not.toHaveBeenCalled();
    expect(harness.activateLaunch).not.toHaveBeenCalled();
  });

  it('(b) settles a billboard invoice with Launch Access closed: no admission, no entitlement', async () => {
    // Launch Access is not released at all; the billboard must still settle.
    harness.launchGate.mockImplementation(() => {
      throw new Error('LAUNCH_ACCESS_CLOSED');
    });
    const { db, ops } = fakeDb([...lockScript(invoiceRow()), ...approveTail]);
    harness.db = db;
    const result = await approve();
    expect(result).toMatchObject({
      success: true,
      invoiceStatus: 'paid',
      activationOccurred: false,
    });
    expect(harness.launchGate).not.toHaveBeenCalled();
    expect(harness.settlementAdmission).not.toHaveBeenCalled();
    expect(harness.activateLaunch).not.toHaveBeenCalled();
    // Grants nothing: no subscription write, no Launch Access notification.
    expect(ops.some(o => o.table === subscriptions)).toBe(false);
    expect(ops.some(o => o.table === notifications)).toBe(false);
    const paid = ops.find(
      o => o.kind === 'update' && o.table === billingInvoices && o.values.status === 'paid',
    );
    expect(paid?.values).toMatchObject({ status: 'paid', amountPaid: 100000 });
    // The unpaid hold is cleared once paid.
    expect(
      ops.find(o => o.kind === 'update' && o.table === locationBillboardCampaigns)?.values,
    ).toEqual({ holdExpiresAt: null });
    expect(ops.find(o => o.kind === 'update' && o.table === billingPayments)?.values).toMatchObject(
      { state: 'verified' },
    );
  });

  it.each(['cancelled', 'ended'])(
    'refuses to approve a payment for a %s booking: finance must reject or refund instead',
    async status => {
      const { db, ops } = fakeDb([...lockScript(invoiceRow()), [{ status }]]);
      harness.db = db;
      await expect(approve()).rejects.toMatchObject({
        code: 'CONFLICT',
        message: expect.stringMatching(/Reject the payment or record a refund/),
      });
      // Nothing is verified or marked paid.
      expect(ops.some(o => o.kind === 'update' && o.table === billingPayments)).toBe(false);
      expect(ops.some(o => o.kind === 'update' && o.table === billingInvoices)).toBe(false);
    },
  );

  it('still lets finance REJECT a payment on a cancelled booking', async () => {
    const { db } = fakeDb([
      ...lockScript(invoiceRow()),
      [], // payment rejected
      [], // invoice back to issued
      [{ id: 9 }],
      [],
    ]);
    harness.db = db;
    await expect(
      reviewManualPayment({
        actorUser: admin,
        paymentId: 7,
        decision: 'reject',
        note: 'cancelled',
      }),
    ).resolves.toMatchObject({ success: true });
  });

  it('(c) a rejected billboard proof never touches the owner Launch Access shadow or notices', async () => {
    const { db, ops } = fakeDb([
      ...lockScript(invoiceRow()),
      [], // payment rejected
      [], // invoice back to issued
      [{ id: 9 }], // audit: billable account
      [], // audit insert
    ]);
    harness.db = db;
    await expect(
      reviewManualPayment({ actorUser: admin, paymentId: 7, decision: 'reject', note: 'no' }),
    ).resolves.toMatchObject({ success: true, invoiceStatus: 'issued' });
    expect(ops.some(o => o.table === notifications)).toBe(false);
    // Only payments, invoices and the audit event are written: no agency billing shadow.
    const tables = new Set(ops.map(o => o.table));
    expect(tables.has(subscriptions)).toBe(false);
  });

  it.each([
    ['a plan', { planId: 4 }],
    ['a subscription', { subscriptionId: 8 }],
  ])('fails closed when a billboard invoice carries %s', async (_label, patch) => {
    harness.db = fakeDb(lockScript(invoiceRow(patch))).db;
    await expect(approve()).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message: 'Location billboard invoices must not carry a plan or subscription.',
    });
    expect(harness.settlementAdmission).not.toHaveBeenCalled();
    expect(harness.activateLaunch).not.toHaveBeenCalled();
  });

  it('Launch Access invoices of the same agency are unaffected: still gated and admitted as before', async () => {
    const launchInvoice = invoiceRow({
      id: 502,
      commercialTermKind: 'paid_launch_access',
      planId: 4,
      subscriptionId: 8,
    });
    // (1) Billboard settles for the agency while Launch Access is closed.
    harness.launchGate.mockImplementation(() => {
      throw new Error('LAUNCH_ACCESS_CLOSED');
    });
    harness.db = fakeDb([...lockScript(invoiceRow()), ...approveTail]).db;
    await expect(approve()).resolves.toMatchObject({ invoiceStatus: 'paid' });
    expect(harness.launchGate).not.toHaveBeenCalled();

    // (2) The agency's Launch Access invoice is still refused by the Launch Access gate.
    harness.db = fakeDb(lockScript(launchInvoice, 'paid_launch_access')).db;
    await expect(approve()).rejects.toThrow('LAUNCH_ACCESS_CLOSED');
    expect(harness.launchGate).toHaveBeenCalled();
    expect(harness.activateLaunch).not.toHaveBeenCalled();

    // (3) With Launch Access released it reaches owner admission, which a billboard never does.
    harness.launchGate.mockReset();
    harness.settlementAdmission.mockImplementation(() => {
      throw new Error('ADMISSION_REACHED');
    });
    harness.db = fakeDb(lockScript(launchInvoice, 'paid_launch_access')).db;
    await expect(approve()).rejects.toThrow('ADMISSION_REACHED');
    expect(harness.settlementAdmission).toHaveBeenCalledTimes(1);
  });
});

describe('createLocationBillboardInvoice', () => {
  const owner = { id: 7, role: 'agency_admin', agencyId: 5 };

  it('requires finance (super admin) unless the owner is booking, and the product enabled', async () => {
    harness.db = fakeDb([]).db;
    await expect(
      createLocationBillboardInvoice({ actorUser: { id: 2, role: 'agent' }, campaignId: 10 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  const issueScript = [
    [], // campaign lock
    [{ campaign: campaign(), advertiser }],
    [{ id: 9 }], // billable account exists
    [{ id: 501 }], // invoice insert id
    [], // campaign.invoice_id update
    [{ id: 501, invoiceNumber: 'PLI-X', currency: 'ZAR' }],
    [{ id: 9 }],
    [], // billing audit
  ];

  it('bills the advertiser owner account (agency), with no plan or subscription', async () => {
    const { db, ops } = fakeDb([...issueScript]);
    harness.db = db;
    const result = await createLocationBillboardInvoice({
      actorUser: owner,
      campaignId: 10,
      ownerBooked: true,
    });
    expect(result).toMatchObject({ created: true, invoice: { id: 501 } });
    const insert = ops.find(o => o.kind === 'insert' && o.table === billingInvoices);
    expect(insert?.values).toMatchObject({
      ownerType: 'agency',
      ownerId: 5,
      billableAccountId: 9,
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
    expect(insert?.values.invoiceNumber).toMatch(/^PLI-\d{6}-AG5-[0-9A-F]{6}$/);
    const link = ops.find(o => o.kind === 'update' && o.table === locationBillboardCampaigns);
    expect(link?.values).toEqual({ invoiceId: 501 });
  });

  it('bills an agent through the agent user account and a developer through the organisation', async () => {
    for (const [owned, expected] of [
      [
        { ownerKind: 'agent', agencyId: null, agentId: 11, primaryUserId: 7 },
        { ownerType: 'agent', ownerId: 7 },
      ],
      [
        { ownerKind: 'developer', agencyId: null, developerOrganisationId: 4, primaryUserId: 7 },
        { ownerType: 'developer', ownerId: 4 },
      ],
    ] as const) {
      const { db, ops } = fakeDb([
        [],
        [{ campaign: campaign(), advertiser: { ...advertiser, ...owned } }],
        [{ id: 9 }],
        [{ id: 501 }],
        [],
        [{ id: 501, invoiceNumber: 'PLI-X', currency: 'ZAR' }],
        [{ id: 9 }],
        [],
      ]);
      harness.db = db;
      await createLocationBillboardInvoice({ actorUser: owner, campaignId: 10, ownerBooked: true });
      expect(
        ops.find(o => o.kind === 'insert' && o.table === billingInvoices)?.values,
      ).toMatchObject({ ...expected, planId: null, subscriptionId: null });
    }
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
    ['expired hold', { holdExpiresAt: '2020-01-01 00:00:00' }],
  ])('refuses a campaign that is %s', async (_label, patch) => {
    harness.db = fakeDb([[], [{ campaign: campaign(patch), advertiser }]]).db;
    await expect(
      createLocationBillboardInvoice({ actorUser: admin, campaignId: 10 }),
    ).rejects.toBeTruthy();
  });

  it('refuses a suspended advertiser', async () => {
    harness.db = fakeDb([
      [],
      [{ campaign: campaign(), advertiser: { ...advertiser, status: 'suspended' } }],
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
    user: { id: 7, role: 'agency_admin', agencyId: 5 },
    invoiceId: 501,
    amount: 750000,
    file: {
      filename: 'p.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 4,
      contentBase64: 'JVBERg==',
    },
  };
  const row = (patch: { invoice?: object; campaign?: object } = {}) => ({
    invoice: {
      id: 501,
      ownerType: 'agency',
      ownerId: 5,
      commercialTermKind: 'location_billboard',
      status: 'issued',
      ...patch.invoice,
    },
    advertiser,
    campaign: campaign({ status: 'invoiced', invoiceId: 501, ...patch.campaign }),
  });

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

  it('a missing invoice and a non-member get the same NOT_FOUND, with nothing written', async () => {
    // invoice lock, campaign lock, then the (empty) joined lookup
    const missing = fakeDb([[], [], []]);
    harness.db = missing.db;
    await expect(submitLocationBillboardPaymentProof(proof)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Invoice not found.',
    });
    expect(missing.ops).toHaveLength(0);

    // The invoice exists, but the caller is not a member of the advertiser's owner.
    harness.canAct = false;
    const foreign = fakeDb([[], [], [row()]]);
    harness.db = foreign.db;
    await expect(submitLocationBillboardPaymentProof(proof)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Invoice not found.',
    });
    expect(foreign.ops).toHaveLength(0);
  });

  it('authorises by owner membership: any member may pay, not only the booking user', async () => {
    // A different member of the agency; the second proof is already awaiting review,
    // which proves the call got past authorisation.
    const { db, ops } = fakeDb([[], [], [row()], [{ id: 900 }]]);
    harness.db = db;
    await expect(
      submitLocationBillboardPaymentProof({
        ...proof,
        user: { id: 99, role: 'agency_admin', agencyId: 5 },
      }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: expect.stringMatching(/awaiting review/),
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

  it('refuses an invoice that is paid, a closed booking, or an expired hold', async () => {
    harness.db = fakeDb([[], [], [row({ invoice: { status: 'paid' } })]]).db;
    await expect(submitLocationBillboardPaymentProof(proof)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    harness.db = fakeDb([[], [], [row({ campaign: { status: 'cancelled' } })]]).db;
    await expect(submitLocationBillboardPaymentProof(proof)).rejects.toMatchObject({
      code: 'CONFLICT',
      message: expect.stringMatching(/no longer open/),
    });
    harness.db = fakeDb([
      [],
      [],
      [row({ campaign: { holdExpiresAt: '2020-01-01 00:00:00' } })],
      [], // no open proof
    ]).db;
    await expect(submitLocationBillboardPaymentProof(proof)).rejects.toMatchObject({
      code: 'CONFLICT',
      message: expect.stringMatching(/hold on this booking has expired/),
    });
  });

  it('refuses an invoice whose owner is not the advertiser owner', async () => {
    harness.db = fakeDb([[], [], [row({ invoice: { ownerType: 'agency', ownerId: 99 } })]]).db;
    await expect(submitLocationBillboardPaymentProof(proof)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
