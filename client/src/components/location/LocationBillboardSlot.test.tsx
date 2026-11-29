import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const query = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('@/lib/trpc', () => ({
  trpc: { locationBillboard: { public: { getForPlace: { useQuery: () => query.value } } } },
}));

import { LocationBillboardSlot } from './LocationBillboardSlot';

describe('LocationBillboardSlot', () => {
  beforeEach(() => {
    query.value = {};
  });

  it.each([
    ['loading', { isLoading: true, isError: false, data: undefined }],
    ['error', { isLoading: false, isError: true, data: undefined }],
    ['null', { isLoading: false, isError: false, data: null }],
  ])('renders nothing on %s', (_name, value) => {
    query.value = value;
    const { container } = render(
      <LocationBillboardSlot canonicalPlaceId="p1" placeName="Sandton" />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders the billboard when the server returns a campaign', () => {
    query.value = {
      isLoading: false,
      isError: false,
      data: {
        id: 3,
        advertiserName: 'Acme',
        creativeType: 'artwork',
        headline: null,
        body: null,
        ctaLabel: null,
        altText: 'Acme ad',
        imageUrl: '/media/a.png',
        clickHref: '/api/billboard/click/3',
      },
    };
    const { container } = render(
      <LocationBillboardSlot canonicalPlaceId="p1" placeName="Sandton" />,
    );
    expect(screen.getByTestId('location-billboard-cta')).toHaveAttribute(
      'aria-label',
      'Visit Acme',
    );
    expect(screen.queryByText(/sponsored/i)).toBeNull();
    expect(container.textContent).not.toMatch(/sponsored/i);
  });
});
