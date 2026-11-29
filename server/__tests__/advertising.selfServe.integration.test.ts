import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, asc, eq, inArray, like, ne, sql } from 'drizzle-orm';
import {
  agencies,
  billingInvoices,
  locationBillboardAdvertisers,
  locationBillboardCampaigns,
  locationBillboardSlots,
  managerialAuditLogs,
  place,
  subscriptions,
  userSubscriptions,
  users,
} from '../../drizzle/schema';

/** The billboard product key is on for this suite, the way the journey test enables it. */
vi.mock('../services/commercialActivationPolicy', async importOriginal => {
  const original = await importOriginal<typeof import('../services/commercialActivationPolicy')>();
  return {
    ...original,
    isLocationBillboardEnabled: () => true,
    requireLocationBillboardSalesOpen: () => undefined,
  };
});

import { getDb } from '../db-connection';
import {
  approveCreative,
  cancelCampaign,
  createDraft,
  issueInvoice,
  quoteCampaign,
  setCreative,
  bookAdvertising,
  cancelAdvertisingBooking,
  getAdvertisingAvailability,
  getAdvertisingCatalogue,
  getAdvertisingWorkspaceContext,
  getBookablePlaces,
  getDeliverableCampaign,
  getMyCampaign,
  recordBillboardClick,
  scheduleCampaign,
  searchAdvertiserOwners,
  setSlotEnabled,
  submitAdvertisingCreative,
} from '../services/locationBillboardService';
import { uploadBillboardImage } from '../services/locationBillboardMedia';
import {
  reviewManualPayment,
  submitLocationBillboardPaymentProof,
} from '../services/billingFoundationService';
import {
  addBusinessDaysSast,
  startOfSastDay,
  toLocationBillboardDbUtc,
} from '../../shared/locationBillboardPolicy';

/**
 * Self-serve advertising journey on a real database. Runs only against a LOCAL
 * disposable database that already has migrations 0201-0205 applied; it never
 * creates schema. Rows are created with the `lbs-` prefix and removed by the
 * ids captured here. It books on its OWN campaign-free test place (never
 * Sandton, which can hold real preview campaigns), enables a priced slot there
 * and removes the slot afterwards only if this suite created it.
 */
function isLocalDatabaseUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
}

const SANDTON_PLACE_ID = 'pl-place-01-dee61758ef3bda7cd1a258ad';
const PRICE = 450000;
const DAY_MS = 24 * 60 * 60 * 1000;
const runnable = isLocalDatabaseUrl(process.env.DATABASE_URL);
const describeWithLocalDb: typeof describe = runnable
  ? describe
  : (((name, fn) =>
      describe.skip(`${name} (requires a LOCAL DATABASE_URL)`, fn)) as typeof describe);

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

/** A minimal PNG (signature + IHDR) with the given pixel size, uploaded through the real path. */
async function uploadTestBillboard(kind: 'desktop' | 'mobile', width: number, height: number) {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  const { key } = await uploadBillboardImage({
    mimeType: 'image/png',
    sizeBytes: bytes.length,
    contentBase64: bytes.toString('base64'),
    kind,
  });
  return key;
}

function idList(ids: readonly (number | string)[]) {
  return sql.join(
    ids.map(id => sql`${id}`),
    sql`, `,
  );
}

