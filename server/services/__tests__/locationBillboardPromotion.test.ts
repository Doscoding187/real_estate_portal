import { describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/mysql2';
import { promoteStartedSelfServe } from '../locationBillboardPromotion';

type Query = { sql: string; params: unknown[] };

function capture(rows: unknown[] = []) {
  const out: Query[] = [];
  const client: any = {
    query: async (options: any, params?: unknown[]) => {
      out.push({
        sql: typeof options === 'string' ? options : options.sql,
        params: (typeof options === 'string' ? params : (options.values ?? params)) ?? [],
      });
      return [rows, []];
    },
  };
  return { db: drizzle({ client } as any), out };
}

const now = new Date('2026-12-01T10:00:00Z');

describe('lazy promote readiness and scope', () => {
  it('never runs an unscoped (global) scan', async () => {
    const { db, out } = capture();
    expect(await promoteStartedSelfServe(db, { now })).toBe(0);
    expect(out).toHaveLength(0);
  });

  it('carries every delivery-gate predicate, so promoting cannot beat the gate', async () => {
    const { db, out } = capture();
    await promoteStartedSelfServe(db, {
      now,
      canonicalPlaceId: 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa',
    });
    expect(out).toHaveLength(1);
    const { sql, params } = out[0];
    expect(sql).toContain('`location_billboard_campaigns`.`booking_source` = ?');
    expect(sql).toContain('`location_billboard_campaigns`.`status` = ?');
    expect(sql).toContain('`location_billboard_campaigns`.`creative_status` = ?');
    expect(sql).toMatch(/FROM `location_billboard_slots` s WHERE .*s\.status = 'enabled'/);
    expect(sql).toMatch(/FROM `location_billboard_advertisers` a WHERE .*a\.status = 'approved'/);
    expect(sql).toMatch(/FROM `billing_invoices` i WHERE .*i\.status = 'paid'/);
    expect(sql).toMatch(/billing_payments bp WHERE .*bp\.state = 'verified'/);
    expect(sql).toContain('`canonical_place_id` = ?');
    expect(params).toContain('approved');
    expect(params).toContain('scheduled');
    expect(params).toContain('pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa');
  });

  it('can be scoped to one campaign or to the caller advertisers', async () => {
    const byCampaign = capture();
    await promoteStartedSelfServe(byCampaign.db, { now, campaignId: 42 });
    expect(byCampaign.out[0].params).toContain(42);
    const byAdvertisers = capture();
    await promoteStartedSelfServe(byAdvertisers.db, { now, advertiserIds: [3, 4] });
    expect(byAdvertisers.out[0].sql).toContain('`advertiser_id` in (?, ?)');
  });

  it('repeats the readiness predicates inside the conditional UPDATE', async () => {
    const updates: string[] = [];
    let call = 0;
    const client: any = {
      query: async (options: any) => {
        call += 1;
        const text = typeof options === 'string' ? options : options.sql;
        if (call === 1) return [[{ id: 5, createdByUserId: 7 }], []];
        updates.push(text);
        return [{ affectedRows: 0 }, []];
      },
    };
    const db = drizzle({ client } as any);
    // drizzle transactions need a connection; fake it.
    (db as any).transaction = async (fn: any) => fn(db);
    expect(await promoteStartedSelfServe(db, { now, campaignId: 5 })).toBe(0);
    const update = updates.find(text => text.startsWith('update'))!;
    expect(update).toContain('`creative_status` = ?');
    expect(update).toMatch(/billing_payments bp/);
    expect(update).toMatch(/s\.status = 'enabled'/);
  });
});
