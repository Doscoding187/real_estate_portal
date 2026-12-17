import type { AgentCoverageArea } from '@shared/agentCoverageArea';
import { isCanonicalPlaceId } from '@shared/placeAuthority';
import { HOME_PROVINCE_OPTIONS } from './homeProvinceOptions';
import {
  agencyPropertySpecialisationLabel,
  agencyServiceLabel,
  isAgencyPropertySpecialisationKey,
  isAgencyServiceKey,
  type AgencyPropertySpecialisationKey,
  type AgencyServiceKey,
} from '@shared/agencyDiscoveryCatalogues';

/**
 * Public agency-discovery rules for /agencies. Every signal is read from the
 * server's allowlisted public agency projection: canonical team coverage,
 * declared team count and public agency identity. No rating, review,
 * responsiveness or popularity signal exists, and none may be invented.
 */
export type AgencyDiscoveryLike = {
  id: number;
  name: string;
  description?: string | null;
  city?: string | null;
  province?: string | null;
  coverageSource?: 'agency_declared' | 'team_derived' | null;
  coverageAreas?: AgentCoverageArea[] | null;
  joinedAt?: string | null;
  services?: Array<{ key: string; label: string }> | null;
  propertySpecialisations?: Array<{ key: string; label: string }> | null;
  agentCount?: number;
  isVerified?: number | boolean | null;
};

export type AgencyDiscoveryClassification = 'all' | 'new';

export type AgencyDiscoveryQueryState = {
  canonicalPlaceId: string | null;
  province: string | null;
  query: string;
  service: AgencyServiceKey | null;
  specialisation: AgencyPropertySpecialisationKey | null;
  classification: AgencyDiscoveryClassification;
  /** True when the URL represents an explicit focused search. */
  isFocused: boolean;
  /** True only for an explicit full-results view (mode=results). */
  isFullResults: boolean;
};

export function parseAgencyDiscoveryQuery(search: string): AgencyDiscoveryQueryState {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const rawPlace = params.get('canonicalPlaceId')?.trim() ?? '';
  const canonicalPlaceId = rawPlace && isCanonicalPlaceId(rawPlace) ? rawPlace : null;
  const query = params.get('q')?.trim() ?? '';
  const rawProvince = params.get('province')?.trim() ?? '';
  const province = HOME_PROVINCE_OPTIONS.includes(rawProvince) ? rawProvince : null;
  const rawService = params.get('service')?.trim() ?? '';
  const rawSpecialisation = params.get('specialisation')?.trim() ?? '';
  const service = isAgencyServiceKey(rawService) ? rawService : null;
  const specialisation = isAgencyPropertySpecialisationKey(rawSpecialisation)
    ? rawSpecialisation
    : null;
  const classification: AgencyDiscoveryClassification =
    params.get('classification') === 'new' ? 'new' : 'all';
  const isFullResults = params.get('mode') === 'results';
  return {
    canonicalPlaceId,
    province,
    query,
    service,
    specialisation,
    classification,
    isFocused:
      isFullResults ||
      classification === 'new' ||
      Boolean(query) ||
      Boolean(canonicalPlaceId) ||
      Boolean(province) ||
      Boolean(service) ||
      Boolean(specialisation),
    isFullResults,
  };
}

export function buildAgencyDiscoveryQuery(state: {
  canonicalPlaceId: string | null;
  province: string | null;
  query: string;
  service: AgencyServiceKey | null;
  specialisation: AgencyPropertySpecialisationKey | null;
  classification?: AgencyDiscoveryClassification;
  isFocused: boolean;
}): string {
  const params = new URLSearchParams();
  if (state.canonicalPlaceId) params.set('canonicalPlaceId', state.canonicalPlaceId);
  if (state.province && HOME_PROVINCE_OPTIONS.includes(state.province)) {
    params.set('province', state.province);
  }
  if (state.query.trim()) params.set('q', state.query.trim());
  if (state.service && isAgencyServiceKey(state.service)) params.set('service', state.service);
  if (state.specialisation && isAgencyPropertySpecialisationKey(state.specialisation)) {
    params.set('specialisation', state.specialisation);
  }
  if (state.classification === 'new') params.set('classification', 'new');
  if (state.isFocused) params.set('mode', 'results');
  return params.toString();
}

export function agencyProfileHref(slug: string): string {
  return `/agencies/${encodeURIComponent(slug)}`;
}

export function matchesAgencySearch(agency: AgencyDiscoveryLike, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return agency.name.toLowerCase().includes(normalized);
}

/** Exact canonical-place coverage only; no label-text or widened matching. */
export function matchesAgencyPlace(
  agency: AgencyDiscoveryLike,
  canonicalPlaceId: string | null,
): boolean {
  if (!canonicalPlaceId) return true;
  return (agency.coverageAreas ?? []).some(area => area.canonicalPlaceId === canonicalPlaceId);
}