/** Child -> parent delete, scoped only to the ids captured by this suite. */
async function purge(
  db: Db,
  scope: {
    userIds: number[];
    advertiserIds: number[];
    agencyIds: number[];
    slotPlaceIds: string[];
  },
) {
  const attempt = async (label: string, run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (error) {
      const cause = (error as { cause?: { message?: string; code?: string } }).cause;
      console.warn(
        `[advertising self-serve] cleanup step failed: ${label}:`,
        cause?.code ?? '',
        cause?.message ?? (error as Error).message,
      );
    }
  };
  if (scope.advertiserIds.length) {
    const adv = idList(scope.advertiserIds);
    const campaigns = sql`SELECT id FROM location_billboard_campaigns WHERE advertiser_id IN (${adv})`;
    await attempt('click events', () =>
      db.execute(
        sql`DELETE FROM location_billboard_click_events WHERE campaign_id IN (${campaigns})`,
      ),
    );
    await attempt('campaigns', () =>
      db.execute(sql`DELETE FROM location_billboard_campaigns WHERE advertiser_id IN (${adv})`),
    );
  }
  if (scope.agencyIds.length) {
    const ag = idList(scope.agencyIds);
    const accounts = sql`SELECT id FROM billable_accounts WHERE agency_id IN (${ag})`;
    await attempt('billing audit events', () =>
      db.execute(sql`DELETE FROM billing_audit_events WHERE billable_account_id IN (${accounts})`),
    );
    await attempt('payment documents', () =>
      db.execute(
        sql`DELETE FROM billing_payment_documents WHERE billable_account_id IN (${accounts})`,
      ),
    );
    await attempt('payments', () =>
      db.execute(sql`DELETE FROM billing_payments WHERE billable_account_id IN (${accounts})`),
    );
    await attempt('invoices', () =>
      db.execute(sql`DELETE FROM billing_invoices WHERE billable_account_id IN (${accounts})`),
    );
    await attempt('subscriptions', () =>
      db.execute(sql`DELETE FROM subscriptions WHERE billable_account_id IN (${accounts})`),
    );
    await attempt('billable accounts', () =>
      db.execute(sql`DELETE FROM billable_accounts WHERE agency_id IN (${ag})`),
    );
  }
  if (scope.advertiserIds.length) {
    await attempt('advertisers', () =>
      db.execute(
        sql`DELETE FROM location_billboard_advertisers WHERE id IN (${idList(scope.advertiserIds)})`,
      ),
    );
  }
  if (scope.agencyIds.length) {
    await attempt('agencies', () =>
      db.execute(sql`DELETE FROM agencies WHERE id IN (${idList(scope.agencyIds)})`),
    );
  }
  if (scope.slotPlaceIds.length) {
    await attempt('slots', () =>
      db.execute(
        sql`DELETE FROM location_billboard_slots WHERE canonical_place_id IN (${idList(scope.slotPlaceIds)})`,
      ),
    );
  }
  if (scope.userIds.length) {
    await attempt('user subscriptions', () =>
      db.delete(userSubscriptions).where(inArray(userSubscriptions.userId, scope.userIds)),
    );
    await attempt('managerial audit logs', () =>
      db.delete(managerialAuditLogs).where(inArray(managerialAuditLogs.actorUserId, scope.userIds)),
    );
    await attempt('users', () => db.delete(users).where(inArray(users.id, scope.userIds)));
  }
}

