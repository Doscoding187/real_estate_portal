import { describe, expect, it } from 'vitest';
import {
  agencyAreaSummary,
  agencyProfileHref,
  buildAgencyDiscoveryQuery,
  collectAgencyAreaFacets,
  collectAgencyGeographyFacets,
  collectAgencyServiceFacets,
  collectAgencySpecialisationFacets,
  isNewOnPlatform,
  matchesAgencyDirectoryLocation,
  matchesAgencyPlace,
  matchesAgencyProvince,
  matchesAgencySearch,
  matchesAgencyService,
  matchesAgencySpecialisation,
  parseAgencyDiscoveryQuery,
  rotateAgenciesFairly,
  sortAgencyDirectoryResults,
} from '../agencyDiscovery';

const PLACE_SANDTON = 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa';
const PLACE_CAPE_TOWN = 'pl-place-01-bbbbbbbbbbbbbbbbbbbbbbbb';
const PLACE_JOHANNESBURG = 'pl-place-01-21f154cd5d0954c29ec7525f';
const PLACE_GAUTENG = 'pl-place-01-131e3e75ad70424e0f9c869a';
const PLACE_WESTERN_CAPE = 'pl-place-01-203f5f71cb3565521db4718f';

const agency = {
  id: 1,
  name: 'Northline Realty',
  city: 'Johannesburg',
  province: 'Gauteng',
  coverageSource: 'agency_declared' as const,
  services: [
    { key: 'property_sales', label: 'Property sales' },
    { key: 'property_valuations', label: 'Property valuations' },
  ],
  propertySpecialisations: [
    { key: 'residential_property', label: 'Residential property' },
    { key: 'luxury_property', label: 'Luxury property' },
  ],
  coverageAreas: [
    { canonicalPlaceId: PLACE_SANDTON, label: 'Sandton, Johannesburg, Gauteng' },
    { canonicalPlaceId: PLACE_CAPE_TOWN, label: 'Cape Town, Western Cape' },
  ],
  agentCount: 3,
};

