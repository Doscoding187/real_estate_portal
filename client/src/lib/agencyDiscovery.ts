import type { AgentCoverageArea } from '@shared/agentCoverageArea';
import { isCanonicalPlaceId } from '@shared/placeAuthority';
import { HOME_PROVINCES, HOME_PROVINCE_OPTIONS } from './homeProvinceOptions';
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
export type AgencyCoverageAreaLike = AgentCoverageArea & {
  /** Canonical Place Authority hierarchy context projected by the server. */
  scope?: 'province' | 'metro_city' | 'locality' | null;
  provincePlaceId?: string | null;
  provinceName?: string | null;
  cityPlaceId?: string | null;
  cityName?: string | null;
};

export type AgencyDiscoveryLike = {
  id: number;
  name: string;
  description?: string | null;
  city?: string | null;
  province?: string | null;
  coverageSource?: 'agency_declared' | 'team_derived' | null;
  coverageAreas?: AgencyCoverageAreaLike[] | null;
  joinedAt?: string | null;
  services?: Array<{ key: string; label: string }> | null;
  propertySpecialisations?: Array<{ key: string; label: string }> | null;
  agentCount?: number;
  isVerified?: number | boolean | null;
};

export const AGENCY_DISCOVERY_CLASSIFICATION_KEYS = [
  'all',
  'new',
  'top_performing',
  'top_rated',
  'rising_star',
  'independent',
  'established',
] as const;
export type AgencyDiscoveryClassification = (typeof AGENCY_DISCOVERY_CLASSIFICATION_KEYS)[number];

export const AGENCY_DISCOVERY_SORT_OPTIONS = ['relevant', 'name', 'newest'] as const;
export type AgencyDiscoverySort = (typeof AGENCY_DISCOVERY_SORT_OPTIONS)[number];

export type AgencyDiscoveryQueryState = {
  canonicalPlaceId: string | null;
  province: string | null;
  cityPlaceId: string | null;
  suburbPlaceId: string | null;
  query: string;
  service: AgencyServiceKey | null;
  specialisation: AgencyPropertySpecialisationKey | null;
  classification: AgencyDiscoveryClassification;
  sort: AgencyDiscoverySort;
  /** True when the URL represents an explicit focused search. */
  isFocused: boolean;
  /** True only for an explicit full-results view (mode=results). */
  isFullResults: boolean;
  /** True when the customer explicitly requests the nationwide/collection results (view=all). */
  showAllResults: boolean;
};

function isClassificationKey(value: string): value is AgencyDiscoveryClassification {
  return (AGENCY_DISCOVERY_CLASSIFICATION_KEYS as readonly string[]).includes(value);
}

function isSortValue(value: string): value is AgencyDiscoverySort {
  return (AGENCY_DISCOVERY_SORT_OPTIONS as readonly string[]).includes(value);
}

