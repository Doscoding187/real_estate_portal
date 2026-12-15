import { parseDelimitedList } from '@/lib/agentPresence';
import type { AgentCoverageArea } from '@shared/agentCoverageArea';
import { isCanonicalPlaceId } from '@shared/placeAuthority';

/**
 * Public agent-discovery rules for the /agents page.
 *
 * Every signal here is read from the agent's own declared public profile
 * (focus, specializations, property types, languages, years of experience,
 * canonical coverage areas). No rating, responsiveness, review or popularity
 * signal is derived: the public directory projection deliberately carries
 * none, and none may be invented on this page.
 */

export type AgentDiscoveryLike = {
  id: number;
  displayName?: string | null;
  firstName: string;
  lastName: string;
  specialization?: string | null;
  propertyTypes?: string | null;
  languages?: string | null;
  focus?: 'sales' | 'rentals' | 'both' | null;
  yearsExperience?: number | null;
  areasServed?: AgentCoverageArea[] | null;
};

export type AgentServiceIntent = 'all' | 'buy_or_sell' | 'rent_or_let';

/**
 * Customer journey intents. These describe what the visitor wants to do;
 * they map onto the agent's declared focus for filtering, and are carried
 * into the enquiry as message intent. Buy and Sell legitimately map to the
 * same sales-capable population — the intent differs, the capability
 * filter does not, and neither is presented as proof of representation.
 */
export type AgentJourneyIntent = 'buy' | 'sell' | 'rent' | 'let' | 'developments' | 'investment';

export type JourneyFilter = {
  serviceIntent: AgentServiceIntent;
  /** Exact declared-specialisation facet to apply, when the data has one. */
  specialization: string | null;
  /** Free-text term to apply when no exact facet exists. */
  searchTerm: string | null;
};

export function resolveJourneyFilter(
  journey: AgentJourneyIntent,
  facets: readonly SpecializationFacet[],
): JourneyFilter {
  const facetMatching = (pattern: RegExp) =>
    facets.find(facet => pattern.test(facet.label))?.label ?? null;
  switch (journey) {
    case 'buy':
    case 'sell':
      return { serviceIntent: 'buy_or_sell', specialization: null, searchTerm: null };
    case 'rent':
    case 'let':
      return { serviceIntent: 'rent_or_let', specialization: null, searchTerm: null };
    case 'developments': {
      const specialization = facetMatching(/development/i);
      return {
        serviceIntent: 'buy_or_sell',
        specialization,
        searchTerm: specialization ? null : 'development',
      };
    }
    case 'investment': {
      const specialization = facetMatching(/invest/i);
      return {
        serviceIntent: 'all',
        specialization,
        searchTerm: specialization ? null : 'invest',
      };
    }
  }
}

/**
 * Contact deep link into the agent microsite. `contact=1` opens the
 * existing consent-based enquiry dialog there; `intent`, `place` and
 * `spec` carry the visitor's discovery context into an editable message
 * prefill (never sent silently, never used as routing authority).
 */
export function agentContactHref(
  slug: string,
  intent: AgentJourneyIntent | null,
  context?: { placeLabel?: string | null; specialization?: string | null },
): string {
  const params = new URLSearchParams({ contact: '1' });
  if (intent) params.set('intent', intent);
  if (context?.placeLabel) params.set('place', context.placeLabel);
  if (context?.specialization) params.set('spec', context.specialization);
  return `/agents/${slug}?${params.toString()}`;
}

/** Landing exposure tabs: factual filters over declared data, not ranks. */
export type LandingTab = 'all' | 'early' | 'experienced' | 'verified';

export function isEarlyExperience(agent: AgentDiscoveryLike): boolean {
  return (
    typeof agent.yearsExperience === 'number' &&
    agent.yearsExperience >= 1 &&
    agent.yearsExperience <= 3
  );
}

