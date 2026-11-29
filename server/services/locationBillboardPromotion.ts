import { and, eq, sql } from 'drizzle-orm';
import { locationBillboardCampaigns, managerialAuditLogs } from '../../drizzle/schema';
import { toLocationBillboardDbUtc } from '../../shared/locationBillboardPolicy';

/**
 * Lazy, idempotent, race-safe promote of scheduled self-serve campaigns whose
 * window has started. A conditional UPDATE decides the winner, so concurrent
 * readers promote and audit each campaign once. Kept in its own module so the
 * delivery read paths stay cheap to test.
 */
export async function promoteStartedSelfServe(
  db: any,
  input: { now?: Date; canonicalPlaceId?: string } = {},
) {
  const now = input.now ?? new Date();
  const nowDb = toLocationBillboardDbUtc(now);
  const due = await db
    .select({
      id: locationBillboardCampaigns.id,
      createdByUserId: locationBillboardCampaigns.createdByUserId,
    })
    .from(locationBillboardCampaigns)
    .where(
      and(
        eq(locationBillboardCampaigns.bookingSource, 'self_serve'),
        eq(locationBillboardCampaigns.status, 'scheduled'),
        sql`${locationBillboardCampaigns.startsAt} <= ${nowDb}`,
        sql`${locationBillboardCampaigns.endsAt} > ${nowDb}`,
        input.canonicalPlaceId
          ? eq(locationBillboardCampaigns.canonicalPlaceId, input.canonicalPlaceId)
          : undefined,
      ),
    )
    .limit(50);
  let promoted = 0;
  for (const row of due as Array<{ id: number; createdByUserId: number }>) {
    await db.transaction(async (tx: any) => {
      const result = await tx
        .update(locationBillboardCampaigns)
        .set({
          status: 'active',
          statusChangedByUserId: row.createdByUserId,
          statusChangedAt: nowDb,
        })
        .where(
          and(
            eq(locationBillboardCampaigns.id, row.id),
            eq(locationBillboardCampaigns.status, 'scheduled'),
            eq(locationBillboardCampaigns.bookingSource, 'self_serve'),
            sql`${locationBillboardCampaigns.startsAt} <= ${nowDb}`,
            sql`${locationBillboardCampaigns.endsAt} > ${nowDb}`,
          ),
        );
      const affected = Number(
        (result as any)?.[0]?.affectedRows ?? (result as any)?.rowsAffected ?? 0,
      );
      if (affected > 0) {
        await tx.insert(managerialAuditLogs).values({
          actorUserId: row.createdByUserId,
          action: 'location_billboard.campaign_activated',
          targetType: 'location_billboard_campaign',
          targetId: row.id,
          beforeData: { status: 'scheduled' },
          afterData: { status: 'active' },
          metadata: { system: true, automatic: true, lazy: true },
        });
        promoted += 1;
      }
    });
  }
  return promoted;
}
