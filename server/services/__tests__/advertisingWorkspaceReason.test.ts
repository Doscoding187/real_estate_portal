import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  contexts: [] as unknown[],
  membership: null as unknown,
  /** Queued results for db.select()...limit() calls, in order. */
  rows: [] as unknown[][],
}));

vi.mock('../../db', () => {
  const chain = (): any => {
    const link: any = new Proxy(() => undefined, {
      get: (_t, key) => {
        if (key === 'then') return undefined;
        if (key === 'limit') return () => Promise.resolve(state.rows.shift() ?? []);
        return () => link;
      },
    });
    return link;
  };
  return { getDb: async () => ({ select: () => chain(), transaction: vi.fn() }) };
});
vi.mock('../advertisingOwnerAccess', async importOriginal => ({
  ...(await importOriginal<typeof import('../advertisingOwnerAccess')>()),
  resolveAdvertisingContexts: async () => state.contexts,
}));
vi.mock('../agencyMembershipService', () => ({
  resolveCurrentAgencyMembershipForAgent: async () => state.membership,
}));

import { getAdvertisingWorkspaceContext } from '../locationBillboardService';

beforeEach(() => {
  state.contexts = [];
  state.membership = null;
  state.rows = [];
});

describe('workspace.context reason', () => {
  it('explains an agency-managed agent with the agency name', async () => {
    state.membership = { agencyId: 9 };
    state.rows = [[{ id: 4 }], [{ name: 'Acme Realty' }]];
    const result = await getAdvertisingWorkspaceContext({ user: { id: 1, role: 'agent' } });
    expect(result).toEqual({ contexts: [], reason: 'agency_managed', agencyName: 'Acme Realty' });
  });

  it('says no business profile when there is nothing to advertise for', async () => {
    state.rows = [[]];
    const agent = await getAdvertisingWorkspaceContext({ user: { id: 1, role: 'agent' } });
    expect(agent).toMatchObject({ contexts: [], reason: 'no_business_profile' });
    const visitor = await getAdvertisingWorkspaceContext({ user: { id: 2, role: 'visitor' } });
    expect(visitor).toMatchObject({ reason: 'no_business_profile' });
  });

  it('says not eligible when every context is unapproved, and null when one is eligible', async () => {
    state.contexts = [{ kind: 'agent', ownerId: 4, userId: 1, label: 'A', eligible: false }];
    state.rows = [[]];
    expect(await getAdvertisingWorkspaceContext({ user: { id: 1, role: 'agent' } })).toMatchObject({
      reason: 'not_eligible',
    });

    state.contexts = [{ kind: 'agent', ownerId: 4, userId: 1, label: 'A', eligible: true }];
    state.rows = [[]];
    expect(await getAdvertisingWorkspaceContext({ user: { id: 1, role: 'agent' } })).toMatchObject({
      reason: null,
    });
  });
});
