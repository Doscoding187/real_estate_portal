import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useQuery } = vi.hoisted(() => ({ useQuery: vi.fn() }));

vi.mock('@/lib/trpc', () => ({
  trpc: { properties: { searchDevelopments: { useQuery } } },
}));

import {
  developmentFactItems,
  developmentPriceLabel,
  useDevelopmentRailQuery,
  type DevelopmentRailProject,
} from './useDevelopmentRailQuery';
import { formatCurrency } from '@/lib/utils';

const PLACE = 'pl-place-01-131e3e75ad70424e0f9c869a';
const refetch = vi.fn();

const project: DevelopmentRailProject = {
  id: 5,
  name: 'Sample Heights',
  canonicalRoute: '/development/sample-heights',
  images: ['https://cdn.example.com/dev.jpg'],
  locationLabels: ['Sandton'],
  priceFrom: 1_250_000,
  priceTo: 2_450_000,
  bedroomRange: { min: 1, max: 3 },
  highlights: ['Apartments', 'Security estate'],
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

  it('queries residential developments for sale in the canonical province', () => {
    const { result } = renderHook(() =>
      useDevelopmentRailQuery({ canonicalPlaceId: PLACE, enabled: true }),
    );

    expect(useQuery.mock.calls[0][0]).toEqual({
      canonicalPlaceId: PLACE,
      developmentType: 'residential',
      transactionType: 'for_sale',
      sortOption: 'date_desc',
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

  it('builds concise facts from the bedroom range and stated highlights only', () => {
    const items = developmentFactItems(project);
    expect(items.map(item => item.label)).toEqual([
      '1–3 Bedrooms',
      'Apartments',
      'Security estate',
    ]);

    // Single configuration: no manufactured range.
    expect(
      developmentFactItems({
        bedroomRange: { min: 2, max: 2 },
        highlights: [],
      }).map(item => item.label),
    ).toEqual(['2 Bedrooms']);

    // Unknown range: omit rather than guess; duplicate highlights dropped.
    expect(
      developmentFactItems({
        bedroomRange: { min: null, max: null },
        highlights: ['Apartments', 'apartmentS', '  ', 'Lifestyle estate'],
      }).map(item => item.label),
    ).toEqual(['Apartments', 'Lifestyle estate']);
  });

  it('caps facts at four and never repeats the bedroom range as a highlight', () => {
    const items = developmentFactItems({
      bedroomRange: { min: 1, max: 3 },
      highlights: ['1–3 Bedrooms', 'Apartments', 'Security estate', 'Lifestyle estate', 'Creche'],
    });
    expect(items.map(item => item.label)).toEqual([
      '1–3 Bedrooms',
      'Apartments',
      'Security estate',
      'Lifestyle estate',
    ]);
  });
});