export function parseAgencyDiscoveryQuery(search: string): AgencyDiscoveryQueryState {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const rawPlace = params.get('canonicalPlaceId')?.trim() ?? '';
  const canonicalPlaceId = rawPlace && isCanonicalPlaceId(rawPlace) ? rawPlace : null;
  const rawCity = params.get('city')?.trim() ?? '';
  const cityPlaceId = rawCity && isCanonicalPlaceId(rawCity) ? rawCity : null;
  const rawSuburb = params.get('suburb')?.trim() ?? '';
  const suburbPlaceId = rawSuburb && isCanonicalPlaceId(rawSuburb) ? rawSuburb : null;
  const query = params.get('q')?.trim() ?? '';
  const rawProvince = params.get('province')?.trim() ?? '';
  const province = HOME_PROVINCE_OPTIONS.includes(rawProvince) ? rawProvince : null;
  const rawService = params.get('service')?.trim() ?? '';
  const rawSpecialisation = params.get('specialisation')?.trim() ?? '';
  const service = isAgencyServiceKey(rawService) ? rawService : null;
  const specialisation = isAgencyPropertySpecialisationKey(rawSpecialisation)
    ? rawSpecialisation
    : null;
  const rawClassification = params.get('classification')?.trim() ?? '';
  const classification: AgencyDiscoveryClassification = isClassificationKey(rawClassification)
    ? rawClassification
    : 'all';
  const rawSort = params.get('sort')?.trim() ?? '';
  const sort: AgencyDiscoverySort = isSortValue(rawSort) ? rawSort : 'relevant';
  const isFullResults = params.get('mode') === 'results';
  const showAllResults = params.get('view') === 'all';
  return {
    canonicalPlaceId,
    province,
    cityPlaceId,
    suburbPlaceId,
    query,
    service,
    specialisation,
    classification,
    sort,
    isFocused:
      isFullResults ||
      showAllResults ||
      classification !== 'all' ||
      Boolean(query) ||
      Boolean(canonicalPlaceId) ||
      Boolean(cityPlaceId) ||
      Boolean(suburbPlaceId) ||
      Boolean(province) ||
      Boolean(service) ||
      Boolean(specialisation),
    isFullResults,
    showAllResults,
  };
}

export function buildAgencyDiscoveryQuery(state: {
  canonicalPlaceId: string | null;
  province: string | null;
  cityPlaceId?: string | null;
  suburbPlaceId?: string | null;
  query: string;
  service: AgencyServiceKey | null;
  specialisation: AgencyPropertySpecialisationKey | null;
  classification?: AgencyDiscoveryClassification;
  sort?: AgencyDiscoverySort;
  isFocused: boolean;
  showAllResults?: boolean;
}): string {
  const params = new URLSearchParams();
  if (state.canonicalPlaceId) params.set('canonicalPlaceId', state.canonicalPlaceId);
  if (state.province && HOME_PROVINCE_OPTIONS.includes(state.province)) {
    params.set('province', state.province);
  }
  if (state.cityPlaceId && isCanonicalPlaceId(state.cityPlaceId)) {
    params.set('city', state.cityPlaceId);
  }
  if (state.suburbPlaceId && isCanonicalPlaceId(state.suburbPlaceId)) {
    params.set('suburb', state.suburbPlaceId);
  }
  if (state.query.trim()) params.set('q', state.query.trim());
  if (state.service && isAgencyServiceKey(state.service)) params.set('service', state.service);
  if (state.specialisation && isAgencyPropertySpecialisationKey(state.specialisation)) {
    params.set('specialisation', state.specialisation);
  }
  if (state.classification && state.classification !== 'all') {
    params.set('classification', state.classification);
  }
  if (state.sort && state.sort !== 'relevant') params.set('sort', state.sort);
  if (state.showAllResults) params.set('view', 'all');
  if (state.isFocused) params.set('mode', 'results');
  return params.toString();
}

export function agencyProfileHref(slug: string): string {
  return `/agencies/${encodeURIComponent(slug)}`;
}