describe('agency discovery URL state', () => {
  it('parses a shareable focused search including canonical place and full-results mode', () => {
    expect(
      parseAgencyDiscoveryQuery(
        `?canonicalPlaceId=${PLACE_SANDTON}&q=%20Northline%20&mode=results`,
      ),
    ).toEqual({
      canonicalPlaceId: PLACE_SANDTON,
      province: null,
      cityPlaceId: null,
      suburbPlaceId: null,
      query: 'Northline',
      service: null,
      specialisation: null,
      classification: 'all',
      sort: 'relevant',
      isFocused: true,
      isFullResults: true,
      showAllResults: false,
    });
  });

  it('ignores invalid canonical place ids and does not treat them as focused searches', () => {
    expect(parseAgencyDiscoveryQuery('?canonicalPlaceId=sandton')).toEqual({
      canonicalPlaceId: null,
      province: null,
      cityPlaceId: null,
      suburbPlaceId: null,
      query: '',
      service: null,
      specialisation: null,
      classification: 'all',
      sort: 'relevant',
      isFocused: false,
      isFullResults: false,
      showAllResults: false,
    });
  });

  it('builds a round-trippable query string with focused mode only when requested', () => {
    const focused = buildAgencyDiscoveryQuery({
      canonicalPlaceId: PLACE_SANDTON,
      province: 'Gauteng',
      query: '  Northline  ',
      service: 'property_sales',
      specialisation: 'residential_property',
      isFocused: true,
    });
    expect(focused).toBe(
      `canonicalPlaceId=${encodeURIComponent(PLACE_SANDTON)}&province=Gauteng&q=Northline&service=property_sales&specialisation=residential_property&mode=results`,
    );
    expect(parseAgencyDiscoveryQuery(`?${focused}`)).toMatchObject({
      canonicalPlaceId: PLACE_SANDTON,
      query: 'Northline',
      service: 'property_sales',
      specialisation: 'residential_property',
      isFocused: true,
      isFullResults: true,
    });

    expect(
      buildAgencyDiscoveryQuery({
        canonicalPlaceId: null,
        province: null,
        query: '',
        service: null,
        specialisation: null,
        isFocused: false,
      }),
    ).toBe('');
  });

  it('preserves the supported New classification in shareable discovery state', () => {
    expect(parseAgencyDiscoveryQuery('?classification=new')).toMatchObject({
      classification: 'new',
      isFocused: true,
      isFullResults: false,
    });
    expect(
      buildAgencyDiscoveryQuery({
        canonicalPlaceId: null,
        province: null,
        query: '',
        service: null,
        specialisation: null,
        classification: 'new',
        isFocused: true,
      }),
    ).toBe('classification=new&mode=results');
  });

  it('keeps only known provinces in shareable discovery state', () => {
    expect(parseAgencyDiscoveryQuery('?province=Western%20Cape')).toMatchObject({
      province: 'Western Cape',
      isFocused: true,
      isFullResults: false,
    });
    expect(parseAgencyDiscoveryQuery('?province=Atlantis')).toMatchObject({
      province: null,
      isFocused: false,
    });
    expect(
      buildAgencyDiscoveryQuery({
        canonicalPlaceId: null,
        province: 'KwaZulu-Natal',
        query: '',
        service: null,
        specialisation: null,
        isFocused: false,
      }),
    ).toBe('province=KwaZulu-Natal');
  });

  it('parses supported service and specialisation filters and ignores unknown catalogue keys', () => {
    expect(
      parseAgencyDiscoveryQuery(
        '?service=rentals_and_letting&specialisation=apartments_and_sectional_title',
      ),
    ).toMatchObject({
      service: 'rentals_and_letting',
      specialisation: 'apartments_and_sectional_title',
      isFocused: true,
    });
    expect(parseAgencyDiscoveryQuery('?service=unknown&specialisation=unknown')).toMatchObject({
      service: null,
      specialisation: null,
      isFocused: false,
    });
  });

  it('encodes agency profile slugs safely', () => {
    expect(agencyProfileHref('northline-realty')).toBe('/agencies/northline-realty');
    expect(agencyProfileHref('north / line')).toBe('/agencies/north%20%2F%20line');
  });

  it('preserves the explicit nationwide results flag in shareable directory state', () => {
    const query = buildAgencyDiscoveryQuery({
      canonicalPlaceId: null,
      province: null,
      query: '',
      service: null,
      specialisation: null,
      isFocused: true,
      showAllResults: true,
    });
    expect(query).toBe('view=all&mode=results');
    expect(parseAgencyDiscoveryQuery(`?${query}`)).toMatchObject({
      isFullResults: true,
      showAllResults: true,
      isFocused: true,
    });
    expect(parseAgencyDiscoveryQuery(`?mode=results`)).toMatchObject({
      isFullResults: true,
      showAllResults: false,
    });
  });

  it('round-trips canonical city, suburb, classification and sort directory state', () => {
    const query = buildAgencyDiscoveryQuery({
      canonicalPlaceId: null,
      province: 'Gauteng',
      cityPlaceId: PLACE_JOHANNESBURG,
      suburbPlaceId: PLACE_SANDTON,
      query: '  North ',
      service: 'property_sales',
      specialisation: 'residential_property',
      classification: 'top_rated',
      sort: 'name',
      isFocused: true,
    });
    expect(parseAgencyDiscoveryQuery(`?${query}`)).toMatchObject({
      province: 'Gauteng',
      cityPlaceId: PLACE_JOHANNESBURG,
      suburbPlaceId: PLACE_SANDTON,
      query: 'North',
      service: 'property_sales',
      specialisation: 'residential_property',
      classification: 'top_rated',
      sort: 'name',
      isFocused: true,
      isFullResults: true,
    });
    expect(
      parseAgencyDiscoveryQuery('?city=not-a-place&suburb=also-bad&sort=unknown'),
    ).toMatchObject({
      cityPlaceId: null,
      suburbPlaceId: null,
      sort: 'relevant',
      isFocused: false,
    });
  });
});

