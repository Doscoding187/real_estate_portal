import { describe, expect, it, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/mysql2';

const h = vi.hoisted(() => ({ db: null as any }));
vi.mock('../../db', () => ({ getDb: async () => h.db }));
vi.mock('../commercialActivationPolicy', () => ({
  isLocationBillboardEnabled: () => true,
  requireLocationBillboardSalesOpen: () => undefined,
}));
vi.mock('../billingFoundationService', () => ({ createLocationBillboardInvoice: vi.fn() }));
// The lazy promote runs its own query; this test pins only the delivery gate query.
vi.mock('../locationBillboardPromotion', () => ({ promoteStartedSelfServe: async () => 0 }));

import { getDeliverableCampaign } from '../locationBillboardService';

/**
 * Pins the exact delivery gate that the database receives, so a change to any
 * clause (slot, advertiser, invoice, verified payment, creative, window) is
 * visible in review.
 */
describe('getDeliverableCampaign SQL gate', () => {
  it('sends every gate clause with the expected values', async () => {
    const out: Array<{ sql: string; params: unknown[] }> = [];
    const client: any = {
      query: async (options: any, params?: unknown[]) => {
        out.push({
          sql: typeof options === 'string' ? options : options.sql,
          params: (typeof options === 'string' ? params : (options.values ?? params)) ?? [],
        });
        return [[], []];
      },
    };
    h.db = drizzle({ client } as any);
    const placeId = 'pl-place-01-dee61758ef3bda7cd1a258ad';
    await getDeliverableCampaign(placeId, new Date('2026-11-28T07:57:00Z'));

    expect(out).toHaveLength(1);
    const { sql, params } = out[0];
    expect(sql).toContain('`location_billboard_slots`.`status` = ?');
    expect(sql).toContain('`location_billboard_advertisers`.`status` = ?');
    expect(sql).toContain('`billing_invoices`.`status` = ?');
    expect(sql).toContain("bp.state = 'verified'");
    expect(sql).toContain('`location_billboard_campaigns`.`starts_at` <= ?');
    expect(sql).toContain('`location_billboard_campaigns`.`ends_at` > ?');
    expect(params).toEqual([
      'enabled',
      'approved',
      'paid',
      placeId,
      'active',
      'approved',
      '2026-11-28 07:57:00',
      '2026-11-28 07:57:00',
      2,
    ]);
  });
});
