import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { setLocation, state } = vi.hoisted(() => ({
  setLocation: vi.fn(),
  state: { commercialHeld: true },
}));

const sandtonId = 'pl-place-01-dee61758ef3bda7cd1a258ad';

vi.mock('wouter', () => ({
  useLocation: () => ['/', setLocation],
  Link: ({ href, children }: any) => <a href={href}>{children}</a>,
}));
vi.mock('@/lib/publicNavigation', async importOriginal => {
  const original = await importOriginal<typeof import('@/lib/publicNavigation')>();
  return {
    ...original,
    isJourneyComingSoon: (key: string, ...rest: any[]) =>
      key === 'commercial'
        ? state.commercialHeld
        : (original.isJourneyComingSoon as any)(key, ...rest),
  };
});
vi.mock('@/components/LocationAutosuggest', () => ({
  LocationAutosuggest: (props: any) => (
    <>
      <input aria-label="Search admitted Places" role="combobox" placeholder={props.placeholder} />
      <button
        type="button"
        data-testid="pick-sandton"
        onClick={() => {
          props.onTypedTextSelect?.('office space in Sandton');
          props.onSelect?.({
            canonicalPlaceId: sandtonId,
            name: 'Sandton',
            slug: 'sandton',
            type: 'suburb',
            provinceSlug: 'gauteng',
            citySlug: 'johannesburg',
            canonicalPath: '/gauteng/johannesburg/sandton',
          });
        }}
      >
        Pick Sandton
      </button>
    </>
  ),
}));
vi.mock('@/components/location/CanonicalPlaceSelector', () => ({
  CanonicalPlaceSelector: () => null,
}));
vi.mock('@/lib/trpc', () => ({
  trpc: {
    location: {
      searchDiscoverySuggestions: { useQuery: () => ({ data: [] }) },
      placeSuggestions: { useQuery: () => ({ data: [] }) },
    },
  },
}));

import { EnhancedHero } from '../EnhancedHero';

describe('EnhancedHero commercial path while Commercial is held', () => {
  beforeEach(() => {
    setLocation.mockClear();
    state.commercialHeld = true;
  });

  it('goes to the held /commercial page without a use type or filters', () => {
    render(<EnhancedHero activeTab="commercial" />);

    fireEvent.click(screen.getByTestId('pick-sandton'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Search', exact: true })[0]);

    expect(setLocation).toHaveBeenCalledTimes(1);
    const url = String(setLocation.mock.calls[0][0]);
    expect(url.startsWith('/commercial')).toBe(true);
    expect(url).not.toContain('useTypes');
  });

  it('passes the typed use type to /commercial only when Commercial is available', () => {
    state.commercialHeld = false;
    render(<EnhancedHero activeTab="commercial" />);

    fireEvent.click(screen.getByTestId('pick-sandton'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Search', exact: true })[0]);

    const url = String(setLocation.mock.calls[0][0]);
    expect(url).toContain(`canonicalPlaceId=${sandtonId}`);
    expect(url).toContain('useTypes=office');
  });
});
