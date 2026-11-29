import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  LocationBillboard,
  LocationBillboardHero,
  isBillboardClickHref,
  type LocationBillboardCampaign,
} from './LocationBillboard';

const structured: LocationBillboardCampaign = {
  id: 7,
  advertiserName: 'Legacy Living',
  creativeType: 'structured',
  headline: 'Find your place in Sandton.',
  body: 'A new standard of urban living.',
  ctaLabel: 'Discover the development',
  altText: 'Contemporary residences',
  imageUrl: '/media/legacy.png',
  clickHref: '/api/billboard/click/7',
};

const artwork: LocationBillboardCampaign = {
  ...structured,
  creativeType: 'artwork',
  headline: null,
  body: null,
  ctaLabel: null,
  altText: 'Legacy Living residences in Sandton',
};

describe('LocationBillboardHero', () => {
  it('makes the whole hero one link with the sponsored rel and no Sponsored text', () => {
    const { container } = render(<LocationBillboardHero campaign={artwork} />);
    const hero = screen.getByTestId('location-billboard-hero');
    const link = screen.getByTestId('location-billboard-hero-cta');
    expect(hero).toContainElement(link);
    expect(link).toHaveAttribute('href', artwork.clickHref);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'sponsored noopener noreferrer');
    expect(link).toHaveAttribute('aria-label', 'Visit Legacy Living');
    expect(link).toContainElement(screen.getByRole('img'));
    expect(container.querySelectorAll('a')).toHaveLength(1);
    expect(screen.getByRole('img')).toHaveAttribute('alt', 'Legacy Living residences in Sandton');
    expect(container.textContent).toBe('');
    expect(screen.queryByText(/sponsored/i)).toBeNull();
    expect(hero).toHaveAttribute('data-commercial-surface', 'sponsored');
  });

  it('opens an internal destination in the same tab and falls back to the advertiser as alt', () => {
    render(<LocationBillboardHero campaign={{ ...artwork, external: false, altText: null }} />);
    const link = screen.getByTestId('location-billboard-hero-cta');
    expect(link).not.toHaveAttribute('target');
    expect(link).toHaveAttribute('rel', 'sponsored noopener noreferrer');
    expect(screen.getByRole('img')).toHaveAttribute('alt', 'Legacy Living');
  });

  it('renders the mobile source only when one is supplied', () => {
    const { container, unmount } = render(
      <LocationBillboardHero
        campaign={{ ...artwork, mobileImageUrl: 'https://cdn.test/mobile.jpg' }}
      />,
    );
    expect(container.querySelector('picture source')).toHaveAttribute(
      'srcset',
      'https://cdn.test/mobile.jpg',
    );
    expect(container.querySelector('picture source')).toHaveAttribute(
      'media',
      '(max-width: 640px)',
    );
    expect(screen.getByTestId('location-billboard-hero')).toHaveClass(
      'location-billboard-hero--has-mobile',
    );
    unmount();
    const plain = render(<LocationBillboardHero campaign={artwork} />);
    expect(plain.container.querySelector('picture source')).toBeNull();
  });

  it('renders nothing for a structured campaign or a bad click path', () => {
    const a = render(<LocationBillboardHero campaign={structured} />);
    expect(a.container.firstChild).toBeNull();
    const b = render(
      <LocationBillboardHero campaign={{ ...artwork, clickHref: 'https://x.test/' }} />,
    );
    expect(b.container.firstChild).toBeNull();
  });
});

