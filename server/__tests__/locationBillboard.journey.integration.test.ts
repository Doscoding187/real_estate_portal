import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { asc, desc, eq, inArray, like, ne, or, sql } from 'drizzle-orm';
import {
  agencies,
  locationBillboardAdvertisers,
  locationBillboardCampaigns,
  locationBillboardSlots,
  managerialAuditLogs,
  place,
  users,
} from '../../drizzle/schema';

/**
 * The billboard product flag is toggled through this hoisted state because the
 * services read the flag from the policy module's own default environment.
 */
const flag = vi.hoisted(() => ({ enabled: true }));
vi.mock('../services/commercialActivationPolicy', async importOriginal => {
  const original = await importOriginal<typeof import('../services/commercialActivationPolicy')>();
  return {
    ...original,
    isLocationBillboardEnabled: () => flag.enabled,
    requireLocationBillboardSalesOpen: () => undefined,
  };
});

import { getDb } from '../db-connection';
import {
  activateCampaign,
  approveAdvertiser,
  approveCreative,
  createAdvertiser,
  createDraft,
  getDeliverableCampaign,
  getDeliverableCampaignById,
  issueInvoice,
  quoteCampaign,
  recordBillboardClick,
  scheduleCampaign,
  setCreative,
  setSlotEnabled,
  suspendAdvertiser,
} from '../services/locationBillboardService';
import {
  reviewManualPayment,
  submitLocationBillboardPaymentProof,
} from '../services/billingFoundationService';

/**
 * Full billboard journey on a real database. Runs only against a LOCAL
 * disposable database that already has migrations 0201-0205 applied; it never
 * creates schema. Skips (with a message) if the database has no place row.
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
const runnable = isLocalDatabaseUrl(process.env.DATABASE_URL);
const describeWithLocalDb: typeof describe = runnable
  ? describe
  : (((name, fn) =>
      describe.skip(`${name} (requires a LOCAL DATABASE_URL)`, fn)) as typeof describe);

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

function idList(ids: readonly (number | string)[]) {
  return sql.join(
    ids.map(id => sql`${id}`),
    sql`, `,
  );
}

/**
 * Delete rows child -> parent, scoped only to the given ids. FK chain (see
 * migrations 0000, 0085, 0201-0205):
 *   click_events -> campaigns (RESTRICT; campaigns also RESTRICT invoices,
 *   advertisers, slots, users)
 *   billing_audit_events / billing_payment_documents / billing_payments /
 *   billing_invoices all point at billable_accounts (RESTRICT)
 *   billable_accounts -> advertisers (RESTRICT)
 *   advertisers/slots/managerial_audit_logs -> users (RESTRICT)
 */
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
        `[billboard journey] cleanup step failed: ${label}:`,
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
    // Billing now sits on the owner's own billable account (the agency's).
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
    await attempt('managerial audit logs', () =>
      db.delete(managerialAuditLogs).where(inArray(managerialAuditLogs.actorUserId, scope.userIds)),
    );
    await attempt('users', () => db.delete(users).where(inArray(users.id, scope.userIds)));
  }
}

