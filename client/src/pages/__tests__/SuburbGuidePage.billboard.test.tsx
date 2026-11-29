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
vi.mock('@/components/ListingNavbar', () => ({
  ListingNavbar: () => <nav data-testid="listing-navbar" />,
}));
vi.mock('@/components/EnhancedNavbar', () => ({
  EnhancedNavbar: ({ overlay }: { overlay?: boolean }) => (
    <nav data-testid="enhanced-navbar" data-overlay={overlay ? 'true' : 'false'} />
  ),
}));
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

  const artworkCampaign = {
    ...campaign,
    creativeType: 'artwork',
    headline: null,
    ctaLabel: null,
    altText: 'Legacy Living in Linden',
    imageUrl: 'https://cdn.test/hero.jpg',
  };

  it('artwork campaign becomes the hero: one link, no skyline, H1 kept, before the snapshot', () => {
    state.guide = guide;
    state.billboard = artworkCampaign;
    const { container } = render(
      <SuburbGuidePage place={resolved} indexable={false} fallback={<p>fallback</p>} />,
    );
    const hero = screen.getByTestId('location-billboard-hero');
    expect(hero.tagName).toBe('HEADER');
    const link = screen.getByTestId('location-billboard-hero-cta');
    expect(link).toHaveAttribute('href', '/api/billboard/click/7');
    expect(link).toHaveAttribute('rel', 'sponsored noopener noreferrer');
    expect(hero).toContainElement(link);
    expect(hero.querySelectorAll('img')).toHaveLength(1);
    expect(container.querySelector('.suburb-discovery-hero')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Explore Linden' })).toBeTruthy();
    expect(container.querySelector('#suburb-discovery-path')).toHaveAttribute(
      'data-hero',
      'billboard',
    );
    // Overlay site navbar replaces the search navbar; breadcrumb moves into the title band.
    expect(screen.getByTestId('enhanced-navbar')).toHaveAttribute('data-overlay', 'true');
    expect(screen.queryByTestId('listing-navbar')).toBeNull();
    expect(screen.getByTestId('suburb-guide-page')).toHaveClass(
      'suburb-guide-page--billboard-hero',
    );
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    const titleBand = screen.getByTestId('suburb-titleband');
    expect(titleBand).toContainElement(crumbs);
    expect(hero.compareDocumentPosition(crumbs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector('.suburb-guide-breadcrumb-wrap')).toBeNull();
    // Rendered once, and before the market snapshot section.
    expect(container.querySelectorAll('[data-commercial-surface="sponsored"]')).toHaveLength(1);
    const snapshot = container.querySelector('#suburb-discovery-snapshot') as Node;
    expect(hero.compareDocumentPosition(snapshot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The title band sits between the intent card and the snapshot.
    const intent = container.querySelector('#suburb-discovery-path') as Node;
    const band = screen.getByTestId('suburb-titleband');
    expect(intent.compareDocumentPosition(band) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(band.compareDocumentPosition(snapshot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(hero.textContent).not.toMatch(/sponsored/i);
    expect(container.textContent).not.toMatch(/sponsored/i);
    // No mid-page mount any more.
    expect(container.querySelector('[data-testid="location-billboard-slot"]')).toBeNull();
    expect(container.querySelector('#suburb-discovery-snapshot')?.nextElementSibling).toBe(
      container.querySelector('#suburb-discovery-neighbourhoods'),
    );
  });

  it('a structured campaign keeps the normal hero and renders its card after the intent card', () => {
    state.guide = guide;
    state.billboard = campaign;
    const { container } = render(
      <SuburbGuidePage place={resolved} indexable={false} fallback={<p>fallback</p>} />,
    );
    expect(screen.queryByTestId('location-billboard-hero')).toBeNull();
    expect(container.querySelector('.suburb-discovery-hero')).not.toBeNull();
    const card = screen.getByTestId('location-billboard');
    const intent = container.querySelector('#suburb-discovery-path') as Node;
    const snapshot = container.querySelector('#suburb-discovery-snapshot') as Node;
    expect(intent.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.compareDocumentPosition(snapshot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelectorAll('[data-commercial-surface="sponsored"]')).toHaveLength(1);
    expect(card.textContent).not.toMatch(/sponsored/i);
  });

  it('renders the unchanged hero and no billboard when there is no campaign', () => {
    state.guide = guide;
    state.billboard = null;
    const { container } = render(
      <SuburbGuidePage place={resolved} indexable={false} fallback={<p>fallback</p>} />,
    );
    expect(container.querySelector('.suburb-discovery-hero')).not.toBeNull();
    expect(container.querySelector('#suburb-discovery-path')).not.toHaveAttribute('data-hero');
    expect(screen.getByTestId('listing-navbar')).toBeTruthy();
    expect(screen.queryByTestId('enhanced-navbar')).toBeNull();
    expect(screen.getByTestId('suburb-guide-page')).not.toHaveClass(
      'suburb-guide-page--billboard-hero',
    );
    const plainCrumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    const plainHero = container.querySelector('.suburb-discovery-hero') as Node;
    expect(
      plainCrumbs.compareDocumentPosition(plainHero) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(container.querySelector('[data-commercial-surface="sponsored"]')).toBeNull();
    expect(container.querySelector('[data-testid="suburb-titleband"]')).toBeNull();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});
