import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  LocationBillboard,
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

describe('LocationBillboard', () => {
  it('renders nothing for a null campaign', () => {
    render(<LocationBillboard campaign={null} placeName="Sandton" />);
    expect(screen.queryByTestId('location-billboard')).not.toBeInTheDocument();
  });

  it.each([
    ['structured', structured],
    ['artwork', artwork],
  ])('always shows the Sponsored label and advertiser (%s)', (_name, campaign) => {
    render(<LocationBillboard campaign={campaign} placeName="Sandton" />);
    expect(screen.getByText('Sponsored')).toBeVisible();
    expect(screen.getByText('by Legacy Living')).toBeVisible();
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

  it('renders a structured billboard without an image (headline, CTA, disclosure)', () => {
    render(<LocationBillboard campaign={{ ...structured, imageUrl: null }} placeName="Sandton" />);
    expect(screen.getByText('Find your place in Sandton.')).toBeInTheDocument();
    expect(screen.getByTestId('location-billboard-cta')).toBeInTheDocument();
    expect(screen.getByTestId('location-billboard-disclosure')).toHaveTextContent(
      'by Legacy Living',
    );
    expect(document.querySelector('img')).toBeNull();
  });
});
