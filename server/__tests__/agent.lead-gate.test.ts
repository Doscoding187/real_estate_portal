import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockEntitlements, mockGetDb } = vi.hoisted(() => ({
  mockEntitlements: vi.fn(),
  mockGetDb: vi.fn(),
}));

vi.mock('../_core/auditLog', () => ({ logAudit: vi.fn() }));
vi.mock('../services/agentOsEventService', () => ({ recordAgentOsEvent: vi.fn() }));
vi.mock('../services/agencyMembershipService', () => ({
  resolveCurrentAgencyMembershipForAgent: vi.fn().mockResolvedValue(null),
}));
vi.mock('../db', () => ({ getDb: mockGetDb }));
vi.mock('../services/agentEntitlementService', () => ({
  getAgentEntitlementsForUserId: mockEntitlements,
}));

import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { agentRouter } from '../agentRouter';
import { AGENT_LEADS_LOCKED_MESSAGE } from '../services/agentLeadAccessGate';

const GATED = [
  'getLeadsPipeline',
  'moveLeadToStage',
  'getMyLeads',
  'getMyFollowUps',
  'setLeadFollowUp',
  'completeLeadFollowUp',
  'recordLeadContactAttempt',
  'updateLeadStatus',
  'getLeadOfferReadiness',
  'setLeadOfferReadiness',
  'addLeadActivity',
  'getLeadActivities',
  'getLeadResponseSummary',
  'getMyShowings',
  'bookShowing',
  'updateShowingStatus',
  'getMyCommissions',
  'exportCommissionsCSV',
  'getPerformanceAnalytics',
] as const;

function caller(role: string) {
  return agentRouter.createCaller({
    user: { id: 55, role, email: 'a@example.com' } as any,
    req: {} as any,
    res: {} as any,
    requestId: 'test',
  } as any) as any;
}

