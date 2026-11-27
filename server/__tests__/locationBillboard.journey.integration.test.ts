import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import {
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
import { reviewManualPayment, submitLocationBillboardPaymentProof } from '../services/billingFoundationService';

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

describeWithLocalDb('location billboard full journey (real DB)', () => {
  const tag = randomUUID();
  const userIds: number[] = [];
  const advertiserIds: number[] = [];
  const campaignIds: number[] = [];
  let slotCreatedHere = false;
  let placeId: string | null = null;
  let otherPlaceId: string | null = null;
  let operator: { id: number; role: string };
  let advertiserUser: { id: number; role: string };
  let advertiserId = 0;
  let campaignId = 0;
  let paymentId = 0;
  // Fixed far-future window so it cannot collide with other suites.
  const startsAt = new Date(Date.UTC(2031, 2, 1));
  const inWindow = new Date(startsAt.getTime() + 60 * 60 * 1000);

  async function makeUser(label: string, role: string) {
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const [row] = await db
      .insert(users)
      .values({
        openId: `lbj-${label}-${tag}`.slice(0, 64),
        email: `lbj-${label}-${tag}@example.test`,
        name: `lbj-${label}`,
        role: role as 'super_admin' | 'visitor',
      })
      .$returningId();
    userIds.push(Number(row.id));
    return { id: Number(row.id), role };
  }

  beforeAll(async () => {
    const db = await getDb();
    if (!db) throw new Error('Database not available');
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
    advertiserUser = await makeUser('adv', 'visitor');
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
    const attempt = async (label: string, run: () => Promise<unknown>) => {
      try {
        await run();
      } catch (error) {
        console.warn(`[billboard journey] cleanup step failed: ${label}`, (error as Error).message);
      }
    };
    if (campaignIds.length) {
      const ids = sql.join(campaignIds.map(id => sql`${id}`), sql`, `);
      await attempt('click events', () =>
        db.execute(sql`DELETE FROM location_billboard_click_events WHERE campaign_id IN (${ids})`),
      );
      await attempt('campaigns', () =>
        db.delete(locationBillboardCampaigns).where(inArray(locationBillboardCampaigns.id, campaignIds)),
      );
    }
    if (advertiserIds.length) {
      const ids = sql.join(advertiserIds.map(id => sql`${id}`), sql`, `);
      await attempt('payment documents', () =>
        db.execute(sql`DELETE FROM billing_payment_documents WHERE payment_id IN
          (SELECT id FROM billing_payments WHERE owner_type = 'advertiser' AND owner_id IN (${ids}))`),
      );
      await attempt('payments', () =>
        db.execute(sql`DELETE FROM billing_payments WHERE owner_type = 'advertiser' AND owner_id IN (${ids})`),
      );
      await attempt('invoices', () =>
        db.execute(sql`DELETE FROM billing_invoices WHERE owner_type = 'advertiser' AND owner_id IN (${ids})`),
      );
      await attempt('billable accounts', () =>
        db.execute(sql`DELETE FROM billable_accounts WHERE advertiser_id IN (${ids})`),
      );
      await attempt('advertisers', () =>
        db.delete(locationBillboardAdvertisers).where(inArray(locationBillboardAdvertisers.id, advertiserIds)),
      );
    }
    if (slotCreatedHere && placeId) {
      await attempt('slot', () =>
        db.delete(locationBillboardSlots).where(eq(locationBillboardSlots.canonicalPlaceId, placeId!)),
      );
    }
    if (userIds.length) {
      await attempt('audit logs', () =>
        db.delete(managerialAuditLogs).where(inArray(managerialAuditLogs.actorUserId, userIds)),
      );
      await attempt('users', () => db.delete(users).where(inArray(users.id, userIds)));
    }
  });

  it('runs create, approve, slot, draft, quote, invoice, proof, review, creative, schedule, activate', async ctx => {
    if (!placeId) return ctx.skip();
    flag.enabled = true;

    const adv = await createAdvertiser({
      actor: operator,
      businessName: `lbj-${tag}`.slice(0, 100),
      category: 'agency',
      userId: advertiserUser.id,
    });
    advertiserId = adv.id;
    advertiserIds.push(advertiserId);
    await approveAdvertiser({ actor: operator, advertiserId });

    await setSlotEnabled({ actor: operator, canonicalPlaceId: placeId, enabled: true });

    const draft = await createDraft({
      actor: operator,
      advertiserId,
      canonicalPlaceId: placeId,
      startsAt,
    });
    campaignId = draft.id;
    campaignIds.push(campaignId);

    const quoteExpiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
    await quoteCampaign({ actor: operator, campaignId, amountCents: 100000, quoteExpiresAt });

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
    expect(await getDeliverableCampaign('pl-place-01-000000000000000000000000', inWindow)).toBeNull();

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
    await recordBillboardClick({ campaignId, visitorHash: 'b'.repeat(64), dayBucket: '2031-03-01' });
    const [more] = (await db.execute(
      sql`SELECT COUNT(*) AS n FROM location_billboard_click_events WHERE campaign_id = ${campaignId}`,
    )) as unknown as Array<Array<{ n: number | string }>>;
    expect(Number(more[0].n)).toBe(3);
  });

  it('refuses an overlapping quote by a second advertiser', async ctx => {
    if (!placeId || !campaignId) return ctx.skip();
    const second = await makeUser('adv2', 'visitor');
    const adv2 = await createAdvertiser({
      actor: operator,
      businessName: `lbj2-${tag}`.slice(0, 100),
      category: 'agency',
      userId: second.id,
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
        quoteExpiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
