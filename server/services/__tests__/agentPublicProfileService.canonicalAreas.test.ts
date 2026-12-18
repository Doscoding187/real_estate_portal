import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockLoadCanonicalPlaceSearchProjection } = vi.hoisted(() => ({
  mockLoadCanonicalPlaceSearchProjection: vi.fn(),
}));

vi.mock('../canonicalPlaceSearchService', () => ({
  loadCanonicalPlaceSearchProjection: mockLoadCanonicalPlaceSearchProjection,
  canonicalPlaceSearchMembers: vi.fn(),
}));

import { resolveCanonicalAgentAreas } from '../agentPublicProfileService';

const PLACE_SANDTON = 'pl-place-01-dee61758ef3bda7cd1a258ad';
const PLACE_JOHANNESBURG = 'pl-place-01-21f154cd5d0954c29ec7525f';
const PLACE_GAUTENG = 'pl-place-01-131e3e75ad70424e0f9c869a';

describe('resolveCanonicalAgentAreas canonical hierarchy context', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoadCanonicalPlaceSearchProjection.mockResolvedValue({
      executions: new Map([
        [
          PLACE_SANDTON,
          {
            placeId: PLACE_SANDTON,
            scope: 'locality',
            provincePlaceId: PLACE_GAUTENG,
            cityPlaceId: null,
            localityPlaceId: PLACE_SANDTON,
            contextAncestorPlaceIds: [],
          },
        ],
        [
          PLACE_JOHANNESBURG,
          {
            placeId: PLACE_JOHANNESBURG,
            scope: 'metro_city',
            provincePlaceId: PLACE_GAUTENG,
            cityPlaceId: null,
            localityPlaceId: null,
            contextAncestorPlaceIds: [],
          },
        ],
      ]),
      labels: new Map([
        [
          PLACE_SANDTON,
          {
            canonicalPlaceId: PLACE_SANDTON,
            label: 'Sandton',
            placeType: 'suburb',
            scope: 'locality',
            province: 'Gauteng',
            city: '',
            locality: 'Sandton',
          },
        ],
        [
          PLACE_JOHANNESBURG,
          {
            canonicalPlaceId: PLACE_JOHANNESBURG,
            label: 'Johannesburg',
            placeType: 'city',
            scope: 'metro_city',
            province: 'Gauteng',
            city: 'Johannesburg',
            locality: '',
          },
        ],
      ]),
    });
  });

  it('keeps the default projection unchanged for existing agent consumers', async () => {
    const areas = await resolveCanonicalAgentAreas(undefined, [
      { canonicalPlaceId: PLACE_SANDTON, label: 'Sandton, Gauteng' },
    ]);
    expect(areas).toEqual([
      {
        canonicalPlaceId: PLACE_SANDTON,
        name: 'Sandton, Gauteng',
        type: 'suburb',
        url: expect.any(String),
      },
    ]);
    expect(Object.keys(areas[0]).sort()).toEqual(['canonicalPlaceId', 'name', 'type', 'url']);
  });

  it('includes canonical province, city and scope context only when requested', async () => {
    const areas = await resolveCanonicalAgentAreas(
      undefined,
      [
        { canonicalPlaceId: PLACE_SANDTON, label: 'Sandton' },
        { canonicalPlaceId: PLACE_JOHANNESBURG, label: 'Johannesburg' },
      ],
      { includeContext: true },
    );
    expect(areas[0]).toMatchObject({
      canonicalPlaceId: PLACE_SANDTON,
      name: 'Sandton, Gauteng',
      type: 'suburb',
      scope: 'locality',
      provincePlaceId: PLACE_GAUTENG,
      provinceName: 'Gauteng',
      cityPlaceId: null,
      cityName: null,
    });
    expect(areas[1]).toMatchObject({
      canonicalPlaceId: PLACE_JOHANNESBURG,
      name: 'Johannesburg, Gauteng',
      type: 'city',
      scope: 'metro_city',
      provincePlaceId: PLACE_GAUTENG,
      provinceName: 'Gauteng',
      cityPlaceId: PLACE_JOHANNESBURG,
      cityName: 'Johannesburg',
    });
  });
});
