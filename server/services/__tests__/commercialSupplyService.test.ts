import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import {
  assertCommercialResubmittable,
  parseCommercialRejectionReasons,
  availabilityPresentation,
  canManageCommercialMarketingListing,
  commercialMarketingMediaPlacement,
  createCommercialDraft,
  deriveCommercialListingSupplierCustody,
  isPublicCommercialAvailabilityDiscoverable,
  passesCommercialSearchFilters,
  projectPublicCommercialRecord,
  resolveCommercialSearchPlaceIds,
  searchPublicCommercial,
} from '../commercialSupplyService';

const future = new Date(Date.now() + 10 * 86_400_000).toISOString();
const past = new Date(Date.now() - 86_400_000).toISOString();

describe('commercial availability lifecycle', () => {
  it('only a confirmed or upcoming space with a live deadline is discoverable', () => {
    expect(
      isPublicCommercialAvailabilityDiscoverable({
        availabilityState: 'available_confirmed',
        reconfirmationDueAt: future,
      }),
    ).toBe(true);
    for (const availabilityState of ['occupied', 'withdrawn', 'under_offer']) {
      expect(
        isPublicCommercialAvailabilityDiscoverable({
          availabilityState,
          reconfirmationDueAt: future,
        }),
      ).toBe(false);
    }
    expect(
      isPublicCommercialAvailabilityDiscoverable({
        availabilityState: 'available_confirmed',
        reconfirmationDueAt: past,
      }),
    ).toBe(false);
  });

  it('labels a let space as Let and a withdrawn space as Withdrawn', () => {
    const base = {
      occupationDate: null,
      confirmationSource: 'broker',
      confirmationSourceLabel: null,
      lastConfirmedAt: past,
      reconfirmationDueAt: future,
    };
    expect(availabilityPresentation({ ...base, availabilityState: 'occupied' }).label).toBe('Let');
    expect(availabilityPresentation({ ...base, availabilityState: 'withdrawn' }).label).toBe(
      'Withdrawn',
    );
  });
});

describe('commercial ownership', () => {
  it('a supplier manages only their own listing', () => {
    const scope = { kind: 'supplier' as const, userId: 7 };
    expect(canManageCommercialMarketingListing(scope, { ownerId: 7, agencyId: null })).toBe(true);
    expect(canManageCommercialMarketingListing(scope, { ownerId: 8, agencyId: 3 })).toBe(false);
  });

  it('an agency principal manages their agency but not another', () => {
    const scope = { kind: 'agency_principal' as const, userId: 1, agencyId: 3 };
    expect(canManageCommercialMarketingListing(scope, { ownerId: 8, agencyId: 3 })).toBe(true);
    expect(canManageCommercialMarketingListing(scope, { ownerId: 8, agencyId: 4 })).toBe(false);
  });

  it('authoring needs an approved agent profile or an agency principal', () => {
    expect(() =>
      deriveCommercialListingSupplierCustody({
        user: { role: 'agent', agencyId: null },
        agent: { id: 1, agencyId: null, status: 'pending' },
        agencyExists: true,
      }),
    ).toThrow(/approved Agent profile/);
    expect(
      deriveCommercialListingSupplierCustody({
        user: { role: 'agent', agencyId: null },
        agent: { id: 1, agencyId: null, status: 'approved' },
        agencyExists: true,
      }),
    ).toEqual({ agentId: 1, agencyId: null });
  });
});

describe('commercial gate off outside the local preview', () => {
  it('service entry points refuse while off', async () => {
    await expect(searchPublicCommercial({ canonicalPlaceId: 'x' })).rejects.toThrow(/unavailable/);
    await expect(
      createCommercialDraft({ userId: 1 } as any),
    ).rejects.toThrow(/unavailable while Commercial is held/);
  });

  it('a non-canonical place id resolves to nothing (no text geography)', async () => {
    await expect(resolveCommercialSearchPlaceIds({} as any, 'Sandton')).resolves.toEqual([]);
    await expect(resolveCommercialSearchPlaceIds({} as any, 'city:12')).resolves.toEqual([]);
  });
});

