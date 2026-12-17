import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockLoadCanonicalPlaceSearchProjection, mockResolveCanonicalAgentAreas } = vi.hoisted(
  () => ({
    mockLoadCanonicalPlaceSearchProjection: vi.fn(),
    mockResolveCanonicalAgentAreas: vi.fn(),
  }),
);

vi.mock('../canonicalPlaceSearchService', () => ({
  loadCanonicalPlaceSearchProjection: mockLoadCanonicalPlaceSearchProjection,
}));

vi.mock('../agentPublicProfileService', () => ({
  resolveCanonicalAgentAreas: mockResolveCanonicalAgentAreas,
}));

vi.mock('../planAccessService', () => ({
  isPaidMvpLaunchAccessSubscriptionEntitled: (
    subscription: { status: string; currentPeriodEnd: string },
    plan: { name: string },
    ownerType: string,
  ) =>
    subscription.status === 'active' &&
    plan.name === `${ownerType}_launch_access` &&
    new Date(subscription.currentPeriodEnd).getTime() > Date.now(),
}));

import {
  agencyServiceAreas,
  agencyServices,
  agencySpecialisations,
  agencies,
} from '../../../drizzle/schema';
import {
  getAgencyDiscoverySettings,
  saveAgencyDiscoverySettings,
  validateCanonicalServiceAreas,
} from '../agencyDiscoveryManagementService';

const PLACE_SANDTON = 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa';
const PLACE_BRYANSTON = 'pl-place-01-bbbbbbbbbbbbbbbbbbbbbbbb';

function agencyRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 601,
    slug: 'northline-realty',
    name: 'Northline Realty',
    description: 'Boutique agency',
    logo: 'https://cdn.example.test/logo.png',
    website: 'https://northline.example.test',
    email: 'hello@northline.example.test',
    phone: '+27110000000',
    city: 'Johannesburg',
    province: 'Gauteng',
    isVerified: 1,
    discoveryCoverageState: 'unconfigured',
    ...overrides,
  };
}

function entitlement(ownerId: number, active = true) {
  return {
    subscription: {
      ownerId,
      status: active ? 'active' : 'expired',
      currentPeriodEnd: active ? '2099-01-01 00:00:00' : '2000-01-01 00:00:00',
    },
    plan: { name: 'agency_launch_access' },
  };
}

function makeFakeDb(selectResults: unknown[][], options: { withTransaction?: boolean } = {}) {
  const queue = [...selectResults];
  const txOps: Array<Record<string, unknown>> = [];
  const makeSelect = (): any => {
    let consumed = false;
    const run = async () => {
      if (consumed) return [];
      consumed = true;
      return queue.shift() ?? [];
    };
    const query: any = {
      from: () => query,
      innerJoin: () => query,
      leftJoin: () => query,
      where: () => query,
      orderBy: () => query,
      limit: () => run(),
      then: (resolve: any, reject: any) => run().then(resolve, reject),
    };
    return query;
  };
  const tx = {
    update: vi.fn((table: unknown) => {
      txOps.push({ op: 'update', table });
      return {
        set: vi.fn((values: Record<string, unknown>) => {
          txOps.push({ op: 'set', table, values });
          return { where: vi.fn(async () => undefined) };
        }),
      };
    }),
    delete: vi.fn((table: unknown) => {
      txOps.push({ op: 'delete', table });
      return { where: vi.fn(async () => undefined) };
    }),
    insert: vi.fn((table: unknown) => {
      txOps.push({ op: 'insert', table });
      return {
        values: vi.fn(async (values: unknown) => {
          txOps.push({ op: 'values', table, values });
        }),
      };
    }),
  };
  const db: any = {
    select: vi.fn(() => makeSelect()),
    txOps,
  };
  if (options.withTransaction !== false) {
    db.transaction = vi.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) =>
      callback(tx),
    );
  }
  return db;
}

const validProfile = {
  name: 'Northline Realty',
  description: 'Boutique agency',
  logoUrl: null,
  website: 'https://northline.example.test',
  email: 'hello@northline.example.test',
  phone: '+27110000000',
  city: 'Johannesburg',
  province: 'Gauteng',
};

function saveInput(overrides: Record<string, unknown> = {}) {
  return {
    profile: validProfile,
    coverage: { mode: 'declared' as const, canonicalPlaceIds: [PLACE_SANDTON] },
    services: ['property_sales'] as const,
    propertySpecialisations: ['residential_property'] as const,
    ...overrides,
  } as any;
}