describeWithLocalDb('location billboard full journey (real DB)', () => {
  const tag = randomUUID();
  const userIds: number[] = [];
  const advertiserIds: number[] = [];
  const agencyIds: number[] = [];
  const campaignIds: number[] = [];
  let slotCreatedHere = false;
  let placeId: string | null = null;
  let otherPlaceId: string | null = null;
  let operator: { id: number; role: string };
  let advertiserUser: { id: number; role: string };
  let advertiserId = 0;
  let advertiserAgencyId = 0;
  let campaignId = 0;
  let paymentId = 0;
  // Fixed far-future window so it cannot collide with other suites.
  const startsAt = new Date(Date.UTC(2031, 2, 1));
  const inWindow = new Date(startsAt.getTime() + 60 * 60 * 1000);

  async function makeUser(label: string, role: string, agencyId?: number) {
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const [row] = await db
      .insert(users)
      .values({
        openId: `lbj-${label}-${tag}`.slice(0, 64),
        email: `lbj-${label}-${tag}@example.test`,
        name: `lbj-${label}`,
        role: role as 'super_admin' | 'visitor' | 'agency_admin',
        agencyId: agencyId ?? null,
      })
      .$returningId();
    userIds.push(Number(row.id));
    return { id: Number(row.id), role, agencyId: agencyId ?? null };
  }

  /** A verified throwaway agency plus its admin user (the advertiser's owner). */
  async function makeAgencyWithAdmin(label: string) {
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const [row] = await db
      .insert(agencies)
      .values({
        name: `lbj-${label}-${tag}`.slice(0, 100),
        slug: `lbj-${label}-${tag}`,
        isVerified: 1,
      })
      .$returningId();
    const agencyId = Number(row.id);
    agencyIds.push(agencyId);
    const admin = await makeUser(`${label}-admin`, 'agency_admin', agencyId);
    return { agencyId, admin };
  }

  beforeAll(async () => {
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    // One-off sweep of leftovers from earlier runs. Matched ONLY by this
    // test's unique prefixes (emails `lbj-*@example.test`, advertiser names
    // `lbj-*` / `lbj2-*`); the reservation test uses `lb-` and is untouched.
    const staleUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(like(users.email, 'lbj-%@example.test'));
    const staleUserIds = staleUsers.map(row => Number(row.id));
    const staleAdvertisers = await db
      .select({ id: locationBillboardAdvertisers.id })
      .from(locationBillboardAdvertisers)
      .where(
        or(
          like(locationBillboardAdvertisers.businessName, 'lbj-%'),
          like(locationBillboardAdvertisers.businessName, 'lbj2-%'),
        ),
      );
    // Only slots created by this test's own users (the test created them).
    const staleSlots = staleUserIds.length
      ? await db
          .select({ placeId: locationBillboardSlots.canonicalPlaceId })
          .from(locationBillboardSlots)
          .where(inArray(locationBillboardSlots.createdByUserId, staleUserIds))
      : [];
    const staleAgencies = await db
      .select({ id: agencies.id })
      .from(agencies)
      .where(or(like(agencies.slug, 'lbj-%'), like(agencies.slug, 'lbj2-%')));
    await purge(db, {
      userIds: staleUserIds,
      advertiserIds: staleAdvertisers.map(row => Number(row.id)),
      agencyIds: staleAgencies.map(row => Number(row.id)),
      slotPlaceIds: staleSlots.map(row => row.placeId),
    });
    // The reservation test takes the lowest non-Sandton place id. This test
    // takes Sandton, else the highest place id that the reservation test does
    // not use, so the two files never share a place or slot.
    const [sandton] = await db
      .select({ placeId: place.placeId })
      .from(place)
      .where(eq(place.placeId, SANDTON_PLACE_ID))
      .limit(1);
    const [reservationPick] = await db
      .select({ placeId: place.placeId })
      .from(place)
      .where(ne(place.placeId, SANDTON_PLACE_ID))
      .orderBy(asc(place.placeId))
      .limit(1);
    if (sandton) {
      placeId = sandton.placeId;
    } else {
      const [pick] = await db
        .select({ placeId: place.placeId })
        .from(place)
        .where(ne(place.placeId, reservationPick?.placeId ?? ''))
        .orderBy(desc(place.placeId))
        .limit(1);
      placeId = pick?.placeId ?? null;
    }
    const [other] = placeId
      ? await db
          .select({ placeId: place.placeId })
          .from(place)
          .where(ne(place.placeId, placeId))
          .orderBy(desc(place.placeId))
          .limit(1)
      : [];
    otherPlaceId = other?.placeId ?? null;
    if (!placeId) {
      console.warn(
        '[billboard journey] SKIPPED: no place row is available that the reservation test does not use.',
      );
      return;
    }
    console.info(`[billboard journey] using place ${placeId}`);
    operator = await makeUser('op', 'super_admin');
    const owner = await makeAgencyWithAdmin('adv');
    advertiserUser = owner.admin;
    advertiserAgencyId = owner.agencyId;
    const [existing] = await db
      .select({ placeId: locationBillboardSlots.canonicalPlaceId })
      .from(locationBillboardSlots)
      .where(eq(locationBillboardSlots.canonicalPlaceId, placeId))
      .limit(1);
    slotCreatedHere = !existing;
  });

  afterAll(async () => {
    const db = await getDb();
    if (!db) return;
    await purge(db, {
      userIds,
      advertiserIds,
      agencyIds,
      slotPlaceIds: slotCreatedHere && placeId ? [placeId] : [],
    });
  });

  it('runs create, approve, slot, draft, quote, invoice, proof, review, creative, schedule, activate', async ctx => {
    if (!placeId) return ctx.skip();
    flag.enabled = true;

    const adv = await createAdvertiser({
      actor: operator,
      ownerKind: 'agency',
      ownerId: advertiserAgencyId,
    });
    advertiserId = adv.id;
    advertiserIds.push(advertiserId);
    await approveAdvertiser({ actor: operator, advertiserId });

    await setSlotEnabled({
      actor: operator,
      canonicalPlaceId: placeId,
      enabled: true,
      priceMinor: 450000,
    });

    const draft = await createDraft({
      actor: operator,
      advertiserId,
      canonicalPlaceId: placeId,
      startsAt,
    });
    campaignId = draft.id;
    campaignIds.push(campaignId);

    const holdExpiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
    await quoteCampaign({ actor: operator, campaignId, amountCents: 100000, holdExpiresAt });

    const invoiced = await issueInvoice({ actor: operator, campaignId });
    expect(invoiced.created).toBe(true);

    // Nothing is deliverable before payment.
    expect(await getDeliverableCampaign(placeId, inWindow)).toBeNull();

    const bytes = Buffer.from('%PDF-1.4 billboard journey proof');
    const proof = await submitLocationBillboardPaymentProof({
      user: advertiserUser,
      invoiceId: invoiced.invoiceId,
      amount: 100000,
      bankReference: `LBJ-${tag.slice(0, 8)}`,
      payerName: 'Journey Test',
      file: {
        filename: 'proof.pdf',
        mimeType: 'application/pdf',
        sizeBytes: bytes.length,
        contentBase64: bytes.toString('base64'),
      },
    });
    paymentId = proof.paymentId;

    await reviewManualPayment({
      actorUser: operator,
      paymentId,
      decision: 'approve',
      note: 'Journey test bank reconciliation',
      verifiedAmount: 100000,
      bankPaymentReference: `BANK-${tag.slice(0, 8)}`,
    });

    await setCreative({
      actor: operator,
      campaignId,
      creative: {
        type: 'structured',
        headline: 'Journey headline',
        body: 'Journey supporting copy',
        ctaLabel: 'Visit',
      },
      ctaUrl: 'https://www.example.org/offer',
    });
    await approveCreative({ actor: operator, campaignId });
    await scheduleCampaign({ actor: operator, campaignId, now: inWindow });
    await activateCampaign({ actor: operator, campaignId, now: inWindow });

    const deliverable = await getDeliverableCampaign(placeId, inWindow);
    expect(deliverable).toMatchObject({
      campaignId,
      canonicalPlaceId: placeId,
      creativeType: 'structured',
      headline: 'Journey headline',
    });
    const byId = await getDeliverableCampaignById(campaignId, inWindow);
    expect(byId.deliverable?.campaignId).toBe(campaignId);
  });

  it('fails closed in every negative case', async ctx => {
    if (!placeId || !campaignId) return ctx.skip();
    const db = await getDb();
    if (!db) throw new Error('Database not available');

    // Wrong place.
    if (otherPlaceId) expect(await getDeliverableCampaign(otherPlaceId, inWindow)).toBeNull();
    expect(
      await getDeliverableCampaign('pl-place-01-000000000000000000000000', inWindow),
    ).toBeNull();

    // Outside the window (before start, after ends_at).
    expect(await getDeliverableCampaign(placeId, new Date(startsAt.getTime() - 1000))).toBeNull();
    const [row] = await db
      .select({ endsAt: locationBillboardCampaigns.endsAt })
      .from(locationBillboardCampaigns)
      .where(eq(locationBillboardCampaigns.id, campaignId))
      .limit(1);
    const endsAt = new Date(`${String(row.endsAt).replace(' ', 'T')}Z`);
    expect(await getDeliverableCampaign(placeId, new Date(endsAt.getTime() + 1000))).toBeNull();

    // Product off.
    flag.enabled = false;
    expect(await getDeliverableCampaign(placeId, inWindow)).toBeNull();
    flag.enabled = true;
    expect(await getDeliverableCampaign(placeId, inWindow)).not.toBeNull();

    // Suspended advertiser.
    await suspendAdvertiser({ actor: operator, advertiserId, reason: 'journey test' });
    expect(await getDeliverableCampaign(placeId, inWindow)).toBeNull();
    await db
      .update(locationBillboardAdvertisers)
      .set({ status: 'approved' })
      .where(eq(locationBillboardAdvertisers.id, advertiserId));
    expect(await getDeliverableCampaign(placeId, inWindow)).not.toBeNull();
  });

  it('records one click per visitor per day', async ctx => {
    if (!placeId || !campaignId) return ctx.skip();
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const visitorHash = 'a'.repeat(64);
    await recordBillboardClick({ campaignId, visitorHash, dayBucket: '2031-03-01' });
    await recordBillboardClick({ campaignId, visitorHash, dayBucket: '2031-03-01' });
    const [same] = (await db.execute(
      sql`SELECT COUNT(*) AS n FROM location_billboard_click_events WHERE campaign_id = ${campaignId}`,
    )) as unknown as Array<Array<{ n: number | string }>>;
    expect(Number(same[0].n)).toBe(1);

    await recordBillboardClick({ campaignId, visitorHash, dayBucket: '2031-03-02' });
    await recordBillboardClick({
      campaignId,
      visitorHash: 'b'.repeat(64),
      dayBucket: '2031-03-01',
    });
    const [more] = (await db.execute(
      sql`SELECT COUNT(*) AS n FROM location_billboard_click_events WHERE campaign_id = ${campaignId}`,
    )) as unknown as Array<Array<{ n: number | string }>>;
    expect(Number(more[0].n)).toBe(3);
  });

  it('refuses an overlapping quote by a second advertiser', async ctx => {
    if (!placeId || !campaignId) return ctx.skip();
    const second = await makeAgencyWithAdmin('adv2');
    const adv2 = await createAdvertiser({
      actor: operator,
      ownerKind: 'agency',
      ownerId: second.agencyId,
    });
    advertiserIds.push(adv2.id);
    await approveAdvertiser({ actor: operator, advertiserId: adv2.id });
    const draft = await createDraft({
      actor: operator,
      advertiserId: adv2.id,
      canonicalPlaceId: placeId,
      startsAt: new Date(startsAt.getTime() + 24 * 3600 * 1000),
    });
    campaignIds.push(draft.id);
    await expect(
      quoteCampaign({
        actor: operator,
        campaignId: draft.id,
        amountCents: 100000,
        holdExpiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
