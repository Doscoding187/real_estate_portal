import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  billboard: null as unknown,
  guide: null as unknown,
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    placeAuthority: {
      getPlaceGuide: { useQuery: () => ({ data: state.guide, isLoading: false, isError: false }) },
    },
    locationBillboard: {
      public: {
        getForPlace: { useQuery: () => ({ data: state.billboard, isLoading: false }) },
      },
    },
  },
}));
vi.mock('@/components/ListingNavbar', () => ({ ListingNavbar: () => <nav /> }));
vi.mock('@/components/Footer', () => ({ Footer: () => <footer /> }));
vi.mock('@/components/seo/MetaControl', () => ({ MetaControl: () => null }));
vi.mock('@/components/location/LocationTrendingFeedSection', () => ({
  LocationTrendingFeedSection: () => null,
}));
vi.mock('@/components/location/NearbyAmenitiesMap', () => ({ NearbyAmenitiesMap: () => null }));
vi.mock('@/components/location/SuburbAgencies', () => ({ SuburbAgencies: () => null }));
vi.mock('@/components/location/SuburbDevelopers', () => ({ SuburbDevelopers: () => null }));
vi.mock('@/components/location/SuburbLocalProfessionals', () => ({
  SuburbLocalProfessionals: () => null,
}));
vi.mock('@/components/location/SuburbListingAlert', () => ({ SuburbListingAlert: () => null }));

import SuburbGuidePage from '../SuburbGuidePage';

const PLACE_ID = 'pl-place-01-000000000000000000000001';
const resolved = {
  placeId: PLACE_ID,
  path: '/gauteng/johannesburg/linden',
  label: 'Linden',
  placeType: 'suburb',
  searchScope: 'locality',
  provinceName: 'Gauteng',
  provinceSlug: 'gauteng',
  pathContext: null,
  indexable: false,
} as never;

const guide = {
  place: {
    id: PLACE_ID,
    name: 'Linden',
    level: 'locality',
    canonicalPath: '/gauteng/johannesburg/linden',
    city: {
      placeId: 'pl-place-01-000000000000000000000009',
      name: 'Johannesburg',
      canonicalPath: '/gauteng/johannesburg',
    },
    province: { placeId: 'p', name: 'Gauteng', canonicalPath: '/gauteng' },
    centre: { lat: -26.1, lng: 28.0 },
  },
  stats: {
    saleCount: 0,
    rentCount: 0,
    saleMedian: null,
    rentMedian: null,
    salePricePerM2Median: null,
    salePricedSample: 0,
    rentPricedSample: 0,
    salePricePerM2Sample: 0,
    minimumSample: 5,
    typeMix: null,
    asOf: '2026-11-18T08:00:00.000Z',
  },
  neighbourhoods: [],
  nearbyMarkets: [],
};

const campaign = {
  id: 7,
  advertiserName: 'Legacy Living',
  creativeType: 'structured',
  headline: 'Find your place in Linden.',
  body: null,
  ctaLabel: 'Discover',
  altText: null,
  imageUrl: null,
  clickHref: '/api/billboard/click/7',
  disclosureLabel: 'Sponsored',
};

describe('SuburbGuidePage billboard placement', () => {
  afterEach(cleanup);

  it('sits directly after the market snapshot and before the neighbourhoods section', () => {
    state.guide = guide;
    state.billboard = campaign;
    const { container } = render(
      <SuburbGuidePage place={resolved} indexable={false} fallback={<p>fallback</p>} />,
    );
    const snapshot = container.querySelector('#suburb-discovery-snapshot');
    const slot = screen.getByTestId('location-billboard-slot');
    const neighbourhoods = container.querySelector('#suburb-discovery-neighbourhoods');
    expect(snapshot?.nextElementSibling).toBe(slot);
    expect(slot.nextElementSibling).toBe(neighbourhoods);
    expect(container.querySelectorAll('[data-commercial-surface="sponsored"]')).toHaveLength(1);
    expect(slot.textContent).not.toMatch(/sponsored/i);
  });

  it('renders nothing extra when there is no campaign', () => {
    state.guide = guide;
    state.billboard = null;
    const { container } = render(
      <SuburbGuidePage place={resolved} indexable={false} fallback={<p>fallback</p>} />,
    );
    expect(container.querySelector('[data-testid="location-billboard-slot"]')).toBeNull();
    expect(container.querySelector('#suburb-discovery-snapshot')?.nextElementSibling).toBe(
      container.querySelector('#suburb-discovery-neighbourhoods'),
    );
  });
});
