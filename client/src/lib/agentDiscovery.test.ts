import { describe, expect, it } from 'vitest';

import {
  agentContactHref,
  collectAreaFacets,
  collectSpecializationFacets,
  matchesAgentSearch,
  matchesPlace,
  matchesServiceIntent,
  matchesSpecialization,
  resolveJourneyFilter,
  rotateAgentsFairly,
  type AgentDiscoveryLike,
} from './agentDiscovery';

function agent(overrides: Partial<AgentDiscoveryLike> & { id: number }): AgentDiscoveryLike {
  return {
    firstName: 'Test',
    lastName: `Agent${overrides.id}`,
    specialization: null,
    propertyTypes: null,
    languages: null,
    focus: null,
    yearsExperience: null,
    areasServed: [],
    ...overrides,
  };
}

const PLACE = 'pl-place-01-000000000000000000000011';

describe('matchesServiceIntent', () => {
  it('maps declared focus to buyer/seller and renter/landlord intent', () => {
    expect(matchesServiceIntent(agent({ id: 1, focus: 'sales' }), 'buy_or_sell')).toBe(true);
    expect(matchesServiceIntent(agent({ id: 1, focus: 'sales' }), 'rent_or_let')).toBe(false);
    expect(matchesServiceIntent(agent({ id: 2, focus: 'rentals' }), 'rent_or_let')).toBe(true);
    expect(matchesServiceIntent(agent({ id: 2, focus: 'rentals' }), 'buy_or_sell')).toBe(false);
    expect(matchesServiceIntent(agent({ id: 3, focus: 'both' }), 'buy_or_sell')).toBe(true);
    expect(matchesServiceIntent(agent({ id: 3, focus: 'both' }), 'rent_or_let')).toBe(true);
  });

  it('keeps undeclared focus in the unfiltered view only', () => {
    expect(matchesServiceIntent(agent({ id: 4 }), 'all')).toBe(true);
    expect(matchesServiceIntent(agent({ id: 4 }), 'buy_or_sell')).toBe(false);
    expect(matchesServiceIntent(agent({ id: 4 }), 'rent_or_let')).toBe(false);
  });
});

describe('matchesAgentSearch', () => {
  const candidate = agent({
    id: 5,
    specialization: 'Sectional Title',
    propertyTypes: 'Townhouses',
    languages: 'English, isiZulu',
    areasServed: [{ canonicalPlaceId: PLACE, label: 'Bryanston, Johannesburg, Gauteng' }],
  });

  it('searches specializations, property types, languages and covered areas', () => {
    expect(matchesAgentSearch(candidate, 'sectional')).toBe(true);
    expect(matchesAgentSearch(candidate, 'townhouses')).toBe(true);
    expect(matchesAgentSearch(candidate, 'isizulu')).toBe(true);
    expect(matchesAgentSearch(candidate, 'bryanston')).toBe(true);
    expect(matchesAgentSearch(candidate, 'cape town')).toBe(false);
  });
});

describe('matchesSpecialization and matchesPlace', () => {
  const candidate = agent({
    id: 6,
    specialization: 'Residential Sales, Sectional Title',
    areasServed: [{ canonicalPlaceId: PLACE, label: 'Bryanston' }],
  });

  it('matches specializations case-insensitively and requires every term', () => {
    expect(matchesSpecialization(candidate, null)).toBe(true);
    expect(matchesSpecialization(candidate, 'sectional title')).toBe(true);
    expect(matchesSpecialization(candidate, 'Luxury')).toBe(false);
  });

  it('matches place coverage by exact canonical identity only', () => {
    expect(matchesPlace(candidate, null)).toBe(true);
    expect(matchesPlace(candidate, PLACE)).toBe(true);
    expect(matchesPlace(candidate, 'pl-place-01-000000000000000000000099')).toBe(false);
    expect(matchesPlace(agent({ id: 7 }), PLACE)).toBe(false);
  });
});

describe('collectSpecializationFacets', () => {
  it('counts declared specializations once per agent and sorts by count then name', () => {
    const facets = collectSpecializationFacets([
      agent({ id: 1, specialization: 'Residential Sales, Sectional Title' }),
      agent({ id: 2, specialization: 'residential sales, Luxury' }),
      agent({ id: 3, specialization: 'Luxury, Luxury' }),
    ]);

    expect(facets).toEqual([
      { label: 'Luxury', count: 2 },
      { label: 'Residential Sales', count: 2 },
      { label: 'Sectional Title', count: 1 },
    ]);
  });

  it('returns no facets for agents without declared specializations', () => {
    expect(collectSpecializationFacets([agent({ id: 1 })])).toEqual([]);
  });

  it('never reinterpret legacy JSON-encoded specializations as facets', () => {
    expect(
      collectSpecializationFacets([agent({ id: 1, specialization: '["Residential Sales"]' })]),
    ).toEqual([]);
  });
});