describe('agency discovery matching and facets', () => {
  it('searches agency names only and never treats free-text place labels as name matches', () => {
    expect(matchesAgencySearch(agency, 'northline')).toBe(true);
    expect(matchesAgencySearch(agency, 'NORTHLINE')).toBe(true);
    expect(matchesAgencySearch(agency, 'northline gauteng')).toBe(false);
    expect(matchesAgencySearch(agency, 'sandton')).toBe(false);
    expect(matchesAgencySearch(agency, 'gauteng')).toBe(false);
    expect(matchesAgencySearch(agency, 'southern')).toBe(false);
    expect(matchesAgencySearch(agency, '')).toBe(true);
  });

  it('matches canonical places by exact typed identity only', () => {
    expect(matchesAgencyPlace(agency, PLACE_SANDTON)).toBe(true);
    expect(matchesAgencyPlace(agency, PLACE_CAPE_TOWN)).toBe(true);
    expect(matchesAgencyPlace(agency, 'pl-place-01-cccccccccccccccccccccccc')).toBe(false);
    expect(matchesAgencyPlace(agency, 'Sandton')).toBe(false);
    expect(matchesAgencyPlace(agency, null)).toBe(true);
  });

  it('matches declared services and property specialisations and builds facets only from actual data', () => {
    expect(matchesAgencyService(agency, 'property_sales')).toBe(true);
    expect(matchesAgencyService(agency, 'rentals_and_letting')).toBe(false);
    expect(matchesAgencyService(agency, null)).toBe(true);
    expect(matchesAgencySpecialisation(agency, 'residential_property')).toBe(true);
    expect(matchesAgencySpecialisation(agency, 'new_developments')).toBe(false);

    const facets = collectAgencyServiceFacets([
      agency,
      {
        id: 2,
        name: 'Second Agency',
        services: [
          { key: 'property_sales', label: 'Property sales' },
          { key: 'property_sales', label: 'Duplicate' },
          { key: 'rentals_and_letting', label: 'Rentals and letting' },
        ],
      },
      { id: 3, name: 'No declarations', services: [] },
    ]);
    expect(facets).toEqual([
      { key: 'property_sales', label: 'Property sales', count: 2 },
      { key: 'property_valuations', label: 'Property valuations', count: 1 },
      { key: 'rentals_and_letting', label: 'Rentals and letting', count: 1 },
    ]);
    expect(
      collectAgencySpecialisationFacets([
        agency,
        {
          id: 2,
          name: 'Second Agency',
          propertySpecialisations: [{ key: 'residential_property', label: 'Residential property' }],
        },
      ]),
    ).toEqual([
      { key: 'residential_property', label: 'Residential property', count: 2 },
      { key: 'luxury_property', label: 'Luxury property', count: 1 },
    ]);
    expect(collectAgencyServiceFacets([{ id: 3, name: 'None' }])).toEqual([]);
  });

  it('collects canonical area facets once per agency and orders by coverage count then label', () => {
    const facets = collectAgencyAreaFacets([
      {
        ...agency,
        coverageAreas: [
          { canonicalPlaceId: PLACE_SANDTON, label: 'Sandton, Johannesburg, Gauteng' },
          { canonicalPlaceId: PLACE_SANDTON, label: 'Duplicate Sandton' },
          { canonicalPlaceId: PLACE_CAPE_TOWN, label: 'Cape Town, Western Cape' },
        ],
      },
      {
        id: 2,
        name: 'Second Agency',
        coverageAreas: [
          { canonicalPlaceId: PLACE_SANDTON, label: 'Sandton, Johannesburg, Gauteng' },
        ],
      },
      {
        id: 3,
        name: 'Third Agency',
        coverageAreas: [{ canonicalPlaceId: PLACE_CAPE_TOWN, label: 'Cape Town, Western Cape' }],
      },
    ]);

    expect(facets).toEqual([
      {
        canonicalPlaceId: PLACE_CAPE_TOWN,
        label: 'Cape Town',
        fullLabel: 'Cape Town, Western Cape',
        count: 2,
      },
      {
        canonicalPlaceId: PLACE_SANDTON,
        label: 'Sandton',
        fullLabel: 'Sandton, Johannesburg, Gauteng',
        count: 2,
      },
    ]);
  });

  it('matches province discovery only from canonical coverage, never office province text', () => {
    expect(matchesAgencyProvince(agency, 'Gauteng')).toBe(true);
    expect(matchesAgencyProvince(agency, 'Western Cape')).toBe(true);
    expect(matchesAgencyProvince(agency, 'KwaZulu-Natal')).toBe(false);
    expect(matchesAgencyProvince(agency, null)).toBe(true);
    expect(
      matchesAgencyProvince(
        {
          id: 2,
          name: 'Office Only',
          province: 'Gauteng',
          city: 'Johannesburg',
          coverageAreas: [],
        },
        'Gauteng',
      ),
    ).toBe(false);
    expect(
      matchesAgencyProvince(
        {
          id: 3,
          name: 'Canonical Label',
          province: null,
          coverageAreas: [{ canonicalPlaceId: PLACE_CAPE_TOWN, label: 'Cape Town, Western Cape' }],
        },
        'western cape',
      ),
    ).toBe(true);
    expect(
      matchesAgencyProvince(
        {
          id: 4,
          name: 'Alias Province',
          province: null,
          coverageAreas: [{ canonicalPlaceId: PLACE_SANDTON, label: 'Kimberley, Noord-Kaap' }],
        },
        'Northern Cape',
      ),
    ).toBe(true);
  });

  it('treats only non-future agencies created within 180 days as new on the platform', () => {
    const now = Date.UTC(2026, 11, 17, 12, 0, 0);
    expect(isNewOnPlatform(new Date(now - 10 * 24 * 60 * 60 * 1000).toISOString(), now)).toBe(true);
    expect(isNewOnPlatform(new Date(now - 180 * 24 * 60 * 60 * 1000).toISOString(), now)).toBe(
      true,
    );
    expect(isNewOnPlatform(new Date(now - 181 * 24 * 60 * 60 * 1000).toISOString(), now)).toBe(
      false,
    );
    expect(isNewOnPlatform(new Date(now + 24 * 60 * 60 * 1000).toISOString(), now)).toBe(false);
    expect(isNewOnPlatform('not-a-date', now)).toBe(false);
    expect(isNewOnPlatform(null, now)).toBe(false);
  });

  it('summarises coverage labels modestly without inventing coverage', () => {
    expect(agencyAreaSummary({ id: 1, name: 'A', coverageAreas: [] })).toBeNull();
    expect(
      agencyAreaSummary({
        id: 1,
        name: 'A',
        coverageAreas: [{ canonicalPlaceId: PLACE_SANDTON, label: 'Sandton, Johannesburg' }],
      }),
    ).toBe('Sandton');
    expect(agencyAreaSummary(agency)).toBe('Sandton · Cape Town');
    expect(
      agencyAreaSummary({
        id: 1,
        name: 'A',
        coverageAreas: [
          { canonicalPlaceId: PLACE_SANDTON, label: 'Sandton, Johannesburg' },
          { canonicalPlaceId: PLACE_CAPE_TOWN, label: 'Cape Town, Western Cape' },
          { canonicalPlaceId: 'pl-place-01-cccccccccccccccccccccccc', label: 'Durban, KZN' },
        ],
      }),
    ).toBe('Sandton · Cape Town · +1 more');
  });
});

