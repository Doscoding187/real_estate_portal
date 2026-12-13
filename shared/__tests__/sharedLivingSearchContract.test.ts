import { describe, expect, it } from 'vitest';
import {
  appendSharedLivingSearchReturn,
  buildSharedLivingSearchParams,
  getSharedLivingSearchReturn,
  parseSharedLivingSearchParams,
  resolveSharedLivingSearchGeography,
} from '../sharedLivingSearchContract';

describe('Shared Living search geography contract', () => {
  const PLACE_A = 'pl-place-01-000000000000000000000001';
  const PLACE_B = 'pl-place-01-000000000000000000000002';

  it('accepts one canonical Place identity without converting it to a runtime handle', () => {
    expect(resolveSharedLivingSearchGeography({ canonicalPlaceId: PLACE_A })).toEqual({
      status: 'canonical',
      canonicalPlaceIds: [PLACE_A],
    });
  });

  it('accepts a bounded Place selection but rejects duplicates and malformed identities', () => {
    expect(
      resolveSharedLivingSearchGeography({ canonicalPlaceIds: [PLACE_A, PLACE_B] }),
    ).toMatchObject({
      status: 'canonical',
      canonicalPlaceIds: [PLACE_A, PLACE_B],
    });
    expect(
      resolveSharedLivingSearchGeography({ canonicalPlaceIds: [PLACE_A, PLACE_A] }),
    ).toMatchObject({
      status: 'invalid',
    });
    expect(
      resolveSharedLivingSearchGeography({ canonicalPlaceIds: [PLACE_A, 'city:12'] }),
    ).toMatchObject({
      status: 'invalid',
    });
  });

  it('rejects mixed geography authorities and leaves scope empty without a Place identity', () => {
    expect(
      resolveSharedLivingSearchGeography({
        canonicalPlaceId: PLACE_A,
        canonicalPlaceIds: [PLACE_A, PLACE_B],
      }),
    ).toMatchObject({ status: 'invalid' });
    expect(resolveSharedLivingSearchGeography({})).toEqual({ status: 'none' });
  });

  it('only carries an internal Shared Living discovery return path into detail links', () => {
    expect(
      appendSharedLivingSearchReturn(
        '/shared-living/room-1',
        `/shared-living?canonicalPlaceId=${PLACE_A}`,
      ),
    ).toBe(`/shared-living/room-1?returnTo=%2Fshared-living%3FcanonicalPlaceId%3D${PLACE_A}`);
    expect(
      getSharedLivingSearchReturn(`?returnTo=%2Fshared-living%3FcanonicalPlaceId%3D${PLACE_A}`),
    ).toBe(`/shared-living?canonicalPlaceId=${PLACE_A}`);
    expect(appendSharedLivingSearchReturn('/shared-living/room-1', 'https://outside.example')).toBe(
      '/shared-living/room-1',
    );
  });
});

describe('Shared Living discovery URL contract', () => {
  const PLACE_A = 'pl-place-01-000000000000000000000001';

  it('reads a copied student link into the exact request state', () => {
    expect(
      parseSharedLivingSearchParams(
        `canonicalPlaceId=${PLACE_A}&market=student&maxPrice=5000`,
      ),
    ).toEqual({
      canonicalPlaceId: PLACE_A,
      marketTag: 'student',
      maxPrice: 5000,
    });
  });

  it('accepts the request vocabulary marketTag as well as the composer market key', () => {
    expect(parseSharedLivingSearchParams('marketTag=room_share')).toEqual({
      marketTag: 'room_share',
    });
    expect(parseSharedLivingSearchParams('market=independent_micro')).toEqual({
      marketTag: 'independent_micro',
    });
  });

  it('drops invalid, unknown and contradictory values instead of coercing them', () => {
    expect(parseSharedLivingSearchParams('market=luxury&maxPrice=abc&canonicalPlaceId=city:12')).toEqual(
      {},
    );
    expect(parseSharedLivingSearchParams('minPrice=9000&maxPrice=5000')).toEqual({});
    expect(parseSharedLivingSearchParams('maxPrice=-1')).toEqual({});
    expect(parseSharedLivingSearchParams('furnished=unknown&bathroom=mine')).toEqual({});
    expect(parseSharedLivingSearchParams('availableFrom=next-week')).toEqual({});
  });

  it('round-trips through the canonical composer URL', () => {
    const state = {
      marketTag: 'student' as const,
      canonicalPlaceId: PLACE_A,
      minPrice: 3000,
      maxPrice: 5000,
      furnished: 'furnished' as const,
      bathroom: 'own' as const,
      availableFrom: '2027-01-15',
    };
    const params = buildSharedLivingSearchParams(state);
    expect(params.toString()).toBe(
      `market=student&canonicalPlaceId=${PLACE_A}&minPrice=3000&maxPrice=5000&furnished=furnished&bathroom=own&availableFrom=2027-01-15`,
    );
    expect(parseSharedLivingSearchParams(params)).toEqual(state);
  });

  it('omits the route-owned default market so the URL stays canonical', () => {
    const params = buildSharedLivingSearchParams(
      { marketTag: 'student', canonicalPlaceId: PLACE_A, maxPrice: 5000 },
      { marketTag: 'student' },
    );
    // The student route supplies the market; the URL carries only what the
    // consumer explicitly changed beyond it.
    expect(params.toString()).toBe(`canonicalPlaceId=${PLACE_A}&maxPrice=5000`);
  });
});
