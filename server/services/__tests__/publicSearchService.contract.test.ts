import { beforeEach, describe, expect, it, vi } from 'vitest';

const PLACE_ID = 'pl-place-01-000000000000000000000001';
const {
  mockLoadPlaceProjection,
  mockSearchProperties,
  mockSearchDevelopments,
  mockRollup,
} = vi.hoisted(() => ({
  mockRollup: vi.fn(),
  mockLoadPlaceProjection: vi.fn(),
  mockSearchProperties: vi.fn(),
  mockSearchDevelopments: vi.fn(),
}));

vi.mock('../canonicalPlaceSearchService', async importOriginal => ({
  ...(await importOriginal<typeof import('../canonicalPlaceSearchService')>()),
  loadCanonicalPlaceSearchProjection: mockLoadPlaceProjection,
}));

vi.mock('../placeLocalityRollupService', async importOriginal => ({
  ...(await importOriginal<typeof import('../placeLocalityRollupService')>()),
  developmentSearchPlaceIds: mockRollup,
}));

vi.mock('../../db-connection', () => ({ getDb: async () => ({}) }));

vi.mock('../propertySearchService', () => ({
  propertySearchService: { searchProperties: mockSearchProperties },
}));

vi.mock('../publicDevelopmentSearchService', () => ({
  publicDevelopmentSearchService: { search: mockSearchDevelopments },
}));

import { publicSearchService } from '../publicSearchService';
import { PUBLIC_SEARCH_MAX_PAGE_INDEX } from '../../../shared/publicSearchPagination';
import { BUY_PUBLIC_PROPERTY_TYPES, RENT_PUBLIC_PROPERTY_TYPES } from '../../../shared/property-taxonomy';

function projection(scope: 'province' | 'metro_city' | 'locality') {
  return {
    executions: new Map([
      [PLACE_ID, {
        placeId: PLACE_ID,
        scope,
        provincePlaceId: scope === 'province' ? PLACE_ID : 'pl-place-01-000000000000000000000002',
        cityPlaceId: scope === 'metro_city' ? PLACE_ID : null,
        localityPlaceId: scope === 'locality' ? PLACE_ID : null,
        contextAncestorPlaceIds: [],
      }],
    ]),
    labels: new Map([[PLACE_ID, {
      canonicalPlaceId: PLACE_ID,
      label: 'Approved Place',
      scope,
      province: 'Gauteng',
      city: '',
      locality: '',
    }]]),
  };
}

function card(kind: 'property' | 'development', id: string, price: number) {
  return {
    kind,
    id,
    href: kind === 'property' ? `/property/${id}` : `/development/${id}`,
    title: id,
    location: 'Approved Place',
    city: '',
    suburb: '',
    province: '',
    canonicalPlaceId: PLACE_ID,
    price,
    image: '',
    images: [],
    propertyType: 'house',
    listingType: 'sale',
    listingSource: kind === 'property' ? 'manual' : 'development',
    listedDate: new Date('2026-07-01T00:00:00.000Z'),
  };
}

function developmentItem(id = 1) {
  return {
    id,
    name: `Development ${id}`,
    slug: `development-${id}`,
    canonicalRoute: `/development/development-${id}`,
    description: null,
    images: ['https://example.test/development.jpg'],
    canonicalPlaceId: PLACE_ID,
    locationLabels: ['Approved Place'],
    developmentType: 'residential',
    transactionType: 'for_sale',
    status: 'selling',
    nature: 'new',
    completionDate: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    isFeatured: false,
    rating: null,
    highlights: ['Pool'],
    publisher: {
      id: 15,
      name: 'Reviewed Publisher',
      logoUrl: null,
      authorityKind: 'developer_first_party',
      slug: 'reviewed-publisher',
    },
    priceFrom: 4,
    priceTo: 4,
    bedroomRange: { min: 2, max: 2 },
    unitTypes: [{ id: 'unit-1', label: 'Two bedroom', bedrooms: 2, bathrooms: 1, priceFrom: 4, priceTo: 4, availableUnits: 1, totalUnits: 1, availabilityState: 'available' }],
    unitTypeCount: 1,
    availableUnitTypeCount: 1,
    availableUnits: 1,
    totalUnits: 1,
    availabilityState: 'available',
  } as const;
}