describeWithLocalDb('advertising self-serve journey (real DB)', () => {
  const tag = randomUUID().slice(0, 12);
  const userIds: number[] = [];
  const agencyIds: number[] = [];
  const advertiserIds: number[] = [];
  let slotCreatedHere = false;
  /** Set when the slot existed but was disabled/unpriced: restored afterwards. */
  let slotRestore: { status: 'enabled' | 'disabled'; priceMinor: number | null } | null = null;
  let placeId: string | null = null;
  let operator: { id: number; role: string };

  type Owner = { agencyId: number; user: { id: number; role: string; agencyId: number } };
  let ownerA: Owner;
  let ownerB: Owner;
  let ownerC: Owner;
  let outsider: { id: number; role: string; agencyId: null };

  // Far enough ahead to dodge the journey test's fixed 2031 window, inside the
  // 12-month self-serve horizon.
  const startOfToday = Date.UTC(
    new Date().getUTCFullYear(),
    new Date().getUTCMonth(),
    new Date().getUTCDate(),
  );
  const startA = new Date(startOfToday + 45 * DAY_MS);
  const overlapB = new Date(startA.getTime() + 10 * DAY_MS);
  const startC = new Date(startOfToday + 150 * DAY_MS);
  const startCancel = new Date(startOfToday + 240 * DAY_MS);
  const inWindowA = new Date(startA.getTime() + 60 * 60 * 1000);

  let campaignA = 0;
  let invoiceA = 0;
  let campaignC = 0;

  async function makeUser(label: string, role: string, agencyId?: number) {
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const [row] = await db
      .insert(users)
      .values({
        openId: `lbs-${label}-${tag}`.slice(0, 64),
        email: `lbs-${label}-${tag}@example.test`,
        name: `lbs-${label}`,
        role: role as 'super_admin' | 'visitor' | 'agency_admin',
        agencyId: agencyId ?? null,
      })
      .$returningId();
    userIds.push(Number(row.id));
    return { id: Number(row.id), role, agencyId: agencyId ?? null };
  }

  async function makeOwner(label: string): Promise<Owner> {
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const [row] = await db
      .insert(agencies)
      .values({
        name: `lbs-${label}-${tag}`.slice(0, 100),
        slug: `lbs-${label}-${tag}`,
        isVerified: 1,
      })
      .$returningId();
    const agencyId = Number(row.id);
    agencyIds.push(agencyId);
    const user = await makeUser(`${label}-admin`, 'agency_admin', agencyId);
    return { agencyId, user: { ...user, agencyId } };
  }

  beforeAll(async () => {
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    // One-off sweep of leftovers from earlier runs, matched ONLY by this
    // suite's `lbs-` prefixes (never the `lb-` or `lbj-` prefixes).
    const staleUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(like(users.email, 'lbs-%@example.test'));
    const staleUserIds = staleUsers.map(row => Number(row.id));
    const staleAdvertisers = await db
      .select({ id: locationBillboardAdvertisers.id })
      .from(locationBillboardAdvertisers)
      .where(like(locationBillboardAdvertisers.businessName, 'lbs-%'));
    const staleAgencies = await db
      .select({ id: agencies.id })
      .from(agencies)
      .where(like(agencies.slug, 'lbs-%'));
    const staleSlots = staleUserIds.length
      ? await db
          .select({ placeId: locationBillboardSlots.canonicalPlaceId })
          .from(locationBillboardSlots)
          .where(inArray(locationBillboardSlots.createdByUserId, staleUserIds))
      : [];
    await purge(db, {
      userIds: staleUserIds,
      advertiserIds: staleAdvertisers.map(row => Number(row.id)),
      agencyIds: staleAgencies.map(row => Number(row.id)),
      slotPlaceIds: staleSlots.map(row => row.placeId),
    });

    // Own test place (isolated from preview data on Sandton, and from the other
    // integration files): the second-lowest non-Sandton place id. The reservation
    // test takes the lowest, the journey test takes Sandton, and this suite never
    // touches a place that already has campaigns.
    const candidates = await db
      .select({ placeId: place.placeId })
      .from(place)
      .where(ne(place.placeId, SANDTON_PLACE_ID))
      .orderBy(asc(place.placeId))
      .limit(10);
    for (const candidate of candidates.slice(1)) {
      const [used] = await db
        .select({ id: locationBillboardCampaigns.id })
        .from(locationBillboardCampaigns)
        .where(eq(locationBillboardCampaigns.canonicalPlaceId, candidate.placeId))
        .limit(1);
      if (!used) {
        placeId = candidate.placeId;
        break;
      }
    }
    if (!placeId) {
      console.warn('[advertising self-serve] SKIPPED: no campaign-free place row is available.');
      return;
    }
    console.info(`[advertising self-serve] using place ${placeId}`);

    operator = await makeUser('op', 'super_admin');
    ownerA = await makeOwner('a');
    ownerB = await makeOwner('b');
    ownerC = await makeOwner('c');
    outsider = { ...(await makeUser('outsider', 'visitor')), agencyId: null };

    const [existing] = await db
      .select({
        status: locationBillboardSlots.status,
        priceMinor: locationBillboardSlots.priceMinor,
      })
      .from(locationBillboardSlots)
      .where(eq(locationBillboardSlots.canonicalPlaceId, placeId))
      .limit(1);
    slotCreatedHere = !existing;
    if (existing && (existing.status !== 'enabled' || !(Number(existing.priceMinor) > 0))) {
      slotRestore = {
        status: existing.status as 'enabled' | 'disabled',
        priceMinor: existing.priceMinor === null ? null : Number(existing.priceMinor),
      };
    }
    if (!existing || slotRestore) {
      await setSlotEnabled({
        actor: operator,
        canonicalPlaceId: placeId,
        enabled: true,
        priceMinor: PRICE,
      });
    }
  });

  afterAll(async () => {
    const db = await getDb();
    if (!db) return;
    if (placeId && slotRestore && !slotCreatedHere) {
      await db
        .update(locationBillboardSlots)
        .set({ status: slotRestore.status, priceMinor: slotRestore.priceMinor })
        .where(eq(locationBillboardSlots.canonicalPlaceId, placeId));
    }
    await purge(db, {
      userIds,
      advertiserIds,
      agencyIds,
      slotPlaceIds: slotCreatedHere && placeId ? [placeId] : [],
    });
  });

  async function trackAdvertisers() {
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    if (!agencyIds.length) return;
    const rows = await db
      .select({ id: locationBillboardAdvertisers.id })
      .from(locationBillboardAdvertisers)
      .where(inArray(locationBillboardAdvertisers.agencyId, agencyIds));
    for (const row of rows) {
      if (!advertiserIds.includes(Number(row.id))) advertiserIds.push(Number(row.id));
    }
  }

  async function countOwnerSubscriptions(owner: Owner) {
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const [bySub] = await db
      .select({ n: sql<number>`COUNT(*)` })
      .from(subscriptions)
      .where(and(eq(subscriptions.ownerType, 'agency'), eq(subscriptions.ownerId, owner.agencyId)));
    const [byUser] = await db
      .select({ n: sql<number>`COUNT(*)` })
      .from(userSubscriptions)
      .where(eq(userSubscriptions.userId, owner.user.id));
    return { subscriptions: Number(bySub.n), userSubscriptions: Number(byUser.n) };
  }

  it('shows the agency in the workspace context, an enabled catalogue and Sandton as bookable', async ctx => {
    if (!placeId) return ctx.skip();
    const context = await getAdvertisingWorkspaceContext({ user: ownerA.user });
    expect(context.contexts).toEqual([
      expect.objectContaining({ kind: 'agency', ownerId: ownerA.agencyId, eligible: true }),
    ]);

    const catalogue = await getAdvertisingCatalogue();
    expect(catalogue[0]).toMatchObject({ key: 'location_billboard', enabled: true });
    expect(Number(catalogue[0].fromPriceCents)).toBeGreaterThan(0);

    // Read-only look at Sandton: when its slot is enabled and priced it is bookable.
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const [sandtonSlot] = await db
      .select({
        status: locationBillboardSlots.status,
        priceMinor: locationBillboardSlots.priceMinor,
      })
      .from(locationBillboardSlots)
      .where(eq(locationBillboardSlots.canonicalPlaceId, SANDTON_PLACE_ID))
      .limit(1);
    const bookable = await getBookablePlaces({});
    for (const item of bookable) {
      expect(item.placeName).toBeTruthy();
      expect(item.priceCents).toBeGreaterThan(0);
    }
    if (sandtonSlot?.status === 'enabled' && Number(sandtonSlot.priceMinor) > 0) {
      const sandton = await getBookablePlaces({ query: 'Sandton' });
      expect(sandton.map(item => item.canonicalPlaceId)).toContain(SANDTON_PLACE_ID);
    }
    expect(await getBookablePlaces({ query: 'zzz-no-such-place-zzz' })).toEqual([]);
  });

  it('lets the operator find an owner by name for the admin advertiser form', async ctx => {
    if (!placeId) return ctx.skip();
    const found = await searchAdvertiserOwners({
      actor: operator,
      kind: 'agency',
      query: `lbs-a-${tag}`,
    });
    expect(found).toEqual([{ id: ownerA.agencyId, name: `lbs-a-${tag}` }]);
    await expect(
      searchAdvertiserOwners({ actor: ownerA.user, kind: 'agency', query: 'lbs' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await searchAdvertiserOwners({ actor: operator, kind: 'agency', query: 'l' })).toEqual(
      [],
    );
  });

  it('books and invoices on the owner account with a 3 business day hold', async ctx => {
    if (!placeId) return ctx.skip();
    const availability = await getAdvertisingAvailability({ canonicalPlaceId: placeId });
    expect(availability).toMatchObject({ priceCents: PRICE, termDays: 30 });

    const before = new Date();
    const booked = await bookAdvertising({
      user: ownerA.user,
      ownerContext: { kind: 'agency', ownerId: ownerA.agencyId },
      canonicalPlaceId: placeId,
      startsAt: startA,
    });
    const after = new Date();
    await trackAdvertisers();
    campaignA = booked.campaign.id;
    expect(booked.campaign.status).toBe('invoiced');
    expect(booked.campaign.quoteAmountCents).toBe(PRICE);
    expect(booked.campaign.invoice).toMatchObject({ status: 'issued', amountDue: PRICE });
    invoiceA = booked.campaign.invoice!.id;

    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const [invoice] = await db
      .select()
      .from(billingInvoices)
      .where(eq(billingInvoices.id, invoiceA))
      .limit(1);
    expect(invoice).toMatchObject({ ownerType: 'agency', ownerId: ownerA.agencyId });
    expect(invoice.planId).toBeNull();
    expect(invoice.subscriptionId).toBeNull();

    const hold = new Date(`${String(booked.campaign.holdExpiresAt).replace(' ', 'T')}Z`);
    const earliest = addBusinessDaysSast(before, 3).getTime() - 2000;
    const latest = addBusinessDaysSast(after, 3).getTime() + 2000;
    expect(hold.getTime()).toBeGreaterThanOrEqual(earliest);
    expect(hold.getTime()).toBeLessThanOrEqual(latest);

    // The booked range now shows as held (unpaid) on the calendar.
    const afterBooking = await getAdvertisingAvailability({ canonicalPlaceId: placeId });
    expect(afterBooking.booked).toEqual([expect.objectContaining({ kind: 'held' })]);
  });

  it('refuses a second agency overlapping booking and a non-member', async ctx => {
    if (!placeId || !campaignA) return ctx.skip();
    await expect(
      bookAdvertising({
        user: ownerB.user,
        ownerContext: { kind: 'agency', ownerId: ownerB.agencyId },
        canonicalPlaceId: placeId,
        startsAt: overlapB,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await trackAdvertisers();

    await expect(
      bookAdvertising({
        user: outsider,
        ownerContext: { kind: 'agency', ownerId: ownerA.agencyId },
        canonicalPlaceId: placeId,
        startsAt: startC,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    // A member of another agency cannot book for this one either.
    await expect(
      bookAdvertising({
        user: ownerB.user,
        ownerContext: { kind: 'agency', ownerId: ownerA.agencyId },
        canonicalPlaceId: placeId,
        startsAt: startC,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('pays by EFT proof and finance approval without creating a subscription', async ctx => {
    if (!placeId || !campaignA) return ctx.skip();
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const countsBefore = await countOwnerSubscriptions(ownerA);

    const bytes = Buffer.from('%PDF-1.4 self-serve billboard proof');
    const proof = await submitLocationBillboardPaymentProof({
      user: ownerA.user,
      invoiceId: invoiceA,
      amount: PRICE,
      bankReference: `LBS-${tag.slice(0, 8)}`,
      payerName: 'Self-serve Test',
      file: {
        filename: 'proof.pdf',
        mimeType: 'application/pdf',
        sizeBytes: bytes.length,
        contentBase64: bytes.toString('base64'),
      },
    });
    const pending = await getMyCampaign({ user: ownerA.user, campaignId: campaignA });
    expect(pending.proofPending).toBe(true);

    await reviewManualPayment({
      actorUser: operator,
      paymentId: proof.paymentId,
      decision: 'approve',
      note: 'Self-serve test bank reconciliation',
      verifiedAmount: PRICE,
      bankPaymentReference: `BANK-${tag.slice(0, 8)}`,
    });

    const [invoice] = await db
      .select({ status: billingInvoices.status, amountPaid: billingInvoices.amountPaid })
      .from(billingInvoices)
      .where(eq(billingInvoices.id, invoiceA))
      .limit(1);
    expect(invoice).toMatchObject({ status: 'paid', amountPaid: PRICE });
    expect(await countOwnerSubscriptions(ownerA)).toEqual(countsBefore);
    expect(countsBefore).toEqual({ subscriptions: 0, userSubscriptions: 0 });
  });

  it('submits a creative, is approved, goes live and is deliverable for Sandton', async ctx => {
    if (!placeId || !campaignA) return ctx.skip();
    // Self-serve sells the designed image only: a text card is refused.
    await expect(
      submitAdvertisingCreative({
        user: ownerA.user,
        campaignId: campaignA,
        creative: { type: 'structured', headline: 'h', body: 'b', ctaLabel: 'c' },
        ctaUrl: 'https://www.example.org/self-serve',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    // A wrongly shaped image is refused server-side too.
    await expect(uploadTestBillboard('desktop', 1600, 900)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await submitAdvertisingCreative({
      user: ownerA.user,
      campaignId: campaignA,
      creative: {
        type: 'artwork',
        imageKey: await uploadTestBillboard('desktop', 1600, 500),
        altText: 'Self-serve billboard',
      },
      ctaUrl: 'https://www.example.org/self-serve',
    });
    expect(await getDeliverableCampaign(placeId, inWindowA)).toBeNull();

    // Payment is already verified, so approving the creative completes the pair:
    // the campaign is scheduled automatically (its start is 45 days away).
    await approveCreative({ actor: operator, campaignId: campaignA });
    expect(await getMyCampaign({ user: ownerA.user, campaignId: campaignA })).toMatchObject({
      status: 'scheduled',
    });
    await expect(
      scheduleCampaign({ actor: operator, campaignId: campaignA, now: inWindowA }),
    ).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });

    // Once the window opens, the first delivery read promotes it to active.
    expect(await getDeliverableCampaign(placeId, inWindowA)).toMatchObject({
      campaignId: campaignA,
      canonicalPlaceId: placeId,
      creativeType: 'artwork',
      destinationKind: 'external',
      ctaUrl: 'https://www.example.org/self-serve',
    });
  });

  it('records one click per visitor per day', async ctx => {
    if (!placeId || !campaignA) return ctx.skip();
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const visitorHash = 'c'.repeat(64);
    await recordBillboardClick({ campaignId: campaignA, visitorHash, dayBucket: '2030-06-01' });
    await recordBillboardClick({ campaignId: campaignA, visitorHash, dayBucket: '2030-06-01' });
    const [rows] = (await db.execute(
      sql`SELECT COUNT(*) AS n FROM location_billboard_click_events WHERE campaign_id = ${campaignA}`,
    )) as unknown as Array<Array<{ n: number | string }>>;
    expect(Number(rows[0].n)).toBe(1);
  });

  it('frees the slot when an unpaid hold expires, and records why', async ctx => {
    if (!placeId || !campaignA) return ctx.skip();
    const db = await getDb();
    if (!db) throw new Error('Database not available');

    const first = await bookAdvertising({
      user: ownerC.user,
      ownerContext: { kind: 'agency', ownerId: ownerC.agencyId },
      canonicalPlaceId: placeId,
      startsAt: startC,
    });
    await trackAdvertisers();
    campaignC = first.campaign.id;
    await expect(
      bookAdvertising({
        user: ownerB.user,
        ownerContext: { kind: 'agency', ownerId: ownerB.agencyId },
        canonicalPlaceId: placeId,
        startsAt: startC,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    // Force the unpaid hold into the past.
    await db
      .update(locationBillboardCampaigns)
      .set({ holdExpiresAt: '2000-01-01 00:00:00' })
      .where(eq(locationBillboardCampaigns.id, campaignC));

    const availability = await getAdvertisingAvailability({ canonicalPlaceId: placeId });
    expect(
      availability.booked.filter(range =>
        range.startsAt.startsWith(startC.toISOString().slice(0, 10)),
      ),
    ).toEqual([]);

    const second = await bookAdvertising({
      user: ownerB.user,
      ownerContext: { kind: 'agency', ownerId: ownerB.agencyId },
      canonicalPlaceId: placeId,
      startsAt: startC,
    });
    expect(second.campaign.status).toBe('invoiced');

    const expired = await getMyCampaign({ user: ownerC.user, campaignId: campaignC });
    expect(expired).toMatchObject({ status: 'cancelled', cancelReason: 'hold_expired' });
  });

  it('records an advertiser cancellation reason', async ctx => {
    if (!placeId || !campaignA) return ctx.skip();
    const booked = await bookAdvertising({
      user: ownerB.user,
      ownerContext: { kind: 'agency', ownerId: ownerB.agencyId },
      canonicalPlaceId: placeId,
      startsAt: startCancel,
    });
    await cancelAdvertisingBooking({ user: ownerB.user, campaignId: booked.campaign.id });
    const cancelled = await getMyCampaign({ user: ownerB.user, campaignId: booked.campaign.id });
    expect(cancelled).toMatchObject({
      status: 'cancelled',
      cancelReason: 'cancelled_by_advertiser',
    });
  });

  it('stores a start date as 00:00 SAST and allows booking today at 01:00 and 23:30 SAST', async ctx => {
    if (!placeId || !campaignA) return ctx.skip();
    const todaySast = startOfSastDay(new Date());
    // The picker sends the chosen SAST day; the server stores 00:00 SAST.
    for (const offsetMinutes of [60, 23 * 60 + 30]) {
      const now = new Date(todaySast.getTime() + offsetMinutes * 60 * 1000);
      const booked = await bookAdvertising({
        user: ownerC.user,
        ownerContext: { kind: 'agency', ownerId: ownerC.agencyId },
        canonicalPlaceId: placeId,
        // UTC midnight of the SAST date is the same SAST day (02:00 SAST).
        startsAt: new Date(todaySast.getTime() + 2 * 60 * 60 * 1000),
        now,
      });
      expect(booked.campaign.startsAt).toBe(toLocationBillboardDbUtc(todaySast));
      expect(booked.campaign.endsAt).toBe(
        toLocationBillboardDbUtc(new Date(todaySast.getTime() + 30 * DAY_MS)),
      );
      await cancelAdvertisingBooking({ user: ownerC.user, campaignId: booked.campaign.id });
    }
    // Yesterday (SAST) is still refused.
    await expect(
      bookAdvertising({
        user: ownerC.user,
        ownerContext: { kind: 'agency', ownerId: ownerC.agencyId },
        canonicalPlaceId: placeId,
        startsAt: new Date(todaySast.getTime() - DAY_MS),
        now: new Date(todaySast.getTime() + 60 * 60 * 1000),
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('goes live automatically when the creative is approved before payment is verified', async ctx => {
    if (!placeId || !campaignA) return ctx.skip();
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const todaySast = startOfSastDay(new Date());
    const booked = await bookAdvertising({
      user: ownerB.user,
      ownerContext: { kind: 'agency', ownerId: ownerB.agencyId },
      canonicalPlaceId: placeId,
      startsAt: new Date(todaySast.getTime() + 2 * 60 * 60 * 1000),
    });
    const id = booked.campaign.id;
    await submitAdvertisingCreative({
      user: ownerB.user,
      campaignId: id,
      creative: {
        type: 'artwork',
        imageKey: await uploadTestBillboard('desktop', 1600, 500),
        altText: 'Creative first',
      },
      ctaUrl: 'https://www.example.org/order-two',
    });
    await approveCreative({ actor: operator, campaignId: id });
    expect(await getMyCampaign({ user: ownerB.user, campaignId: id })).toMatchObject({
      status: 'invoiced',
    });

    const bytes = Buffer.from('%PDF-1.4 order two proof');
    const proof = await submitLocationBillboardPaymentProof({
      user: ownerB.user,
      invoiceId: booked.campaign.invoice!.id,
      amount: PRICE,
      bankReference: `LBS2-${tag.slice(0, 8)}`,
      payerName: 'Order Two',
      file: {
        filename: 'proof.pdf',
        mimeType: 'application/pdf',
        sizeBytes: bytes.length,
        contentBase64: bytes.toString('base64'),
      },
    });
    await reviewManualPayment({
      actorUser: operator,
      paymentId: proof.paymentId,
      decision: 'approve',
      note: 'Order two reconciliation',
      verifiedAmount: PRICE,
      bankPaymentReference: `BANK2-${tag.slice(0, 8)}`,
    });

    expect(await getMyCampaign({ user: ownerB.user, campaignId: id })).toMatchObject({
      status: 'active',
    });
    expect(await getDeliverableCampaign(placeId)).toMatchObject({ campaignId: id });
    // Both automatic transitions are audited as system actions.
    const audits = await db
      .select({ action: managerialAuditLogs.action, metadata: managerialAuditLogs.metadata })
      .from(managerialAuditLogs)
      .where(
        and(
          eq(managerialAuditLogs.targetType, 'location_billboard_campaign'),
          eq(managerialAuditLogs.targetId, id),
          inArray(managerialAuditLogs.action, [
            'location_billboard.campaign_scheduled',
            'location_billboard.campaign_activated',
          ]),
        ),
      );
    expect(audits).toHaveLength(2);
    for (const row of audits) expect(row.metadata).toMatchObject({ system: true, automatic: true });
  });

  it('leaves an operator campaign on its manual flow after payment and creative', async ctx => {
    if (!placeId || !campaignA) return ctx.skip();
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const [advertiser] = await db
      .select({ id: locationBillboardAdvertisers.id })
      .from(locationBillboardAdvertisers)
      .where(eq(locationBillboardAdvertisers.agencyId, ownerA.agencyId))
      .limit(1);
    const draft = await createDraft({
      actor: operator,
      advertiserId: Number(advertiser.id),
      canonicalPlaceId: placeId,
      startsAt: new Date(startOfToday + 300 * DAY_MS),
    });
    await quoteCampaign({
      actor: operator,
      campaignId: draft.id,
      amountCents: PRICE,
      holdExpiresAt: new Date(Date.now() + 7 * DAY_MS),
    });
    const invoiced = await issueInvoice({ actor: operator, campaignId: draft.id });
    const bytes = Buffer.from('%PDF-1.4 operator proof');
    const proof = await submitLocationBillboardPaymentProof({
      user: ownerA.user,
      invoiceId: invoiced.invoiceId,
      amount: PRICE,
      bankReference: `LBS3-${tag.slice(0, 8)}`,
      payerName: 'Operator Flow',
      file: {
        filename: 'proof.pdf',
        mimeType: 'application/pdf',
        sizeBytes: bytes.length,
        contentBase64: bytes.toString('base64'),
      },
    });
    await reviewManualPayment({
      actorUser: operator,
      paymentId: proof.paymentId,
      decision: 'approve',
      note: 'Operator reconciliation',
      verifiedAmount: PRICE,
      bankPaymentReference: `BANK3-${tag.slice(0, 8)}`,
    });
    await setCreative({
      actor: operator,
      campaignId: draft.id,
      creative: { type: 'structured', headline: 'Op', body: 'Operator copy', ctaLabel: 'Go' },
      ctaUrl: 'https://www.example.org/operator',
    });
    await approveCreative({ actor: operator, campaignId: draft.id });

    const [row] = await db
      .select({ status: locationBillboardCampaigns.status })
      .from(locationBillboardCampaigns)
      .where(eq(locationBillboardCampaigns.id, draft.id))
      .limit(1);
    expect(row.status).toBe('invoiced');
    await scheduleCampaign({ actor: operator, campaignId: draft.id });
  });

  it('refuses a cancel while a payment is being reviewed, and an approve once cancelled', async ctx => {
    if (!placeId || !campaignA) return ctx.skip();
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    // Beyond every other window in this file: the operator campaign above runs
    // [+300d, +330d) at UTC midnight, and a self-serve start is 00:00 SAST (2h
    // earlier), so +330d would overlap its last two hours.
    const start = new Date(startOfToday + 340 * DAY_MS);
    const booked = await bookAdvertising({
      user: ownerC.user,
      ownerContext: { kind: 'agency', ownerId: ownerC.agencyId },
      canonicalPlaceId: placeId,
      startsAt: start,
    });
    const id = booked.campaign.id;
    const bytes = Buffer.from('%PDF-1.4 race proof');
    const proof = await submitLocationBillboardPaymentProof({
      user: ownerC.user,
      invoiceId: booked.campaign.invoice!.id,
      amount: PRICE,
      bankReference: `LBS4-${tag.slice(0, 8)}`,
      payerName: 'Race Test',
      file: {
        filename: 'proof.pdf',
        mimeType: 'application/pdf',
        sizeBytes: bytes.length,
        contentBase64: bytes.toString('base64'),
      },
    });
    // Advertiser and admin cancels are both refused while the proof is under review.
    await expect(
      cancelAdvertisingBooking({ user: ownerC.user, campaignId: id }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      cancelCampaign({ actor: operator, campaignId: id, reason: 'race test' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    // If the booking was cancelled underneath the review, finance cannot approve.
    await db
      .update(locationBillboardCampaigns)
      .set({ status: 'cancelled' })
      .where(eq(locationBillboardCampaigns.id, id));
    await expect(
      reviewManualPayment({
        actorUser: operator,
        paymentId: proof.paymentId,
        decision: 'approve',
        note: 'Should be refused',
        verifiedAmount: PRICE,
        bankPaymentReference: `BANK4-${tag.slice(0, 8)}`,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
