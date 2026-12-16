import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import type { SQL } from 'drizzle-orm';

const { getDatabase, mockDevelopmentIdsForPlace } = vi.hoisted(() => ({
  getDatabase: vi.fn(),
  mockDevelopmentIdsForPlace: vi.fn(),
}));

vi.mock('../../db-connection', () => ({ getDb: getDatabase }));
vi.mock('../developmentPlaceAssignmentService', () => ({
  listDevelopmentIdsForCanonicalPlace: mockDevelopmentIdsForPlace,
}));

import {
  listPublicCataloguePublishers,
  resolveDeclaredProvincePlaceIds,
} from '../developerIdentityService';

const PLACE_ID = 'pl-place-01-dee61758ef3bda7cd1a258ad';
const developmentIds = [901];
const queryResults: unknown[][] = [];
const queryObservations: Array<{ where: unknown[]; limits: number[]; offsets: number[] }> = [];

type MockQuery = PromiseLike<unknown[]> & {
  from(...args: unknown[]): MockQuery;
  leftJoin(...args: unknown[]): MockQuery;
  where(...args: unknown[]): MockQuery;
  orderBy(...args: unknown[]): MockQuery;
  limit(value: number): MockQuery;
  offset(value: number): MockQuery;
  groupBy(...args: unknown[]): MockQuery;
};

function makeQuery(result: unknown[]) {
  const observation = { where: [] as unknown[], limits: [] as number[], offsets: [] as number[] };
  queryObservations.push(observation);
  const resultPromise = Promise.resolve(result);
  let query: MockQuery;
  query = {
    from: () => query,
    leftJoin: () => query,
    where: (...args: unknown[]) => {
      observation.where.push(args[0]);
      return query;
    },
    orderBy: () => query,
    limit: value => {
      observation.limits.push(value);
      return query;
    },
    offset: value => {
      observation.offsets.push(value);
      return query;
    },
    groupBy: () => query,
    then: resultPromise.then.bind(resultPromise),
  };
  return query;
}

beforeEach(() => {
  vi.clearAllMocks();
  queryResults.length = 0;
  queryObservations.length = 0;
  mockDevelopmentIdsForPlace.mockResolvedValue(developmentIds);
  getDatabase.mockResolvedValue({
    select: vi.fn(() => {
      const query = makeQuery(queryResults.shift() ?? []);
      return query;
    }),
  });
});

