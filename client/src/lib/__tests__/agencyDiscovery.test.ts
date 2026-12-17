import { describe, expect, it } from 'vitest';
import {
  agencyAreaSummary,
  agencyProfileHref,
  buildAgencyDiscoveryQuery,
  collectAgencyAreaFacets,
  collectAgencyServiceFacets,
  collectAgencySpecialisationFacets,
  isNewOnPlatform,
  matchesAgencyPlace,
  matchesAgencyProvince,
  matchesAgencySearch,
  matchesAgencyService,
  matchesAgencySpecialisation,
  parseAgencyDiscoveryQuery,
  rotateAgenciesFairly,
} from '../agencyDiscovery';

const PLACE_SANDTON = 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa';
const PLACE_CAPE_TOWN = 'pl-place-01-bbbbbbbbbbbbbbbbbbbbbbbb';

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
      query: 'Northline',
      service: null,
      specialisation: null,
      classification: 'all',
      isFocused: true,
      isFullResults: true,
    });
  });

  it('ignores invalid canonical place ids and does not treat them as focused searches', () => {
    expect(parseAgencyDiscoveryQuery('?canonicalPlaceId=sandton')).toEqual({
      canonicalPlaceId: null,
      province: null,
      query: '',
      service: null,
      specialisation: null,
      classification: 'all',
      isFocused: false,
      isFullResults: false,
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