export type AgencyAreaFacet = {
  canonicalPlaceId: string;
  label: string;
  fullLabel: string;
  count: number;
};

/** Geographic facets counted from canonical team coverage declarations. */
export function collectAgencyAreaFacets(
  agencies: readonly AgencyDiscoveryLike[],
): AgencyAreaFacet[] {
  const byPlaceId = new Map<string, AgencyAreaFacet>();
  for (const agency of agencies) {
    const seen = new Set<string>();
    for (const area of agency.coverageAreas ?? []) {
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

/** Daily fair rotation within the relevant eligible pool (presentation only). */
function agencyFairHash(seed: string, id: number): number {
  const text = `${seed}:agency:${id}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

function localDateSeed(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function rotateAgenciesFairly<T extends { id: number }>(
  agencies: readonly T[],
  seed: string = localDateSeed(),
): T[] {
  return [...agencies].sort((a, b) => agencyFairHash(seed, a.id) - agencyFairHash(seed, b.id));
}

export function agencyAreaSummary(agency: AgencyDiscoveryLike): string | null {
  const labels = [
    ...new Set(
      (agency.coverageAreas ?? [])
        .map(area => area.label.split(',')[0]?.trim())
        .filter(Boolean) as string[],
    ),
  ];
  if (labels.length === 0) return null;
  if (labels.length <= 2) return labels.join(' · ');
  return `${labels.slice(0, 2).join(' · ')} · +${labels.length - 2} more`;
}

export function matchesAgencyService(
  agency: AgencyDiscoveryLike,
  service: AgencyServiceKey | null,
): boolean {
  if (!service) return true;
  return (agency.services ?? []).some(item => item.key === service);
}

export function matchesAgencySpecialisation(
  agency: AgencyDiscoveryLike,
  specialisation: AgencyPropertySpecialisationKey | null,
): boolean {
  if (!specialisation) return true;
  return (agency.propertySpecialisations ?? []).some(item => item.key === specialisation);
}

export type AgencyCatalogueFacet<K extends string = string> = {
  key: K;
  label: string;
  count: number;
};

function collectCatalogueFacets<K extends string>(
  agencies: readonly AgencyDiscoveryLike[],
  valuesOf: (
    agency: AgencyDiscoveryLike,
  ) => Array<{ key: string; label: string }> | null | undefined,
  labelForKey: (key: K) => string,
): Array<AgencyCatalogueFacet<K>> {
  const byKey = new Map<K, AgencyCatalogueFacet<K>>();
  for (const agency of agencies) {
    const seen = new Set<string>();
    for (const item of valuesOf(agency) ?? []) {
      if (seen.has(item.key)) continue;
      seen.add(item.key);
      const key = item.key as K;
      const facet = byKey.get(key);
      if (facet) {
        facet.count += 1;
      } else {
        byKey.set(key, {
          key,
          label: item.label || labelForKey(key),
          count: 1,
        });
      }
    }
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function collectAgencyServiceFacets(
  agencies: readonly AgencyDiscoveryLike[],
): Array<AgencyCatalogueFacet<AgencyServiceKey>> {
  return collectCatalogueFacets(
    agencies,
    agency => agency.services,
    key => agencyServiceLabel(key),
  );
}

export function collectAgencySpecialisationFacets(
  agencies: readonly AgencyDiscoveryLike[],
): Array<AgencyCatalogueFacet<AgencyPropertySpecialisationKey>> {
  return collectCatalogueFacets(
    agencies,
    agency => agency.propertySpecialisations,
    key => agencyPropertySpecialisationLabel(key),
  );
}

export function isNewOnPlatform(joinedAt: string | null | undefined, now = Date.now()): boolean {
  if (!joinedAt) return false;
  const timestamp = Date.parse(joinedAt);
  if (!Number.isFinite(timestamp)) return false;
  const age = now - timestamp;
  return age >= 0 && age <= 180 * 24 * 60 * 60 * 1000;
}

function provinceKey(value: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  return normalized === 'noordkaap' ? 'northerncape' : normalized;
}

/**
 * Province discovery is derived only from canonical service coverage areas
 * returned by the public projection. Free-text office city/province is never
 * treated as verified coverage.
 */
export function matchesAgencyProvince(
  agency: AgencyDiscoveryLike,
  province: string | null,
): boolean {
  if (!province) return true;
  const target = provinceKey(province);
  return (agency.coverageAreas ?? []).some(area =>
    area.label
      .split(',')
      .map(part => provinceKey(part))
      .includes(target),
  );
}