describe('agency directory canonical geography and ordering', () => {
  const canonicalAgency = {
    id: 10,
    name: 'Canonical Realty',
    city: 'Cape Town',
    province: 'Western Cape',
    coverageAreas: [
      {
        canonicalPlaceId: PLACE_SANDTON,
        label: 'Sandton, Johannesburg, Gauteng',
        scope: 'locality' as const,
        provincePlaceId: PLACE_GAUTENG,
        provinceName: 'Gauteng',
        cityPlaceId: PLACE_JOHANNESBURG,
        cityName: 'Johannesburg',
      },
    ],
  };

  it('refines from province to city/town and suburb using canonical coverage context', () => {
    expect(matchesAgencyDirectoryLocation(canonicalAgency, { province: 'Gauteng' })).toBe(true);
    expect(
      matchesAgencyDirectoryLocation(canonicalAgency, {
        province: 'Gauteng',
        cityPlaceId: PLACE_JOHANNESBURG,
      }),
    ).toBe(true);
    expect(
      matchesAgencyDirectoryLocation(canonicalAgency, {
        province: 'Gauteng',
        cityPlaceId: PLACE_JOHANNESBURG,
        suburbPlaceId: PLACE_SANDTON,
      }),
    ).toBe(true);
    expect(
      matchesAgencyDirectoryLocation(canonicalAgency, {
        suburbPlaceId: PLACE_SANDTON,
      }),
    ).toBe(true);
    expect(matchesAgencyDirectoryLocation(canonicalAgency, { province: 'Western Cape' })).toBe(
      false,
    );
    expect(
      matchesAgencyDirectoryLocation(canonicalAgency, {
        cityPlaceId: PLACE_CAPE_TOWN,
      }),
    ).toBe(false);
    expect(
      matchesAgencyDirectoryLocation(canonicalAgency, {
        suburbPlaceId: PLACE_CAPE_TOWN,
      }),
    ).toBe(false);
    expect(
      matchesAgencyDirectoryLocation(
        {
          id: 11,
          name: 'Office Only Realty',
          city: 'Johannesburg',
          province: 'Gauteng',
          coverageAreas: [],
        },
        { province: 'Gauteng', cityPlaceId: PLACE_JOHANNESBURG },
      ),
    ).toBe(false);
  });

  it('builds all nine province facets plus canonical city and suburb options', () => {
    const facets = collectAgencyGeographyFacets([
      canonicalAgency,
      {
        id: 11,
        name: 'City Realty',
        coverageAreas: [
          {
            canonicalPlaceId: PLACE_CAPE_TOWN,
            label: 'Cape Town, Western Cape',
            scope: 'metro_city',
            provincePlaceId: PLACE_WESTERN_CAPE,
            provinceName: 'Western Cape',
            cityPlaceId: PLACE_CAPE_TOWN,
            cityName: 'Cape Town',
          },
        ],
      },
      {
        id: 12,
        name: 'Another Sandton Agency',
        coverageAreas: [
          {
            canonicalPlaceId: PLACE_SANDTON,
            label: 'Sandton, Johannesburg, Gauteng',
            scope: 'locality',
            provincePlaceId: PLACE_GAUTENG,
            provinceName: 'Gauteng',
            cityPlaceId: PLACE_JOHANNESBURG,
            cityName: 'Johannesburg',
          },
        ],
      },
    ]);

    expect(facets.provinces).toHaveLength(9);
    expect(facets.provinces.find(province => province.name === 'Gauteng')).toMatchObject({
      count: 2,
    });
    expect(facets.provinces.find(province => province.name === 'Western Cape')).toMatchObject({
      count: 1,
    });
    expect(facets.provinces.find(province => province.name === 'Limpopo')).toMatchObject({
      count: 0,
    });
    expect(facets.cities).toEqual([
      expect.objectContaining({
        canonicalPlaceId: PLACE_CAPE_TOWN,
        name: 'Cape Town',
        provinceName: 'Western Cape',
        count: 1,
      }),
      expect.objectContaining({
        canonicalPlaceId: PLACE_JOHANNESBURG,
        name: 'Johannesburg',
        provinceName: 'Gauteng',
        count: 2,
      }),
    ]);
    expect(facets.suburbs).toEqual([
      expect.objectContaining({
        canonicalPlaceId: PLACE_SANDTON,
        name: 'Sandton',
        cityPlaceId: PLACE_JOHANNESBURG,
        cityName: 'Johannesburg',
        count: 2,
      }),
    ]);
  });

  it('sorts explicitly by fair rotation, name or newest without listing-volume ranking', () => {
    const pool = [
      { id: 1, name: 'Zebra Realty', joinedAt: '2024-01-01T00:00:00.000Z' },
      { id: 2, name: 'Alpha Realty', joinedAt: '2026-10-01T00:00:00.000Z' },
      { id: 3, name: 'Mid Realty', joinedAt: '2025-06-01T00:00:00.000Z' },
    ];
    expect(sortAgencyDirectoryResults(pool, 'name').map(item => item.name)).toEqual([
      'Alpha Realty',
      'Mid Realty',
      'Zebra Realty',
    ]);
    expect(sortAgencyDirectoryResults(pool, 'newest').map(item => item.id)).toEqual([2, 3, 1]);
    expect(sortAgencyDirectoryResults(pool, 'relevant', '2026-12-18')).toEqual(
      rotateAgenciesFairly(pool, '2026-12-18'),
    );
  });
});

describe('fair default agency rotation', () => {
  const agencies = [1, 2, 3, 4, 5].map(id => ({ id }));

  it('is deterministic for the same daily seed and preserves every agency once', () => {
    const first = rotateAgenciesFairly(agencies, '2026-12-16');
    const second = rotateAgenciesFairly(agencies, '2026-12-16');
    expect(first).toEqual(second);
    expect(first.map(item => item.id).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(first).not.toBe(agencies);
  });

  it('rotates ordering across days rather than fixing one permanent order', () => {
    const orders = new Set(
      ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'].map(seed =>
        rotateAgenciesFairly(agencies, seed)
          .map(item => item.id)
          .join(','),
      ),
    );
    expect(orders.size).toBeGreaterThan(1);
  });
});
