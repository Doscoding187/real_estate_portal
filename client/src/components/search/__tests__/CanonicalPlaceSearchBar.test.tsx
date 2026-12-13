import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CanonicalPlaceSearchBar } from '../CanonicalPlaceSearchBar';
import {
  buildCanonicalSavedSearchCriteria,
  generateIntentUrl,
  resolveSearchIntent,
} from '@/lib/searchIntent';
import { validatePublicSearchInput } from '@shared/publicSearchValidation';

const { navigate, auth } = vi.hoisted(() => ({
  navigate: vi.fn(),
  auth: { isAuthenticated: false },
}));
vi.mock('@/_core/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('wouter', () => ({ useLocation: () => ['/property-for-sale', navigate] }));
const id = 'pl-place-01-6a145c6d642ba208a2c12de7';
vi.mock('@/lib/trpc', () => ({
  trpc: {
    placeAuthority: {
      discover: {
        useQuery: ({ query }: { query: string }) => ({
          isError: false,
          isFetching: false,
          data: {
            query: query.toLowerCase(),
            outcome: 'resolved',
            results:
              query === 'North Riding'
                ? [
                    {
                      placeId: 'pl-place-01-6a145c6d642ba208a2c12de7',
                      preferredPublicLabel: 'North Riding',
                      placeType: 'suburb',
                      searchEligible: true,
                      searchScope: 'locality',
                      context: { administrativeContext: 'Gauteng / City of Johannesburg' },
                      matchedName: 'North Riding',
                      isAliasMatch: false,
                    },
                  ]
                : [],
          },
        }),
      },
    },
  },
}));
afterEach(cleanup);
beforeEach(() => {
  auth.isAuthenticated = false;
});

describe('canonical Place public search selection', () => {
  it.each([false, true])(
    'preserves account and advertising navigation when authenticated=%s',
    authenticated => {
      auth.isAuthenticated = authenticated;
      const intent = resolveSearchIntent('/property-for-sale', {}, new URLSearchParams());
      render(<CanonicalPlaceSearchBar intent={intent} />);
      expect(screen.getByRole('link', { name: 'Advertise / List Property' })).toHaveAttribute(
        'href',
        '/advertise',
      );
      expect(
        screen.getByRole('link', { name: authenticated ? 'Account' : 'Sign In' }),
      ).toHaveAttribute('href', authenticated ? '/dashboard' : '/login');
      expect(
        screen.getByRole('combobox', { name: 'City, town, suburb or locality' }),
      ).toBeVisible();
    },
  );
  it('selects identity, preserves refinements, resets pagination and carries it through reload', async () => {
    const intent = resolveSearchIntent(
      '/property-for-sale',
      {},
      new URLSearchParams('propertyType=house&minPrice=1000000&sort=price_asc&page=2'),
    );
    render(<CanonicalPlaceSearchBar intent={intent} />);
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled();
    fireEvent.change(screen.getByRole('combobox', { name: 'City, town, suburb or locality' }), {
      target: { value: 'North Riding' },
    });
    const option = await screen.findByRole('option', { name: /North Riding/ });
    fireEvent.click(option);
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    const url = new URL(navigate.mock.calls.at(-1)![0], 'http://localhost');
    expect(url.searchParams.get('canonicalPlaceId')).toBe(id);
    expect(url.searchParams.get('minPrice')).toBe('1000000');
    expect(url.searchParams.has('page')).toBe(false);
    expect(url.searchParams.has('city')).toBe(false);
    const reloaded = resolveSearchIntent(url.pathname, {}, url.searchParams);
    expect(reloaded.validation).toBeUndefined();
    expect(reloaded.geography.canonicalPlaceId).toBe(id);
    expect(buildCanonicalSavedSearchCriteria(reloaded)).toMatchObject({
      listingType: 'sale',
    });
    expect(buildCanonicalSavedSearchCriteria(reloaded)).not.toHaveProperty('canonicalPlaceId');
    expect(generateIntentUrl(reloaded)).toBe(url.pathname + url.search);
    fireEvent.change(screen.getByRole('combobox', { name: 'City, town, suburb or locality' }), {
      target: { value: 'Different place' },
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled());
  });

  it('clears a purchase price when the journey changes to Rent, and keeps nearby areas', () => {
    const first = 'pl-place-01-dee61758ef3bda7cd1a258ad';
    const nearby = 'pl-place-01-c07bb29f37ad926848934844';
    const intent = resolveSearchIntent(
      '/property-for-sale',
      {},
      new URLSearchParams(
        `canonicalPlaceId=${first}&canonicalPlaceId=${nearby}&maxPrice=1500000&minBedrooms=2&page=3`,
      ),
    );
    render(
      <CanonicalPlaceSearchBar
        intent={intent}
        context={{
          canonicalPlaceId: first,
          label: 'Sandton',
          placeType: 'suburb',
          scope: 'locality',
          province: 'Gauteng',
          city: 'Johannesburg',
          locality: 'Sandton',
        }}
      />,
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Search journey' }), {
      target: { value: 'to-rent' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    const url = new URL(navigate.mock.calls.at(-1)![0], 'http://localhost');
    expect(url.pathname).toBe('/property-to-rent');
    // A purchase ceiling must never become a monthly budget.
    expect(url.searchParams.has('maxPrice')).toBe(false);
    // Compatible refinements and the nearby-area scope survive the journey edit.
    expect(url.searchParams.get('minBedrooms')).toBe('2');
    expect(url.searchParams.getAll('canonicalPlaceId')).toEqual([first, nearby]);
    expect(url.searchParams.has('page')).toBe(false);
  });

  it('clears a monthly budget when the journey changes to Buy', () => {
    const intent = resolveSearchIntent(
      '/property-to-rent',
      {},
      new URLSearchParams('maxPrice=15000&minBedrooms=1'),
    );
    render(<CanonicalPlaceSearchBar intent={intent} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Search journey' }), {
      target: { value: 'for-sale' },
    });
    // Choosing the place is required for a country-wide search edit.
    fireEvent.change(screen.getByRole('combobox', { name: 'City, town, suburb or locality' }), {
      target: { value: 'North Riding' },
    });
    return screen.findByRole('option', { name: /North Riding/ }).then(option => {
      fireEvent.click(option);
      fireEvent.click(screen.getByRole('button', { name: 'Search' }));
      const url = new URL(navigate.mock.calls.at(-1)![0], 'http://localhost');
      expect(url.pathname).toBe('/property-for-sale');
      expect(url.searchParams.has('maxPrice')).toBe(false);
      expect(url.searchParams.get('minBedrooms')).toBe('1');
      expect(url.searchParams.get('canonicalPlaceId')).toBe(id);
    });
  });

  it.each([
    'city=randburg',
    'province=gauteng',
    'suburb=north-riding',
    'locationId=suburb:1',
    'locationIds=suburb:1&locationIds=suburb:2',
    'searchAreaId=sandton-core',
    'factualLocationId=malformed',
    `canonicalPlaceId=${id}`,
  ])('rejects a mixed or repeated URL: %s', competing => {
    const intent = resolveSearchIntent(
      '/property-for-sale',
      {},
      new URLSearchParams(`canonicalPlaceId=${id}&${competing}`),
    );
    expect(intent.validation?.code).toBe('invalid-place-authority');
  });

  it.each([
    'province',
    'city',
    'suburb',
    'locationId',
    'locationIds',
    'searchAreaId',
    'searchAreaIds',
    'factualLocationId',
    'locations',
  ])('rejects %s at the public API boundary', key => {
    const value =
      key.endsWith('Ids') || ['suburb', 'locations'].includes(key)
        ? ['suburb:1', 'suburb:2']
        : 'competing';
    expect(validatePublicSearchInput({ canonicalPlaceId: id, [key]: value })?.path).toBe(key);
  });
});
