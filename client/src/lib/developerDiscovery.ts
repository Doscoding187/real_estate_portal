// Pure discovery rules for the Developers Directory (URL-owned state, facet
// derivation, sector/specialisation normalization). Mirrors the Agent
// Discovery pattern (client/src/lib/agentDiscovery.ts) without coupling to
// agent business logic: filtering itself stays server-owned
// (cataloguePublisher.listPublishers); these helpers own only URL state
// shape and presentation facets derived from live directory data.
import { isCanonicalPlaceId } from '@shared/placeAuthority';
import { readDeveloperPlace } from '@shared/developerDiscovery';

export type DeveloperSector = 'residential' | 'commercial' | 'industrial' | 'mixed_use' | 'land';

export const DEVELOPER_SECTOR_OPTIONS: Array<{ value: DeveloperSector; label: string }> = [
  { value: 'residential', label: 'Residential' },
  { value: 'commercial', label: 'Commercial' },
  { value: 'industrial', label: 'Industrial' },
  { value: 'mixed_use', label: 'Mixed-use' },
  { value: 'land', label: 'Land' },
];

const SECTOR_VALUES = new Set<string>(DEVELOPER_SECTOR_OPTIONS.map(option => option.value));

export type DeveloperTier = 'national' | 'regional' | 'boutique';
export type DeveloperSort = 'relevant' | 'name' | 'recent';

export interface DeveloperDiscoveryState {
  canonicalPlaceId?: string;
  /** Retired/invalid geography params or multiple places were supplied. */
  invalidPlace: boolean;
  sector?: DeveloperSector;
  specialization?: string;
  search: string;
  tier?: DeveloperTier;
  sort: DeveloperSort;
  page: number;
  /** Full-results mode (State C); absent = discovery landing (States A/B). */
  resultsMode: boolean;
}

export const DEFAULT_DEVELOPER_DISCOVERY_STATE: DeveloperDiscoveryState = {
  invalidPlace: false,
  search: '',
  sort: 'relevant',
  page: 0,
  resultsMode: false,
};

/** Normalize a declared focus/specialisation value for matching and facets. */
export function normalizeDeveloperFocusValue(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace('mixed-use', 'mixed_use');
}

export function sectorLabel(sector: string): string {
  return DEVELOPER_SECTOR_OPTIONS.find(option => option.value === sector)?.label ?? sector;
}

export function parseDeveloperDiscoveryQuery(search: string): DeveloperDiscoveryState {
  const params = new URLSearchParams(search);
  const place = readDeveloperPlace(search);

  const sectorRaw = params.get('sector')?.trim().toLowerCase();
  const tierRaw = params.get('tier')?.trim().toLowerCase();
  const sortRaw = params.get('sort')?.trim().toLowerCase();
  const pageRaw = Number.parseInt(params.get('page') ?? '0', 10);

  return {
    canonicalPlaceId: place.canonicalPlaceId,
    invalidPlace: place.invalid,
    sector:
      sectorRaw && SECTOR_VALUES.has(sectorRaw) ? (sectorRaw as DeveloperSector) : undefined,
    specialization: params.get('specialization')?.trim().toLowerCase() || undefined,
    search: params.get('search')?.trim() ?? '',
    tier:
      tierRaw === 'national' || tierRaw === 'regional' || tierRaw === 'boutique'
        ? tierRaw
        : undefined,
    sort: sortRaw === 'name' || sortRaw === 'recent' ? sortRaw : 'relevant',
    page: Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 0,
    resultsMode: params.get('mode')?.trim().toLowerCase() === 'results',
  };
}

export function buildDeveloperDiscoveryQuery(state: DeveloperDiscoveryState): string {
  const params = new URLSearchParams();
  if (state.canonicalPlaceId && isCanonicalPlaceId(state.canonicalPlaceId)) {
    params.set('canonicalPlaceId', state.canonicalPlaceId);
  }
  if (state.sector) params.set('sector', state.sector);
  if (state.specialization) params.set('specialization', state.specialization);
  if (state.search.trim()) params.set('search', state.search.trim());
  if (state.tier) params.set('tier', state.tier);
  if (state.sort !== 'relevant') params.set('sort', state.sort);
  if (state.page > 0) params.set('page', String(state.page));
  if (state.resultsMode) params.set('mode', 'results');
  const query = params.toString();
  return query ? `?${query}` : '';
}

export type DeveloperFocusFacet = { label: string; value: string; count: number };

/**
 * Specialisation facets counted from live directory rows (declared
 * propertyFocus values, normalized). Counted once per publisher, capped:
 * never a hardcoded taxonomy. Unknown/free-text values still count as
 * declared data; matching normalizes the same way.
 */
export function collectSpecializationFacets(
  publishers: readonly { propertyFocus?: unknown }[],
  cap = 12,
): DeveloperFocusFacet[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const publisher of publishers) {
    const raw = Array.isArray(publisher.propertyFocus) ? publisher.propertyFocus : [];
    const seen = new Set<string>();
    for (const value of raw) {
      if (typeof value !== 'string') continue;
      const normalized = normalizeDeveloperFocusValue(value);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      const label = value.trim();
      const existing = counts.get(normalized);
      if (existing) existing.count += 1;
      else counts.set(normalized, { label, count: 1 });
    }
  }
  return [...counts.entries()]
    .map(([value, facet]) => ({ value, label: facet.label, count: facet.count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, cap);
}

/** Client-side preview matching (labelled preview fixtures only). */
export function matchesDeveloperPreview(
  publisher: {
    brandName: string;
    headOfficeLocation?: string | null;
    propertyFocus?: unknown;
    demonstratedSectors?: string[];
  },
  state: DeveloperDiscoveryState,
): boolean {
  const haystack = `${publisher.brandName} ${publisher.headOfficeLocation ?? ''}`.toLowerCase();
  if (state.search && !haystack.includes(state.search.trim().toLowerCase())) return false;
  if (state.specialization) {
    const focus = Array.isArray(publisher.propertyFocus) ? publisher.propertyFocus : [];
    if (!focus.some(value => normalizeDeveloperFocusValue(value) === state.specialization)) {
      return false;
    }
  }
  if (state.sector) {
    const declared = (Array.isArray(publisher.propertyFocus) ? publisher.propertyFocus : []).some(
      value => normalizeDeveloperFocusValue(value) === state.sector,
    );
    const demonstrated = (publisher.demonstratedSectors ?? []).includes(state.sector);
    if (!declared && !demonstrated) return false;
  }
  return true;
}
