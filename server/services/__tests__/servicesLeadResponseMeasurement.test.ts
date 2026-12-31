import { MySqlDialect } from 'drizzle-orm/mysql-core';
import type { SQL } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getDbMock } = vi.hoisted(() => ({
  getDbMock: vi.fn(),
}));

vi.mock('../../db', () => ({
  getDb: getDbMock,
}));

import {
  computeLeadResponsePerformance,
  SERVICE_LEAD_RESPONSE_MIN_SAMPLE,
  SERVICE_LEAD_RESPONSE_WINDOW_DAYS,
  servicesEngineService,
} from '../servicesEngineService';

type MeasurementRow = { leadId: number; createdAt: string; firstResponseAt: string | null };

function row(id: number, createdAt: string, firstResponseAt: string | null): MeasurementRow {
  return { leadId: id, createdAt, firstResponseAt };
}

function makeFakeQueryDb(
  rows: MeasurementRow[],
  captureWhere?: (query: { sql: string; params: unknown[] }) => void,
) {
  const db = {
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: (condition: SQL) => {
            const query = new MySqlDialect().sqlToQuery(condition);
            captureWhere?.(query);
            const since = query.params.find(
              (param): param is string =>
                typeof param === 'string' && Number.isFinite(Date.parse(param)),
            );

            return {
              groupBy: async () =>
                rows.filter(
                  lead =>
                    lead.firstResponseAt !== null &&
                    (!since || new Date(lead.createdAt).getTime() >= Date.parse(since)),
                ),
            };
          },
        }),
      }),
    }),
  };
  return db;
}

describe('computeLeadResponsePerformance', () => {
  const base = '2026-10-01 10:00:00';

  it('takes the middle duration for an odd sample', () => {
    const result = computeLeadResponsePerformance([
      row(1, base, '2026-10-01 10:10:00'),
      row(2, base, '2026-10-01 10:30:00'),
      row(3, base, '2026-10-01 11:40:00'),
    ]);

    expect(result.medianResponseSeconds).toBe(1800);
    expect(result.measuredLeads).toBe(3);
    expect(result.sampleReady).toBe(true);
  });

  it('averages the two middle durations for an even sample', () => {
    const result = computeLeadResponsePerformance([
      row(1, base, '2026-10-01 10:15:00'),
      row(2, base, '2026-10-01 10:45:00'),
    ]);

    expect(result.medianResponseSeconds).toBe(1800);
    expect(result.measuredLeads).toBe(2);
    expect(result.sampleReady).toBe(false);
  });

  it('gates the public claim until the minimum response sample is measured', () => {
    const underSample = computeLeadResponsePerformance([
      row(1, base, '2026-10-01 10:01:00'),
      row(2, base, '2026-10-01 10:02:00'),
    ]);
    expect(underSample.sampleReady).toBe(false);
    expect(SERVICE_LEAD_RESPONSE_MIN_SAMPLE).toBe(3);

    const atSample = computeLeadResponsePerformance([
      row(1, base, '2026-10-01 10:01:00'),
      row(2, base, '2026-10-01 10:02:00'),
      row(3, base, '2026-10-01 10:03:00'),
    ]);
    expect(atSample.sampleReady).toBe(true);
  });

  it('drops unmeasured leads and impossible negative durations instead of inventing a value', () => {
    const result = computeLeadResponsePerformance([
      row(1, base, null),
      row(2, base, 'not-a-date'),
      row(3, base, '2026-10-01 09:00:00'),
      row(4, base, '2026-10-01 12:00:00'),
    ]);

    expect(result.measuredLeads).toBe(1);
    expect(result.medianResponseSeconds).toBe(7200);
    expect(result.sampleReady).toBe(false);
  });

  it('reports an empty honest measurement for a provider with no measured leads', () => {
    const result = computeLeadResponsePerformance([], 90);
    expect(result).toEqual({
      windowDays: 90,
      measuredLeads: 0,
      medianResponseSeconds: 0,
      sampleReady: false,
    });
    expect(SERVICE_LEAD_RESPONSE_WINDOW_DAYS).toBe(90);
  });
});

