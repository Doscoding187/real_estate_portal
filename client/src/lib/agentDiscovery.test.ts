import { describe, expect, it } from 'vitest';

import {
  agentContactHref,
  buildAgentDiscoveryQuery,
  collectAreaFacets,
  collectLanguageFacets,
  collectSpecializationFacets,
  isEarlyExperience,
  landingDiscoverySet,
  matchesAgentSearch,
  matchesLandingTab,
  matchesLanguage,
  matchesPlace,
  matchesServiceIntent,
  matchesSpecialization,
  parseAgentDiscoveryQuery,
  resolveJourneyFilter,
  rotateAgentsFairly,
  sortAgentsForResults,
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

  it('carries place and specialisation context for the enquiry prefill', () => {
    expect(
      agentContactHref('jane-agent', 'sell', {
        placeLabel: 'Centurion',
        specialization: 'Residential Sales',
      }),
    ).toBe('/agents/jane-agent?contact=1&intent=sell&place=Centurion&spec=Residential+Sales');
  });
});

describe('landing exposure', () => {
  const pool = [
    agent({ id: 1, yearsExperience: 12 }),
    agent({ id: 2, yearsExperience: 2 }),
    agent({ id: 3, yearsExperience: 15 }),
    agent({ id: 4, yearsExperience: 1 }),
    agent({ id: 5, yearsExperience: 9 }),
    agent({ id: 6, yearsExperience: 20 }),
    agent({ id: 7, yearsExperience: null }),
  ];

  it('classifies declared 1–3 years only (0/null are unspecified)', () => {
    expect(isEarlyExperience(agent({ id: 1, yearsExperience: 1 }))).toBe(true);
    expect(isEarlyExperience(agent({ id: 1, yearsExperience: 3 }))).toBe(true);
    expect(isEarlyExperience(agent({ id: 1, yearsExperience: 0 }))).toBe(false);
    expect(isEarlyExperience(agent({ id: 1, yearsExperience: null }))).toBe(false);
  });

  it('matches exposure tabs from declared data only', () => {
    const verified = { ...agent({ id: 1, yearsExperience: 2 }), isVerified: 1 };
    const unverified = { ...agent({ id: 2, yearsExperience: 12 }), isVerified: 0 };
    expect(matchesLandingTab(verified, 'early')).toBe(true);
    expect(matchesLandingTab(verified, 'verified')).toBe(true);
    expect(matchesLandingTab(verified, 'experienced')).toBe(false);
    expect(matchesLandingTab(unverified, 'experienced')).toBe(true);
    expect(matchesLandingTab(unverified, 'verified')).toBe(false);
    expect(matchesLandingTab(unverified, 'all')).toBe(true);
  });

  it('guarantees a suitable early-experience profile in the mixed landing slice', () => {
    // Find a seed whose raw rotation slice of 3 excludes both early agents,
    // then prove the set swaps one in without exceeding the limit.
    for (let day = 1; day <= 28; day += 1) {
      const seed = `2026-12-${String(day).padStart(2, '0')}`;
      const raw = rotateAgentsFairly(pool, seed).slice(0, 3);
      if (raw.some(isEarlyExperience)) continue;
      const set = landingDiscoverySet(pool, seed, 3);
      expect(set).toHaveLength(3);
      expect(set.some(isEarlyExperience)).toBe(true);
      expect(new Set(set.map(candidate => candidate.id)).size).toBe(3);
      return;
    }
    throw new Error('expected a seed whose raw slice excludes early profiles');
  });

  it('never exceeds the limit and keeps every agent when the pool is small', () => {
    expect(landingDiscoverySet(pool.slice(0, 2), '2026-12-14', 6)).toHaveLength(2);
  });
});

