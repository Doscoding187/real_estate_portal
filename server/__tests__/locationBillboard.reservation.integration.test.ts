import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import {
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
    // Avoid the Sandton place used by the journey test so parallel files never
    // share (or delete) the same slot; fall back to any place.
    const candidates = await db.select({ placeId: place.placeId }).from(place).limit(5);
    const somePlace =
      candidates.find(p => p.placeId !== 'pl-place-01-dee61758ef3bda7cd1a258ad') ?? candidates[0];
    if (!somePlace) throw new Error('The disposable database has no canonical place row.');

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

    const [adv] = await db
      .insert(locationBillboardAdvertisers)
      .values({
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
        createdByUserId: operator.id,
      })
      .onDuplicateKeyUpdate({ set: { status: 'enabled' } });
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

    const quoteExpiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
    const results = await Promise.allSettled([
      quoteCampaign({ actor: operator, campaignId: a.id, amountCents: 100000, quoteExpiresAt }),
      quoteCampaign({ actor: operator, campaignId: b.id, amountCents: 100000, quoteExpiresAt }),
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