const liveRow = (overrides: Record<string, unknown> = {}) => ({
  listing: {
    id: 10,
    slug: 'commercial-test',
    title: 'Test office suite',
    description: 'A description',
    status: 'published',
    approvalStatus: 'approved',
    action: 'rent',
    city: 'Sandton',
    province: 'Gauteng',
    canonicalPlaceId: 'pl-place-01-000000000000000000000001',
    address: null,
  },
  asset: {
    id: 1,
    assetKind: 'office_building',
    name: 'Test Building',
    address: '12 Private Street',
    privateAddress: { streetName: 'Private Street' },
    publicLocationPrecision: 'approximate',
  },
  space: {
    id: 2,
    spaceClass: 'office',
    spaceKind: 'office_suite',
    identifier: 'Suite 1',
    rentableAreaM2: '120',
    usableAreaM2: null,
  },
  availability: {
    id: 3,
    availabilityState: 'available_confirmed',
    occupationDate: null,
    confirmationSource: 'broker',
    confirmationSourceLabel: null,
    lastConfirmedAt: past,
    reconfirmationDueAt: future,
    pricingMode: 'componentised',
    vatTreatment: 'excluded',
  },
  ...overrides,
});
const related = {
  specifications: [],
  economics: [
    {
      componentCode: 'base_rent',
      valueState: 'supplied',
      chargeBasis: 'per_m2_month',
      amountMinor: 15000,
      rangeMaximumMinor: null,
      vatTreatment: 'excluded',
    },
  ],
  leaseTerms: [],
  media: [],
};

describe('public commercial record', () => {
  it('shows locality only: never the private street address', () => {
    const record: any = projectPublicCommercialRecord(liveRow(), related);
    expect(record).not.toBeNull();
    expect(record.canonicalPlace.label).toBe('Sandton, Gauteng');
    const serialised = JSON.stringify(record);
    expect(serialised).not.toContain('Private Street');
    expect(serialised).not.toContain('privateAddress');
  });

  it('does not invent money: unknown components are not counted as R0', () => {
    const record: any = projectPublicCommercialRecord(liveRow(), {
      ...related,
      economics: [
        ...related.economics,
        {
          componentCode: 'operating_costs',
          valueState: 'unknown',
          chargeBasis: null,
          amountMinor: null,
          rangeMaximumMinor: null,
          vatTreatment: 'excluded',
        },
      ],
    });
    expect(record.costPassport.isComplete).toBe(false);
    expect(passesCommercialSearchFilters(record, { maxMonthlyBudgetMinor: 100_000_000 })).toBe(false);
  });

  it('omits unapproved, unpublished, let and withdrawn records', () => {
    expect(
      projectPublicCommercialRecord(
        liveRow({ listing: { ...liveRow().listing, status: 'pending_review' } }),
        related,
      ),
    ).toBeNull();
    expect(
      projectPublicCommercialRecord(
        liveRow({ listing: { ...liveRow().listing, approvalStatus: 'pending' } }),
        related,
      ),
    ).toBeNull();
    for (const availabilityState of ['occupied', 'withdrawn']) {
      expect(
        projectPublicCommercialRecord(
          liveRow({ availability: { ...liveRow().availability, availabilityState } }),
          related,
        ),
      ).toBeNull();
    }
  });

  it('omits a record with no canonical place', () => {
    expect(
      projectPublicCommercialRecord(
        liveRow({ listing: { ...liveRow().listing, canonicalPlaceId: null } }),
        related,
      ),
    ).toBeNull();
  });
});

describe('commercial media placement', () => {
  it('the first completed image becomes primary', () => {
    expect(commercialMarketingMediaPlacement([], 'image')).toEqual({ displayOrder: 0, isPrimary: 1 });
    expect(commercialMarketingMediaPlacement([], 'pdf')).toEqual({ displayOrder: 0, isPrimary: 0 });
  });
});

describe('commercial resubmission after rejection', () => {
  it('reads reasons whether stored as an array, a string or a double-encoded string', () => {
    expect(parseCommercialRejectionReasons(['rejected'])).toEqual(['rejected']);
    expect(parseCommercialRejectionReasons('["rejected"]')).toEqual(['rejected']);
    expect(parseCommercialRejectionReasons(JSON.stringify(JSON.stringify(['rejected'])))).toEqual([
      'rejected',
    ]);
    expect(parseCommercialRejectionReasons(null)).toEqual([]);
  });

  it('a hard-rejected listing cannot be resubmitted but request-changes can', () => {
    expect(() =>
      assertCommercialResubmittable({ status: 'rejected', rejectionReasons: '["rejected"]' }),
    ).toThrow(/cannot be resubmitted/);
    expect(() =>
      assertCommercialResubmittable({ status: 'rejected', rejectionReasons: ['rejected'] }),
    ).toThrow(/cannot be resubmitted/);
    expect(() =>
      assertCommercialResubmittable({ status: 'rejected', rejectionReasons: '["changes_requested"]' }),
    ).not.toThrow();
    expect(() => assertCommercialResubmittable({ status: 'draft', rejectionReasons: null })).not.toThrow();
  });
});

