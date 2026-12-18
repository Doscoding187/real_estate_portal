import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGetDb } = vi.hoisted(() => ({ mockGetDb: vi.fn() }));

vi.mock('../db', () => ({ getDb: mockGetDb }));

import { agencyRouter } from '../agencyRouter';

const PLACE = 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa';

const rawAgencyRow = {
  id: 1,
  slug: 'northline-realty',
  name: 'Northline Realty',
  description: 'Boutique residential agency',
  logo: null,
  website: 'https://northline.example.test',
  email: 'hello@northline.example.test',
  phone: '+27110000000',
  city: 'Johannesburg',
  province: 'Gauteng',
  isVerified: 1,
  createdAt: '2024-06-01 10:00:00',
  subscriptionPlan: 'legacy-plan',
  subscriptionStatus: 'trial',
  stripeCustomerId: 'cus_secret',
  stripeSubscriptionId: 'sub_secret',
  billingEmail: 'billing@northline.example.test',
  adminNotes: 'internal note',
  updatedAt: '2020-01-01 00:00:00',
};

const launchPlan = {
  name: 'agency_launch_access',
  displayName: 'Agency Launch Access',
  segment: 'agency',
  isActive: 1,
  metadata: {
    commercial_term_kind: 'paid_launch_access',
    commercial_product_key: 'agency_launch_access',
    commercial_term_duration_days: 90,
    commercial_requires_verified_payment: true,
    commercial_auto_renews: false,
  },
};

const entitledSubscription = {
  ownerId: 1,
  ownerType: 'agency',
  billableAccountId: 88,
  planId: 5,
  status: 'active',
  currentPeriodStart: '2026-01-01 00:00:00',
  currentPeriodEnd: '2099-01-01 00:00:00',
  graceEndsAt: null,
  cancelAtPeriodEnd: 0,
};