export function matchesLandingTab(agent: AgentDiscoveryLike, tab: LandingTab): boolean {
  if (tab === 'all') return true;
  // Only genuinely supported classifications are exposed as collections:
  // verified (independent credential check) and the unfiltered mixed set.
  // Experience bands, join-date recency and derived local expertise are
  // deliberately not presented as discovery categories.
  return (
    (agent as AgentDiscoveryLike & { isVerified?: number | boolean }).isVerified === true ||
    Number((agent as AgentDiscoveryLike & { isVerified?: number | boolean }).isVerified) === 1
  );
}

/**
 * The mixed landing set: daily rotation first, then — per the founder's
 * exposure policy — if the visible slice contains no suitable
 * 1–3-year declared-experience professional, the first such agent in
 * rotated order takes the last slot. Exposure inside relevance, never
 * instead of it; this is presentation order, not earned recognition.
 */
export function landingDiscoverySet<T extends AgentDiscoveryLike>(
  agents: readonly T[],
  seed: string,
  limit = 6,
): T[] {
  const rotated = rotateAgentsFairly(agents, seed);
  const slice = rotated.slice(0, limit);
  if (slice.some(isEarlyExperience) || slice.length === 0) return slice;
  const emerging = rotated.find(agent => isEarlyExperience(agent) && !slice.includes(agent));
  if (!emerging) return slice;
  return [...slice.slice(0, -1), emerging];
}

export type ResultsSort = 'relevant' | 'name' | 'experienced';

/**
 * Presentation order inside an already-relevant eligible pool only.
 * 'relevant' is the stable daily rotation (fairness within relevance);
 * listing volume is never a factor. The name/experience orders use
 * declared data only and are explicit visitor choices in the UI.
 */
export function sortAgentsForResults<T extends AgentDiscoveryLike>(
  agents: readonly T[],
  sort: ResultsSort,
  seed: string,
): T[] {
  if (sort === 'name') {
    return [...agents].sort((a, b) => agentDisplayName(a).localeCompare(agentDisplayName(b)));
  }
  if (sort === 'experienced') {
    return [...agents].sort(
      (a, b) =>
        (b.yearsExperience ?? -1) - (a.yearsExperience ?? -1) ||
        agentDisplayName(a).localeCompare(agentDisplayName(b)),
    );
  }
  return rotateAgentsFairly(agents, seed);
}

export type LanguageFacet = { label: string; count: number };

