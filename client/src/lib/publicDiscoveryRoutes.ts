import { buildDevelopmentsSearchUrl } from '@/lib/heroJourneySearch';
import { buildTransactionalGeographyHref } from '@/lib/geographySearchHandoff';
import type { CanonicalPlaceSelection } from '@/components/location/CanonicalPlaceSelector';
import { isCanonicalPlaceId, type PlaceSearchScope } from '@shared/placeAuthority';
import type { LocationNode } from '@/types/location';
import type { HomeAreaSelection, HomeSearchFilters } from '@/contexts/HomeSearchContext';

export type DiscoverListingType = 'sale' | 'rent' | 'developments';

export const DISCOVER_PROPERTY_TYPE_BY_LABEL = {
  Houses: 'house',
  Apartments: 'apartment',
  Townhouses: 'townhouse',
  Villas: 'villa',
  'Cluster Homes': 'cluster_home',
  Farms: 'farm',
} as const;

/**
 * Cards whose category has no filter in the residential Buy/Rent search
 * (shared/property-taxonomy.ts: only apartment, house, townhouse, cluster_home, farm and legacy
 * villa are accepted; plot and commercial are rejected or redirected). They link to the
 * specialist journey page instead. /commercial reads canonicalPlaceId and useTypes.
 */
export const DISCOVER_JOURNEY_PAGE_BY_LABEL = {
  'Plots & Land': { pathname: '/plots-and-land' },
  Offices: { pathname: '/commercial', useTypes: 'office' },
  Shops: { pathname: '/commercial', useTypes: 'retail' },
} as const;

export type CanonicalBrowsePlace = Pick<CanonicalPlaceSelection, 'canonicalPlaceId' | 'scope'>;

export function placeFromLocation(location: LocationNode): CanonicalBrowsePlace | null {
  const canonicalPlaceId = location.canonicalPlaceId;
  if (!isCanonicalPlaceId(canonicalPlaceId)) return null;
  const scope: PlaceSearchScope =
    location.type === 'province'
      ? 'province'
      : location.type === 'city'
        ? 'metro_city'
        : 'locality';
  return { canonicalPlaceId, scope };
}

/**
 * Refinements a category handoff may carry. The composer exposes one shared
 * filter set; only the values the destination journey supports are forwarded,
 * so a category link never silently drops an active refinement.
 */
export interface DiscoverRefinementInput {
  propertyType?: string;
  minPrice?: string | number;
  maxPrice?: string | number;
  minBedrooms?: string | number;
  minBathrooms?: string | number;
}

function refinementFilters(
  listingType: Exclude<DiscoverListingType, 'developments'>,
  propertyType: string | undefined,
  refinements?: DiscoverRefinementInput,
): Record<string, unknown> {
  const filters: Record<string, unknown> = {};
  if (propertyType) filters.propertyType = propertyType;
  if (refinements) {
    // Both journeys accept a price basis of their own; the canonical contract
    // sanitizer is applied later by the URL builder, so incompatible values
    // are dropped rather than converted.
    for (const key of ['minPrice', 'maxPrice', 'minBedrooms', 'minBathrooms'] as const) {
      const value = refinements[key];
      if (value !== undefined && value !== null && String(value).trim() !== '') {
        filters[key] = value;
      }
    }
  }
  // Buy has no maximum-bedroom or maximum-bathroom contract key; never carry one.
  if (listingType === 'sale') {
    delete filters.maxBedrooms;
    delete filters.maxBathrooms;
  }
  return filters;
}

