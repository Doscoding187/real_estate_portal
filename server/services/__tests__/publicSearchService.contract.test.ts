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

// Mandate A (Principal Architect Assignment 01): blended Homes results must be
// globally ordered, correctly filtered per source, and page-stable. The manual
// mock below behaves like the real source (sorted, paginated slices + exact
// total); the development mock returns one development with two unit types.
describe('publicSearchService Mandate A mixed-inventory paging', () => {
  const manualIds = Array.from({ length: 24 }, (_, i) => `M${i + 1}`);

  function manualCard(id: string, price: number, listedDate: string) {
    return {
      ...card('property', id, price),
      listedDate: new Date(listedDate),
      bedrooms: 3,
      bathrooms: 2,
      area: 120,
      internalAreaM2: 120,
    };
  }

  function mixedDevelopment() {
    return {
      ...developmentItem(1),
      createdAt: '2026-01-15T00:00:00.000Z',
      unitTypes: [
        { id: 'u700', label: 'Compact', bedrooms: 1, bathrooms: 1, priceFrom: 700000, priceTo: 700000, availableUnits: 2, totalUnits: 2, availabilityState: 'available', unitSize: 60 },
        { id: 'u800', label: 'Compact larger', bedrooms: 1, bathrooms: 1, priceFrom: 800000, priceTo: 800000, availableUnits: 1, totalUnits: 1, availabilityState: 'available', unitSize: 60 },
      ],
      unitTypeCount: 2,
      availableUnitTypeCount: 2,
    };
  }

  function setupMixedInventory(manuals: ReturnType<typeof manualCard>[]) {
    mockLoadPlaceProjection.mockResolvedValue(projection('locality'));
    mockSearchProperties.mockImplementation(
      async (filters: any, sortOption: string, page: number, pageSize: number) => {
        let rows = manuals.filter(entry => {
          if (filters.minBathrooms !== undefined && !(entry.bathrooms !== undefined && entry.bathrooms >= filters.minBathrooms)) return false;
          if (filters.minFloorSize !== undefined && !(entry.internalAreaM2 !== undefined && entry.internalAreaM2 >= filters.minFloorSize)) return false;
          return true;
        });
        const byDate = (a: any, b: any) => new Date(a.listedDate).getTime() - new Date(b.listedDate).getTime();
        const byPrice = (a: any, b: any) => a.price - b.price;
        // The real manual source ties-break on ascending numeric id.
        const byId = (a: any, b: any) => Number(String(a.id).replace(/\D/g, '')) - Number(String(b.id).replace(/\D/g, ''));
        rows = [...rows].sort((a, b) => {
          if (sortOption === 'price_asc') return byPrice(a, b) || byId(a, b);
          if (sortOption === 'price_desc') return -byPrice(a, b) || byId(a, b);
          if (sortOption === 'date_asc') return byDate(a, b) || byId(a, b);
          return -byDate(a, b) || byId(a, b);
        });
        return { cards: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length };
      },
    );
    mockSearchDevelopments.mockImplementation(async (input: any) => ({
      items: [mixedDevelopment()],
      total: 1,
      page: input.page ?? 0,
      pageSize: input.pageSize ?? 10,
      hasMore: false,
      locationState: 'resolved',
      unpricedHiddenCount: 0,
    }));
  }

  function defaultManuals() {
    return manualIds.map((id, i) =>
      manualCard(id, 1000000 + i * 50000, new Date(Date.UTC(2026, 0, 1 + (i + 1))).toISOString()),
    );
  }

  const mixedSearch = (over: Record<string, unknown> = {}) =>
    publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID,
      listingType: 'sale',
      developmentResultShape: 'unit_type',
      pageSize: 12,
      ...over,
    } as never);

  beforeEach(() => {
    vi.clearAllMocks();
    setupMixedInventory(defaultManuals());
  });

  it('24+2 price_asc: 12/12/2, 26 distinct, cheapest units first, nothing lost or repeated', async () => {
    const pages = await Promise.all([0, 1, 2].map(p => mixedSearch({ sortOption: 'price_asc', page: p })));
    expect(pages.map(p => p.cards.length)).toEqual([12, 12, 2]);
    expect(pages.map(p => p.total)).toEqual([26, 26, 26]);
    expect(pages.map(p => p.hasMore)).toEqual([true, true, false]);
    expect(pages.map(p => p.sourceCounts)).toEqual([
      { manual: 24, development: 2 },
      { manual: 24, development: 2 },
      { manual: 24, development: 2 },
    ]);
    const ids = pages.flatMap(p => p.cards.map(c => c.id));
    expect(new Set(ids).size).toBe(26);
    expect(ids).toContain('M11');
    expect(ids).toContain('M23');
    expect(pages[0].cards.map(c => c.id)).toEqual([
      '1:u700', '1:u800', ...manualIds.slice(0, 10),
    ]);
    expect(pages[1].cards.map(c => c.id)).toEqual(manualIds.slice(10, 22));
    expect(pages[2].cards.map(c => c.id)).toEqual(manualIds.slice(22));
  });

  it('24+2 price_desc: global descending order across pages', async () => {
    const pages = await Promise.all([0, 1, 2].map(p => mixedSearch({ sortOption: 'price_desc', page: p })));
    const ids = pages.flatMap(p => p.cards.map(c => c.id));
    expect(new Set(ids).size).toBe(26);
    expect(pages[0].cards.map(c => c.id)).toEqual([...manualIds].reverse().slice(0, 12));
    expect(pages[1].cards.map(c => c.id)).toEqual([...manualIds].reverse().slice(12));
    expect(pages[2].cards.map(c => c.id)).toEqual(['1:u800', '1:u700']);
  });

  it('default relevance is a stable global date order (property wins date ties)', async () => {
    const pages = await Promise.all([0, 1, 2].map(p => mixedSearch({ page: p })));
    const ids = pages.flatMap(p => p.cards.map(c => c.id));
    expect(new Set(ids).size).toBe(26);
    expect(pages[0].cards.map(c => c.id)).toEqual([
      ...[...manualIds].reverse().slice(0, 10),
      'M14',
      '1:u700',
    ]);
    expect(pages[1].cards[0].id).toBe('1:u800');
    expect(pages[2].cards.map(c => c.id)).toEqual(['M2', 'M1']);
  });

  it('unit bathroom and size filters exclude the 60m2 one-bath units', async () => {
    const pages = await Promise.all(
      [0, 1].map(p => mixedSearch({ sortOption: 'price_asc', page: p, minBathrooms: 2, minArea: 90 })),
    );
    expect(pages[0].total).toBe(24);
    expect(pages.flatMap(p => p.cards.map(c => c.id))).toEqual(manualIds);
  });

  it('tied prices stay complete and stable in both directions', async () => {
    setupMixedInventory(manualIds.map((id, i) => manualCard(id, 1000000, defaultManuals()[i].listedDate as unknown as string)));
    mockSearchDevelopments.mockResolvedValue({
      items: [{
        ...mixedDevelopment(),
        unitTypes: mixedDevelopment().unitTypes.map(u => ({ ...u, priceFrom: 1000000, priceTo: 1000000 })),
      }],
      total: 1, page: 0, pageSize: 50, hasMore: false, locationState: 'resolved', unpricedHiddenCount: 0,
    });
    for (const sortOption of ['price_asc', 'price_desc'] as const) {
      const pages = await Promise.all([0, 1, 2].map(p => mixedSearch({ sortOption, page: p })));
      const ids = pages.flatMap(p => p.cards.map(c => c.id));
      expect(new Set(ids).size).toBe(26);
      expect(pages[0].cards.map(c => c.id)).toEqual(manualIds.slice(0, 12));
      expect(pages[1].cards.map(c => c.id)).toEqual(manualIds.slice(12));
      expect(pages[2].cards.map(c => c.id)).toEqual(['1:u700', '1:u800']);
    }
  });

  it('zero manual source still returns the unit cards, globally ordered', async () => {
    setupMixedInventory([]);
    // Units arrive in display order (dearer first); price_asc must fix that.
    mockSearchDevelopments.mockResolvedValue({
      items: [{
        ...mixedDevelopment(),
        unitTypes: [...mixedDevelopment().unitTypes].reverse(),
      }],
      total: 1, page: 0, pageSize: 50, hasMore: false, locationState: 'resolved', unpricedHiddenCount: 0,
    });
    const result = await mixedSearch({ sortOption: 'price_asc' });
    expect(result.total).toBe(2);
    expect(result.sourceCounts).toEqual({ manual: 0, development: 2 });
    expect(result.cards.map(c => c.id)).toEqual(['1:u700', '1:u800']);
  });

  it('development-only unit search orders units by price across developments', async () => {
    mockSearchProperties.mockResolvedValue({ cards: [], total: 0 });
    mockSearchDevelopments.mockResolvedValue({
      items: [
        {
          ...developmentItem(1),
          unitTypes: [
            { id: 'dear', label: 'Dear', bedrooms: 2, bathrooms: 1, priceFrom: 800000, priceTo: 800000, availableUnits: 1, totalUnits: 1, availabilityState: 'available', unitSize: 70 },
          ],
        },
        {
          ...developmentItem(2),
          unitTypes: [
            { id: 'cheap', label: 'Cheap', bedrooms: 2, bathrooms: 1, priceFrom: 700000, priceTo: 700000, availableUnits: 1, totalUnits: 1, availabilityState: 'available', unitSize: 70 },
          ],
        },
      ],
      total: 2, page: 0, pageSize: 50, hasMore: false, locationState: 'resolved', unpricedHiddenCount: 0,
    });
    const result = await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID, listingType: 'sale', listingSource: 'development',
      developmentResultShape: 'unit_type', sortOption: 'price_asc', pageSize: 10,
    });
    expect(result.cards.map(c => c.id)).toEqual(['2:cheap', '1:dear']);
  });

  it('page overflow canonicalizes to the last page with the same membership', async () => {
    const last = await mixedSearch({ sortOption: 'price_asc', page: 2 });
    const overflow = await mixedSearch({ sortOption: 'price_asc', page: 99 });
    expect(overflow.page).toBe(2);
    expect(overflow.cards.map(c => c.id)).toEqual(last.cards.map(c => c.id));
    expect(overflow.hasMore).toBe(false);
  });

  it('changing page size never reallocates earlier results', async () => {
    const small = await mixedSearch({ sortOption: 'price_asc', page: 0, pageSize: 5 });
    const large = await mixedSearch({ sortOption: 'price_asc', page: 0, pageSize: 12 });
    expect(large.cards.slice(0, 5).map(c => c.id)).toEqual(small.cards.map(c => c.id));
    const second = await mixedSearch({ sortOption: 'price_asc', page: 1, pageSize: 5 });
    expect(second.cards.map(c => c.id)).toEqual(large.cards.slice(5, 10).map(c => c.id));
  });

  it('trending keeps rail promotion: one page mixes both sources', async () => {
    const result = await mixedSearch({ sortOption: 'trending', pageSize: 10 });
    expect(result.cards).toHaveLength(10);
    // The rail mixer allocates against the fetched window (10 manuals + 2 units).
    expect(result.cards.filter(c => c.id.includes(':'))).toHaveLength(2);
    expect(result.cards.filter(c => !c.id.includes(':'))).toHaveLength(8);
  });

  it('rent unit bathroom bounds use the unit facts, unknown bathrooms never match', async () => {
    mockSearchProperties.mockResolvedValue({ cards: [], total: 0 });
    mockSearchDevelopments.mockResolvedValue({
      items: [{
        ...developmentItem(9),
        transactionType: 'for_rent',
        unitTypes: [
          { id: 'r1', label: 'One bath', bedrooms: 2, bathrooms: 1, priceFrom: 9000, priceTo: 9000, availableUnits: 1, totalUnits: 1, availabilityState: 'available', unitSize: 80 },
          { id: 'r2', label: 'Two bath', bedrooms: 2, bathrooms: 2, priceFrom: 12000, priceTo: 12000, availableUnits: 1, totalUnits: 1, availabilityState: 'available', unitSize: 95 },
          { id: 'r3', label: 'Unknown bath', bedrooms: 2, bathrooms: null, priceFrom: 5000, priceTo: 5000, availableUnits: 1, totalUnits: 1, availabilityState: 'available', unitSize: 80 },
          { id: 'r4', label: 'Unknown size', bedrooms: 2, bathrooms: 1, priceFrom: 6000, priceTo: 6000, availableUnits: 1, totalUnits: 1, availabilityState: 'available', unitSize: null },
        ],
      }],
      total: 1, page: 0, pageSize: 50, hasMore: false, locationState: 'resolved', unpricedHiddenCount: 0,
    });
    const capped = await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID, listingType: 'rent', listingSource: 'development',
      developmentResultShape: 'unit_type', maxBathrooms: 1, pageSize: 10,
    });
    expect(capped.cards.map(c => (c as any).unitTypeId).sort()).toEqual(['r1', 'r4']);

    const floored = await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID, listingType: 'rent', listingSource: 'development',
      developmentResultShape: 'unit_type', minBathrooms: 1, minArea: 90, pageSize: 10,
    });
    expect(floored.cards.map(c => (c as any).unitTypeId)).toEqual(['r2']);
  });

  it('whole-development default shape uses the same global date order and puts unpriced developments last', async () => {
    mockSearchDevelopments.mockResolvedValue({
      items: [{
        ...developmentItem(5),
        priceFrom: null,
        priceTo: null,
        createdAt: '2026-02-01T00:00:00.000Z',
      }],
      total: 1, page: 0, pageSize: 12, hasMore: false, locationState: 'resolved', unpricedHiddenCount: 1,
    });
    const byDate = await mixedSearch({ developmentResultShape: undefined, sortOption: undefined, page: 0 });
    expect(byDate.cards[0].id).toBe('5');
    // Unpriced developments sort last (never as price 0): globally 25th of 25,
    // so it lands alone on the third page instead of heading the first.
    const byPricePages = await Promise.all(
      [0, 1, 2].map(p => mixedSearch({ developmentResultShape: undefined, sortOption: 'price_asc', page: p })),
    );
    expect(byPricePages[0].cards.map(c => c.id)).not.toContain('5');
    expect(byPricePages[2].cards.map(c => c.id)).toEqual(['5']);
  });

  it('an explicit erf bound excludes unit cards instead of ignoring the filter', async () => {
    const result = await mixedSearch({ sortOption: 'price_asc', page: 0, minErfSize: 500 });
    expect(result.sourceCounts).toEqual({ manual: 24, development: 0 });
    expect(result.total).toBe(24);
    expect(result.cards.map(c => c.id)).toEqual(manualIds.slice(0, 12));
  });

  it('marks results when the unit-type development bound cuts the set', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockSearchDevelopments.mockImplementation(async (input: { page: number }) => ({
      items: Array.from({ length: 50 }, (_, index) => developmentItem(input.page * 50 + index + 1)),
      total: 1000, page: input.page, pageSize: 50, hasMore: true, locationState: 'resolved', unpricedHiddenCount: 0,
    }));
    const result = await publicSearchService.searchInventory({
      canonicalPlaceId: PLACE_ID, listingType: 'sale', listingSource: 'development', pageSize: 10,
      developmentResultShape: 'unit_type',
    });
    expect(result.unitTypeDevelopmentBoundApplied).toBe(true);
    expect(result.sourceCounts.development).toBe(200);
    warn.mockRestore();
  });
});