describe('LocationBillboard', () => {
  it('renders nothing for a null campaign', () => {
    render(<LocationBillboard campaign={null} placeName="Sandton" />);
    expect(screen.queryByTestId('location-billboard')).not.toBeInTheDocument();
  });

  it.each([
    ['structured', structured],
    ['artwork', artwork],
  ])('shows no visible Sponsored text and keeps the commercial marker (%s)', (_name, campaign) => {
    const { container } = render(<LocationBillboard campaign={campaign} placeName="Sandton" />);
    expect(screen.queryByText(/sponsored/i)).toBeNull();
    expect(container.textContent).not.toMatch(/sponsored/i);
    expect(screen.queryByTestId('location-billboard-disclosure')).toBeNull();
    expect(screen.getByTestId('location-billboard')).toHaveAttribute(
      'data-commercial-surface',
      'sponsored',
    );
  });

  it('links through the server click route with a sponsored rel', () => {
    render(<LocationBillboard campaign={structured} placeName="Sandton" />);
    const cta = screen.getByTestId('location-billboard-cta');
    expect(cta).toHaveAttribute('href', '/api/billboard/click/7');
    expect(cta).toHaveAttribute('target', '_blank');
    expect(cta).toHaveAttribute('rel', 'sponsored noopener noreferrer');
    expect(screen.getByRole('heading', { name: 'Find your place in Sandton.' })).toBeVisible();
    expect(screen.getByRole('img', { name: 'Contemporary residences' })).toHaveAttribute(
      'loading',
      'lazy',
    );
  });

  it('uses a single text-only column with no image area when there is no image', () => {
    const { container } = render(
      <LocationBillboard campaign={{ ...structured, imageUrl: null }} placeName="Sandton" />,
    );
    const card = screen.getByTestId('location-billboard');
    expect(card).toHaveAttribute('data-layout', 'text-only');
    expect(card).toHaveClass('location-billboard--text-only');
    expect(container.querySelector('.location-billboard__image-wrap')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.queryByTestId('location-billboard-disclosure')).toBeNull();
    expect(card.textContent).not.toMatch(/sponsored/i);
  });

  it('keeps the image layout when an image exists', () => {
    render(<LocationBillboard campaign={structured} placeName="Sandton" />);
    expect(screen.getByTestId('location-billboard')).toHaveAttribute('data-layout', 'with-image');
  });

  it('image billboard: the whole image is the link and no Sponsored wording is shown', () => {
    const { container } = render(<LocationBillboard campaign={artwork} placeName="Sandton" />);
    const link = screen.getByTestId('location-billboard-cta');
    expect(link.tagName).toBe('A');
    expect(link).toHaveAttribute('href', artwork.clickHref);
    expect(link).toContainElement(screen.getByRole('img'));
    expect(link).toHaveAttribute('rel', 'sponsored noopener noreferrer');
    // No headline, copy or button overlay.
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(link.textContent).toBe('');
    expect(screen.queryByText(/sponsored/i)).toBeNull();
    expect(container.textContent).not.toMatch(/sponsored/i);
    expect(link.getAttribute('aria-label')).not.toMatch(/sponsored/i);
    expect(screen.getByRole('img').getAttribute('alt')).not.toMatch(/sponsored/i);
    expect(screen.getByTestId('location-billboard').getAttribute('aria-label')).not.toMatch(
      /sponsored/i,
    );
    // Explicit size (no layout shift) and lazy loading.
    const image = screen.getByRole('img');
    expect(image).toHaveAttribute('width', '1600');
    expect(image).toHaveAttribute('height', '500');
    expect(image).toHaveAttribute('loading', 'lazy');
  });

  it('renders a <picture> with the mobile source when one is supplied', () => {
    const { container } = render(
      <LocationBillboard
        campaign={{ ...artwork, mobileImageUrl: 'https://cdn.test/mobile.jpg' }}
        placeName="Sandton"
      />,
    );
    const source = container.querySelector('picture source');
    expect(source).toHaveAttribute('srcset', 'https://cdn.test/mobile.jpg');
    expect(source).toHaveAttribute('media', '(max-width: 640px)');
    expect(screen.getByTestId('location-billboard')).toHaveClass('location-billboard--has-mobile');
    // Without a mobile image the desktop image is used on every screen.
    const plain = render(<LocationBillboard campaign={artwork} placeName="Sandton" />);
    expect(plain.container.querySelector('picture source')).toBeNull();
  });

  it('artwork with a mobile image shows no visible Sponsored text', () => {
    const { container } = render(
      <LocationBillboard
        campaign={{ ...artwork, mobileImageUrl: 'https://cdn.test/mobile.jpg' }}
        placeName="Sandton"
      />,
    );
    expect(screen.queryByText(/sponsored/i)).toBeNull();
    expect(container.textContent).not.toMatch(/sponsored/i);
  });

  it('opens an external destination in a new tab and an internal one in the same tab', () => {
    const { unmount } = render(
      <LocationBillboard campaign={{ ...artwork, external: true }} placeName="Sandton" />,
    );
    expect(screen.getByTestId('location-billboard-cta')).toHaveAttribute('target', '_blank');
    unmount();
    render(<LocationBillboard campaign={{ ...artwork, external: false }} placeName="Sandton" />);
    const link = screen.getByTestId('location-billboard-cta');
    expect(link).not.toHaveAttribute('target');
    expect(link).toHaveAttribute('rel', 'sponsored noopener noreferrer');
  });

  it('preview mode renders no link at all and no Sponsored wording', () => {
    const { container } = render(
      <LocationBillboard campaign={artwork} placeName="Sandton" preview />,
    );
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('[href]')).toBeNull();
    expect(screen.queryByText(/sponsored/i)).toBeNull();
    expect(container.textContent).not.toMatch(/sponsored/i);
  });

  it('renders artwork without a heading', () => {
    render(<LocationBillboard campaign={artwork} placeName="Sandton" />);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Legacy Living residences in Sandton' })).toBeVisible();
  });

  it.each([
    'https://evil.example/',
    '//evil.example/api/billboard/click/7',
    '/api/billboard/click/',
    '/api/billboard/click/7\\x',
    'javascript:alert(1)',
    '',
  ])('refuses a clickHref outside /api/billboard/click/ (%s)', href => {
    expect(isBillboardClickHref(href)).toBe(false);
    render(<LocationBillboard campaign={{ ...structured, clickHref: href }} placeName="Sandton" />);
    expect(screen.queryByTestId('location-billboard')).not.toBeInTheDocument();
  });

  it('renders nothing for artwork without an image', () => {
    render(<LocationBillboard campaign={{ ...artwork, imageUrl: null }} placeName="Sandton" />);
    expect(screen.queryByTestId('location-billboard')).not.toBeInTheDocument();
  });

  it('renders a structured billboard without an image (brand, headline, CTA)', () => {
    const { container } = render(
      <LocationBillboard campaign={{ ...structured, imageUrl: null }} placeName="Sandton" />,
    );
    expect(screen.getByText('Find your place in Sandton.')).toBeInTheDocument();
    expect(screen.getByText('Legacy Living')).toBeInTheDocument();
    expect(screen.getByTestId('location-billboard-cta')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/sponsored/i);
    expect(document.querySelector('img')).toBeNull();
  });
});