function buildPlaceBrowseHref(
  listingType: Exclude<DiscoverListingType, 'developments'>,
  place: CanonicalBrowsePlace | null | undefined,
  propertyType?: string,
  refinements?: DiscoverRefinementInput,
) {
  const pathname = listingType === 'rent' ? '/property-to-rent' : '/property-for-sale';
  if (place && !isCanonicalPlaceId(place.canonicalPlaceId)) {
    return `${pathname}?searchError=invalid-place-authority`;
  }
  const journey = listingType === 'rent' ? 'rent' : 'buy';
  const scope = place ? { kind: place.scope, canonicalPlaceId: place.canonicalPlaceId } : undefined;
  const href = buildTransactionalGeographyHref({
    journey,
    scope,
    filters: refinementFilters(listingType, propertyType, refinements),
    resultState: { sort: 'relevance', page: 0 },
  });
  return href || `${pathname}?searchError=invalid-place-authority`;
}

/** Category browse carries only a reviewed Place selection or country-wide intent. */
export function buildDiscoverBrowseHref(
  listingType: DiscoverListingType,
  place?: (CanonicalBrowsePlace & Partial<CanonicalPlaceSelection>) | null,
) {
  if (listingType === 'developments') {
    return buildDevelopmentsSearchUrl({ canonicalPlaceId: place?.canonicalPlaceId });
  }
  return buildPlaceBrowseHref(listingType, place);
}

/** Card labels classify inventory; only the selected Place supplies geography. */
export function buildDiscoverCardHref(
  propertyLabel: string,
  listingType: DiscoverListingType,
  place?: CanonicalBrowsePlace | null,
  refinements?: DiscoverRefinementInput,
) {
  if (listingType === 'developments') {
    return buildDevelopmentsSearchUrl({ canonicalPlaceId: place?.canonicalPlaceId });
  }

  const journeyPage =
    DISCOVER_JOURNEY_PAGE_BY_LABEL[propertyLabel as keyof typeof DISCOVER_JOURNEY_PAGE_BY_LABEL];
  if (journeyPage) {
    const params = new URLSearchParams();
    if ('useTypes' in journeyPage) params.set('useTypes', journeyPage.useTypes);
    if (
      journeyPage.pathname === '/commercial' &&
      place &&
      isCanonicalPlaceId(place.canonicalPlaceId)
    ) {
      params.set('canonicalPlaceId', place.canonicalPlaceId);
    }
    const query = params.toString();
    return query ? `${journeyPage.pathname}?${query}` : journeyPage.pathname;
  }

  const propertyType =
    DISCOVER_PROPERTY_TYPE_BY_LABEL[propertyLabel as keyof typeof DISCOVER_PROPERTY_TYPE_BY_LABEL];
  return buildPlaceBrowseHref(listingType, place, propertyType, refinements);
}

/** Homepage category handoff uses one selected canonical authority. */
export function buildSelectedDiscoverHref(
  listingType: DiscoverListingType,
  selection: HomeAreaSelection,
  filters: HomeSearchFilters,
  propertyLabel?: string,
  canonicalPlaceId?: string,
): string | null {
  if (listingType === 'developments') {
    if (selection.locations.length || !canonicalPlaceId) return null;
    return buildDevelopmentsSearchUrl({
      canonicalPlaceId,
      developmentType: filters.developmentType,
      developmentStatus: filters.developmentStatus,
      minPrice: filters.priceMin,
      maxPrice: filters.priceMax,
    });
  }

  if (selection.locations.length !== 1) return null;
  const propertyType = propertyLabel
    ? DISCOVER_PROPERTY_TYPE_BY_LABEL[propertyLabel as keyof typeof DISCOVER_PROPERTY_TYPE_BY_LABEL]
    : filters.propertyType;
  const place = placeFromLocation(selection.locations[0]);
  // The shared composer filters are forwarded so a category link keeps the
  // consumer's compatible refinements instead of rebuilding from type alone.
  const refinements: DiscoverRefinementInput =
    listingType === 'rent'
      ? { minPrice: filters.priceMin, maxPrice: filters.budgetMax }
      : { minPrice: filters.priceMin, maxPrice: filters.priceMax };
  refinements.minBedrooms = filters.minBedrooms;
  refinements.minBathrooms = filters.minBathrooms;
  return place ? buildPlaceBrowseHref(listingType, place, propertyType, refinements) : null;
}
