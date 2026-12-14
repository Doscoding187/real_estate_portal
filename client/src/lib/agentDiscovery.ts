import { parseDelimitedList } from '@/lib/agentPresence';
import type { AgentCoverageArea } from '@shared/agentCoverageArea';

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

/** Declared experience at or above this many years counts as established. */
export const EXPERIENCED_YEARS_THRESHOLD = 10;
/** Declared 1–3 years is presented as earlier-career; 0/null means unspecified. */
export const EARLY_CAREER_MAX_YEARS = 3;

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

function compareNames(a: AgentDiscoveryLike, b: AgentDiscoveryLike): number {
  return agentDisplayName(a).localeCompare(agentDisplayName(b));
}

/** Established practitioners by declared experience; a presentation order, not a score. */
export function experiencedCollection<T extends AgentDiscoveryLike>(
  agents: readonly T[],
  limit = 4,
): T[] {
  return agents
    .filter(
      agent =>
        typeof agent.yearsExperience === 'number' &&
        agent.yearsExperience >= EXPERIENCED_YEARS_THRESHOLD,
    )
    .sort((a, b) => (b.yearsExperience ?? 0) - (a.yearsExperience ?? 0) || compareNames(a, b))
    .slice(0, limit);
}

/**
 * Earlier-career practitioners (declared 1–3 years). 0/null is treated as
 * unspecified rather than as a beginner claim, so it never qualifies.
 */
export function earlyCareerCollection<T extends AgentDiscoveryLike>(
  agents: readonly T[],
  limit = 4,
): T[] {
  return agents
    .filter(
      agent =>
        typeof agent.yearsExperience === 'number' &&
        agent.yearsExperience >= 1 &&
        agent.yearsExperience <= EARLY_CAREER_MAX_YEARS,
    )
    .sort((a, b) => (a.yearsExperience ?? 0) - (b.yearsExperience ?? 0) || compareNames(a, b))
    .slice(0, limit);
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