describe('canonical Place developer directory filter', () => {
  it('filters public developers through exact assigned Development IDs', async () => {
    queryResults.push(
      [{ publisherId: 17 }],
      [{ searchScope: 'locality' }],
      [
        {
          publisher: {
            id: 17,
            name: 'Sandton Homes',
            publisherType: 'developer',
            authorityKind: 'developer_first_party',
          },
        },
      ],
      [{ publisherId: 17, count: 1 }],
    );

    const result = await listPublicCataloguePublishers({
      canonicalPlaceId: PLACE_ID,
      search: 'Homes',
      limit: 25,
      offset: 24,
    });

    expect(mockDevelopmentIdsForPlace).toHaveBeenCalledWith(PLACE_ID);
    const developmentQuery = new MySqlDialect().sqlToQuery(queryObservations[0].where[0] as SQL);
    expect(developmentQuery.sql).toContain('`developments`.`id`');
    expect(developmentQuery.sql).toContain('`developments`.`isPublished`');
    expect(developmentQuery.sql).toContain('`developments`.`approval_status`');
    expect(developmentQuery.sql).not.toContain('`developments`.`province`');
    expect(developmentQuery.params).toContain(901);
    expect(queryObservations[2].limits).toEqual([25]);
    expect(queryObservations[2].offsets).toEqual([24]);
    expect(result).toEqual([
      expect.objectContaining({
        id: 17,
        name: 'Sandton Homes',
        developmentCount: 1,
      }),
    ]);
  });

  it('matches sector by declared focus or demonstrated projects and returns demonstrated sectors', async () => {
    queryResults.push(
      [
        {
          publisher: {
            id: 17,
            name: 'Sandton Homes',
            publisherType: 'developer',
            authorityKind: 'developer_first_party',
          },
        },
      ],
      [{ publisherId: 17, count: 2 }],
      [
        { publisherId: 17, developmentType: 'residential' },
        { publisherId: 17, developmentType: 'mixed_use' },
      ],
    );

    const result = await listPublicCataloguePublishers({ sector: 'residential', limit: 25, offset: 0 });

    const publisherQuery = new MySqlDialect().sqlToQuery(queryObservations[0].where[0] as SQL);
    // Declared side: exact-token match over lowercased propertyFocus JSON.
    expect(publisherQuery.sql).toContain('property_focus');
    // Demonstrated side: eligible developments of the mapped type.
    expect(publisherQuery.sql).toMatch(/`developments`\.`development_?[Tt]ype`/);
    expect(publisherQuery.params).toContain('residential');
    expect(result[0]).toMatchObject({
      id: 17,
      demonstratedSectors: ['residential', 'mixed_use'],
    });
  });

  it('resolves declared province names canonically and fails closed on ambiguity', () => {
    const provinces = [
      { placeId: 'gp', names: ['Gauteng'] },
      { placeId: 'wc', names: ['Western Cape'] },
      { placeId: 'nw', names: ['North West'] },
      { placeId: 'dup-a', names: ['Springfield'] },
      { placeId: 'dup-b', names: ['Springfield'] },
    ];
    expect(
      resolveDeclaredProvincePlaceIds(
        [' gauteng ', 'North-West', 'Western Cape', 'Springfield', 'Nowhere', 42, null],
        provinces,
      ),
    ).toEqual(['gp', 'nw', 'wc']);
  });

  it('includes declared-province publishers without projects in a province search', async () => {
    const GAUTENG = 'pl-place-01-131e3e75ad70424e0f9c869a';
    const WESTERN_CAPE = 'pl-place-01-203f5f71cb3565521db4718f';
    queryResults.push(
      [{ publisherId: 17 }],
      [{ searchScope: 'province' }],
      [{ placeId: GAUTENG }, { placeId: WESTERN_CAPE }],
      [
        { placeId: GAUTENG, name: 'Gauteng' },
        { placeId: WESTERN_CAPE, name: 'Western Cape' },
      ],
      [
        { id: 18, operatingProvinces: ['gauteng'] },
        { id: 19, operatingProvinces: ['Western Cape'] },
      ],
      [
        {
          publisher: {
            id: 17,
            name: 'Sandton Homes',
            publisherType: 'developer',
            authorityKind: 'developer_first_party',
          },
        },
        {
          publisher: {
            id: 18,
            name: 'Declared Estates',
            publisherType: 'developer',
            authorityKind: 'developer_first_party',
          },
        },
      ],
      [{ publisherId: 17, count: 2 }],
      [{ publisherId: 17, developmentType: 'residential' }],
    );

    const result = await listPublicCataloguePublishers({
      canonicalPlaceId: GAUTENG,
      limit: 25,
      offset: 0,
    });

    expect(result.map(row => row.id)).toEqual([17, 18]);
    expect(result[1]).toMatchObject({ id: 18, developmentCount: 0, demonstratedSectors: [] });
  });

  it('combined sector+specialisation requires demonstrated sector evidence', async () => {
    queryResults.push(
      [
        {
          publisher: {
            id: 17,
            name: 'Sandton Homes',
            publisherType: 'developer',
            authorityKind: 'developer_first_party',
          },
        },
      ],
      [{ publisherId: 17, count: 1 }],
      [{ publisherId: 17, developmentType: 'residential' }],
    );

    await listPublicCataloguePublishers({
      sector: 'residential',
      specialization: 'apartments',
      limit: 25,
      offset: 0,
    });

    const publisherQuery = new MySqlDialect().sqlToQuery(queryObservations[0].where[0] as SQL);
    // Demonstrated side present with the sector type as a bound parameter.
    expect(publisherQuery.sql).toMatch(/`developments`\.`development_?[Tt]ype`/);
    expect(publisherQuery.params).toContain('residential');
    // Declared specialisation token present…
    expect(publisherQuery.params).toContain('%"apartments"%');
    // …but the declared sector token alone must not establish the combination.
    expect(publisherQuery.params).not.toContain('%"residential"%');
  });

  it('keeps the public directory unfiltered when no Place was selected', async () => {
    await listPublicCataloguePublishers({ limit: 25, offset: 0 });

    const query = new MySqlDialect().sqlToQuery(queryObservations[0].where[0] as SQL);
    expect(mockDevelopmentIdsForPlace).not.toHaveBeenCalled();
    expect(query.sql).not.toContain('`developments`.`province`');
    expect(query.sql).toContain('`catalogue_publishers`.`is_visible`');
  });
});