describe('publicSearchService canonical Place contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRollup.mockImplementation(async (_db: unknown, id: string) => [id]);
    mockLoadPlaceProjection.mockResolvedValue(projection('locality'));
    mockSearchProperties.mockResolvedValue({
      cards: [card('property', 'p-1', 1), card('property', 'p-2', 2), card('property', 'p-3', 3)],
      total: 3,
    });
    mockSearchDevelopments.mockResolvedValue({
      items: [developmentItem()],
      total: 1,
      page: 0,
      pageSize: 12,
      hasMore: false,
      locationState: 'resolved',
      unpricedHiddenCount: 0,
    });
  });

  it.each(['province', 'metro_city', 'locality'] as const)(
    'uses the reviewed %s scope projection for inventory',
    async scope => {
      mockLoadPlaceProjection.mockResolvedValueOnce(projection(scope));
      await publicSearchService.searchInventory({ canonicalPlaceId: PLACE_ID, listingType: 'sale' });

      expect(mockLoadPlaceProjection).toHaveBeenCalledWith(undefined, { placeIds: [PLACE_ID] });
      const [filters, , , , options] = mockSearchProperties.mock.calls[0];
      expect(filters.canonicalPlaceIds).toEqual(scope === 'province' ? undefined : [PLACE_ID]);
      expect(options.provincePlaceId).toBe(scope === 'province' ? PLACE_ID : undefined);
      expect(options.publicOnly).toBe(true);
      expect(mockSearchDevelopments).toHaveBeenCalledWith(
        expect.objectContaining({
          canonicalPlaceId: PLACE_ID,
          transactionType: 'for_sale',
          page: 0,
          pageSize: 12,
        }),
      );
    },
  );

  it('rolls a city search up to the suburbs beneath it for resale listings, same as developments', async () => {
    const SUBURB = 'pl-place-01-6a145c6d642ba208a2c12de7';
    mockRollup.mockResolvedValueOnce([PLACE_ID, SUBURB]);
    mockLoadPlaceProjection.mockResolvedValueOnce(projection('metro_city'));
    await publicSearchService.searchInventory({ canonicalPlaceId: PLACE_ID, listingType: 'sale' });

    const [filters, , , , options] = mockSearchProperties.mock.calls[0];
    expect(filters.canonicalPlaceIds).toEqual([PLACE_ID, SUBURB]);
    // Labels must be loaded for the suburbs too, so the selected-place projection is not reused.
    expect(options.placeProjection).toBeUndefined();
  });

  it('warns when a multi-place city rollup is cut at the cap', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const OTHER = 'pl-place-01-000000000000000000000003';
    const many = Array.from(
      { length: 3001 },
      (_, i) => `pl-place-01-${String(i).padStart(24, '0')}`,
    );
    mockRollup.mockResolvedValueOnce(many).mockResolvedValueOnce([OTHER]);
    const proj = projection('metro_city');
    proj.executions.set(OTHER, { ...proj.executions.get(PLACE_ID)!, placeId: OTHER });
    proj.labels.set(OTHER, { ...proj.labels.get(PLACE_ID)!, canonicalPlaceId: OTHER });
    mockLoadPlaceProjection.mockResolvedValueOnce(proj);
    await publicSearchService.searchInventory({
      canonicalPlaceIds: [PLACE_ID, OTHER],
      listingType: 'sale',
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('cut to 3000'));
    expect(mockSearchProperties.mock.calls[0][0].canonicalPlaceIds).toHaveLength(3000);
    warn.mockRestore();
  });

  it('keeps a suburb search exact and does not pull in an unrelated city', async () => {
    mockLoadPlaceProjection.mockResolvedValueOnce(projection('locality'));
    await publicSearchService.searchInventory({ canonicalPlaceId: PLACE_ID, listingType: 'sale' });

    const [filters, , , , options] = mockSearchProperties.mock.calls[0];
    expect(filters.canonicalPlaceIds).toEqual([PLACE_ID]);
    expect(options.placeProjection).toBeDefined();
    expect(mockRollup).not.toHaveBeenCalled();
  });

  it('fails closed for absent, malformed, or unresolved Place authority', async () => {
    const missing = await publicSearchService.searchInventory({
      listingType: 'sale',
      listingSource: 'development',
    });
    expect(missing).toMatchObject({ cards: [], total: 0, locationState: 'unavailable' });

    await expect(publicSearchService.searchInventory({
      canonicalPlaceId: 'sandton',
      listingType: 'sale',
    })).rejects.toThrow('Choose a valid canonical Place identity');

    mockLoadPlaceProjection.mockResolvedValueOnce({ executions: new Map(), labels: new Map() });
    const unresolved = await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID,
      listingType: 'sale',
    });
    expect(unresolved).toMatchObject({ cards: [], total: 0, locationState: 'unavailable' });
    expect(mockSearchProperties).not.toHaveBeenCalled();
    expect(mockSearchDevelopments).not.toHaveBeenCalled();
  });

  it('rejects text and retired geography handles before searching', async () => {
    await expect(publicSearchService.searchInventory({
      city: 'Johannesburg',
      listingType: 'sale',
    } as never)).rejects.toThrow('Use one canonical Place identity');
    await expect(publicSearchService.searchInventory({
      locationId: 'suburb:34',
      listingType: 'sale',
    } as never)).rejects.toThrow('Use one canonical Place identity');
    expect(mockSearchProperties).not.toHaveBeenCalled();
    expect(mockSearchDevelopments).not.toHaveBeenCalled();
  });

  it('projects Development cards from canonical public facts and keeps labels display-only', async () => {
    const result = await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID,
      listingType: 'sale',
      listingSource: 'development',
    });

    expect(mockSearchDevelopments).toHaveBeenCalledWith(
      expect.objectContaining({ canonicalPlaceId: PLACE_ID, page: 0, pageSize: 12 }),
    );
    expect(result.cards).toEqual([
      expect.objectContaining({
        kind: 'development',
        id: '1',
        canonicalPlaceId: PLACE_ID,
        location: 'Approved Place',
        city: '',
        suburb: '',
        province: '',
      }),
    ]);
  });

  it('pins unscoped Buy and Rent searches to the public property-type universes', async () => {
    await publicSearchService.searchInventory({ listingType: 'sale', listingSource: 'manual' });
    expect(mockSearchProperties).toHaveBeenCalledWith(
      expect.objectContaining({ propertyType: BUY_PUBLIC_PROPERTY_TYPES }),
      'date_desc', 1, 12, expect.objectContaining({ publicOnly: true }),
    );
    expect(mockSearchDevelopments).not.toHaveBeenCalled();

    mockSearchProperties.mockClear();
    await publicSearchService.searchInventory({ listingType: 'rent', listingSource: 'manual' });
    expect(mockSearchProperties).toHaveBeenCalledWith(
      expect.objectContaining({ propertyType: RENT_PUBLIC_PROPERTY_TYPES }),
      'date_desc', 1, 12, expect.objectContaining({ publicOnly: true }),
    );
  });

  it('threads requirePhoto to the manual source only when requested', async () => {
    await publicSearchService.searchInventory({ listingType: 'sale', listingSource: 'manual' });
    expect(mockSearchProperties.mock.calls[0][4]).not.toHaveProperty('requirePhoto');

    mockSearchProperties.mockClear();
    await publicSearchService.searchInventory({
      listingType: 'sale',
      listingSource: 'manual',
      requirePhoto: true,
    });
    expect(mockSearchProperties.mock.calls[0][4]).toMatchObject({
      publicOnly: true,
      requirePhoto: true,
    });
  });

  it('threads maxBathrooms to the manual source filter (rent regression)', async () => {
    await publicSearchService.searchInventory({
      listingType: 'rent',
      listingSource: 'manual',
      minBathrooms: 1,
      maxBathrooms: 2,
    });
    expect(mockSearchProperties).toHaveBeenCalledWith(
      expect.objectContaining({ minBathrooms: 1, maxBathrooms: 2 }),
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
  });

  it('sends trending to the manual source and date_desc to the development source', async () => {
    await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID,
      listingType: 'sale',
      sortOption: 'trending',
    });
    expect(mockSearchProperties.mock.calls[0][1]).toBe('trending');
    expect(mockSearchDevelopments).toHaveBeenCalledWith(
      expect.objectContaining({ sortOption: 'date_desc' }),
    );
  });

  it('leaves date_desc unchanged for both sources', async () => {
    await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID,
      listingType: 'sale',
      sortOption: 'date_desc',
    });
    expect(mockSearchProperties.mock.calls[0][1]).toBe('date_desc');
    expect(mockSearchDevelopments).toHaveBeenCalledWith(
      expect.objectContaining({ sortOption: 'date_desc' }),
    );
  });

  it('rejects unsupported and Commercial journeys', async () => {
    await expect(publicSearchService.searchInventory({ listingType: 'shared_living' as never }))
      .rejects.toThrow('Buy or Rent');
    await expect(publicSearchService.searchInventory({
      listingType: 'rent',
      propertyType: 'commercial',
    })).rejects.toThrow('dedicated Commercial journey');
    expect(mockSearchProperties).not.toHaveBeenCalled();
  });

  it('canonicalizes available-page overflow and keeps page metadata coherent', async () => {
    const firstPage = await publicSearchService.searchInventory({
      listingType: 'sale', listingSource: 'manual', page: 0, pageSize: 2,
    });
    const lastPage = await publicSearchService.searchInventory({
      listingType: 'sale', listingSource: 'manual', page: 2, pageSize: 2,
    });
    const nextPage = await publicSearchService.searchInventory({
      listingType: 'sale', listingSource: 'manual', page: 3, pageSize: 2,
    });
    const veryLargePage = await publicSearchService.searchInventory({
      listingType: 'sale', listingSource: 'manual', page: PUBLIC_SEARCH_MAX_PAGE_INDEX + 10, pageSize: 2,
    });

    expect(firstPage).toMatchObject({ page: 0, total: 3, pageSize: 2 });
    expect(lastPage).toMatchObject({ page: 1, total: 3, pageSize: 2 });
    expect(nextPage).toMatchObject({ page: 1, total: 3, pageSize: 2, hasMore: false });
    expect(veryLargePage).toMatchObject({ page: 1, total: 3, pageSize: 2, hasMore: false });
  });

  it('normalizes a non-finite result universe to page zero', async () => {
    mockSearchProperties.mockResolvedValue({ cards: [], total: 0 });
    const result = await publicSearchService.searchInventory({
      listingType: 'sale', listingSource: 'manual', page: 101, pageSize: 12,
    });
    expect(result).toMatchObject({ cards: [], total: 0, page: 0, pageSize: 12, hasMore: false });
  });

  it('rejects partial or reversed map bounds without issuing a query', async () => {
    await expect(publicSearchService.searchInventory({
      listingType: 'sale', listingSource: 'manual', minLat: -26, maxLat: -25,
    })).rejects.toThrow('Map bounds must include');
    await expect(publicSearchService.searchInventory({
      listingType: 'sale', listingSource: 'manual', minLat: -25, maxLat: -26,
      minLng: 28, maxLng: 29,
    })).rejects.toThrow('Map bounds must be complete and ordered');
    expect(mockSearchProperties).not.toHaveBeenCalled();
  });
});

