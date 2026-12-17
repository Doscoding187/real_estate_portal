// Data hook for the homepage New Developments rail (docs/product/homepage/trending-properties.md).
//
// One card per eligible residential development for sale, from the existing
// project-level public search authority (`properties.searchDevelopments`:
// the same authority as the /new-developments directory and the homepage
// Newly launched module). No frontend aggregation into development records:
// the server projects each development and its unit types in one response.
// Publication, approval, publisher custody, pricing, canonical geography
// and eligibility stay server-owned.
import {
  DEVELOPMENT_CLASSIFICATION_ICONS,
  DEVELOPMENT_OFFERING_ICONS,
  PROPERTY_FACT_ICONS,
} from '@/components/icons/propertyFactIcons';
import type { SimpleHomeListingCardDetail } from '@/components/SimpleHomeListingCard';
import { formatCurrency } from '@/lib/utils';
import { trpc } from '@/lib/trpc';
import type { LucideIcon } from 'lucide-react';
import { TRENDING_RAIL_LIMIT } from './useTrendingRailQuery';

/** One active unit type as projected by the public developments search. */
export interface DevelopmentRailUnit {
  bedrooms: number | null;
  priceFrom: number | null;
  availabilityState: string;
  /** Attached server-side when the search requests unit sizes (structuralType). */
  structuralType?: string | null;
}

/** The public project facts the rail card displays. All values are server-projected. */
export interface DevelopmentRailProject {
  id: number;
  name: string;
  canonicalRoute: string;
  images: string[];
  locationLabels: string[];
  priceFrom: number | null;
  priceTo: number | null;
  bedroomRange: { min: number | null; max: number | null };
  highlights: string[];
  unitTypes: DevelopmentRailUnit[];
  /** Developer-authored project description (spotlight section). */
  description?: string | null;
  /** Publisher identity for spotlight attribution. */
  publisher?: { name: string; slug?: string | null } | null;
}

