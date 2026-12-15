import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useQuery } = vi.hoisted(() => ({ useQuery: vi.fn() }));

vi.mock('@/lib/trpc', () => ({
  trpc: { properties: { searchDevelopments: { useQuery } } },
}));

import {
  developmentBedroomItem,
  developmentClassificationBadge,
  developmentFactRows,
  developmentOfferingItems,
  developmentPriceLabel,
  useDevelopmentRailQuery,
  type DevelopmentRailProject,
} from './useDevelopmentRailQuery';
import { formatCurrency } from '@/lib/utils';

const PLACE = 'pl-place-01-131e3e75ad70424e0f9c869a';
const refetch = vi.fn();

const unit = (
  structuralType: string | null,
  bedrooms: number | null,
  extra: Partial<DevelopmentRailProject['unitTypes'][number]> = {},
) => ({
  structuralType,
  bedrooms,
  priceFrom: 1_000_000,
  availabilityState: 'available',
  ...extra,
});

const project: DevelopmentRailProject = {
  id: 5,
  name: 'Sample Heights',
  canonicalRoute: '/development/sample-heights',
  images: ['https://cdn.example.com/dev.jpg'],
  locationLabels: ['Sandton'],
  priceFrom: 1_250_000,
  priceTo: 2_450_000,
  bedroomRange: { min: 1, max: 3 },
  highlights: ['Security estate'],
  unitTypes: [
    unit('apartment', 1),
    unit('freestanding-house', 3),
    unit('townhouse', 2, { availabilityState: 'sold_out' }),
    unit(null, 2),
  ],
};

describe('useDevelopmentRailQuery', () => {
  beforeEach(() => {
    useQuery.mockReset();
    useQuery.mockReturnValue({
      data: { items: [project] },
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch,
    });
  });

  it('queries residential developments for sale with unit structural types requested', () => {
    const { result } = renderHook(() =>
      useDevelopmentRailQuery({ canonicalPlaceId: PLACE, enabled: true }),
    );

    expect(useQuery.mock.calls[0][0]).toEqual({
      canonicalPlaceId: PLACE,
      developmentType: 'residential',
      transactionType: 'for_sale',
      sortOption: 'date_desc',
      includeUnitSize: true,
      page: 0,
      pageSize: 10,
    });
    expect(useQuery.mock.calls[0][1]).toEqual({ enabled: true, retry: false });
    expect(result.current.projects).toEqual([project]);
    expect(result.current.isError).toBe(false);
  });

  it('runs no query when disabled or without a canonical place', () => {
    renderHook(() => useDevelopmentRailQuery({ canonicalPlaceId: PLACE, enabled: false }));
    renderHook(() => useDevelopmentRailQuery({ canonicalPlaceId: undefined, enabled: true }));
    expect(useQuery.mock.calls.every(([, options]) => options.enabled === false)).toBe(true);
  });

  it('formats a true price range, a single price, or no label', () => {
    expect(developmentPriceLabel(project)).toBe(
      `${formatCurrency(1_250_000)} – ${formatCurrency(2_450_000)}`,
    );
    expect(developmentPriceLabel({ priceFrom: 895_000, priceTo: 895_000 })).toBe(
      formatCurrency(895_000),
    );
    expect(developmentPriceLabel({ priceFrom: null, priceTo: 895_000 })).toBe(
      formatCurrency(895_000),
    );
    expect(developmentPriceLabel({ priceFrom: null, priceTo: null })).toBeUndefined();
    expect(developmentPriceLabel({ priceFrom: 0, priceTo: null })).toBeUndefined();
  });

  it('derives offerings from eligible unit structural types in deterministic order', () => {
    // Apartment (available) + freestanding house (available). The sold-out
    // townhouse and the unstated-type unit establish nothing.
    expect(developmentOfferingItems(project).map(item => item.label)).toEqual([
      'Apartments',
      'Houses',
    ]);

    // Unpriced units establish no offering either.
    expect(
      developmentOfferingItems({
        unitTypes: [unit('apartment', 1, { priceFrom: null })],
      }),
    ).toEqual([]);
  });

  it('derives the bedroom range from eligible units without associating it per type', () => {
    expect(developmentBedroomItem(project)?.label).toBe('1–3 bedrooms');
    expect(
      developmentBedroomItem({ unitTypes: [unit('apartment', 2)], bedroomRange: { min: 1, max: 4 } })
        ?.label,
    ).toBe('2 bedrooms');
    // No eligible bedrooms stated: omit (server range used only as fallback
    // when the unit list itself is absent).
    expect(
      developmentBedroomItem({
        unitTypes: [unit('apartment', null)],
        bedroomRange: { min: null, max: null },
      }),
    ).toBeUndefined();
  });

  it('returns two fact rows: offerings first, bedroom range second', () => {
    const rows = developmentFactRows(project);
    expect(rows[0].map(item => item.label)).toEqual(['Apartments', 'Houses']);
    expect(rows[1].map(item => item.label)).toEqual(['1–3 bedrooms']);
  });

  it('badges only exact stated classifications, otherwise falls back to generic', () => {
    expect(developmentClassificationBadge(project)?.label).toBe('Security estate');
    expect(
      developmentClassificationBadge({ highlights: ['security   ESTATE'] })?.label,
    ).toBe('Security estate');
    // Marketing phrases and names never establish a classification.
    expect(
      developmentClassificationBadge({ highlights: ['Secure estate living'] }),
    ).toBeUndefined();
    expect(developmentClassificationBadge({ highlights: [] })).toBeUndefined();
  });
});