describe('publicSearchService unit_type development result shape', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoadPlaceProjection.mockResolvedValue(projection('province'));
    mockSearchProperties.mockResolvedValue({ cards: [], total: 0 });
    mockSearchDevelopments.mockResolvedValue({
      items: [developmentItem(1), developmentItem(2)],
      total: 2,
      page: 0,
      pageSize: 10,
      hasMore: false,
      locationState: 'resolved',
      unpricedHiddenCount: 0,
    });
  });

  it('returns one card per available unit type, not one per development, and asks for unit sizes', async () => {
    const result = await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID, listingType: 'sale', sortOption: 'trending', pageSize: 10,
      developmentResultShape: 'unit_type',
    });
    expect(result.cards.map(c => c.title)).toEqual(['2-bed Two bedroom', '2-bed Two bedroom']);
    expect(result.cards.map(c => c.href)).toEqual([
      '/development/development-1/unit/unit-1',
      '/development/development-2/unit/unit-1',
    ]);
    expect(mockSearchDevelopments.mock.calls[0][0]).toMatchObject({ includeUnitSize: true });
    expect(result.total).toBe(2);
  });

  it('keeps the whole-development card and no includeUnitSize by default', async () => {
    const result = await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID, listingType: 'sale', pageSize: 10,
    });
    expect(result.cards.map(c => c.title)).toEqual(['Development 1', 'Development 2']);
    expect(mockSearchDevelopments.mock.calls[0][0]).not.toHaveProperty('includeUnitSize');
  });

  describe('multi-Place search (canonicalPlaceIds)', () => {
    const PLACE_B = 'pl-place-01-000000000000000000000003';
    const multiProjection = (scopeB: 'province' | 'locality' = 'locality') => {
      const base = projection('locality');
      base.executions.set(PLACE_B, {
        placeId: PLACE_B,
        scope: scopeB,
        provincePlaceId: 'pl-place-01-000000000000000000000002',
        cityPlaceId: null,
        localityPlaceId: PLACE_B,
        contextAncestorPlaceIds: [],
      } as never);
      base.labels.set(PLACE_B, {
        canonicalPlaceId: PLACE_B,
        label: 'Second Place',
        scope: scopeB,
        province: 'Gauteng',
        city: '',
        locality: '',
      } as never);
      return base;
    };

    it('passes every selected Place to the manual filter and skips developments', async () => {
      mockLoadPlaceProjection.mockResolvedValueOnce(multiProjection());
      const result = await publicSearchService.searchInventory({
        canonicalPlaceIds: [PLACE_ID, PLACE_B],
        listingType: 'sale',
      });
      expect(mockLoadPlaceProjection).toHaveBeenCalledWith(undefined, {
        placeIds: [PLACE_ID, PLACE_B],
      });
      const [filters, , , , options] = mockSearchProperties.mock.calls[0];
      expect(filters.canonicalPlaceIds).toEqual([PLACE_ID, PLACE_B]);
      expect(options.provincePlaceId).toBeUndefined();
      expect(mockSearchDevelopments).not.toHaveBeenCalled();
      expect(result.locationState).toBe('resolved');
      expect(result.canonicalPlaceContexts?.map(context => context.label)).toEqual([
        'Approved Place',
        'Second Place',
      ]);
    });

    it('treats a one-item list as the single-Place search', async () => {
      await publicSearchService.searchInventory({
        canonicalPlaceIds: [PLACE_ID],
        listingType: 'sale',
      });
      expect(mockSearchDevelopments).toHaveBeenCalledWith(
        expect.objectContaining({ canonicalPlaceId: PLACE_ID }),
      );
    });

    it('fails closed for a province member or an unresolved member', async () => {
      mockLoadPlaceProjection.mockResolvedValueOnce(multiProjection('province'));
      const withProvince = await publicSearchService.searchInventory({
        canonicalPlaceIds: [PLACE_ID, PLACE_B],
        listingType: 'sale',
      });
      expect(withProvince).toMatchObject({ cards: [], locationState: 'unavailable' });

      mockLoadPlaceProjection.mockResolvedValueOnce(projection('locality'));
      const unresolved = await publicSearchService.searchInventory({
        canonicalPlaceIds: [PLACE_ID, PLACE_B],
        listingType: 'sale',
      });
      expect(unresolved).toMatchObject({ cards: [], locationState: 'unavailable' });
      expect(mockSearchProperties).not.toHaveBeenCalled();
    });

    it('rejects combining the single and list inputs before searching', async () => {
      await expect(
        publicSearchService.searchInventory({
          canonicalPlaceId: PLACE_ID,
          canonicalPlaceIds: [PLACE_ID, PLACE_B],
          listingType: 'sale',
        }),
      ).rejects.toThrow('either one canonical Place or a list');
      expect(mockSearchProperties).not.toHaveBeenCalled();
    });
  });

  it('searches developments by the place members and leaves unit filtering to the unit cards', async () => {
    mockLoadPlaceProjection.mockResolvedValueOnce(projection('locality'));
    await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID, listingType: 'sale', pageSize: 10, minPrice: 1, maxBedrooms: 3,
      developmentResultShape: 'unit_type',
    });
    const sent = mockSearchDevelopments.mock.calls[0][0];
    expect(sent.canonicalPlaceIds).toContain(PLACE_ID);
    expect(sent).toMatchObject({
      transactionType: 'for_sale',
      skipDevelopmentRangeFilters: true,
      minPrice: 1,
      maxBedrooms: 3,
    });
  });

  it('applies price filters to each unit type: a unit above the max price gets no card', async () => {
    mockSearchDevelopments.mockResolvedValue({
      items: [developmentItem(1)],
      total: 1, page: 0, pageSize: 10, hasMore: false, locationState: 'resolved', unpricedHiddenCount: 0,
    });
    const result = await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID, listingType: 'sale', pageSize: 10, maxPrice: 3,
      developmentResultShape: 'unit_type',
    });
    expect(result.cards).toEqual([]);
    expect(result.sourceCounts.development).toBe(0);
  });

  it('asks for rent developments only on a rent search and counts unit types separately', async () => {
    mockSearchProperties.mockResolvedValue({ cards: [card('property', 'p-1', 1)], total: 1 });
    mockSearchDevelopments.mockResolvedValue({
      items: [{ ...developmentItem(1), transactionType: 'for_sale' }],
      total: 1, page: 0, pageSize: 10, hasMore: false, locationState: 'resolved', unpricedHiddenCount: 0,
    });
    const rent = await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID, listingType: 'rent', pageSize: 10,
      developmentResultShape: 'unit_type',
    });
    expect(mockSearchDevelopments.mock.calls[0][0]).toMatchObject({ transactionType: 'for_rent' });
    // A for_sale development never yields rent cards, even if it slipped through.
    expect(rent.sourceCounts).toEqual({ manual: 1, development: 0 });

    mockSearchDevelopments.mockResolvedValue({
      items: [developmentItem(1), developmentItem(2)],
      total: 2, page: 0, pageSize: 10, hasMore: false, locationState: 'resolved', unpricedHiddenCount: 0,
    });
    mockLoadPlaceProjection.mockResolvedValueOnce(projection('locality'));
    const sale = await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID, listingType: 'sale', pageSize: 10,
      developmentResultShape: 'unit_type',
    });
    expect(sale.sourceCounts).toEqual({ manual: 1, development: 2 });
    expect(sale.total).toBe(3);
  });

  it('includes unit types for a multi-Place search, one development query across every member', async () => {
    const PLACE_B = 'pl-place-01-000000000000000000000003';
    const base = projection('locality');
    base.executions.set(PLACE_B, {
      placeId: PLACE_B, scope: 'locality', provincePlaceId: 'pl-place-01-000000000000000000000002',
      cityPlaceId: null, localityPlaceId: PLACE_B, contextAncestorPlaceIds: [],
    } as never);
    base.labels.set(PLACE_B, {
      canonicalPlaceId: PLACE_B, label: 'Second Place', scope: 'locality', province: 'Gauteng', city: '', locality: '',
    } as never);
    mockLoadPlaceProjection.mockResolvedValueOnce(base);
    const result = await publicSearchService.searchInventory({
      canonicalPlaceIds: [PLACE_ID, PLACE_B], listingType: 'sale', pageSize: 10,
      developmentResultShape: 'unit_type',
    });
    const sent = mockSearchDevelopments.mock.calls[0][0];
    expect(sent.canonicalPlaceIds).toEqual(expect.arrayContaining([PLACE_ID, PLACE_B]));
    expect(sent).not.toHaveProperty('canonicalPlaceId');
    expect(result.sourceCounts.development).toBe(2);
  });

  it('ignores the shape when no place is given (no development source)', async () => {
    mockSearchProperties.mockResolvedValue({ cards: [card('property', 'p-1', 1)], total: 1 });
    const result = await publicSearchService.searchInventory({
      listingType: 'sale', pageSize: 10, developmentResultShape: 'unit_type',
    });
    expect(result.cards.map(c => c.id)).toEqual(['p-1']);
    expect(mockSearchDevelopments).not.toHaveBeenCalled();
  });

  it('reaches unit types in later developments: filters run before paging and the total is exact', async () => {
    const items = Array.from({ length: 30 }, (_, index) => {
      const base = developmentItem(index + 1);
      const price = index >= 20 ? 9 : 4;
      return {
        ...base,
        unitTypes: [{ ...base.unitTypes[0], id: `unit-${index + 1}`, priceFrom: price, priceTo: price }],
      };
    });
    mockSearchDevelopments.mockResolvedValue({
      items, total: 30, page: 0, pageSize: 50, hasMore: false, locationState: 'resolved', unpricedHiddenCount: 0,
    });
    const first = await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID, listingType: 'sale', listingSource: 'development', pageSize: 5, minPrice: 5,
      developmentResultShape: 'unit_type',
    });
    expect(first.total).toBe(10);
    expect(first.cards).toHaveLength(5);
    expect(first.hasMore).toBe(true);
    mockLoadPlaceProjection.mockResolvedValueOnce(projection('locality'));
    const second = await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID, listingType: 'sale', listingSource: 'development', pageSize: 5, minPrice: 5, page: 1,
      developmentResultShape: 'unit_type',
    });
    expect(second.cards.map(c => (c as any).unitTypeId)).toEqual([
      'unit-26', 'unit-27', 'unit-28', 'unit-29', 'unit-30',
    ]);
    expect(second.total).toBe(10);
    expect(second.hasMore).toBe(false);
  });

  it('warns and stops at the development bound', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockSearchDevelopments.mockImplementation(async (input: { page: number }) => ({
      items: Array.from({ length: 50 }, (_, index) => developmentItem(input.page * 50 + index + 1)),
      total: 1000, page: input.page, pageSize: 50, hasMore: true, locationState: 'resolved', unpricedHiddenCount: 0,
    }));
    const result = await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID, listingType: 'sale', listingSource: 'development', pageSize: 10,
      developmentResultShape: 'unit_type',
    });
    expect(mockSearchDevelopments).toHaveBeenCalledTimes(4);
    expect(result.total).toBe(200);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('never runs an unfiltered development search when the place cannot be searched', async () => {
    mockLoadPlaceProjection.mockResolvedValueOnce({ ...projection('locality'), labels: new Map() });
    const result = await publicSearchService.searchInventory({
      canonicalPlaceIds: [PLACE_ID, 'pl-place-01-000000000000000000000003'], listingType: 'sale',
      developmentResultShape: 'unit_type',
    });
    expect(result.cards).toEqual([]);
    expect(mockSearchDevelopments).not.toHaveBeenCalled();
  });
});
