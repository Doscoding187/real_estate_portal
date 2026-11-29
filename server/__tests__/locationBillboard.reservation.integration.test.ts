import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { asc, eq, inArray, ne } from 'drizzle-orm';
import {
  agencies,
  locationBillboardAdvertisers,
  locationBillboardCampaigns,
  locationBillboardSlots,
  managerialAuditLogs,
  place,
  users,
} from '../../drizzle/schema';

vi.mock('../services/commercialActivationPolicy', async importOriginal => {
  const original = await importOriginal<typeof import('../services/commercialActivationPolicy')>();
  return {
    ...original,
    isLocationBillboardEnabled: () => true,
    requireLocationBillboardSalesOpen: () => undefined,
  };
});

import { getDb } from '../db-connection';
import { createDraft, quoteCampaign } from '../services/locationBillboardService';

/**
 * Two connections race quote() on overlapping windows for the same place:
 * exactly one may win. Runs only against a LOCAL disposable database that
 * already has migrations 0201-0205 applied; it never creates schema.
 */
function isLocalDatabaseUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
}

const runnable = isLocalDatabaseUrl(process.env.DATABASE_URL);
const describeWithLocalDb: typeof describe = runnable
  ? describe
  : (((name, fn) =>
      describe.skip(`${name} (requires a LOCAL DATABASE_URL)`, fn)) as typeof describe);

describeWithLocalDb('location billboard reservation concurrency', () => {
  const createdCampaignIds: number[] = [];
  const createdAdvertiserIds: number[] = [];
  const createdUserIds: number[] = [];
  const createdAgencyIds: number[] = [];
  let createdSlotPlaceId: string | null = null;

  afterAll(async () => {
    const db = await getDb();
    if (!db) return;
    if (createdCampaignIds.length) {
      await db
        .delete(locationBillboardCampaigns)
        .where(inArray(locationBillboardCampaigns.id, createdCampaignIds));
    }
    if (createdSlotPlaceId) {
      await db
        .delete(locationBillboardSlots)
        .where(eq(locationBillboardSlots.canonicalPlaceId, createdSlotPlaceId));
    }
    if (createdAdvertiserIds.length) {
      await db
        .delete(locationBillboardAdvertisers)
        .where(inArray(locationBillboardAdvertisers.id, createdAdvertiserIds));
    }
    if (createdAgencyIds.length) {
      await db.delete(agencies).where(inArray(agencies.id, createdAgencyIds));
    }
    if (createdUserIds.length) {
      await db
        .delete(managerialAuditLogs)
        .where(inArray(managerialAuditLogs.actorUserId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
  });

  it('lets exactly one of two concurrent overlapping quotes win', async () => {
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    // Deterministic pick: the lowest place id that is not Sandton. The journey
    // test uses Sandton (or the highest other id), so the files never share a
    // place, slot or user.
    const [somePlace] = await db
      .select({ placeId: place.placeId })
      .from(place)
      .where(ne(place.placeId, 'pl-place-01-dee61758ef3bda7cd1a258ad'))
      .orderBy(asc(place.placeId))
      .limit(1);
    if (!somePlace) throw new Error('The disposable database needs a non-Sandton place row.');
    console.info(`[billboard reservation] using place ${somePlace.placeId}`);

    const tag = randomUUID();
    const [actor] = await db
      .insert(users)
      .values({
        openId: `lb-test-${tag}`,
        email: `lb-${tag}@example.test`,
        name: 'lb-test',
        role: 'super_admin',
      })
      .$returningId();
    createdUserIds.push(Number(actor.id));
    const operator = { id: Number(actor.id), role: 'super_admin' };

    // Advertisers are owner-linked: a throwaway agency owns this one.
    const [agency] = await db
      .insert(agencies)
      .values({
        name: `lb-test-${tag}`,
        slug: `lb-test-${tag}`.slice(0, 255),
        isVerified: 1,
      })
      .$returningId();
    createdAgencyIds.push(Number(agency.id));
    const [adv] = await db
      .insert(locationBillboardAdvertisers)
      .values({
        ownerKind: 'agency',
        agencyId: Number(agency.id),
        businessName: `lb-test-${tag}`,
        category: 'agency',
        primaryUserId: operator.id,
        status: 'approved',
        createdByUserId: operator.id,
      })
      .$returningId();
    createdAdvertiserIds.push(Number(adv.id));

    await db
      .insert(locationBillboardSlots)
      .values({
        canonicalPlaceId: somePlace.placeId,
        status: 'enabled',
        priceMinor: 450000,
        createdByUserId: operator.id,
      })
      .onDuplicateKeyUpdate({ set: { status: 'enabled', priceMinor: 450000 } });
    createdSlotPlaceId = somePlace.placeId;

    // Two overlapping windows (starts one day apart) on the same place.
    const startsA = new Date(Date.UTC(2030, 0, 1));
    const startsB = new Date(Date.UTC(2030, 0, 2));
    const a = await createDraft({
      actor: operator,
      advertiserId: Number(adv.id),
      canonicalPlaceId: somePlace.placeId,
      startsAt: startsA,
    });
    const b = await createDraft({
      actor: operator,
      advertiserId: Number(adv.id),
      canonicalPlaceId: somePlace.placeId,
      startsAt: startsB,
    });
    createdCampaignIds.push(a.id, b.id);

    const holdExpiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
    const results = await Promise.allSettled([
      quoteCampaign({ actor: operator, campaignId: a.id, amountCents: 100000, holdExpiresAt }),
      quoteCampaign({ actor: operator, campaignId: b.id, amountCents: 100000, holdExpiresAt }),
    ]);

    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find(r => r.status === 'rejected') as
      | PromiseRejectedResult
      | undefined;
    expect(rejected?.reason).toMatchObject({ code: 'CONFLICT' });

    const rows = await db
      .select({ id: locationBillboardCampaigns.id, status: locationBillboardCampaigns.status })
      .from(locationBillboardCampaigns)
      .where(inArray(locationBillboardCampaigns.id, [a.id, b.id]));
    expect(rows.filter(r => r.status === 'quoted')).toHaveLength(1);
    expect(rows.filter(r => r.status === 'draft')).toHaveLength(1);
  });
});
