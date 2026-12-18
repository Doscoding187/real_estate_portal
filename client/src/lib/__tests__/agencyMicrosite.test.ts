import { describe, expect, it } from 'vitest';
import {
  agencyCardData,
  agencyPropertyTypeFilters,
  buildAgencyJourneys,
  buildLandlordAcquisitionPanel,
  buildSellerAcquisitionPanel,
  contrastRatio,
  coverageSourceCopy,
  firstSentence,
  normalizeHexColor,
  parseAgencyPropertiesQuery,
  partnershipYear,
  resolveAgencyBrand,
  resolveAgencyPrimaryAction,
  shortAreaName,
  withPreviewQuery,
} from '../agencyMicrosite';

const services = (...keys: string[]) => keys.map(key => ({ key, label: key }));

describe('agency microsite brand tokens', () => {
  it('falls back to accessible platform defaults when branding is absent or invalid', () => {
    const brand = resolveAgencyBrand(null);
    expect(brand.primary).toBe('#005CA8');
    expect(brand.isBranded).toBe(false);
    expect(contrastRatio(brand.onPrimary, brand.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(brand.primaryText, '#FFFDF9')).toBeGreaterThanOrEqual(4.5);

    const invalid = resolveAgencyBrand({
      primaryColor: 'red',
      secondaryColor: '#12',
      accentColor: null,
      logoUrl: '  ',
      tagline: '   ',
    });
    expect(invalid.primary).toBe('#005CA8');
    expect(invalid.tagline).toBeNull();
    expect(invalid.logoUrl).toBeNull();
  });

  it('applies declared agency colours and tagline with AA contrast adjustments', () => {
    const brand = resolveAgencyBrand({
      primaryColor: '#B2553B',
      secondaryColor: '#6E7355',
      accentColor: '#96432C',
      logoUrl: '/logo.svg',
      tagline: '  Homes with a sense of place.  ',
    });
    expect(brand.isBranded).toBe(true);
    expect(brand.primary).toMatch(/^#[0-9A-F]{6}$/);
    expect(brand.secondary).toBe('#6E7355');
    expect(brand.tagline).toBe('Homes with a sense of place.');
    expect(brand.logoUrl).toBe('/logo.svg');
    expect(contrastRatio(brand.onPrimary, brand.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(brand.primaryText, '#FFFDF9')).toBeGreaterThanOrEqual(4.5);
  });

  it('adjusts a difficult brand colour until button text and accent text stay readable', () => {
    const brand = resolveAgencyBrand({
      primaryColor: '#F7E017',
      secondaryColor: null,
      accentColor: null,
      logoUrl: null,
      tagline: null,
    });
    expect(contrastRatio(brand.onPrimary, brand.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(brand.primaryText, '#FFFDF9')).toBeGreaterThanOrEqual(4.5);
  });

  it('normalises valid shorthand and full hex colours only', () => {
    expect(normalizeHexColor('#abc')).toBe('#AABBCC');
    expect(normalizeHexColor('b2553b')).toBe('#B2553B');
    expect(normalizeHexColor('#12345')).toBeNull();
    expect(normalizeHexColor('javascript:alert(1)')).toBeNull();
  });
});

describe('agency microsite service adaptation', () => {
  it('adapts the primary CTA to declared services without promising valuations', () => {
    expect(
      resolveAgencyPrimaryAction(services('property_valuations', 'property_sales')),
    ).toMatchObject({
      label: 'Request a valuation',
      intent: 'selling',
    });
    expect(resolveAgencyPrimaryAction(services('property_sales'))).toMatchObject({
      label: 'Discuss selling your property',
      intent: 'selling',
    });
    expect(resolveAgencyPrimaryAction(services('rentals_and_letting'))).toMatchObject({
      label: 'Let your property',
      intent: 'letting',
    });
    expect(resolveAgencyPrimaryAction(services('property_management'))).toMatchObject({
      label: 'Let your property',
      intent: 'letting',
    });
    expect(resolveAgencyPrimaryAction([])).toMatchObject({
      label: 'Send an enquiry',
      intent: 'general',
    });
  });

  it('only shows seller and landlord acquisition panels for supported services', () => {
    expect(buildSellerAcquisitionPanel({ services: services('rentals_and_letting') })).toBeNull();
    expect(buildLandlordAcquisitionPanel({ services: services('property_sales') })).toBeNull();

    const valuation = buildSellerAcquisitionPanel({
      services: services('property_sales', 'property_valuations'),
    });
    expect(valuation?.ctaLabel).toBe('Request a valuation');
    expect(valuation?.copy.toLowerCase()).not.toContain('free');

    const salesOnly = buildSellerAcquisitionPanel({ services: services('property_sales') });
    expect(salesOnly?.ctaLabel).toBe('Discuss selling your property');
    expect(salesOnly?.title).not.toMatch(/worth/i);

    const landlord = buildLandlordAcquisitionPanel({
      services: services('rentals_and_letting', 'property_management'),
    });
    expect(landlord?.ctaLabel).toBe('Arrange a consultation');
    expect(landlord?.copy).toMatch(/full property management/i);

    const lettingOnly = buildLandlordAcquisitionPanel({
      services: services('rentals_and_letting'),
    });
    expect(lettingOnly?.copy).toMatch(/letting process/i);
    expect(lettingOnly?.copy).not.toMatch(/full property management/i);

    const managementOnly = buildLandlordAcquisitionPanel({
      services: services('property_management'),
    });
    expect(managementOnly?.copy).toMatch(/Property management for landlords/i);
  });

  it('builds all four customer journeys with conditional secondary links', () => {
    const journeys = buildAgencyJourneys(
      {
        services: services(
          'property_sales',
          'property_valuations',
          'rentals_and_letting',
          'property_management',
        ),
      },
      '/agencies/demo/properties',
      { hasInventory: true },
    );
    expect(journeys.map(journey => journey.intent)).toEqual([
      'selling',
      'letting',
      'buying',
      'renting',
    ]);
    expect(journeys[0].actionLabel).toBe('Request a valuation');
    expect(journeys[2]).toMatchObject({
      secondaryLabel: 'Browse properties',
      secondaryHref: '/agencies/demo/properties',
    });
    expect(journeys[3]).toMatchObject({
      secondaryHref: '/agencies/demo/properties?listingType=rent',
    });

    const noInventory = buildAgencyJourneys(
      { services: services('property_sales') },
      '/agencies/demo/properties',
      { hasInventory: false },
    );
    expect(noInventory[0].actionLabel).toBe('Send a selling enquiry');
    expect(noInventory[2].secondaryHref).toBeUndefined();
    expect(noInventory[3].secondaryHref).toBeUndefined();
  });

  it('offers canonical property-type filters plus declared specialisation types', () => {
    const base = agencyPropertyTypeFilters({ propertySpecialisations: [] });
    expect(base.map(filter => filter.label)).toEqual([
      'All homes',
      'Houses',
      'Apartments',
      'Townhouses',
    ]);

    const extended = agencyPropertyTypeFilters({
      propertySpecialisations: [
        { key: 'land_and_plots', label: 'Land and plots' },
        { key: 'residential_property', label: 'Residential property' },
        { key: 'industrial_property', label: 'Industrial property' },
      ],
    });
    expect(extended.map(filter => filter.label)).toEqual([
      'All homes',
      'Houses',
      'Apartments',
      'Townhouses',
      'Cluster homes',
      'Farms',
      'Land & plots',
      'Commercial',
    ]);
  });
});

describe('agency inventory cards and routes', () => {
  it('maps canonical public inventory into editable card data', () => {
    const sale = agencyCardData({
      id: 501,
      title: 'Sandton family home',
      listingType: 'sale',
      propertyType: 'house',
      price: 2_500_000,
      bedrooms: 3,
      bathrooms: 2,
      area: 210,
      canonicalPlaceId: 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa',
      images: [{ url: '/img/home.jpg', isPrimary: 1 }],
      detailPresentation: { location: { label: 'Sandton, Johannesburg' } },
    } as any);
    expect(sale).toMatchObject({
      href: '/property/501',
      title: 'Sandton family home',
      listingLabel: 'For sale',
      listingType: 'sale',
      canonicalPlaceId: 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa',
      locationLabel: 'Sandton, Johannesburg',
    });
    expect(sale.priceLabel).toMatch(/2[\s\u00a0]?500[\s\u00a0]?000/);
    expect(sale.metaParts).toEqual(['Sandton, Johannesburg', '3 beds', '2 baths', '210 m²']);

    const rent = agencyCardData({
      id: 502,
      title: 'Sea Point apartment',
      listingType: 'rent',
      propertyType: 'apartment',
      price: 18_500,
      bedrooms: 2,
      bathrooms: 1,
      images: [],
      detailPresentation: { location: { label: 'Sea Point, Cape Town' } },
    } as any);
    expect(rent.listingType).toBe('rent');
    expect(rent.listingLabel).toBe('To rent');
    expect(rent.metaParts).toEqual(['Sea Point, Cape Town', '2 beds', '1 bath']);
  });

  it('parses shareable agency property search filters defensively', () => {
    expect(
      parseAgencyPropertiesQuery(
        '?listingType=rent&canonicalPlaceId=pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa&propertyType=apartment&sort=oldest',
      ),
    ).toEqual({
      listingType: 'rent',
      canonicalPlaceId: 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa',
      propertyType: 'apartment',
      sort: 'oldest',
    });
    expect(
      parseAgencyPropertiesQuery('?listingType=auction&propertyType=castle&sort=random'),
    ).toEqual({
      listingType: 'all',
      canonicalPlaceId: '',
      propertyType: '',
      sort: 'newest',
    });
  });

  it('propagates dev preview state without disturbing canonical links', () => {
    expect(withPreviewQuery('/agencies/demo/properties', 'live')).toBe('/agencies/demo/properties');
    expect(withPreviewQuery('/agencies/demo#portfolio', 'populated')).toBe(
      '/agencies/demo?preview=populated#portfolio',
    );
    expect(
      withPreviewQuery('/agencies/demo/properties?canonicalPlaceId=pl-place-01-x', 'sparse'),
    ).toBe('/agencies/demo/properties?canonicalPlaceId=pl-place-01-x&preview=sparse');
  });

  it('builds honest coverage and positioning copy', () => {
    const declared = coverageSourceCopy({ name: 'Northline', coverageSource: 'agency_declared' });
    expect(declared.note).toMatch(/self-declared coverage and not independently verified/i);
    expect(declared.empty).toMatch(/declared no service areas/i);

    const derived = coverageSourceCopy({ name: 'Northline', coverageSource: 'team_derived' });
    expect(derived.note).toMatch(/team-derived fallback/i);

    expect(partnershipYear('2019-03-12T00:00:00.000Z')).toBe(2019);
    expect(partnershipYear('not-a-date')).toBeNull();
    expect(shortAreaName('Sandton, Johannesburg, Gauteng')).toBe('Sandton');
    expect(firstSentence('First sentence here. Second sentence follows.')).toBe(
      'First sentence here.',
    );
  });
});