describe('results ordering and language', () => {
  const candidates = [
    agent({
      id: 1,
      firstName: 'Zanele',
      lastName: 'Zulu',
      yearsExperience: 3,
      languages: 'English, isiZulu',
    }),
    agent({
      id: 2,
      firstName: 'Anna',
      lastName: 'Adams',
      yearsExperience: 14,
      languages: 'English, Afrikaans',
    }),
    agent({
      id: 3,
      firstName: 'Mike',
      lastName: 'Molefe',
      yearsExperience: null,
      languages: 'Sesotho',
    }),
  ];

  it('sorts by name and by declared experience (unknown last), rotated otherwise', () => {
    expect(
      sortAgentsForResults(candidates, 'name', '2026-12-14').map(candidate => candidate.id),
    ).toEqual([2, 3, 1]);
    expect(
      sortAgentsForResults(candidates, 'experienced', '2026-12-14').map(candidate => candidate.id),
    ).toEqual([2, 1, 3]);
    const rotated = sortAgentsForResults(candidates, 'relevant', '2026-12-14');
    expect(new Set(rotated.map(candidate => candidate.id))).toEqual(new Set([1, 2, 3]));
  });

  it('derives language facets and matches declared languages', () => {
    expect(collectLanguageFacets(candidates)).toEqual([
      { label: 'English', count: 2 },
      { label: 'Afrikaans', count: 1 },
      { label: 'isiZulu', count: 1 },
      { label: 'Sesotho', count: 1 },
    ]);
    expect(matchesLanguage(candidates[0], 'isizulu')).toBe(true);
    expect(matchesLanguage(candidates[0], 'Afrikaans')).toBe(false);
    expect(matchesLanguage(candidates[0], null)).toBe(true);
  });
});

describe('agent discovery URL query state', () => {
  it('parses a legacy inbound place link as rail-only (not focused)', () => {
    const parsed = parseAgentDiscoveryQuery(
      '?canonicalPlaceId=pl-place-01-000000000000000000000011',
    );
    expect(parsed.canonicalPlaceId).toBe('pl-place-01-000000000000000000000011');
    expect(parsed.isFocused).toBe(false);
  });

  it('fails closed on malformed place and intent values', () => {
    const parsed = parseAgentDiscoveryQuery('?canonicalPlaceId=sandton&intent=whatever');
    expect(parsed.canonicalPlaceId).toBeNull();
    expect(parsed.intent).toBeNull();
    expect(parsed.serviceIntent).toBe('all');
  });

  it('derives service intent from journey intent when no service param exists', () => {
    expect(parseAgentDiscoveryQuery('?intent=sell').serviceIntent).toBe('buy_or_sell');
    expect(parseAgentDiscoveryQuery('?intent=let').serviceIntent).toBe('rent_or_let');
    expect(parseAgentDiscoveryQuery('?service=rent_or_let').serviceIntent).toBe('rent_or_let');
  });

  it('round-trips a focused search through build and parse', () => {
    const built = buildAgentDiscoveryQuery({
      canonicalPlaceId: 'pl-place-01-000000000000000000000011',
      intent: 'sell',
      serviceIntent: 'buy_or_sell',
      specialization: 'Residential Sales',
      query: ' townhouse ',
      language: 'English',
      sort: 'name',
      isFocused: true,
      preserveParams: [['preview', 'populated']],
    });
    const parsed = parseAgentDiscoveryQuery(`?${built}`);
    expect(parsed).toMatchObject({
      canonicalPlaceId: 'pl-place-01-000000000000000000000011',
      intent: 'sell',
      specialization: 'Residential Sales',
      query: 'townhouse',
      language: 'English',
      sort: 'name',
      isFocused: true,
    });
    expect(new URLSearchParams(built).get('preview')).toBe('populated');
  });

  it('serializes an unfocused landing to no result params', () => {
    const built = buildAgentDiscoveryQuery({
      canonicalPlaceId: null,
      intent: null,
      serviceIntent: 'all',
      specialization: null,
      query: '',
      language: null,
      sort: 'relevant',
      isFocused: false,
    });
    expect(built).toBe('');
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