describe('resolveJourneyFilter', () => {
  const facets = [
    { label: 'New Developments', count: 2 },
    { label: 'Investment Properties', count: 1 },
  ];

  it('maps buy and sell to the same sales-capable population', () => {
    expect(resolveJourneyFilter('buy', facets)).toEqual({
      serviceIntent: 'buy_or_sell',
      specialization: null,
      searchTerm: null,
    });
    expect(resolveJourneyFilter('sell', facets)).toEqual({
      serviceIntent: 'buy_or_sell',
      specialization: null,
      searchTerm: null,
    });
  });

  it('maps rent and let to the rentals-capable population', () => {
    expect(resolveJourneyFilter('rent', facets).serviceIntent).toBe('rent_or_let');
    expect(resolveJourneyFilter('let', facets).serviceIntent).toBe('rent_or_let');
  });

  it('uses an exact declared facet for developments and investment when present', () => {
    expect(resolveJourneyFilter('developments', facets)).toEqual({
      serviceIntent: 'buy_or_sell',
      specialization: 'New Developments',
      searchTerm: null,
    });
    expect(resolveJourneyFilter('investment', facets)).toEqual({
      serviceIntent: 'all',
      specialization: 'Investment Properties',
      searchTerm: null,
    });
  });

  it('falls back to a search term when no declared facet exists', () => {
    expect(resolveJourneyFilter('developments', [])).toEqual({
      serviceIntent: 'buy_or_sell',
      specialization: null,
      searchTerm: 'development',
    });
    expect(resolveJourneyFilter('investment', [])).toEqual({
      serviceIntent: 'all',
      specialization: null,
      searchTerm: 'invest',
    });
  });
});

describe('collectAreaFacets', () => {
  it('counts exact canonical coverage once per agent and sorts by count', () => {
    const facets = collectAreaFacets([
      agent({
        id: 1,
        areasServed: [
          { canonicalPlaceId: PLACE, label: 'Centurion, Pretoria, Gauteng' },
          { canonicalPlaceId: PLACE, label: 'Centurion, Pretoria, Gauteng' },
        ],
      }),
      agent({
        id: 2,
        areasServed: [{ canonicalPlaceId: PLACE, label: 'Centurion, Pretoria, Gauteng' }],
      }),
      agent({
        id: 3,
        areasServed: [
          { canonicalPlaceId: 'pl-place-01-000000000000000000000099', label: 'Umhlanga, Durban' },
        ],
      }),
    ]);

    expect(facets).toEqual([
      {
        canonicalPlaceId: PLACE,
        label: 'Centurion',
        fullLabel: 'Centurion, Pretoria, Gauteng',
        count: 2,
      },
      {
        canonicalPlaceId: 'pl-place-01-000000000000000000000099',
        label: 'Umhlanga',
        fullLabel: 'Umhlanga, Durban',
        count: 1,
      },
    ]);
  });
});

describe('agentContactHref', () => {
  it('deep-links to the microsite enquiry with journey intent', () => {
    expect(agentContactHref('jane-agent', 'sell')).toBe('/agents/jane-agent?contact=1&intent=sell');
    expect(agentContactHref('jane-agent', null)).toBe('/agents/jane-agent?contact=1');
  });
});

describe('rotateAgentsFairly', () => {
  const agents = Array.from({ length: 12 }, (_, index) => agent({ id: index + 1 }));

  it('is deterministic for the same seed and keeps every agent', () => {
    const first = rotateAgentsFairly(agents, '2026-12-14');
    const second = rotateAgentsFairly(agents, '2026-12-14');

    expect(first.map(candidate => candidate.id)).toEqual(second.map(candidate => candidate.id));
    expect(new Set(first.map(candidate => candidate.id)).size).toBe(agents.length);
  });

  it('rotates the order between seeds', () => {
    const today = rotateAgentsFairly(agents, '2026-12-14').map(candidate => candidate.id);
    const tomorrow = rotateAgentsFairly(agents, '2026-12-15').map(candidate => candidate.id);

    expect(tomorrow).not.toEqual(today);
  });

  it('does not mutate the input order', () => {
    const before = agents.map(candidate => candidate.id);
    rotateAgentsFairly(agents, '2026-12-14');
    expect(agents.map(candidate => candidate.id)).toEqual(before);
  });
});
