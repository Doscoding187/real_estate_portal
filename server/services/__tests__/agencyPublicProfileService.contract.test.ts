import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockLoadEnquiryEligibleAgentIds,
  mockResolvePublicPropertyEligibilities,
  mockResolveCanonicalAgentAreas,
  mockLoadCanonicalPlaceSearchProjection,
  mockCanonicalPlaceSearchMembers,
  mockToPublicPropertyDetailDto,
} = vi.hoisted(() => ({
  mockLoadEnquiryEligibleAgentIds: vi.fn(),
  mockResolvePublicPropertyEligibilities: vi.fn(),
  mockResolveCanonicalAgentAreas: vi.fn(),
  mockLoadCanonicalPlaceSearchProjection: vi.fn(),
  mockCanonicalPlaceSearchMembers: vi.fn(),
  mockToPublicPropertyDetailDto: vi.fn(),
}));

vi.mock('../agentPublicProfileService', () => ({
  buildAgentPublicSlug: ({ id, slug }: { id: number; slug?: string | null }) =>
    slug?.trim() || `agent-${id}`,
  resolveCanonicalAgentAreas: mockResolveCanonicalAgentAreas,
}));

vi.mock('../publicPropertyEligibilityService', () => ({
  loadEnquiryEligibleAgentIds: mockLoadEnquiryEligibleAgentIds,
  resolvePublicPropertyEligibilities: mockResolvePublicPropertyEligibilities,
}));

vi.mock('../canonicalPlaceSearchService', () => ({
  loadCanonicalPlaceSearchProjection: mockLoadCanonicalPlaceSearchProjection,
  canonicalPlaceSearchMembers: mockCanonicalPlaceSearchMembers,
}));

