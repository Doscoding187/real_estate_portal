import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { searchQuery, resolvePlace, urlSearch } = vi.hoisted(() => ({
  searchQuery: vi.fn(),
  resolvePlace: vi.fn(),
  urlSearch: { value: '' },
}));
vi.mock('@/lib/trpc', () => ({
  trpc: {
    sharedLiving: { search: { useQuery: (...args: unknown[]) => searchQuery(...args) } },
    placeAuthority: {
      discover: { useQuery: () => ({ data: undefined, isFetching: false, isError: false }) },
      resolveSearchPlace: { useQuery: () => resolvePlace() },
    },
  },
}));
vi.mock('@/layouts/HomeLayout', () => ({
  HomeLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('wouter', () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a href={href} {...props}>{children}</a>,
  useRoute: () => [false, undefined],
  useSearch: () => urlSearch.value,
}));
const PLACE = 'pl-place-01-dee61758ef3bda7cd1a258ad';
beforeEach(() => {
  resolvePlace.mockReturnValue({ data: undefined, isError: false, isFetching: false });
});
afterEach(() => {
  urlSearch.value = '';
  resolvePlace.mockReset();
});

import SharedLiving from '../SharedLiving';

describe('Shared Living public marketplace', () => {
  it('shows an honest empty state and preserves student discovery as the same inventory filter', () => {
    searchQuery.mockReturnValue({ isLoading: false, isFetching: false, error: null, data: { items: [], hasMore: false, page: 0 } });
    render(<SharedLiving />);

    expect(screen.getByRole('heading', { name: 'Find a place to live, your way.' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'No accommodation is available just yet' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Explore student accommodation' })).toHaveAttribute('href', '/student-accommodation');
    expect(screen.getByRole('link', { name: /Find Shared Living accommodation/ })).toHaveAttribute('href', '#space-search');
    expect(screen.getByRole('link', { name: /Student Accommodation/ })).toHaveAttribute('href', '/student-accommodation');
    expect(screen.getByRole('link', { name: /List your accommodation/ })).toHaveAttribute('href', '/shared-living/list');
    expect(screen.getByText(/Preview examples · not live inventory/i)).toBeInTheDocument();
    expect(searchQuery).toHaveBeenCalledWith(
      expect.objectContaining({ page: 0 }),
      expect.objectContaining({ retry: false }),
    );
  });

  it('shows the student accommodation entry as a filtered view of the same marketplace', () => {
    searchQuery.mockReturnValue({ isLoading: false, isFetching: false, error: null, data: { items: [], hasMore: false, page: 0 } });
    render(<SharedLiving studentMode />);

    expect(screen.getByRole('heading', { name: 'Student accommodation that feels like home.' })).toBeInTheDocument();
    expect(searchQuery).toHaveBeenCalledWith(
      expect.objectContaining({ marketTag: 'student' }),
      expect.objectContaining({ retry: false }),
    );
  });
});

describe('Shared Living copied-link contract', () => {
  it('hydrates the displayed area and sends the exact first request from a student link', async () => {
    urlSearch.value = `canonicalPlaceId=${PLACE}&market=student&maxPrice=5000`;
    resolvePlace.mockReturnValue({
      data: {
        placeId: PLACE,
        label: 'Sandton',
        placeType: 'suburb',
        searchScope: 'locality',
        administrativeContext: 'Gauteng / City of Johannesburg',
      },
      isError: false,
      isFetching: false,
    });
    searchQuery.mockReturnValue({
      isLoading: false,
      isFetching: false,
      error: null,
      data: { items: [], hasMore: false, page: 0 },
    });

    render(<SharedLiving />);

    await screen.findByText('Showing places in Sandton');
    await waitFor(() =>
      expect(searchQuery).toHaveBeenLastCalledWith(
        expect.objectContaining({
          canonicalPlaceId: PLACE,
          marketTag: 'student',
          maxPrice: 5000,
        }),
        expect.objectContaining({ enabled: true }),
      ),
    );
  });

  it('keeps an unresolved link distinct from a genuine empty result', async () => {
    urlSearch.value = `canonicalPlaceId=${PLACE}&maxPrice=5000`;
    resolvePlace.mockReturnValue({ data: undefined, isError: true, isFetching: false });
    searchQuery.mockReturnValue({
      isLoading: false,
      isFetching: false,
      error: null,
      data: { items: [], hasMore: false, page: 0 },
    });

    render(<SharedLiving />);

    await screen.findByRole('heading', { name: 'That area cannot be searched.' });
    expect(screen.queryByRole('heading', { name: 'No accommodation is available just yet' }))
      .not.toBeInTheDocument();
    expect(searchQuery).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: false }),
    );
  });
});
