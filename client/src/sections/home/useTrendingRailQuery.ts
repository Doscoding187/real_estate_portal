// Data hook for the homepage Trending rail (docs/product/homepage/trending-properties.md).
//
// The web front end and the API deploy separately, so the front end can be live while the API is
// one version behind. The enhanced call sends fields an older API does not know
// (sortOption 'trending', requirePhoto, developmentResultShape). An older API validates its input
// strictly and answers a tRPC BAD_REQUEST. When that happens we run the previous query instead
// and remember it for the rest of the session so later province clicks do not probe again.
// Exception: the development-only (New Developments) rail has no manual fallback — an older
// API yields legacyUnavailable so the section can say "unavailable", never "no homes".
import { useEffect, useState } from 'react';
import { trpc } from '@/lib/trpc';
import { hasHomePropertyPhoto } from '@shared/homePropertyPhoto';

export type TrendingRailCard = {
  kind?: string;
  id: string | number;
  title: string;
  city?: string;
  suburb?: string;
  location?: string;
  locationLabels?: string[];
  image?: string;
  href: string;
  price: number | null;
  bedrooms?: number;
  bathrooms?: number;
  area?: number;
  yardSize?: number;
  parking?: { compactValue?: string | number };
  propertyType?: string;
  unitType?: {
    id: string;
    label: string;
    developmentId: number;
    developmentName: string;
    bedrooms: number | null;
    bathrooms: number | null;
    unitSizeM2: number | null;
    priceFrom: number;
    availableUnits: number | null;
    /** Optional: newer APIs send these; an older API does not. */
    yardSizeM2?: number | null;
    parking?: number | string | null;
  };
};

export const TRENDING_RAIL_LIMIT = 10;

/** Session flag: set once an older API has rejected the enhanced input. Lives for the page session. */
let legacyApiDetected = false;

export function isTrendingRailLegacyMode(): boolean {
  return legacyApiDetected;
}

/** Test helper: clears the remembered legacy mode. */
export function resetTrendingRailLegacyMode(): void {
  legacyApiDetected = false;
}

/** True only for a tRPC BAD_REQUEST (an older API rejecting unknown input fields). */
export function isBadRequestError(error: unknown): boolean {
  const candidate = error as {
    data?: { code?: unknown };
    shape?: { data?: { code?: unknown } };
  } | null;
  return candidate?.data?.code === 'BAD_REQUEST' || candidate?.shape?.data?.code === 'BAD_REQUEST';
}

type Options = {
  listingType: 'sale' | 'rent';
  canonicalPlaceId: string | undefined;
  enabled: boolean;
  /**
   * 'blended' (default) is the Buy/Rent rail: manual listings mixed with
   * development unit types. 'development' is the New Developments rail:
   * development-only unit-type inventory, never manual listings.
   */
  source?: 'blended' | 'development';
};

export function useTrendingRailQuery({
  listingType,
  canonicalPlaceId,
  enabled,
  source = 'blended',
}: Options) {
  const [legacy, setLegacy] = useState(legacyApiDetected);
  const active = enabled && Boolean(canonicalPlaceId);
  const developmentOnly = source === 'development';

  const enhanced = trpc.properties.searchPublicInventory.useQuery(
    {
      listingType,
      canonicalPlaceId,
      // Development-only rail: the server excludes the manual source, so
      // only published residential development unit types can return.
      ...(developmentOnly ? { listingSource: 'development' as const } : {}),
      sortOption: 'trending',
      requirePhoto: true,
      developmentResultShape: 'unit_type',
      page: 0,
      pageSize: TRENDING_RAIL_LIMIT,
    },
    { enabled: active && !legacy, retry: false },
  );
  const previous = trpc.properties.searchPublicInventory.useQuery(
    {
      listingType,
      // Manual listings only: a province id would otherwise also run the development search.
      listingSource: 'manual',
      canonicalPlaceId,
      sortOption: 'date_desc',
      page: 0,
      pageSize: TRENDING_RAIL_LIMIT,
    },
    // The manual fallback exists for the blended Buy/Rent rail only. It must
    // never populate the development-only rail (see legacyUnavailable below).
    { enabled: active && legacy && !developmentOnly, retry: false },
  );

  const enhancedRejected = !legacy && enhanced.isError && isBadRequestError(enhanced.error);
  useEffect(() => {
    if (enhancedRejected) {
      legacyApiDetected = true;
      setLegacy(true);
    }
  }, [enhancedRejected]);

  if (legacy) {
    if (developmentOnly) {
      // An older API cannot answer the development-only unit-type query.
      // Report an honest unavailable state instead of confirmed absence:
      // no invented inventory and never the manual-listing fallback.
      return {
        mode: 'legacy' as const,
        cards: [] as TrendingRailCard[],
        legacyUnavailable: true,
        isLoading: false,
        isError: false,
        isFetching: false,
        refetch: enhanced.refetch,
      };
    }
    const cards = ((previous.data?.cards ?? []) as TrendingRailCard[])
      .filter(item => item.kind !== 'development' && hasHomePropertyPhoto(item.image))
      .slice(0, TRENDING_RAIL_LIMIT);
    return {
      mode: 'legacy' as const,
      cards,
      legacyUnavailable: false,
      isLoading: previous.isLoading,
      isError: previous.isError,
      isFetching: previous.isFetching,
      refetch: previous.refetch,
    };
  }

  return {
    mode: 'enhanced' as const,
    cards: ((enhanced.data?.cards ?? []) as TrendingRailCard[]).slice(0, TRENDING_RAIL_LIMIT),
    legacyUnavailable: false,
    // While the switch to the previous query is pending, stay in the loading state, not an error.
    isLoading: enhanced.isLoading || enhancedRejected,
    isError: enhanced.isError && !enhancedRejected,
    isFetching: enhanced.isFetching,
    refetch: enhanced.refetch,
  };
}