describe('commercial boundaries (source contracts)', () => {
  const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

  it('generic approve and reject refuse commercial listings, gate on or off', () => {
    const db = read('server/db.ts');
    expect(db.match(/source !== 'commercial_review'/g)?.length).toBe(2);
    const router = read('server/listingRouter.ts');
    const guard = router.slice(router.indexOf('async function assertGenericListingRouteAvailable'));
    expect(guard.slice(0, 400)).toContain('isCommercialMarketingPropertyType(listing.propertyType)');
    expect(read('server/services/commercialSupplyService.ts')).toContain("'commercial_review'");
  });

  it('commercial submission skips the residential rental-terms check', () => {
    expect(read('server/db.ts')).toContain(
      "if (!isCanonicalCommercial && String((transitionListing as any).action) === 'rent')",
    );
  });

  it('let and withdraw are refused unless the space is live', () => {
    const service = read('server/services/commercialSupplyService.ts');
    expect(service).toContain("owned.listing.status !== 'published'");
    expect(service).toContain('Only a live (approved and published) space');
  });
});

describe('commercial review queue count equals list length', () => {
  it('counts exactly the queue rows, de-duplicated, with an orphan flagged needs-link', async () => {
    vi.resetModules();
    const listing = (id: number) => ({
      id,
      title: `L${id}`,
      description: '',
      updatedAt: '2026-11-28 08:00:00',
      city: 'Sandton',
      province: 'Gauteng',
    });
    const linked = {
      listing: listing(1),
      availability: {
        id: 5,
        pricingMode: 'componentised',
        vatTreatment: 'excluded',
        availabilityState: 'available_confirmed',
        reconfirmationDueAt: future,
        occupationDate: null,
        confirmationSource: 'broker',
        confirmationSourceLabel: null,
        lastConfirmedAt: past,
      },
      space: { spaceClass: 'office', identifier: 'S1', rentableAreaM2: '100' },
      asset: { name: 'A' },
      agentFirstName: 'A',
      agentLastName: 'B',
    };
    const orphan = { listing: listing(2), availability: null, space: null, asset: null };
    const rows = [linked, orphan, { ...orphan, listing: listing(1) }];
    // The review-row query is the only one that orders; every other select returns nothing.
    const query = (result: unknown[]): any => {
      const node: any = new Proxy(
        {},
        {
          get: (_target, prop) =>
            prop === 'then'
              ? (resolve: (value: unknown[]) => void) => resolve(result)
              : prop === 'orderBy'
                ? () => query(rows)
                : () => node,
        },
      );
      return node;
    };
    vi.doMock('../../db-connection', async importOriginal => ({
      ...(await importOriginal<any>()),
      getDb: async () => ({ select: () => query([]) }),
    }));
    const service = await import('../commercialSupplyService');
    const count = await service.countCommercialAwaitingReview();
    const queue = await service.commercialReviewQueue();
    expect(count).toBe(2);
    expect(queue).toHaveLength(count);
    expect(queue.find(item => item.listingId === 2)?.needsLink).toBe(true);
    expect(queue.find(item => item.listingId === 1)?.needsLink).toBe(false);
    vi.doUnmock('../../db-connection');
  });
});

describe('commercial review counts', () => {
  const source = readFileSync(
    resolve(process.cwd(), 'server/services/commercialSupplyService.ts'),
    'utf8',
  );

  it('the review list, the count and every decision use one awaiting-review condition', () => {
    const uses = source.match(/commercialAwaitingReviewCondition\(\)/g) ?? [];
    // definition + shared row loader (list and count) + decision guard
    expect(uses.length).toBeGreaterThanOrEqual(3);
    expect(source).toContain("eq(listings.status, 'pending_review')");
  });

  it('a canonical place is required to author', () => {
    expect(source).toContain('isCanonicalPlaceId(input.asset.canonicalPlaceId)');
    expect(source).toContain("resolution.execution.scope !== 'locality'");
    expect(source).not.toMatch(/google|geocode/i);
  });

  it('the generic Listing Approvals list excludes Commercial only while the gate is on', () => {
    const containment = readFileSync(
      resolve(process.cwd(), 'server/services/commercialWorkflowContainment.ts'),
      'utf8',
    );
    expect(containment).toContain('isCommercialVerticalAvailable()');
    const db = readFileSync(resolve(process.cwd(), 'server/db.ts'), 'utf8');
    expect(db.match(/excludeCommercialFromGenericListingWorkflow\(\)/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