/** Language facets counted from declared profile languages. */
export function collectLanguageFacets(agents: readonly AgentDiscoveryLike[]): LanguageFacet[] {
  const byKey = new Map<string, LanguageFacet>();
  for (const agent of agents) {
    const seen = new Set<string>();
    for (const label of parseDelimitedList(agent.languages)) {
      const key = label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const facet = byKey.get(key);
      if (facet) facet.count += 1;
      else byKey.set(key, { label, count: 1 });
    }
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function matchesLanguage(agent: AgentDiscoveryLike, language: string | null): boolean {
  if (!language) return true;
  return parseDelimitedList(agent.languages).some(
    value => value.toLowerCase() === language.toLowerCase(),
  );
}

const JOURNEY_INTENTS: AgentJourneyIntent[] = [
  'buy',
  'sell',
  'rent',
  'let',
  'developments',
  'investment',
];

export type AgentDiscoveryQueryState = {
  canonicalPlaceId: string | null;
  intent: AgentJourneyIntent | null;
  serviceIntent: AgentServiceIntent;
  specialization: string | null;
  query: string;
  language: string | null;
  sort: ResultsSort;
  /** True when the URL represents an explicit focused search. */
  isFocused: boolean;
  /** True only for an explicit full-results view (mode=results). */
  isFullResults: boolean;
};

/**
 * Canonical /agents query state. Param names mirror the existing inbound
 * contract (`canonicalPlaceId`); legacy inbound links carrying only a
 * place keep their rail-only semantics because isFocused stays false
 * unless an explicit-result param (mode/intent/service/spec/q/lang) is
 * present. Unknown/malformed values fail closed to defaults.
 */
export function parseAgentDiscoveryQuery(search: string): AgentDiscoveryQueryState {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const rawPlace = params.get('canonicalPlaceId')?.trim() ?? '';
  const canonicalPlaceId = rawPlace && isCanonicalPlaceId(rawPlace) ? rawPlace : null;
  const rawIntent = params.get('intent')?.trim() as AgentJourneyIntent | null;
  const intent = rawIntent && JOURNEY_INTENTS.includes(rawIntent) ? rawIntent : null;
  const rawService = params.get('service')?.trim();
  const serviceParam =
    rawService === 'buy_or_sell' || rawService === 'rent_or_let' ? rawService : null;
  const serviceFromIntent: AgentServiceIntent =
    intent === 'buy' || intent === 'sell' || intent === 'developments'
      ? 'buy_or_sell'
      : intent === 'rent' || intent === 'let'
        ? 'rent_or_let'
        : 'all';
  const serviceIntent = serviceParam ?? serviceFromIntent;
  const specialization = params.get('spec')?.trim() || null;
  const query = params.get('q')?.trim() ?? '';
  const language = params.get('lang')?.trim() || null;
  const rawSort = params.get('sort')?.trim();
  const sort: ResultsSort = rawSort === 'name' || rawSort === 'experienced' ? rawSort : 'relevant';
  const isFocused = Boolean(
    params.get('mode') === 'results' ||
    intent ||
    serviceParam ||
    specialization ||
    query ||
    language,
  );
  return {
    canonicalPlaceId,
    intent,
    serviceIntent,
    specialization,
    query,
    language,
    sort,
    isFocused,
    isFullResults: params.get('mode') === 'results',
  };
}

export function buildAgentDiscoveryQuery(state: {
  canonicalPlaceId: string | null;
  intent: AgentJourneyIntent | null;
  serviceIntent: AgentServiceIntent;
  specialization: string | null;
  query: string;
  language: string | null;
  sort: ResultsSort;
  isFocused: boolean;
  preserveParams?: Iterable<[string, string]>;
}): string {
  const params = new URLSearchParams();
  for (const [key, value] of state.preserveParams ?? []) {
    if (key === 'preview' && value) params.set('preview', value);
  }
  if (state.canonicalPlaceId) params.set('canonicalPlaceId', state.canonicalPlaceId);
  if (state.intent) params.set('intent', state.intent);
  else if (state.serviceIntent !== 'all') params.set('service', state.serviceIntent);
  if (state.specialization) params.set('spec', state.specialization);
  if (state.query.trim()) params.set('q', state.query.trim());
  if (state.language) params.set('lang', state.language);
  if (state.sort !== 'relevant') params.set('sort', state.sort);
  if (state.isFocused) params.set('mode', 'results');
  return params.toString();
}

export function agentDisplayName(agent: {
  displayName?: string | null;
  firstName: string;
  lastName: string;
}) {
  return agent.displayName?.trim() || `${agent.firstName} ${agent.lastName}`.trim() || 'Agent';
}

export function focusLabel(focus: AgentDiscoveryLike['focus']): string | null {
  if (focus === 'sales') return 'Buy or sell';
  if (focus === 'rentals') return 'Rent or let out';
  if (focus === 'both') return 'Buy, sell, rent or let';
  return null;
}

/**
 * Service-intent matching follows the agent's declared focus only. A sales
 * agent serves buyers and sellers; a rentals agent serves tenants and
 * landlords. Agents without a declared focus match only the unfiltered view.
 */
export function matchesServiceIntent(
  agent: AgentDiscoveryLike,
  intent: AgentServiceIntent,
): boolean {
  if (intent === 'all') return true;
  if (intent === 'buy_or_sell') return agent.focus === 'sales' || agent.focus === 'both';
  return agent.focus === 'rentals' || agent.focus === 'both';
}

export function matchesAgentSearch(agent: AgentDiscoveryLike, query: string): boolean {
  const haystack = [
    agentDisplayName(agent),
    ...parseDelimitedList(agent.specialization),
    ...parseDelimitedList(agent.propertyTypes),
    ...parseDelimitedList(agent.languages),
    ...(Array.isArray(agent.areasServed) ? agent.areasServed.map(area => area.label) : []),
  ]
    .join(' ')
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every(term => haystack.includes(term));
}

export function matchesSpecialization(agent: AgentDiscoveryLike, label: string | null): boolean {
  if (!label) return true;
  return parseDelimitedList(agent.specialization).some(
    spec => spec.toLowerCase() === label.toLowerCase(),
  );
}

/** Exact canonical-place coverage only; no label-text or widened matching. */
export function matchesPlace(agent: AgentDiscoveryLike, canonicalPlaceId: string | null): boolean {
  if (!canonicalPlaceId) return true;
  return (agent.areasServed ?? []).some(area => area.canonicalPlaceId === canonicalPlaceId);
}

export type SpecializationFacet = { label: string; count: number };

/** Facets are counted from the live directory data, never from a fixed list. */
export function collectSpecializationFacets(
  agents: readonly AgentDiscoveryLike[],
): SpecializationFacet[] {
  const byKey = new Map<string, SpecializationFacet>();
  for (const agent of agents) {
    const seen = new Set<string>();
    for (const label of parseDelimitedList(agent.specialization)) {
      // Legacy JSON-encoded values are never reinterpreted as clean
      // specializations (see Agents.test.tsx); fail closed in facets too.
      if (label.includes('[') || label.includes(']')) continue;
      const key = label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const facet = byKey.get(key);
      if (facet) facet.count += 1;
      else byKey.set(key, { label, count: 1 });
    }
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export type AreaFacet = {
  canonicalPlaceId: string;
  /** Short display label (first segment of the server-generated label). */
  label: string;
  /** Full server-generated coverage label, for accessible naming. */
  fullLabel: string;
  count: number;
};

/**
 * Geographic exploration facets counted from declared canonical coverage.
 * Exact place identities only; labels are display text derived from the
 * server-generated coverage label, never used for matching.
 */
export function collectAreaFacets(agents: readonly AgentDiscoveryLike[]): AreaFacet[] {
  const byPlaceId = new Map<string, AreaFacet>();
  for (const agent of agents) {
    const seen = new Set<string>();
    for (const area of agent.areasServed ?? []) {
      if (seen.has(area.canonicalPlaceId)) continue;
      seen.add(area.canonicalPlaceId);
      const facet = byPlaceId.get(area.canonicalPlaceId);
      if (facet) {
        facet.count += 1;
      } else {
        byPlaceId.set(area.canonicalPlaceId, {
          canonicalPlaceId: area.canonicalPlaceId,
          label: area.label.split(',')[0]?.trim() || area.label,
          fullLabel: area.label,
          count: 1,
        });
      }
    }
  }
  return [...byPlaceId.values()].sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label),
  );
}

function fairHash(seed: string, id: number): number {
  // FNV-1a over `${seed}:${id}`; deterministic for a given day, so every
  // visitor sees the same order today and a rotated order tomorrow.
  const text = `${seed}:${id}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * Fair-exposure rotation for the default (unfiltered) directory grid.
 *
 * The server orders by featured/updated, which would permanently bury
 * newly approved agents at the end of a long list. Rotating the default
 * grid daily gives every listed agent a turn near the front without
 * inventing any performance ranking. Filtered/search results keep the
 * server order because the visitor has expressed a specific need.
 */
export function rotateAgentsFairly<T extends AgentDiscoveryLike>(
  agents: readonly T[],
  seed: string,
): T[] {
  return [...agents].sort((a, b) => fairHash(seed, a.id) - fairHash(seed, b.id));
}

/** Local calendar date (YYYY-MM-DD) used as the fair-rotation seed. */
export function todaySeed(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