function recordingDb(batches: unknown[][]) {
  const queue = [...batches];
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

function caller(user: Record<string, unknown> | null) {
  return agencyRouter.createCaller({
    user,
    req: {} as never,
    res: {} as never,
    requestId: 'agency-public-containment',
  } as never);
}

const PUBLIC_PROFILE_KEYS = [
  'acceptingEnquiries',
  'agentCount',
  'city',
  'coverageAreas',
  'coverageSource',
  'description',
  'email',
  'id',
  'isVerified',
  'joinedAt',
  'logoUrl',
  'name',
  'phone',
  'propertySpecialisations',
  'province',
  'services',
  'slug',
  'team',
  'website',
].sort();

function expectNoRawFields(payload: unknown) {
  if (payload == null) return;
  const text = JSON.stringify(payload);
  expect(text).not.toContain('cus_secret');
  expect(text).not.toContain('sub_secret');
  expect(text).not.toContain('billing@');
  expect(text).not.toContain('internal note');
  expect(text).not.toContain('legacy-plan');
  expect(Object.keys(payload as object)).not.toContain('subscriptionStatus');
  expect(Object.keys(payload as object)).not.toContain('subscriptionPlan');
  expect(Object.keys(payload as object)).not.toContain('stripeCustomerId');
  expect(Object.keys(payload as object)).not.toContain('adminNotes');
}

describe('agency public endpoint containment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns only the public DTO to anonymous getById callers', async () => {
    const fake = recordingDb([
      [rawAgencyRow],
      [{ subscription: entitledSubscription, plan: launchPlan }],
      [],
      [],
      [],
      [],
    ]);
    mockGetDb.mockResolvedValue(fake.db);

    const result = await caller(null).getById({ id: 1 });

    expect(result).not.toBeNull();
    expect(Object.keys(result as object).sort()).toEqual(PUBLIC_PROFILE_KEYS);
    expectNoRawFields(result);
    expect(fake.remaining()).toBe(0);
  });

  it('returns null rather than a raw row to anonymous getBySlug callers for ineligible agencies', async () => {
    const fake = recordingDb([[rawAgencyRow], []]);
    mockGetDb.mockResolvedValue(fake.db);

    const result = await caller(null).getBySlug({ slug: 'northline-realty' });

    expect(result).toBeNull();
    expectNoRawFields(result);
  });

  it('does not leak raw rows to an agency_admin from another agency via getBySlug', async () => {
    const fake = recordingDb([
      [rawAgencyRow],
      [rawAgencyRow],
      [{ subscription: entitledSubscription, plan: launchPlan }],
      [],
      [],
      [],
      [],
    ]);
    mockGetDb.mockResolvedValue(fake.db);

    const result = await caller({ id: 9, role: 'agency_admin', agencyId: 2 }).getBySlug({
      slug: 'northline-realty',
    });

    expect(result).not.toBeNull();
    expect(Object.keys(result as object).sort()).toEqual(PUBLIC_PROFILE_KEYS);
    expectNoRawFields(result);
  });

  it('preserves the enriched raw read for the agency_admin of that agency', async () => {
    const fake = recordingDb([
      [rawAgencyRow],
      [{ id: 88 }],
      [{ subscription: entitledSubscription, plan: launchPlan }],
    ]);
    mockGetDb.mockResolvedValue(fake.db);

    const result = (await caller({ id: 5, role: 'agency_admin', agencyId: 1 }).getById({
      id: 1,
    })) as Record<string, unknown>;

    expect(result.stripeCustomerId).toBe('cus_secret');
    expect(result.subscriptionPlan).toBe('legacy-plan');
    expect(result.subscriptionStatus).toBe('active');
    expect(fake.remaining()).toBe(0);
  });

  it('preserves the enriched raw read for super_admin consumers via getBySlug', async () => {
    const fake = recordingDb([
      [rawAgencyRow],
      [{ id: 88 }],
      [{ subscription: entitledSubscription, plan: launchPlan }],
    ]);
    mockGetDb.mockResolvedValue(fake.db);

    const result = (await caller({ id: 1, role: 'super_admin' }).getBySlug({
      slug: 'northline-realty',
    })) as Record<string, unknown>;

    expect(result.stripeCustomerId).toBe('cus_secret');
    expect(result.subscriptionStatus).toBe('active');
    expect(fake.remaining()).toBe(0);
  });

  it('serves public discovery and storefront procedures through the allowlisted public projection', async () => {
    const listFake = recordingDb([
      [rawAgencyRow],
      [{ subscription: entitledSubscription, plan: launchPlan }],
      [],
      [],
      [],
      [],
    ]);
    mockGetDb.mockResolvedValue(listFake.db);
    const cards = await caller(null).listPublic();
    expect(cards).toHaveLength(1);
    expectNoRawFields(cards);
    expect((cards[0] as any).coverageAreas).toEqual([]);

    const profileFake = recordingDb([
      [rawAgencyRow],
      [{ subscription: entitledSubscription, plan: launchPlan }],
      [],
      [],
      [],
      [],
    ]);
    mockGetDb.mockResolvedValue(profileFake.db);
    const profile = await caller(null).getPublicProfileBySlug({ slug: 'northline-realty' });
    expect(profile).not.toBeNull();
    expect(Object.keys(profile as object).sort()).toEqual(PUBLIC_PROFILE_KEYS);
    expectNoRawFields(profile);
  });

  it('exposes only allowlisted enabled branding for an eligible agency', async () => {
    const brandingRow = {
      primaryColor: '#B2553B',
      secondaryColor: '#6E7355',
      accentColor: '#96432C',
      logoUrl: '/logo.svg',
      tagline: 'Homes with a sense of place.',
    };
    const eligible = recordingDb([
      [rawAgencyRow],
      [{ subscription: entitledSubscription, plan: launchPlan }],
      [brandingRow],
    ]);
    mockGetDb.mockResolvedValue(eligible.db);
    const branding = await caller(null).getPublicBrandingForAgency({
      slug: 'northline-realty',
    });
    expect(Object.keys(branding as object).sort()).toEqual([
      'accentColor',
      'logoUrl',
      'primaryColor',
      'secondaryColor',
      'tagline',
    ]);
    expect(branding).toEqual(brandingRow);
    expectNoRawFields(branding);
    expect(eligible.remaining()).toBe(0);

    const ineligible = recordingDb([[rawAgencyRow], []]);
    mockGetDb.mockResolvedValue(ineligible.db);
    await expect(
      caller(null).getPublicBrandingForAgency({ slug: 'northline-realty' }),
    ).resolves.toBeNull();

    const unbranded = recordingDb([
      [rawAgencyRow],
      [{ subscription: entitledSubscription, plan: launchPlan }],
      [],
    ]);
    mockGetDb.mockResolvedValue(unbranded.db);
    await expect(
      caller(null).getPublicBrandingForAgency({ slug: 'northline-realty' }),
    ).resolves.toBeNull();
  });

  it('does not expose public inventory when the slug is not currently eligible', async () => {
    const listFake = recordingDb([[{ id: 1 }], []]);
    mockGetDb.mockResolvedValue(listFake.db);
    await expect(
      caller(null).getPublicInventoryForAgency({ slug: 'northline-realty' }),
    ).resolves.toEqual([]);

    const pageFake = recordingDb([[{ id: 1 }], []]);
    mockGetDb.mockResolvedValue(pageFake.db);
    await expect(
      caller(null).getPublicInventoryPageForAgency({ slug: 'northline-realty' }),
    ).resolves.toEqual({ items: [], nextCursor: null });
  });
});
