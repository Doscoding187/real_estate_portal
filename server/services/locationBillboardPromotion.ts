import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  billingInvoices,
  locationBillboardAdvertisers,
  locationBillboardCampaigns,
  locationBillboardSlots,
  managerialAuditLogs,
} from '../../drizzle/schema';
import { toLocationBillboardDbUtc } from '../../shared/locationBillboardPolicy';

/**
 * Lazy, idempotent, race-safe promote of scheduled self-serve campaigns whose
 * window has started. A conditional UPDATE decides the winner, so concurrent
 * readers promote and audit each campaign once. It applies the same readiness
 * predicates as the delivery gate (creative approved, slot enabled, advertiser
 * approved, invoice paid with a verified payment), so promoting can never make
 * a campaign active that the gate would refuse.
 *
 * It is always scoped to what is being read: a place, a campaign or the
 * caller's own advertisers. With no scope it does nothing (never a global scan).
 */
export async function promoteStartedSelfServe(
  db: any,
  input: {
    now?: Date;
    canonicalPlaceId?: string;
    campaignId?: number;
    advertiserIds?: number[];
  } = {},
) {
  const scope = [
    input.canonicalPlaceId
      ? eq(locationBillboardCampaigns.canonicalPlaceId, input.canonicalPlaceId)
      : null,
    input.campaignId ? eq(locationBillboardCampaigns.id, input.campaignId) : null,
    input.advertiserIds?.length
      ? inArray(locationBillboardCampaigns.advertiserId, input.advertiserIds)
      : null,
  ].filter(Boolean);
  if (scope.length === 0) return 0;

  const now = input.now ?? new Date();
  const nowDb = toLocationBillboardDbUtc(now);
  const ready = and(
    eq(locationBillboardCampaigns.creativeStatus, 'approved'),
    sql`EXISTS (SELECT 1 FROM ${locationBillboardSlots} s WHERE s.canonical_place_id = ${locationBillboardCampaigns.canonicalPlaceId} AND s.status = 'enabled')`,
    sql`EXISTS (SELECT 1 FROM ${locationBillboardAdvertisers} a WHERE a.id = ${locationBillboardCampaigns.advertiserId} AND a.status = 'approved')`,
    sql`EXISTS (SELECT 1 FROM ${billingInvoices} i WHERE i.id = ${locationBillboardCampaigns.invoiceId} AND i.status = 'paid')`,
    sql`EXISTS (SELECT 1 FROM billing_payments bp WHERE bp.invoice_id = ${locationBillboardCampaigns.invoiceId} AND bp.state = 'verified')`,
  );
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
        ...scope.map(clause => clause!),
        ready,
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
            ready,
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