function positive(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Development price line: a true range only when both bounds exist and
 * differ; a single value otherwise; undefined when no price is published
 * (the card then shows its normal price-on-enquiry label).
 */
export function developmentPriceLabel(project: {
  priceFrom: number | null;
  priceTo: number | null;
}): string | undefined {
  const from = positive(project.priceFrom);
  const to = positive(project.priceTo);
  if (from !== null && to !== null && from !== to) {
    return `${formatCurrency(from)} – ${formatCurrency(to)}`;
  }
  const single = from ?? to;
  return single !== null ? formatCurrency(single) : undefined;
}

/** Units that can honestly be offered: available now and published with a price. */
function eligibleUnits(project: Pick<DevelopmentRailProject, 'unitTypes'>): DevelopmentRailUnit[] {
  return (project.unitTypes ?? []).filter(
    unit => unit.availabilityState === 'available' && positive(unit.priceFrom) !== null,
  );
}

/**
 * Property offerings in deterministic founder order. Each offering maps to
 * the unit structural types that establish it (shared STRUCTURAL_TYPES
 * taxonomy); a type with no established structural source (e.g. cluster
 * homes, which share townhouse/simplex/duplex values) is never guessed.
 */
const OFFERING_DEFINITIONS: Array<{
  key: keyof typeof DEVELOPMENT_OFFERING_ICONS;
  label: string;
  structuralTypes: readonly string[];
}> = [
  {
    key: 'apartments',
    label: 'Apartments',
    structuralTypes: ['apartment', 'penthouse', 'studio'],
  },
  { key: 'houses', label: 'Houses', structuralTypes: ['freestanding-house', 'plot-and-plan'] },
  { key: 'townhouses', label: 'Townhouses', structuralTypes: ['townhouse', 'simplex'] },
  { key: 'duplexes', label: 'Duplexes', structuralTypes: ['duplex'] },
];

export type DevelopmentOfferingKey = (typeof OFFERING_DEFINITIONS)[number]['key'];

/** Offering detail items for the given offering keys, in deterministic order. */
export function offeringItemsForKeys(
  keys: readonly string[],
): SimpleHomeListingCardDetail[] {
  const wanted = new Set(keys);
  return OFFERING_DEFINITIONS.filter(definition => wanted.has(definition.key)).map(definition => ({
    key: definition.key,
    icon: DEVELOPMENT_OFFERING_ICONS[definition.key],
    label: definition.label,
  }));
}

/**
 * Distinct property offerings genuinely established by eligible unit types
 * (available + priced) via their own structural types. Unstated structural
 * types yield no offering rather than an inferred one.
 */
export function developmentOfferingItems(
  project: Pick<DevelopmentRailProject, 'unitTypes'>,
): SimpleHomeListingCardDetail[] {
  const present = new Set<string>();
  for (const unit of eligibleUnits(project)) {
    const structural = unit.structuralType ? String(unit.structuralType) : null;
    if (structural) present.add(structural);
  }
  const keys = OFFERING_DEFINITIONS.filter(definition =>
    definition.structuralTypes.some(structural => present.has(structural)),
  ).map(definition => definition.key);
  return offeringItemsForKeys(keys);
}

/**
 * Overall bedroom range across the eligible offerings (second facts row).
 * Derived from the eligible units themselves; falls back to the server's
 * project bedroom range only when no eligible unit states bedrooms.
 */
export function developmentBedroomItem(
  project: Pick<DevelopmentRailProject, 'unitTypes' | 'bedroomRange'>,
): SimpleHomeListingCardDetail | undefined {
  const bedrooms = eligibleUnits(project)
    .map(unit => unit.bedrooms)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  let min: number | null = null;
  let max: number | null = null;
  if (bedrooms.length > 0) {
    min = Math.min(...bedrooms);
    max = Math.max(...bedrooms);
  } else {
    min = project.bedroomRange?.min ?? null;
    max = project.bedroomRange?.max ?? null;
  }
  if (min === null || max === null) return undefined;
  return {
    key: 'bedrooms',
    icon: PROPERTY_FACT_ICONS.bedrooms,
    label: min === max ? `${min} bedrooms` : `${min}–${max} bedrooms`,
  };
}

/** Development fact rows for the card: [property offerings, bedroom range]. */
export function developmentFactRows(project: DevelopmentRailProject): SimpleHomeListingCardDetail[][] {
  const bedroom = developmentBedroomItem(project);
  return [developmentOfferingItems(project), bedroom ? [bedroom] : []];
}

/**
 * Development classifications the badge may state, in deterministic priority
 * order. A classification is used only when a developer-stated highlight
 * exactly matches it (case-insensitive): never inferred from names or
 * marketing descriptions.
 */
const CLASSIFICATION_DEFINITIONS: Array<{
  label: string;
  icon: LucideIcon;
}> = [
  { label: 'Security estate', icon: DEVELOPMENT_CLASSIFICATION_ICONS.securityEstate },
  { label: 'Lifestyle estate', icon: DEVELOPMENT_CLASSIFICATION_ICONS.lifestyleEstate },
  { label: 'Eco estate', icon: DEVELOPMENT_CLASSIFICATION_ICONS.ecoEstate },
  { label: 'Golf estate', icon: DEVELOPMENT_CLASSIFICATION_ICONS.golfEstate },
  { label: 'Country estate', icon: DEVELOPMENT_CLASSIFICATION_ICONS.countryEstate },
  { label: 'Residential complex', icon: DEVELOPMENT_CLASSIFICATION_ICONS.residentialComplex },
  { label: 'Retirement village', icon: DEVELOPMENT_CLASSIFICATION_ICONS.retirementVillage },
];

function normalizeLabel(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/** Classification badge for a stated label, or undefined when unstated/unknown. */
export function developmentClassificationBadgeForLabel(
  label: string | undefined,
): { label: string; icon: LucideIcon } | undefined {
  if (!label) return undefined;
  const normalized = normalizeLabel(label);
  return CLASSIFICATION_DEFINITIONS.find(definition => normalizeLabel(definition.label) === normalized);
}

/** Classification badge from the development's stated highlights, if any match. */
export function developmentClassificationBadge(project: {
  highlights: string[];
}): { label: string; icon: LucideIcon } | undefined {
  const stated = new Set((project.highlights ?? []).map(normalizeLabel));
  return CLASSIFICATION_DEFINITIONS.find(definition =>
    stated.has(normalizeLabel(definition.label)),
  );
}

type Options = {
  canonicalPlaceId: string | undefined;
  enabled: boolean;
};

export function useDevelopmentRailQuery({ canonicalPlaceId, enabled }: Options) {
  const query = trpc.properties.searchDevelopments.useQuery(
    {
      canonicalPlaceId,
      // Founder scope for this rail: residential developments for sale only.
      // Commercial (rejected server-side), land and mixed-use never match.
      developmentType: 'residential',
      transactionType: 'for_sale',
      sortOption: 'date_desc',
      // Attach each unit type's structural type so property offerings are
      // stated from unit records, never inferred (service support exists).
      includeUnitSize: true,
      page: 0,
      pageSize: TRENDING_RAIL_LIMIT,
    },
    { enabled: enabled && Boolean(canonicalPlaceId), retry: false },
  );

  return {
    projects: ((query.data?.items ?? []) as DevelopmentRailProject[]).slice(
      0,
      TRENDING_RAIL_LIMIT,
    ),
    isLoading: query.isLoading,
    isError: query.isError,
    isFetching: query.isFetching,
    refetch: query.refetch,
  };
}