describe('servicesEngineService.getProviderLeadResponsePerformance', () => {
  beforeEach(() => {
    getDbMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    { label: 'acceptance reference time', nowMs: Date.UTC(2026, 10, 3, 12, 0, 0, 0) },
    { label: 'future system date', nowMs: Date.UTC(2036, 10, 3, 12, 0, 0, 0) },
  ])('measures provider leads through recorded response events at the $label', async ({ nowMs }) => {
    const minutes = 60 * 1000;
    const days = 24 * 60 * minutes;
    const leadAt = (daysAgo: number, responseMinutes: number) => {
      const createdAtMs = nowMs - daysAgo * days;
      return row(
        daysAgo,
        new Date(createdAtMs).toISOString(),
        new Date(createdAtMs + responseMinutes * minutes).toISOString(),
      );
    };

    vi.spyOn(Date, 'now').mockReturnValue(nowMs);
    getDbMock.mockResolvedValue(
      makeFakeQueryDb([leadAt(80, 30), leadAt(40, 90), leadAt(10, 60)]),
    );

    const result = await servicesEngineService.getProviderLeadResponsePerformance(44);

    expect(result.measuredLeads).toBe(3);
    expect(result.medianResponseSeconds).toBe(3600);
    expect(result.sampleReady).toBe(true);
    expect(result.windowDays).toBe(SERVICE_LEAD_RESPONSE_WINDOW_DAYS);
  });

  it('returns an unmeasured sample when the provider has no response events', async () => {
    getDbMock.mockResolvedValue(makeFakeQueryDb([]));

    const result = await servicesEngineService.getProviderLeadResponsePerformance(44);

    expect(result.measuredLeads).toBe(0);
    expect(result.sampleReady).toBe(false);
  });

  it('filters leads in SQL inclusively at 90 days and keeps the same median', async () => {
    const nowMs = Date.UTC(2026, 10, 3, 12, 0, 0, 0);
    const sinceMs = nowMs - SERVICE_LEAD_RESPONSE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    const responseAfter = (createdAtMs: number, minutes: number) =>
      new Date(createdAtMs + minutes * 60 * 1000).toISOString();
    const rows = [
      row(1, new Date(sinceMs).toISOString(), responseAfter(sinceMs, 10)),
      row(
        2,
        new Date(nowMs - 10 * 24 * 60 * 60 * 1000).toISOString(),
        responseAfter(nowMs - 10 * 24 * 60 * 60 * 1000, 20),
      ),
      row(
        3,
        new Date(nowMs - 24 * 60 * 60 * 1000).toISOString(),
        responseAfter(nowMs - 24 * 60 * 60 * 1000, 40),
      ),
      row(4, new Date(sinceMs - 1).toISOString(), responseAfter(sinceMs - 1, 120)),
      row(5, new Date(nowMs - 2 * 24 * 60 * 60 * 1000).toISOString(), null),
    ];
    const whereQueries: Array<{ sql: string; params: unknown[] }> = [];
    vi.spyOn(Date, 'now').mockReturnValue(nowMs);
    getDbMock.mockResolvedValue(makeFakeQueryDb(rows, query => whereQueries.push(query)));

    const result = await servicesEngineService.getProviderLeadResponsePerformance(44);
    const unchangedReference = computeLeadResponsePerformance(
      rows.filter(lead => new Date(lead.createdAt).getTime() >= sinceMs),
      SERVICE_LEAD_RESPONSE_WINDOW_DAYS,
    );

    expect(whereQueries).toHaveLength(1);
    expect(whereQueries[0].sql).toContain('`service_leads`.`provider_id` = ?');
    expect(whereQueries[0].sql).toContain('`service_leads`.`created_at` >= ?');
    expect(whereQueries[0].params).toContain(44);
    const sqlWindowStart = whereQueries[0].params.find(
      (param): param is string => typeof param === 'string' && Number.isFinite(Date.parse(param)),
    );
    expect(sqlWindowStart).toBe(new Date(sinceMs).toISOString());
    expect(result).toEqual(unchangedReference);
    expect(result).toMatchObject({
      measuredLeads: 3,
      medianResponseSeconds: 1200,
      sampleReady: true,
    });
  });
});