describe('agent lead and showing procedures are gated server-side (D2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetDb.mockResolvedValue(null);
  });

  const LIST_ENDPOINTS = [
    'getLeadsPipeline',
    'getMyLeads',
    'getMyFollowUps',
    'getMyShowings',
    'getMyCommissions',
  ] as const;
  const REFUSING = GATED.filter(name => !(LIST_ENDPOINTS as readonly string[]).includes(name));

  it.each(REFUSING)('%s refuses an unpaid agent', async name => {
    mockEntitlements.mockResolvedValue({ hasCommercialAccess: false, canAccessExistingLeads: true });
    await expect(caller('agent')[name]({})).rejects.toMatchObject({
      code: 'FORBIDDEN',
      message: AGENT_LEADS_LOCKED_MESSAGE,
    });
  });

  it.each(LIST_ENDPOINTS)('%s returns an empty result (no error, no DB read) for an unpaid agent', async name => {
    mockEntitlements.mockResolvedValue({ hasCommercialAccess: false, canAccessExistingLeads: true });
    mockGetDb.mockRejectedValue(new Error('must not reach the database'));
    const result = await caller('agent')[name]({});
    if (name === 'getLeadsPipeline') {
      expect(Object.values(result).every(column => (column as unknown[]).length === 0)).toBe(true);
      expect(Object.keys(result)).toContain('new');
    } else {
      expect(result).toEqual([]);
    }
  });

  it.each(LIST_ENDPOINTS)(
    '%s still refuses (not empty) when custody is denied for a non-commercial reason, e.g. a suspended member',
    async name => {
      mockEntitlements.mockResolvedValue({ hasCommercialAccess: false, canAccessExistingLeads: false });
      await expect(caller('agent')[name]({})).rejects.toMatchObject({
        code: 'FORBIDDEN',
        message: AGENT_LEADS_LOCKED_MESSAGE,
      });
    },
  );

  // Valid inputs, so input validation passes and the handler body runs. The mocked
  // downstream database rejects with a sentinel: seeing exactly that sentinel proves
  // the gate OPENED and the handler reached its first database call.
  const SENTINEL = 'SENTINEL_HANDLER_REACHED_DB';
  const VALID_INPUT: Record<string, unknown> = {
    getLeadsPipeline: {},
    moveLeadToStage: { leadId: 1, targetStage: 'contacted' },
    getMyLeads: {},
    getMyFollowUps: {},
    setLeadFollowUp: { leadId: 1, nextFollowUp: '2026-12-01' },
    completeLeadFollowUp: { leadId: 1, note: 'done', expectedNextFollowUp: '2026-12-01T10:00:00Z' },
    recordLeadContactAttempt: {
      leadId: 1,
      channel: 'call',
      outcome: 'reached',
      summary: 'spoke',
      nextAction: 'send info',
    },
    updateLeadStatus: { leadId: 1, status: 'contacted' },
    getLeadOfferReadiness: { leadId: 1 },
    setLeadOfferReadiness: {
      leadId: 1,
      readiness: { viewingCompleted: true, feedbackLogged: true, affordabilityConfirmed: true },
    },
    addLeadActivity: { leadId: 1, activityType: 'note', description: 'x' },
    getLeadActivities: { leadId: 1 },
    getLeadResponseSummary: undefined,
    getMyShowings: {},
    bookShowing: { listingId: 1, scheduledAt: '2026-12-01T10:00:00Z', visitorName: 'Visitor' },
    updateShowingStatus: { showingId: 1, status: 'completed' },
    getMyCommissions: {},
    exportCommissionsCSV: {},
    getPerformanceAnalytics: {},
  };

  async function reachesHandler(role: string, name: string) {
    mockGetDb.mockRejectedValue(new Error(SENTINEL));
    await expect(caller(role)[name](VALID_INPUT[name])).rejects.toThrow(SENTINEL);
  }

  it.each(GATED)('%s opens for a paid agent and reaches the handler', async name => {
    mockEntitlements.mockResolvedValue({ hasCommercialAccess: true, canAccessExistingLeads: true });
    await reachesHandler('agent', name);
    expect(mockEntitlements).toHaveBeenCalledTimes(1);
  });

  it.each(['agency_admin', 'super_admin'])('%s opens without an entitlement lookup', async role => {
    for (const name of GATED) {
      await reachesHandler(role, name);
    }
    expect(mockEntitlements).not.toHaveBeenCalled();
  });

  it('a paid agent actually receives a returned value from getLeadResponseSummary', async () => {
    mockEntitlements.mockResolvedValue({ hasCommercialAccess: true, canAccessExistingLeads: true });
    const chain: any = {
      from: () => chain,
      where: () => chain,
      limit: async () => [],
      then: (resolve: any) => resolve([]),
    };
    mockGetDb.mockResolvedValue({ select: () => chain });
    await expect(caller('agent').getLeadResponseSummary()).resolves.toMatchObject({
      windowDays: 30,
      totalLeads: 0,
    });
  });

  it('getDashboardStats stays open and zeroes lead figures for a locked agent with an approved profile', async () => {
    const expected = { newLeadsThisWeek: 0, showingsToday: 0, commissionsPending: 0 };
    mockEntitlements.mockResolvedValue({
      hasCommercialAccess: false,
      canAccessExistingLeads: true,
    });
    const tableOf = (table: any) => {
      const sym = Object.getOwnPropertySymbols(table).find(x => String(x).includes('BaseName'));
      return String((sym && table[sym]) || '');
    };
    mockGetDb.mockResolvedValue({
      select: () => {
        let name = '';
        const rows = () =>
          name === 'agents' ? [{ id: 7, userId: 55, status: 'approved', agencyId: null }] : [{ count: 3, total: 9 }];
        const chain: any = {
          from: (t: any) => {
            name = tableOf(t);
            return chain;
          },
          where: () => chain,
          limit: async () => rows(),
          then: (resolve: any) => resolve(rows()),
        };
        return chain;
      },
    });
    const stats = await caller('agent').getDashboardStats();
    expect(stats).toMatchObject(expected);
    expect(stats.activeListings).toBe(3);
  });

  it.each([
    [false, true],
    [true, false],
  ])(
    'getUnreadNotificationCount (unlocked=%s) excludes gated types: %s',
    async (unlocked, excludes) => {
      mockEntitlements.mockResolvedValue({
        hasCommercialAccess: unlocked,
        canAccessExistingLeads: true,
      });
      let predicate: any = null;
      mockGetDb.mockResolvedValue({
        select: () => {
          const chain: any = {
            from: () => chain,
            where: async (p: any) => {
              predicate = p;
              return [{ count: 2 }];
            },
          };
          return chain;
        },
      });
      await expect(caller('agent').getUnreadNotificationCount()).resolves.toEqual({ count: 2 });
      const compiled = new MySqlDialect().sqlToQuery(predicate);
      expect(compiled.sql.includes('not in')).toBe(excludes);
      for (const type of ['lead_assigned', 'showing_scheduled', 'offer_received']) {
        expect(compiled.params.includes(type)).toBe(excludes);
      }
    },
  );
});

