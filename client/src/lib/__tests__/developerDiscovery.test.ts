import { describe, expect, it } from 'vitest';
import {
  buildDeveloperDiscoveryQuery,
  collectSpecializationFacets,
  matchesDeveloperPreview,
  normalizeDeveloperFocusValue,
  parseDeveloperDiscoveryQuery,
} from '../developerDiscovery';

const PLACE = 'pl-place-01-dee61758ef3bda7cd1a258ad';

describe('developer discovery URL state', () => {
  it('parses canonical place, sector, specialization, search, tier, sort and page', () => {
    const state = parseDeveloperDiscoveryQuery(
      `?canonicalPlaceId=${PLACE}&sector=mixed_use&specialization=Luxury&search=Harbour&tier=national&sort=name&page=2`,
    );
    expect(state).toMatchObject({
      canonicalPlaceId: PLACE,
      invalidPlace: false,
      sector: 'mixed_use',
      specialization: 'luxury',
      search: 'Harbour',
      tier: 'national',
      sort: 'name',
      page: 2,
    });
  });

  it('round-trips through the builder, omitting defaults', () => {
    const state = parseDeveloperDiscoveryQuery(
      `?canonicalPlaceId=${PLACE}&sector=commercial&specialization=industrial&search=Loft&sort=recent&page=1`,
    );
    const built = buildDeveloperDiscoveryQuery({ ...state, tier: 'boutique' });
    expect(parseDeveloperDiscoveryQuery(built)).toEqual({ ...state, tier: 'boutique' });
    expect(buildDeveloperDiscoveryQuery(parseDeveloperDiscoveryQuery(''))).toBe('');
  });

  it('rejects unknown sectors/sorts and retired text geography', () => {
    expect(parseDeveloperDiscoveryQuery('?sector=retail').sector).toBeUndefined();
    expect(parseDeveloperDiscoveryQuery('?sort=popular').sort).toBe('relevant');
    expect(parseDeveloperDiscoveryQuery('?province=Gauteng').invalidPlace).toBe(true);
    expect(parseDeveloperDiscoveryQuery('?canonicalPlaceId=not-a-place').invalidPlace).toBe(true);
    expect(parseDeveloperDiscoveryQuery(`?canonicalPlaceId=${PLACE}&page=-3`).page).toBe(0);
  });
});

describe('focus normalization and facets', () => {
  it('normalizes mixed-use variants to one matching key', () => {
    expect(normalizeDeveloperFocusValue(' Mixed-Use ')).toBe('mixed_use');
    expect(normalizeDeveloperFocusValue('MIXED_USE')).toBe('mixed_use');
    expect(normalizeDeveloperFocusValue('  Luxury   Living ')).toBe('luxury living');
  });

  it('counts facets once per publisher, capped and deterministically ordered', () => {
    const facets = collectSpecializationFacets([
      { propertyFocus: ['residential', 'Luxury', 'residential'] },
      { propertyFocus: ['Residential', 'industrial'] },
      { propertyFocus: ['luxury', null, 42, ''] },
      { propertyFocus: 'not-an-array' },
    ]);
    // Count desc, then label asc (deterministic on ties).
    expect(facets).toEqual([
      { value: 'luxury', label: 'Luxury', count: 2 },
      { value: 'residential', label: 'residential', count: 2 },
      { value: 'industrial', label: 'industrial', count: 1 },
    ]);
  });
});

describe('preview matching', () => {
  const publisher = {
    brandName: 'Sample Harbour Workspace',
    headOfficeLocation: 'Durban',
    propertyFocus: ['commercial'],
    demonstratedSectors: [] as string[],
  };

  it('matches sector by declared focus even with no demonstrated projects', () => {
    expect(
      matchesDeveloperPreview(publisher, parseDeveloperDiscoveryQuery('?sector=commercial')),
    ).toBe(true);
    expect(
      matchesDeveloperPreview(publisher, parseDeveloperDiscoveryQuery('?sector=residential')),
    ).toBe(false);
  });

  it('matches demonstrated sectors and names', () => {
    const demonstrated = { ...publisher, demonstratedSectors: ['mixed_use'] };
    expect(
      matchesDeveloperPreview(demonstrated, parseDeveloperDiscoveryQuery('?sector=mixed_use')),
    ).toBe(true);
    expect(
      matchesDeveloperPreview(publisher, parseDeveloperDiscoveryQuery('?search=harbour')),
    ).toBe(true);
    expect(
      matchesDeveloperPreview(publisher, parseDeveloperDiscoveryQuery('?search=cape')),
    ).toBe(false);
  });
});