vi.mock('../publicPropertyDto', () => ({
  toPublicPropertyDetailDto: mockToPublicPropertyDetailDto,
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
  findPublicAgencyBrandingBySlug,
  findPublicAgencyBySlug,
  findPublicAgencyIdBySlug,
  listPublicAgencies,
  listPublicInventoryLocationsForAgency,
  pagePublicInventoryForAgency,
} from '../agencyPublicProfileService';

const PLACE_SANDTON = 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa';
const PLACE_CAPE_TOWN = 'pl-place-01-bbbbbbbbbbbbbbbbbbbbbbbb';

function makeFakeDb(results: unknown[][]) {
  const queue = [...results];
  const projections: unknown[] = [];
  const makeQuery = (): any => {
    let consumed = false;
    const run = async () => {
      if (consumed) return [];
      consumed = true;
      if (!queue.length) throw new Error('Unexpected database query');
      return queue.shift();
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
  return {
    db: {
      select: vi.fn((projection?: unknown) => {
        projections.push(projection);
        return makeQuery();
      }),
    },
    projections,
    remaining: () => queue.length,
  };
}

function agencyRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    slug: 'northline-realty',
    name: 'Northline Realty',
    description: 'Boutique residential agency',
    logo: 'https://cdn.example.test/northline.png',
    city: 'Johannesburg',
    province: 'Gauteng',
    website: 'https://northline.example.test',
    email: 'hello@northline.example.test',
    phone: '+27110000000',
    isVerified: 1,
    createdAt: '2024-06-01 10:00:00',
    discoveryCoverageState: 'unconfigured',
    subscriptionPlan: 'legacy_should_not_leak',
    subscriptionStatus: 'active',
    stripeCustomerId: 'cus_secret_should_not_leak',
    billingEmail: 'billing@northline.example.test',
    ...overrides,
  };
}

function subscriptionRow(ownerId: number, active = true) {
  return {
    subscription: {
      ownerId,
      status: active ? 'active' : 'expired',
      currentPeriodEnd: active ? '2099-01-01 00:00:00' : '2000-01-01 00:00:00',
    },
    plan: { name: 'agency_launch_access' },
  };
}

function declarationBatches(
  areas: Array<Record<string, unknown>> = [],
  services: Array<Record<string, unknown>> = [],
  specialisations: Array<Record<string, unknown>> = [],
) {
  return [[...areas], [...services], [...specialisations]];
}

function member(agentId: number, overrides: Record<string, unknown> = {}) {
  return {
    agencyId: 1,
    membershipStatus: 'active',
    effectiveFrom: null,
    effectiveTo: null,
    agentId,
    userId: 700 + agentId,
    agentStatus: 'approved',
    agentSlug: null,
    firstName: 'Agent',
    lastName: String(agentId),
    displayName: null,
    profileImage: null,
    role: 'agent',
    specialization: null,
    areasServed: null,
    isVerified: 1,
    ...overrides,
  };
}

function coverage(placeId: string, label: string) {
  return JSON.stringify([{ canonicalPlaceId: placeId, label }]);
}

function resolution(id: number, agencyId: number, canonicalPlaceId?: string) {
  return {
    property: { id, canonicalPlaceId: canonicalPlaceId ?? PLACE_SANDTON },
    publicIdentity: { agencyId },
  };
}

describe('agencyPublicProfileService public eligibility and projection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoadEnquiryEligibleAgentIds.mockResolvedValue(new Set());
    mockCanonicalPlaceSearchMembers.mockImplementation(
      (execution: { placeId?: string }, projection: { labels?: Map<string, unknown> }) =>
        execution?.placeId && projection?.labels?.has(execution.placeId) ? [execution.placeId] : [],
    );
    mockResolveCanonicalAgentAreas.mockImplementation(async (_db: unknown, areas: any[]) =>
      areas.map(area => ({
        canonicalPlaceId: area.canonicalPlaceId,
        name: area.label,
        type: 'suburb',
        url: null,
      })),
    );
    mockToPublicPropertyDetailDto.mockImplementation((item: any) => ({
      property: { id: item.property.id, title: `Property ${item.property.id}` },
    }));
  });

  afterEach(() => {
    delete process.env.PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_PRODUCT_KEYS;
  });

  it('lists only verified, currently entitled agencies and exposes no raw commercial columns', async () => {
    const fake = makeFakeDb([
      [
        agencyRow(),
        agencyRow({ id: 2, slug: 'dormant-realty', name: 'Dormant Realty' }),
        agencyRow({ id: 3, slug: '   ', name: 'Missing Slug' }),
      ],
      [subscriptionRow(1), subscriptionRow(2, false)],
      [member(101, { areasServed: coverage(PLACE_SANDTON, 'Sandton') })],
      ...declarationBatches(),
    ]);
    mockLoadEnquiryEligibleAgentIds.mockResolvedValue(new Set([101]));

    const cards = await listPublicAgencies(fake.db);

    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      id: 1,
      slug: 'northline-realty',
      name: 'Northline Realty',
      acceptingEnquiries: true,
      agentCount: 1,
      coverageSource: 'team_derived',
      coverageAreas: [{ canonicalPlaceId: PLACE_SANDTON, label: 'Sandton' }],
      services: [],
      propertySpecialisations: [],
    });
    expect(Object.keys(cards[0]).sort()).toEqual(
      [
        'acceptingEnquiries',
        'agentCount',
        'city',
        'coverageAreas',
        'coverageSource',
        'description',
        'id',
        'isVerified',
        'joinedAt',
        'logoUrl',
        'name',
        'propertySpecialisations',
        'province',
        'services',
        'slug',
      ].sort(),
    );
    expect(JSON.stringify(cards)).not.toContain('legacy_should_not_leak');
    expect(JSON.stringify(cards)).not.toContain('cus_secret_should_not_leak');
    expect(JSON.stringify(cards)).not.toContain('billing@');
    expect(Object.keys(fake.projections[0] as object)).not.toContain('subscriptionStatus');
    expect(Object.keys(fake.projections[0] as object)).not.toContain('subscriptionPlan');
    expect(fake.remaining()).toBe(0);
  });

  it('includes an eligible agency with no team members and no listing lookups', async () => {
    const fake = makeFakeDb([[agencyRow()], [subscriptionRow(1)], [], ...declarationBatches()]);
    const cards = await listPublicAgencies(fake.db);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      agentCount: 0,
      coverageSource: 'team_derived',
      coverageAreas: [],
      services: [],
      propertySpecialisations: [],
    });
    expect(fake.remaining()).toBe(0);
  });

  it('excludes unverified or incomplete agencies from public discovery', async () => {
    const unverified = makeFakeDb([[agencyRow({ isVerified: 0 })], [subscriptionRow(1)]]);
    await expect(listPublicAgencies(unverified.db)).resolves.toEqual([]);
    const blankSlug = makeFakeDb([[agencyRow({ slug: '   ' })], [subscriptionRow(1)]]);
    await expect(listPublicAgencies(blankSlug.db)).resolves.toEqual([]);
    const blankName = makeFakeDb([[agencyRow({ name: '   ' })], [subscriptionRow(1)]]);
    await expect(listPublicAgencies(blankName.db)).resolves.toEqual([]);
  });

  it('normalizes team-derived discovery coverage through canonical place admission', async () => {
    mockResolveCanonicalAgentAreas.mockImplementationOnce(async (_db: unknown, areas: any[]) =>
      areas.map(area => ({
        canonicalPlaceId: area.canonicalPlaceId,
        name:
          area.canonicalPlaceId === PLACE_SANDTON
            ? 'Sandton, Johannesburg, Gauteng'
            : 'Cape Town, Western Cape',
        type: area.canonicalPlaceId === PLACE_SANDTON ? 'suburb' : null,
        url: null,
      })),
    );
    const fake = makeFakeDb([
      [agencyRow()],
      [subscriptionRow(1)],
      [
        member(101, { areasServed: coverage(PLACE_SANDTON, 'Stale Sandton label') }),
        member(102, { areasServed: coverage(PLACE_CAPE_TOWN, 'Unadmitted Cape Town') }),
      ],
      ...declarationBatches(),
    ]);
    mockLoadEnquiryEligibleAgentIds.mockResolvedValue(new Set([101, 102]));

    const cards = await listPublicAgencies(fake.db);
    expect(cards[0].coverageAreas).toEqual([
      {
        canonicalPlaceId: PLACE_SANDTON,
        label: 'Sandton, Johannesburg, Gauteng',
      },
    ]);
  });

  it('projects canonical province, city and locality context onto discovery coverage areas', async () => {
    const GAUTENG = 'pl-place-01-131e3e75ad70424e0f9c869a';
    const JOHANNESBURG = 'pl-place-01-21f154cd5d0954c29ec7525f';
    mockResolveCanonicalAgentAreas.mockImplementation(
      async (_db: unknown, areas: any[], options?: { includeContext?: boolean }) =>
        areas.map(area => ({
          canonicalPlaceId: area.canonicalPlaceId,
          name: 'Sandton, Johannesburg, Gauteng',
          type: 'suburb',
          url: null,
          ...(options?.includeContext
            ? {
                scope: 'locality',
                provincePlaceId: GAUTENG,
                provinceName: 'Gauteng',
                cityPlaceId: JOHANNESBURG,
                cityName: 'Johannesburg',
              }
            : {}),
        })),
    );
    const fake = makeFakeDb([
      [agencyRow()],
      [subscriptionRow(1)],
      [member(101, { areasServed: coverage(PLACE_SANDTON, 'Sandton') })],
      ...declarationBatches(),
    ]);
    mockLoadEnquiryEligibleAgentIds.mockResolvedValue(new Set([101]));

    const cards = await listPublicAgencies(fake.db);
    expect(mockResolveCanonicalAgentAreas).toHaveBeenCalledWith(fake.db, expect.any(Array), {
      includeContext: true,
    });
    expect(cards[0].coverageAreas).toEqual([
      {
        canonicalPlaceId: PLACE_SANDTON,
        label: 'Sandton, Johannesburg, Gauteng',
        scope: 'locality',
        provincePlaceId: GAUTENG,
        provinceName: 'Gauteng',
        cityPlaceId: JOHANNESBURG,
        cityName: 'Johannesburg',
      },
    ]);
  });

  it('returns no agencies when commercial activation for agency launch access is disabled', async () => {
    process.env.PROPERTY_LISTIFY_GOVERNED_BROWSER_TEST_PRODUCT_KEYS = 'agent_launch_access';
    const fake = makeFakeDb([[agencyRow()]]);
    await expect(listPublicAgencies(fake.db)).resolves.toEqual([]);
    expect(fake.remaining()).toBe(0);
  });

  it('matches discovery by exact canonical place and agency-name search without free-text place fallback', async () => {
    mockLoadCanonicalPlaceSearchProjection.mockResolvedValue({
      executions: new Map([[PLACE_SANDTON, { placeId: PLACE_SANDTON }]]),
      labels: new Map([[PLACE_SANDTON, { label: 'Sandton' }]]),
    });
    const fake = makeFakeDb([
      [agencyRow()],
      [subscriptionRow(1)],
      [
        member(101, { areasServed: coverage(PLACE_SANDTON, 'Sandton') }),
        member(102, { areasServed: coverage(PLACE_CAPE_TOWN, 'Cape Town') }),
      ],
      ...declarationBatches(),
    ]);
    mockLoadEnquiryEligibleAgentIds.mockResolvedValue(new Set([101, 102]));

    const matched = await listPublicAgencies(fake.db, {
      canonicalPlaceId: PLACE_SANDTON,
      q: 'north',
    });
    expect(matched.map(card => card.id)).toEqual([1]);
    expect(matched[0].coverageAreas.map(area => area.canonicalPlaceId)).toEqual([
      PLACE_SANDTON,
      PLACE_CAPE_TOWN,
    ]);

    const nameMiss = makeFakeDb([[agencyRow()], [subscriptionRow(1)], [], ...declarationBatches()]);
    await expect(listPublicAgencies(nameMiss.db, { q: 'southern' })).resolves.toEqual([]);

    const invalidPlace = makeFakeDb([]);
    await expect(
      listPublicAgencies(invalidPlace.db, { canonicalPlaceId: 'sandton' }),
    ).resolves.toEqual([]);
    expect(invalidPlace.db.select).not.toHaveBeenCalled();

    const unmatchedPlace = makeFakeDb([]);
    mockLoadCanonicalPlaceSearchProjection.mockResolvedValueOnce({
      executions: new Map(),
      labels: new Map(),
    });
    await expect(
      listPublicAgencies(unmatchedPlace.db, { canonicalPlaceId: PLACE_SANDTON }),
    ).resolves.toEqual([]);
    expect(unmatchedPlace.db.select).not.toHaveBeenCalled();
  });

  it('builds the public profile with current enquiry-eligible team only and team-derived coverage', async () => {
    const fake = makeFakeDb([
      [agencyRow()],
      [subscriptionRow(1)],
      [
        member(101, {
          agentSlug: 'agent-thandi',
          areasServed: coverage(PLACE_SANDTON, 'Sandton, Johannesburg'),
        }),
        member(102, { areasServed: coverage(PLACE_CAPE_TOWN, 'Cape Town') }),
        member(103, { agentStatus: 'suspended' }),
        member(104, { membershipStatus: 'suspended' }),
        member(105, { membershipStatus: 'left' }),
        member(106, { effectiveFrom: '2999-01-01 00:00:00' }),
        member(107, { membershipStatus: 'active' }),
        member(108, { userId: null }),
      ],
      ...declarationBatches(),
    ]);
    mockLoadEnquiryEligibleAgentIds.mockImplementation(async (_db: unknown, candidates: any[]) => {
      expect(candidates.map(candidate => candidate.agentId)).toEqual([101, 102, 107]);
      return new Set([101]);
    });

    const profile = await findPublicAgencyBySlug(fake.db, 'northline-realty');

    expect(profile).toMatchObject({
      id: 1,
      slug: 'northline-realty',
      name: 'Northline Realty',
      website: 'https://northline.example.test',
      email: 'hello@northline.example.test',
      phone: '+27110000000',
      agentCount: 1,
      team: [
        {
          id: 101,
          slug: 'agent-thandi',
          firstName: 'Agent',
          lastName: '101',
          areasServed: [{ canonicalPlaceId: PLACE_SANDTON, label: 'Sandton, Johannesburg' }],
        },
      ],
      coverageSource: 'team_derived',
      coverageAreas: [
        {
          canonicalPlaceId: PLACE_SANDTON,
          name: 'Sandton, Johannesburg',
          type: 'suburb',
        },
      ],
      services: [],
      propertySpecialisations: [],
    });
    expect(JSON.stringify(profile)).not.toContain('legacy_should_not_leak');
    expect(JSON.stringify(profile)).not.toContain('cus_secret_should_not_leak');
    expect(Object.keys(profile!.team[0]).sort()).toEqual(
      [
        'areasServed',
        'displayName',
        'firstName',
        'id',
        'isVerified',
        'lastName',
        'profileImage',
        'role',
        'slug',
        'specialization',
      ].sort(),
    );
  });

  it('uses agency-declared coverage authoritatively without unioning team coverage', async () => {
    mockResolveCanonicalAgentAreas.mockImplementation(async (_db: unknown, areas: any[]) =>
      areas.map(area => ({
        ...area,
        name: area.canonicalPlaceId === PLACE_CAPE_TOWN ? 'Cape Town, Western Cape' : 'Sandton',
        type: 'suburb',
      })),
    );
    mockLoadCanonicalPlaceSearchProjection.mockResolvedValue({
      executions: new Map([
        [PLACE_SANDTON, { placeId: PLACE_SANDTON }],
        [PLACE_CAPE_TOWN, { placeId: PLACE_CAPE_TOWN }],
      ]),
      labels: new Map([
        [PLACE_SANDTON, { label: 'Sandton' }],
        [PLACE_CAPE_TOWN, { label: 'Cape Town' }],
      ]),
    });
    const declaredFake = makeFakeDb([
      [
        agencyRow({ id: 1, discoveryCoverageState: 'configured' }),
        agencyRow({ id: 2, slug: 'fallback-realty', name: 'Fallback Realty' }),
      ],
      [subscriptionRow(1), subscriptionRow(2)],
      [
        member(101, { areasServed: coverage(PLACE_SANDTON, 'Sandton') }),
        member(102, { agencyId: 2, areasServed: coverage(PLACE_SANDTON, 'Sandton') }),
      ],
      ...declarationBatches(
        [{ agencyId: 1, canonicalPlaceId: PLACE_CAPE_TOWN }],
        [{ agencyId: 1, serviceKey: 'property_sales' }],
        [{ agencyId: 1, specialisationKey: 'residential_property' }],
      ),
    ]);
    mockLoadEnquiryEligibleAgentIds.mockResolvedValue(new Set([101, 102]));

    const cards = await listPublicAgencies(declaredFake.db);
    const declared = cards.find(card => card.id === 1)!;
    const fallback = cards.find(card => card.id === 2)!;
    expect(declared).toMatchObject({
      coverageSource: 'agency_declared',
      coverageAreas: [{ canonicalPlaceId: PLACE_CAPE_TOWN, label: 'Cape Town, Western Cape' }],
      services: [{ key: 'property_sales', label: 'Property sales' }],
      propertySpecialisations: [{ key: 'residential_property', label: 'Residential property' }],
    });
    expect(fallback).toMatchObject({
      coverageSource: 'team_derived',
      coverageAreas: [{ canonicalPlaceId: PLACE_SANDTON, label: 'Sandton' }],
    });

    const serviceFiltered = makeFakeDb([
      [
        agencyRow({ id: 1, discoveryCoverageState: 'configured' }),
        agencyRow({ id: 2, slug: 'fallback-realty', name: 'Fallback Realty' }),
      ],
      [subscriptionRow(1), subscriptionRow(2)],
      [
        member(101, { areasServed: coverage(PLACE_SANDTON, 'Sandton') }),
        member(102, { agencyId: 2, areasServed: coverage(PLACE_SANDTON, 'Sandton') }),
      ],
      ...declarationBatches(
        [{ agencyId: 1, canonicalPlaceId: PLACE_CAPE_TOWN }],
        [{ agencyId: 1, serviceKey: 'property_sales' }],
        [{ agencyId: 1, specialisationKey: 'residential_property' }],
      ),
    ]);
    await expect(
      listPublicAgencies(serviceFiltered.db, { service: 'property_sales' }),
    ).resolves.toEqual([expect.objectContaining({ id: 1 })]);

    const sandtonFiltered = makeFakeDb([
      [
        agencyRow({ id: 1, discoveryCoverageState: 'configured' }),
        agencyRow({ id: 2, slug: 'fallback-realty', name: 'Fallback Realty' }),
      ],
      [subscriptionRow(1), subscriptionRow(2)],
      [
        member(101, { areasServed: coverage(PLACE_SANDTON, 'Sandton') }),
        member(102, { agencyId: 2, areasServed: coverage(PLACE_SANDTON, 'Sandton') }),
      ],
      ...declarationBatches([{ agencyId: 1, canonicalPlaceId: PLACE_CAPE_TOWN }]),
    ]);
    await expect(
      listPublicAgencies(sandtonFiltered.db, { canonicalPlaceId: PLACE_SANDTON }),
    ).resolves.toEqual([expect.objectContaining({ id: 2 })]);

    mockCanonicalPlaceSearchMembers.mockReturnValue([PLACE_CAPE_TOWN]);
    const province = 'pl-place-01-cccccccccccccccccccccccc';
    mockLoadCanonicalPlaceSearchProjection.mockResolvedValueOnce({
      executions: new Map([[province, { placeId: province, scope: 'province' }]]),
      labels: new Map([[province, { label: 'Western Cape' }]]),
    });
    const provinceFiltered = makeFakeDb([
      [
        agencyRow({ id: 1, discoveryCoverageState: 'configured' }),
        agencyRow({ id: 2, slug: 'fallback-realty', name: 'Fallback Realty', province: 'Gauteng' }),
      ],
      [subscriptionRow(1), subscriptionRow(2)],
      [
        member(101, { areasServed: coverage(PLACE_SANDTON, 'Sandton') }),
        member(102, { agencyId: 2, areasServed: coverage(PLACE_SANDTON, 'Sandton') }),
      ],
      ...declarationBatches([{ agencyId: 1, canonicalPlaceId: PLACE_CAPE_TOWN }]),
    ]);
    await expect(
      listPublicAgencies(provinceFiltered.db, { canonicalPlaceId: province }),
    ).resolves.toEqual([expect.objectContaining({ id: 1 })]);
    expect(mockLoadCanonicalPlaceSearchProjection).toHaveBeenLastCalledWith(provinceFiltered.db, {
      placeIds: [province],
      includeProvinceMembers: true,
    });
  });

  it('keeps an explicitly cleared declared coverage empty instead of restoring team fallback', async () => {
    const fake = makeFakeDb([
      [agencyRow({ id: 1, discoveryCoverageState: 'configured' })],
      [subscriptionRow(1)],
      [member(101, { areasServed: coverage(PLACE_SANDTON, 'Sandton') })],
      ...declarationBatches(),
    ]);
    mockLoadEnquiryEligibleAgentIds.mockResolvedValue(new Set([101]));

    const cards = await listPublicAgencies(fake.db);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      coverageSource: 'agency_declared',
      coverageAreas: [],
    });
  });

  it('builds a public profile with declared services, specialisations and canonical coverage', async () => {
    mockResolveCanonicalAgentAreas.mockImplementation(async (_db: unknown, areas: any[]) =>
      areas.map(area => ({
        ...area,
        name: 'Cape Town, Western Cape',
        type: 'suburb',
        url: '/western-cape/cape-town',
      })),
    );
    const fake = makeFakeDb([
      [agencyRow({ discoveryCoverageState: 'configured' })],
      [subscriptionRow(1)],
      [member(101, { areasServed: coverage(PLACE_SANDTON, 'Sandton') })],
      ...declarationBatches(
        [{ agencyId: 1, canonicalPlaceId: PLACE_CAPE_TOWN }],
        [
          { agencyId: 1, serviceKey: 'rentals_and_letting' },
          { agencyId: 1, serviceKey: 'property_sales' },
        ],
        [{ agencyId: 1, specialisationKey: 'apartments_and_sectional_title' }],
      ),
    ]);
    mockLoadEnquiryEligibleAgentIds.mockResolvedValue(new Set([101]));

    const profile = await findPublicAgencyBySlug(fake.db, 'northline-realty');
    expect(profile).toMatchObject({
      coverageSource: 'agency_declared',
      coverageAreas: [
        expect.objectContaining({
          canonicalPlaceId: PLACE_CAPE_TOWN,
          name: 'Cape Town, Western Cape',
        }),
      ],
      services: [
        { key: 'property_sales', label: 'Property sales' },
        { key: 'rentals_and_letting', label: 'Rentals and letting' },
      ],
      propertySpecialisations: [
        { key: 'apartments_and_sectional_title', label: 'Apartments and sectional title' },
      ],
    });
  });

  it('returns an honest empty team and coverage profile for a newly eligible agency', async () => {
    const fake = makeFakeDb([[agencyRow()], [subscriptionRow(1)], [], ...declarationBatches()]);
    await expect(findPublicAgencyBySlug(fake.db, 'northline-realty')).resolves.toMatchObject({
      agentCount: 0,
      team: [],
      coverageSource: 'team_derived',
      coverageAreas: [],
      services: [],
      propertySpecialisations: [],
    });
  });

  it('rejects unentitled or incomplete profiles and returns no profile for missing slugs', async () => {
    const unentitled = makeFakeDb([[agencyRow()], [subscriptionRow(1, false)]]);
    await expect(findPublicAgencyBySlug(unentitled.db, 'northline-realty')).resolves.toBeNull();

    const unverified = makeFakeDb([[agencyRow({ isVerified: 0 })]]);
    await expect(findPublicAgencyBySlug(unverified.db, 'northline-realty')).resolves.toBeNull();

    const incomplete = makeFakeDb([[agencyRow({ name: '  ' })]]);
    await expect(findPublicAgencyBySlug(incomplete.db, 'northline-realty')).resolves.toBeNull();

    const missing = makeFakeDb([[]]);
    await expect(findPublicAgencyBySlug(missing.db, 'missing-agency')).resolves.toBeNull();
    await expect(findPublicAgencyBySlug(missing.db, '   ')).resolves.toBeNull();

    const entitled = makeFakeDb([
      [{ id: 1, slug: 'northline-realty', name: 'Northline Realty', isVerified: 1 }],
      [subscriptionRow(1)],
    ]);
    await expect(findPublicAgencyIdBySlug(entitled.db, 'northline-realty')).resolves.toBe(1);
  });

  it('pages only inventory whose canonical public identity belongs to the agency and excludes other agencies', async () => {
    const fistPageResolutions = new Map([
      [300, resolution(300, 1)],
      [299, resolution(299, 2)],
      [298, resolution(298, 1)],
    ]);
    const firstDb = makeFakeDb([[member(101)], [{ id: 300 }, { id: 299 }, { id: 298 }]]);
    mockResolvePublicPropertyEligibilities.mockResolvedValueOnce(fistPageResolutions);

    const first = await pagePublicInventoryForAgency(firstDb.db, 1, { limit: 1, sort: 'newest' });
    expect(first).toEqual({
      items: [{ id: 300, title: 'Property 300' }],
      nextCursor: 299,
    });
    expect(mockToPublicPropertyDetailDto).toHaveBeenCalledTimes(1);

    const secondDb = makeFakeDb([[member(101)], [{ id: 298 }]]);
    mockResolvePublicPropertyEligibilities.mockResolvedValueOnce(
      new Map([[298, resolution(298, 1)]]),
    );
    const second = await pagePublicInventoryForAgency(secondDb.db, 1, {
      limit: 1,
      sort: 'newest',
      cursor: 299,
    });
    expect(second).toEqual({
      items: [{ id: 298, title: 'Property 298' }],
      nextCursor: null,
    });
  });

  it('accepts a canonical property type filter on agency inventory pages', async () => {
    const db = makeFakeDb([[], [{ id: 300 }]]);
    mockResolvePublicPropertyEligibilities.mockResolvedValueOnce(
      new Map([[300, resolution(300, 1)]]),
    );
    await expect(
      pagePublicInventoryForAgency(db.db, 1, {
        limit: 6,
        sort: 'newest',
        propertyType: 'apartment',
      }),
    ).resolves.toEqual({
      items: [{ id: 300, title: 'Property 300' }],
      nextCursor: null,
    });
  });

  it('returns only enabled public branding fields and null when absent or ineligible', async () => {
    const brandingRow = {
      primaryColor: '#B2553B',
      secondaryColor: '#6E7355',
      accentColor: '#96432C',
      logoUrl: '/logo.svg',
      tagline: 'Homes with a sense of place.',
    };
    const eligible = makeFakeDb([[agencyRow()], [subscriptionRow(1)], [brandingRow]]);
    await expect(findPublicAgencyBrandingBySlug(eligible.db, 'northline-realty')).resolves.toEqual(
      brandingRow,
    );

    const unbranded = makeFakeDb([[agencyRow()], [subscriptionRow(1)], []]);
    await expect(
      findPublicAgencyBrandingBySlug(unbranded.db, 'northline-realty'),
    ).resolves.toBeNull();

    const ineligible = makeFakeDb([[agencyRow()], []]);
    await expect(
      findPublicAgencyBrandingBySlug(ineligible.db, 'northline-realty'),
    ).resolves.toBeNull();

    const missing = makeFakeDb([[]]);
    await expect(findPublicAgencyBrandingBySlug(missing.db, 'missing')).resolves.toBeNull();
  });

  it('supports agency-owned public inventory when the agency has no assigned agents', async () => {
    const db = makeFakeDb([[], [{ id: 300 }, { id: 299 }]]);
    mockResolvePublicPropertyEligibilities.mockResolvedValueOnce(
      new Map([
        [300, resolution(300, 1)],
        [299, resolution(299, 2)],
      ]),
    );

    await expect(
      pagePublicInventoryForAgency(db.db, 1, { limit: 6, sort: 'newest' }),
    ).resolves.toEqual({
      items: [{ id: 300, title: 'Property 300' }],
      nextCursor: null,
    });
    expect(db.remaining()).toBe(0);
  });

  it('returns no inventory for an invalid or unadmitted place filter without running candidate resolution', async () => {
    const invalidDb = makeFakeDb([[member(101)]]);
    mockResolvePublicPropertyEligibilities.mockClear();
    await expect(
      pagePublicInventoryForAgency(invalidDb.db, 1, {
        limit: 6,
        sort: 'newest',
        canonicalPlaceId: 'johannesburg',
      }),
    ).resolves.toEqual({ items: [], nextCursor: null });
    expect(mockResolvePublicPropertyEligibilities).not.toHaveBeenCalled();

    const unadmittedDb = makeFakeDb([[member(101)]]);
    mockLoadCanonicalPlaceSearchProjection.mockResolvedValueOnce({
      executions: new Map(),
      labels: new Map(),
    });
    await expect(
      pagePublicInventoryForAgency(unadmittedDb.db, 1, {
        limit: 6,
        sort: 'newest',
        canonicalPlaceId: PLACE_SANDTON,
      }),
    ).resolves.toEqual({ items: [], nextCursor: null });
    expect(mockResolvePublicPropertyEligibilities).not.toHaveBeenCalled();
  });

  it('derives inventory location labels only from eligible public inventory of this agency', async () => {
    const db = makeFakeDb([[member(101)], [{ id: 301 }, { id: 300 }]]);
    mockResolvePublicPropertyEligibilities.mockResolvedValueOnce(
      new Map([
        [301, resolution(301, 1, PLACE_CAPE_TOWN)],
        [300, resolution(300, 1, PLACE_SANDTON)],
        [999, resolution(999, 2, PLACE_SANDTON)],
      ]),
    );
    mockLoadCanonicalPlaceSearchProjection.mockResolvedValueOnce({
      executions: new Map([
        [PLACE_SANDTON, { placeId: PLACE_SANDTON }],
        [PLACE_CAPE_TOWN, { placeId: PLACE_CAPE_TOWN }],
      ]),
      labels: new Map([
        [PLACE_SANDTON, { label: 'Sandton' }],
        [PLACE_CAPE_TOWN, { label: 'Cape Town' }],
      ]),
    });

    await expect(listPublicInventoryLocationsForAgency(db.db, 1)).resolves.toEqual([
      { canonicalPlaceId: PLACE_CAPE_TOWN, label: 'Cape Town' },
      { canonicalPlaceId: PLACE_SANDTON, label: 'Sandton' },
    ]);
  });
});