describe('agencyDiscoveryManagementService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoadCanonicalPlaceSearchProjection.mockImplementation(
      async (_db: unknown, options: any) => ({
        executions: new Map(options.placeIds.map((id: string) => [id, { placeId: id }])),
        labels: new Map(options.placeIds.map((id: string) => [id, { label: 'Approved place' }])),
      }),
    );
    mockResolveCanonicalAgentAreas.mockImplementation(async (_db: unknown, areas: any[]) =>
      areas.map(area => ({
        canonicalPlaceId: area.canonicalPlaceId,
        name:
          area.canonicalPlaceId === PLACE_SANDTON
            ? 'Sandton, Johannesburg, Gauteng'
            : 'Bryanston, Johannesburg, Gauteng',
        type: 'suburb',
        url: '/gauteng/johannesburg/sandton',
      })),
    );
  });

  it('validates canonical place identifiers and rejects malformed or unadmitted places', async () => {
    await expect(validateCanonicalServiceAreas({}, ['sandton'])).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    mockLoadCanonicalPlaceSearchProjection.mockResolvedValueOnce({
      executions: new Map(),
      labels: new Map(),
    });
    await expect(validateCanonicalServiceAreas({}, [PLACE_SANDTON])).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(mockLoadCanonicalPlaceSearchProjection).toHaveBeenCalledWith(expect.anything(), {
      placeIds: [PLACE_SANDTON],
    });
    await expect(validateCanonicalServiceAreas({}, [])).resolves.toEqual([]);
    await expect(
      validateCanonicalServiceAreas({}, [PLACE_SANDTON, PLACE_SANDTON]),
    ).resolves.toEqual([PLACE_SANDTON]);
  });

  it('reads unconfigured coverage as team-derived and exposes public visibility requirements', async () => {
    const db = makeFakeDb([
      [agencyRow({ isVerified: 0, discoveryCoverageState: 'unconfigured' })],
      [entitlement(601, false)],
      [],
      [],
      [],
    ]);

    const settings = await getAgencyDiscoverySettings(db, 601);

    expect(settings.coverageMode).toBe('team_derived');
    expect(settings.serviceAreas).toEqual([]);
    expect(settings.publicProfile).toMatchObject({
      eligible: false,
      isVerified: false,
      hasActivePaidEntitlement: false,
    });
    expect(settings.publicProfile.requirements).toEqual(
      expect.arrayContaining([
        'Agency verification is required before public visibility.',
        'Active Agency Launch Access is required before public visibility.',
      ]),
    );
    expect(settings.publicProfile.requirements).not.toContain(
      'A public agency name and slug are required.',
    );
    expect(mockResolveCanonicalAgentAreas).not.toHaveBeenCalled();

    const missingIdentityDb = makeFakeDb([
      [agencyRow({ isVerified: 0, slug: '   ', discoveryCoverageState: 'unconfigured' })],
      [entitlement(601, false)],
      [],
      [],
      [],
    ]);
    const missingIdentity = await getAgencyDiscoverySettings(missingIdentityDb, 601);
    expect(missingIdentity.publicProfile.requirements).toContain(
      'A public agency name and slug are required.',
    );
  });

  it('reads configured declarations including an explicitly cleared empty coverage list', async () => {
    const clearedDb = makeFakeDb([
      [agencyRow({ discoveryCoverageState: 'configured' })],
      [entitlement(601)],
      [],
      [],
      [],
    ]);
    const cleared = await getAgencyDiscoverySettings(clearedDb, 601);
    expect(cleared.coverageMode).toBe('declared');
    expect(cleared.serviceAreas).toEqual([]);
    expect(cleared.publicProfile.eligible).toBe(true);

    const populatedDb = makeFakeDb([
      [agencyRow({ discoveryCoverageState: 'configured' })],
      [entitlement(601)],
      [{ canonicalPlaceId: PLACE_SANDTON }],
      [{ serviceKey: 'property_valuations' }, { serviceKey: 'property_sales' }],
      [{ specialisationKey: 'residential_property' }],
    ]);
    const populated = await getAgencyDiscoverySettings(populatedDb, 601);
    expect(populated.coverageMode).toBe('declared');
    expect(populated.serviceAreas).toEqual([
      expect.objectContaining({
        canonicalPlaceId: PLACE_SANDTON,
        name: 'Sandton, Johannesburg, Gauteng',
      }),
    ]);
    expect(populated.services).toEqual(['property_sales', 'property_valuations']);
    expect(populated.propertySpecialisations).toEqual(['residential_property']);
  });

  it('saves profile and declarations atomically, replacing rows and preserving configured clear state', async () => {
    const db = makeFakeDb([[{ id: 601 }]], { withTransaction: true });
    await expect(
      saveAgencyDiscoverySettings(db, 601, {
        profile: { ...validProfile, email: ' HELLO@EXAMPLE.TEST ' },
        coverage: { mode: 'declared', canonicalPlaceIds: [PLACE_SANDTON, PLACE_BRYANSTON] },
        services: ['property_sales', 'rentals_and_letting'],
        propertySpecialisations: ['residential_property'],
      }),
    ).resolves.toEqual({ success: true });

    expect(db.transaction).toHaveBeenCalledTimes(1);
    const update = db.txOps.find((op: any) => op.op === 'set');
    expect(update?.values).toMatchObject({
      name: 'Northline Realty',
      email: 'hello@example.test',
      discoveryCoverageState: 'configured',
    });
    const valuesOps = db.txOps.filter((op: any) => op.op === 'values');
    expect(valuesOps.find((op: any) => op.table === agencyServiceAreas)?.values).toEqual([
      { agencyId: 601, canonicalPlaceId: PLACE_SANDTON },
      { agencyId: 601, canonicalPlaceId: PLACE_BRYANSTON },
    ]);
    expect(
      (valuesOps.find((op: any) => op.table === agencyServices)?.values as any[])?.map(
        value => value.serviceKey,
      ),
    ).toEqual(['property_sales', 'rentals_and_letting']);
    expect(
      (valuesOps.find((op: any) => op.table === agencySpecialisations)?.values as any[])?.map(
        value => value.specialisationKey,
      ),
    ).toEqual(['residential_property']);
  });

  it('persists deliberate clearing as configured with no service area rows', async () => {
    const db = makeFakeDb([[{ id: 601 }]]);
    await saveAgencyDiscoverySettings(
      db,
      601,
      saveInput({
        coverage: { mode: 'declared', canonicalPlaceIds: [] },
        services: [],
        propertySpecialisations: [],
      }),
    );
    const update = db.txOps.find((op: any) => op.op === 'set');
    expect(update?.values).toMatchObject({ discoveryCoverageState: 'configured' });
    expect(db.txOps.some((op: any) => op.op === 'values')).toBe(false);
    expect(db.txOps.filter((op: any) => op.op === 'delete')).toHaveLength(3);
    expect(db.txOps.filter((op: any) => op.op === 'delete').map((op: any) => op.table)).toEqual([
      agencyServiceAreas,
      agencyServices,
      agencySpecialisations,
    ]);
  });

  it('persists switching back to team-derived fallback as unconfigured and removes stale rows', async () => {
    const db = makeFakeDb([[{ id: 601 }]]);
    await saveAgencyDiscoverySettings(
      db,
      601,
      saveInput({ coverage: { mode: 'team_derived', canonicalPlaceIds: [] } }),
    );
    const update = db.txOps.find((op: any) => op.op === 'set');
    expect(update?.values).toMatchObject({ discoveryCoverageState: 'unconfigured' });
    expect(db.txOps.filter((op: any) => op.op === 'delete')).toHaveLength(3);
  });

  it('rejects ambiguous coverage and invalid catalogue/profile inputs without writing', async () => {
    const noTxDb = makeFakeDb([]);
    await expect(
      saveAgencyDiscoverySettings(
        noTxDb,
        601,
        saveInput({ coverage: { mode: 'team_derived', canonicalPlaceIds: [PLACE_SANDTON] } }),
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      saveAgencyDiscoverySettings(noTxDb, 601, saveInput({ services: ['not_a_service'] })),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      saveAgencyDiscoverySettings(
        noTxDb,
        601,
        saveInput({ profile: { ...validProfile, website: 'javascript:alert(1)' } }),
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      saveAgencyDiscoverySettings(
        noTxDb,
        601,
        saveInput({ profile: { ...validProfile, email: 'not-an-email' } }),
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(noTxDb.transaction).not.toHaveBeenCalled();
    expect(noTxDb.txOps).toHaveLength(0);
  });

  it('fails closed when the transactional connection is unavailable', async () => {
    const db = makeFakeDb([[{ id: 601 }]], { withTransaction: false });
    await expect(saveAgencyDiscoverySettings(db, 601, saveInput())).rejects.toMatchObject({
      code: 'INTERNAL_SERVER_ERROR',
    });
  });
});