describe('completing a scheduled CRM follow-up', () => {
  function prepareWrite(matches: number) {
    mockEntitlements.mockResolvedValue({ hasCommercialAccess: true, canAccessExistingLeads: true });
    const where = vi.fn().mockResolvedValue([{ affectedRows: matches }]);
    const values = vi.fn();
    const set = vi.fn().mockReturnValue({ where });
    const tx = {
      update: () => ({ set }),
      insert: () => ({ values }),
    };
    const limit = vi.fn()
      .mockResolvedValueOnce([{ id: 7, userId: 55, status: 'approved', agencyId: null }])
      .mockResolvedValueOnce([{ id: 12, agentId: 7, status: 'contacted', nextFollowUp: '2026-12-01 10:00:00' }]);
    mockGetDb.mockResolvedValue({
      select: () => ({ from: () => ({ where: () => ({ limit }) }) }),
      transaction: (run: (transaction: typeof tx) => Promise<void>) => run(tx),
    });
    return { where, values, set };
  }

  it('leaves the current follow-up alone when logging an unrelated contact attempt', async () => {
    const { set } = prepareWrite(1);
    await caller('agent').recordLeadContactAttempt({
      leadId: 12, channel: 'call', outcome: 'no_answer', summary: 'No answer', nextAction: 'Call back',
    });
    expect(set).toHaveBeenCalledOnce();
    expect(set.mock.calls[0][0]).not.toHaveProperty('nextFollowUp');
  });

  it('keeps the full scheduled note in history and limits its next-action summary', async () => {
    const { set, values } = prepareWrite(1);
    const note = 'A'.repeat(320);
    await caller('agent').setLeadFollowUp({leadId:12, nextFollowUp:'2026-12-02T10:00:00.000Z', note});
    expect(set.mock.calls[0][0].nextAction).toHaveLength(255);
    expect(values.mock.calls[0][0].description).toContain(note);
  });

  it.each([0, 1])('checks the original time and custody in the write (%i matches)', async matches => {
    const { where, values } = prepareWrite(matches);
    const result = caller('agent').completeLeadFollowUp({
      leadId: 12, note: 'Viewing confirmed', expectedNextFollowUp: '2026-12-01T10:00:00.000Z',
    });
    if (matches) {
      await expect(result).resolves.toEqual({ success: true });
      expect(values).toHaveBeenCalledOnce();
      expect(values).toHaveBeenCalledWith(expect.objectContaining({ leadId: 12, userId: 55 }));
    } else {
      await expect(result).rejects.toMatchObject({ code: 'CONFLICT' });
      expect(values).not.toHaveBeenCalled();
    }
    const compiled = new MySqlDialect().sqlToQuery(where.mock.calls[0][0]);
    expect(compiled.sql).toContain('`nextFollowUp` = ?');
    expect(compiled.sql).toContain('not in');
    expect(compiled.sql).toContain('is null');
    expect(compiled.params).toEqual(expect.arrayContaining([12, 7, '2026-12-01 10:00:00']));
  });
});