export function agencyPropertiesHref(slug: string): string {
  return `/agencies/${encodeURIComponent(slug)}/properties`;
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

export type AgencyDirectorySortable = {
  id: number;
  name: string;
  joinedAt?: string | null;
};

function joinedTimestamp(value: string | null | undefined): number {
  if (!value) return Number.NEGATIVE_INFINITY;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : Number.NEGATIVE_INFINITY;
}

/**
 * Directory presentation order. Relevance is the existing fair daily rotation,
 * never listing volume, team size or subscription spend. Name and newest are
 * explicit customer choices backed only by public agency fields.
 */
export function sortAgencyDirectoryResults<T extends AgencyDirectorySortable>(
  agencies: readonly T[],
  sort: AgencyDiscoverySort,
  seed: string = localDateSeed(),
): T[] {
  if (sort === 'name') {
    return [...agencies].sort(
      (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.id - b.id,
    );
  }
  if (sort === 'newest') {
    return [...agencies].sort(
      (a, b) =>
        joinedTimestamp(b.joinedAt) - joinedTimestamp(a.joinedAt) ||
        a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) ||
        a.id - b.id,
    );
  }
  return rotateAgenciesFairly(agencies, seed);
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

export function provinceNameForPlaceId(placeId: string | null | undefined): string | null {
  if (!placeId) return null;
  return HOME_PROVINCES.find(province => province.placeId === placeId)?.name ?? null;
}

export function provincePlaceIdForName(name: string | null | undefined): string | null {
  if (!name) return null;
  const key = provinceKey(name);
  return HOME_PROVINCES.find(province => provinceKey(province.name) === key)?.placeId ?? null;
}

export type ResolvedCoverageProvince = {
  name: string;
  placeId: string;
};

function resolveCoverageProvince(area: AgencyCoverageAreaLike): ResolvedCoverageProvince | null {
  const byPlaceId = provinceNameForPlaceId(area.provincePlaceId);
  if (byPlaceId) return { name: byPlaceId, placeId: area.provincePlaceId as string };
  if (area.provinceName) {
    const canonicalName = HOME_PROVINCES.find(
      province => provinceKey(province.name) === provinceKey(area.provinceName as string),
    );
    if (canonicalName) {
      return {
        name: canonicalName.name,
        placeId: area.provincePlaceId || canonicalName.placeId,
      };
    }
  }
  // Compatibility for already-projected labels that predate context fields.
  const parts = area.label
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);
  for (const part of parts) {
    const canonical = HOME_PROVINCES.find(
      province => provinceKey(province.name) === provinceKey(part),
    );
    if (canonical) return { name: canonical.name, placeId: canonical.placeId };
  }
  return null;
}

function resolvedAreaScope(
  area: AgencyCoverageAreaLike,
): 'province' | 'metro_city' | 'locality' | null {
  if (area.scope) return area.scope;
  const partCount = area.label.split(',').filter(part => part.trim()).length;
  if (partCount >= 3) return 'locality';
  if (partCount === 2) return 'metro_city';
  if (partCount === 1) return 'province';
  return null;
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
  const targetKey = provinceKey(province);
  return (agency.coverageAreas ?? []).some(area => {
    const resolved = resolveCoverageProvince(area);
    if (resolved && provinceKey(resolved.name) === targetKey) return true;
    return area.label
      .split(',')
      .map(part => provinceKey(part))
      .includes(targetKey);
  });
}

export type AgencyDirectoryLocationFilter = {
  province?: string | null;
  cityPlaceId?: string | null;
  suburbPlaceId?: string | null;
  canonicalPlaceId?: string | null;
};

/**
 * Canonical geographic refinement over agency coverage:
 * province (any coverage in the province) → city/town (coverage of the city
 * itself or a locality canonically parented by it) → suburb/locality (exact
 * coverage identity). Office address text is never consulted.
 */
export function matchesAgencyDirectoryLocation(
  agency: AgencyDiscoveryLike,
  filter: AgencyDirectoryLocationFilter,
): boolean {
  if (filter.canonicalPlaceId && !matchesAgencyPlace(agency, filter.canonicalPlaceId)) {
    return false;
  }
  if (filter.province && !matchesAgencyProvince(agency, filter.province)) {
    return false;
  }
  const areas = agency.coverageAreas ?? [];
  if (filter.cityPlaceId) {
    const matched = areas.some(
      area =>
        area.canonicalPlaceId === filter.cityPlaceId || area.cityPlaceId === filter.cityPlaceId,
    );
    if (!matched) return false;
  }
  if (filter.suburbPlaceId) {
    const matched = areas.some(area => area.canonicalPlaceId === filter.suburbPlaceId);
    if (!matched) return false;
  }
  return true;
}

export type AgencyProvinceFacet = {
  name: string;
  placeId: string;
  count: number;
};

export type AgencyCityFacet = {
  canonicalPlaceId: string;
  name: string;
  provinceName: string;
  provincePlaceId: string;
  count: number;
};

export type AgencySuburbFacet = {
  canonicalPlaceId: string;
  name: string;
  fullLabel: string;
  provinceName: string;
  provincePlaceId: string;
  cityPlaceId: string | null;
  cityName: string | null;
  count: number;
};

export type AgencyGeographyFacets = {
  provinces: AgencyProvinceFacet[];
  cities: AgencyCityFacet[];
  suburbs: AgencySuburbFacet[];
};

function labelPart(area: AgencyCoverageAreaLike, index: number): string | null {
  return area.label.split(',')[index]?.trim() || null;
}

/**
 * Build canonical geographic filter options from eligible agency coverage.
 * All nine provinces are always present so a customer can see where coverage
 * exists without implying participating agencies where there are none.
 */
export function collectAgencyGeographyFacets(
  agencies: readonly AgencyDiscoveryLike[],
): AgencyGeographyFacets {
  const provinceCounts = new Map<string, number>(
    HOME_PROVINCES.map(province => [province.name, 0]),
  );
  const cities = new Map<string, AgencyCityFacet>();
  const suburbs = new Map<string, AgencySuburbFacet>();

  for (const agency of agencies) {
    const seenProvinces = new Set<string>();
    const seenCities = new Set<string>();
    const seenSuburbs = new Set<string>();
    for (const area of agency.coverageAreas ?? []) {
      const province = resolveCoverageProvince(area);
      if (!province) continue;
      if (!seenProvinces.has(province.name)) {
        seenProvinces.add(province.name);
        provinceCounts.set(province.name, (provinceCounts.get(province.name) ?? 0) + 1);
      }
      const scope = resolvedAreaScope(area);
      if (scope === 'metro_city') {
        const cityId = area.canonicalPlaceId;
        if (!seenCities.has(cityId)) {
          seenCities.add(cityId);
          const existing = cities.get(cityId);
          if (existing) {
            existing.count += 1;
          } else {
            cities.set(cityId, {
              canonicalPlaceId: cityId,
              name: area.cityName || labelPart(area, 0) || area.label,
              provinceName: province.name,
              provincePlaceId: province.placeId,
              count: 1,
            });
          }
        }
      } else if (scope === 'locality') {
        const suburbId = area.canonicalPlaceId;
        if (!seenSuburbs.has(suburbId)) {
          seenSuburbs.add(suburbId);
          const existing = suburbs.get(suburbId);
          if (existing) {
            existing.count += 1;
          } else {
            suburbs.set(suburbId, {
              canonicalPlaceId: suburbId,
              name: labelPart(area, 0) || area.cityName || area.label,
              fullLabel: area.label,
              provinceName: province.name,
              provincePlaceId: province.placeId,
              cityPlaceId: area.cityPlaceId ?? null,
              cityName: area.cityName || labelPart(area, 1) || null,
              count: 1,
            });
          }
        }
        if (area.cityPlaceId) {
          const cityId = area.cityPlaceId;
          if (!seenCities.has(cityId)) {
            seenCities.add(cityId);
            const existing = cities.get(cityId);
            if (existing) {
              existing.count += 1;
            } else {
              cities.set(cityId, {
                canonicalPlaceId: cityId,
                name: area.cityName || labelPart(area, 1) || 'City',
                provinceName: province.name,
                provincePlaceId: province.placeId,
                count: 1,
              });
            }
          }
        }
      }
    }
  }

  return {
    provinces: HOME_PROVINCES.map(province => ({
      name: province.name,
      placeId: province.placeId,
      count: provinceCounts.get(province.name) ?? 0,
    })),
    cities: [...cities.values()].sort(
      (a, b) =>
        a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) ||
        a.canonicalPlaceId.localeCompare(b.canonicalPlaceId),
    ),
    suburbs: [...suburbs.values()].sort(
      (a, b) =>
        a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) ||
        a.canonicalPlaceId.localeCompare(b.canonicalPlaceId),
    ),
  };
}
