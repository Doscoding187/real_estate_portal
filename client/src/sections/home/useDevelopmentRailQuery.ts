// Data hook for the homepage New Developments rail (docs/product/homepage/trending-properties.md).
//
// One card per eligible residential development for sale, from the existing
// project-level public search authority (`properties.searchDevelopments` —
// the same authority as the /new-developments directory and the homepage
// Newly launched module). No frontend aggregation of unit-type records and
// no backend change: publication, approval, publisher custody, pricing,
// canonical geography and eligibility stay server-owned.
import { Building2 } from 'lucide-react';

import { PROPERTY_FACT_ICONS } from '@/components/icons/propertyFactIcons';
import type { SimpleHomeListingCardDetail } from '@/components/SimpleHomeListingCard';
import { formatCurrency } from '@/lib/utils';
import { trpc } from '@/lib/trpc';
import { TRENDING_RAIL_LIMIT } from './useTrendingRailQuery';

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

/**
 * Concise development-level facts for the card's bottom row: the
 * authoritative bedroom range, then developer-stated highlights verbatim.
 * Nothing is inferred from names or invented; unknown facts are omitted and
 * duplicates (including a highlight repeating the bedroom range) are dropped.
 */
export function developmentFactItems(project: {
  bedroomRange: { min: number | null; max: number | null };
  highlights: string[];
}): SimpleHomeListingCardDetail[] {
  const items: SimpleHomeListingCardDetail[] = [];
  const seen = new Set<string>();

  const { min, max } = project.bedroomRange;
  if (min !== null && max !== null) {
    const label = min === max ? `${min} Bedrooms` : `${min}–${max} Bedrooms`;
    items.push({ key: 'bedrooms', icon: PROPERTY_FACT_ICONS.bedrooms, label });
    seen.add(label.toLowerCase());
  }

  for (const highlight of project.highlights ?? []) {
    const label = String(highlight ?? '').trim();
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    items.push({
      key: `highlight-${items.length}`,
      icon: Building2,
      label,
    });
    if (items.length >= 4) break;
  }

  return items;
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
