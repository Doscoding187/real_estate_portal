import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { resolveSearchPlace, discoverPlaces, commercialSearch, nearbyPlaces, resolveCanonicalUrl } =
  vi.hoisted(() => ({
    resolveCanonicalUrl: vi.fn(),
    resolveSearchPlace: vi.fn(),
    discoverPlaces: vi.fn(),
    commercialSearch: vi.fn(),
    nearbyPlaces: vi.fn(),
  }));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    commercial: { search: { useQuery: commercialSearch } },
    placeAuthority: {
      resolveSearchPlace: { useQuery: resolveSearchPlace },
      discover: { useQuery: discoverPlaces },
      getNearbyPlaces: { useQuery: nearbyPlaces },
      resolveCanonicalUrl: { useQuery: resolveCanonicalUrl },
    },
  },
}));
vi.mock('wouter', () => ({
  Link: ({ children, href, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useLocation: () => ['/commercial', vi.fn()],
}));
vi.mock('@/_core/hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
vi.mock('@/components/seo/MetaControl', () => ({ MetaControl: () => null }));

import CommercialOffice from './CommercialOffice';

const sandtonId = 'pl-place-01-dee61758ef3bda7cd1a258ad';
const johannesburgId = 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa';
const rosebankId = 'pl-place-01-bbbbbbbbbbbbbbbbbbbbbbbb';

const sandton = {
  placeId: sandtonId,
  label: 'Sandton',
  placeType: 'suburb',
  searchScope: 'locality',
  administrativeContext: 'Johannesburg',
  cityPlaceId: johannesburgId,
  canonicalPath: '/gauteng/johannesburg/sandton',
};
const johannesburg = {
  placeId: johannesburgId,
  label: 'Johannesburg',
  placeType: 'city',
  searchScope: 'metro_city',
  administrativeContext: 'Gauteng',
  cityPlaceId: null,
  canonicalPath: '/gauteng/johannesburg',
};

const baseSpace = {
  href: '/commercial/space-a',
  title: 'Open-plan office floor',
  asset: { name: 'Sandton Gate' },
  canonicalPlace: { label: 'Sandton, Gauteng' },
  media: [],
  specifications: [{ specificationCode: 'parking_bays', numericValue: 6 }],
  costPassport: {
    monthlyMinimumMinor: 5_000_000,
    monthlyMaximumMinor: 6_000_000,
    unknownComponentCodes: ['utilities'],
  },
};
const spaceWithRent = {
  ...baseSpace,
  availability: { id: 1, state: 'available_confirmed', label: 'Available — confirmed' },
  space: { identifier: 'Floor 3', rentableAreaM2: '500.00', useType: 'office' },
  pricing: { quotedRent: { amountMinor: 15_000, chargeBasis: 'per_m2_month' } },
};
const spaceWithoutRent = {
  ...baseSpace,
  href: '/commercial/space-b',
  title: 'Warehouse bay',
  availability: {
    id: 2,
    state: 'available_upcoming',
    occupationDate: '2027-03-01',
    label: 'Available from',
  },
  space: { identifier: 'Bay 9', rentableAreaM2: '1200', useType: 'industrial_logistics' },
  specifications: [],
  costPassport: {
    monthlyMinimumMinor: null,
    monthlyMaximumMinor: null,
    unknownComponentCodes: [],
  },
  pricing: { quotedRent: null },
};

const pressed = (name: string, value = true) =>
  screen.getByRole('button', { name, pressed: value });

describe('Commercial leasing results page (residential results layout)', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/commercial');
    resolveSearchPlace.mockReset();
    resolveSearchPlace.mockImplementation((input: { placeId: string }) => ({
      data:
        input.placeId === sandtonId
          ? sandton
          : input.placeId === johannesburgId
            ? johannesburg
            : undefined,
    }));
    commercialSearch.mockReset();
    commercialSearch.mockReturnValue({ data: [], isLoading: false, isError: false });
    discoverPlaces.mockReset();
    discoverPlaces.mockReturnValue({ data: { results: [] }, isLoading: false });
    resolveCanonicalUrl.mockReset();
    resolveCanonicalUrl.mockReturnValue({ data: undefined });
    nearbyPlaces.mockReset();
    nearbyPlaces.mockReturnValue({
      data: [{ placeId: rosebankId, name: 'Rosebank', distanceKm: 4.2 }],
    });
  });

  it('resolves the selected Place by canonicalPlaceId and keeps it in the filter URL', async () => {
    window.history.replaceState(
      {},
      '',
      `/commercial?canonicalPlaceId=${sandtonId}&useTypes=retail&minAreaM2=100`,
    );
    render(<CommercialOffice />);

    expect(commercialSearch).toHaveBeenCalledWith(
      expect.objectContaining({ canonicalPlaceId: sandtonId, minAreaM2: 100 }),
      expect.objectContaining({ enabled: true }),
    );
    await waitFor(() => {
      expect(resolveSearchPlace).toHaveBeenCalledWith(
        { placeId: sandtonId },
        expect.objectContaining({ enabled: true }),
      );
    });
    await waitFor(() => {
      expect(new URLSearchParams(window.location.search).get('canonicalPlaceId')).toBe(sandtonId);
    });
    expect(pressed('100 m² or more')).toBeInTheDocument();
    expect(pressed('Retail')).toBeInTheDocument();
  });

  it('renders the shared residential header, toolbar, breadcrumbs, results header and card', async () => {
    commercialSearch.mockReturnValue({
      data: [spaceWithRent, spaceWithoutRent],
      isLoading: false,
      isError: false,
    });
    window.history.replaceState({}, '', `/commercial?canonicalPlaceId=${sandtonId}`);
    render(<CommercialOffice />);

    // Top search header (CanonicalPlaceSearchBar), keeping the Commercial intent.
    expect(screen.getByRole('link', { name: 'Property Listify' })).toBeInTheDocument();
    expect(screen.getByLabelText('Search journey')).toHaveValue('commercial');
    expect(screen.getByLabelText('City, town, suburb or locality')).toBeInTheDocument();
    // Sticky toolbar (SidebarFilters toolbar variant) with the sort control and no map toggle.
    expect(screen.getByRole('complementary', { name: 'Commercial filters' })).toBeInTheDocument();
    expect(screen.getAllByLabelText('Sort properties').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Show map view' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Save search/ })).not.toBeInTheDocument();
    // Breadcrumbs and ResultsHeader.
    const breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    await waitFor(() => expect(breadcrumb).toHaveTextContent('HomeCommercialSandton'));
    expect(
      screen.getByRole('heading', { level: 1, name: 'Commercial space to let in Sandton' }),
    ).toBeInTheDocument();
    expect(screen.getByText('2 spaces available')).toBeInTheDocument();
    // ListingResultCard layout: price line, title, location, facts, building block and CTA.
    expect(screen.getByRole('link', { name: 'View space: Open-plan office floor' })).toHaveAttribute(
      'href',
      '/commercial/space-a',
    );
    expect(screen.getByText(/^R\s?150 \/ m²$/)).toBeInTheDocument();
    expect(screen.getByText(/≈ R\s?75\s?000 \/ month/)).toBeInTheDocument();
    expect(screen.getByText('Rent on request')).toBeInTheDocument();
    expect(screen.getByText('500 m²')).toBeInTheDocument();
    expect(screen.getByText('6 bays')).toBeInTheDocument();
    expect(screen.getByText('Parking TBC')).toBeInTheDocument();
    const officeCard = screen
      .getByRole('link', { name: 'View space: Open-plan office floor' })
      .closest('article') as HTMLElement;
    const warehouseCard = screen
      .getByRole('link', { name: 'View space: Warehouse bay' })
      .closest('article') as HTMLElement;
    // Short availability labels; "Available now" is both the fact and the (data-backed) badge.
    expect(within(officeCard).getAllByText('Available now')).toHaveLength(2);
    expect(within(warehouseCard).getAllByText('From Mar 2027')).toHaveLength(2); // badge + fact
    expect(within(warehouseCard).queryByText('Available now')).not.toBeInTheDocument();
    expect(within(officeCard).getAllByText('Office')).toHaveLength(1); // use fact only, no badge
    expect(within(officeCard).getByText('1.2 bays / 100 m²')).toBeInTheDocument();
    expect(screen.getAllByText('Sandton Gate')).toHaveLength(2);
    expect(screen.getAllByText('Building')).toHaveLength(2);
    // No cost line on the card; the all-in figure is folded into the muted price line only when
    // it differs from the rent.
    expect(within(officeCard).getByText(/all-in ≈ R\s?50\s?000/)).toBeInTheDocument();
    expect(screen.queryByText(/costs? to confirm/)).not.toBeInTheDocument();
    expect(screen.queryByText(/All-in estimate/i)).not.toBeInTheDocument();
    expect(within(warehouseCard).queryByText(/all-in/i)).not.toBeInTheDocument();
    // Unknown costs are never shown as R0.
    expect(screen.queryByText(/R\s0(\s|$)/)).not.toBeInTheDocument();
    // Unknown docks are not shown as a "to confirm" chip.
    expect(within(warehouseCard).queryByText(/Docks/)).not.toBeInTheDocument();
  });

  it('renders highlights with the residential chip markup and always fills the row and clamps the description to 2 lines', () => {
    const withHighlights = {
      ...spaceWithRent,
      description: 'A bright floor with views.',
      specifications: [
        { specificationCode: 'backup_power', valueState: 'known', booleanValue: 1 },
        { specificationCode: 'fibre_connectivity', valueState: 'known', booleanValue: 1 },
      ],
    };
    const withoutHighlights = {
      ...spaceWithoutRent,
      description: 'A large warehouse bay.',
    };
    commercialSearch.mockReturnValue({
      data: [withHighlights, withoutHighlights],
      isLoading: false,
      isError: false,
    });
    window.history.replaceState({}, '', `/commercial?canonicalPlaceId=${sandtonId}`);
    render(<CommercialOffice />);
    const officeCard = screen
      .getByRole('link', { name: 'View space: Open-plan office floor' })
      .closest('article') as HTMLElement;
    const warehouseCard = screen
      .getByRole('link', { name: 'View space: Warehouse bay' })
      .closest('article') as HTMLElement;

    const group = within(officeCard).getByLabelText('Property highlights');
    expect(group).toHaveClass('mt-4', 'flex', 'flex-wrap', 'gap-2');
    const chip = within(group).getByText('Backup power').closest('span[title]') as HTMLElement;
    expect(chip).toHaveClass(
      'max-w-[220px]',
      'rounded-full',
      'border-slate-200',
      'bg-slate-50',
      'px-2.5',
      'py-1',
      'text-[11px]',
    );
    expect(within(group).getByText('Fibre')).toBeInTheDocument();
    expect(within(officeCard).getByText('A bright floor with views.')).toHaveClass('line-clamp-2');

    const filled = within(warehouseCard).getByLabelText('Property highlights');
    expect(filled.querySelectorAll('span[title]').length).toBeGreaterThanOrEqual(1);
    expect(within(warehouseCard).getByText('A large warehouse bay.')).toHaveClass('line-clamp-2');
  });

  it('shows the commercial filter set in the toolbar and a More filters section', () => {
    render(<CommercialOffice />);

    for (const name of ['Space size', 'Monthly budget', 'Availability', 'Parking']) {
      expect(screen.getByRole('group', { name })).toBeInTheDocument();
    }
    for (const name of ['Office', 'Industrial & logistics', 'Retail']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByText('More filters')).toBeInTheDocument();
    expect(screen.queryByText('Canonical Place')).not.toBeInTheDocument();
    expect(screen.queryByText(/Cost Passport/)).not.toBeInTheDocument();
    for (const label of [
      'Minimum eaves height',
      'Minimum power capacity',
      'Minimum loading docks',
      'Fit-out condition',
    ]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    for (const name of [
      'Yard / hardstand',
      'Extraction capability',
      'Backup power',
      'Backup water',
      'Fibre connectivity',
    ]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('group', { name: 'Rental basis' })).toBeInTheDocument();
  });

  it('sends a changed filter to the commercial query and the URL', async () => {
    window.history.replaceState({}, '', `/commercial?canonicalPlaceId=${sandtonId}`);
    render(<CommercialOffice />);

    fireEvent.click(screen.getByRole('button', { name: '250 m² or more' }));
    fireEvent.click(screen.getByRole('button', { name: 'Office' }));
    fireEvent.click(screen.getByRole('button', { name: 'Available now' }));

    await waitFor(() => {
      const last = commercialSearch.mock.calls.at(-1)![0];
      expect(last).toEqual(
        expect.objectContaining({
          canonicalPlaceId: sandtonId,
          minAreaM2: 250,
          useTypes: ['office'],
          availability: 'now',
        }),
      );
    });
    const params = new URLSearchParams(window.location.search);
    expect(params.get('minAreaM2')).toBe('250');
    expect(params.get('useTypes')).toBe('office');
  });

  it('opens the residential mobile filter sheet with the commercial filters', () => {
    window.history.replaceState({}, '', `/commercial?canonicalPlaceId=${sandtonId}`);
    render(<CommercialOffice />);

    fireEvent.click(screen.getByRole('button', { name: /^Filters$/ }));
    const sheet = screen.getByRole('dialog', { name: 'Filter commercial space' });
    expect(within(sheet).getByRole('group', { name: 'Space size' })).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: '500 m² or more' }));
    expect(commercialSearch.mock.calls.at(-1)![0]).toEqual(
      expect.objectContaining({ minAreaM2: 500 }),
    );
    fireEvent.click(within(sheet).getByRole('button', { name: 'Apply Filters' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('offers city-wide search, nearby suburbs and clear filters when a suburb is empty', async () => {
    window.history.replaceState(
      {},
      '',
      `/commercial?canonicalPlaceId=${sandtonId}&useTypes=office&minAreaM2=500`,
    );
    render(<CommercialOffice />);

    expect(await screen.findByText(/No commercial space to let matches this search/)).toBeVisible();
    expect(screen.getByText(/You searched: Office · in Sandton · 500 m² or more/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'See all of Johannesburg' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change locations' })).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: /Search Rosebank, 4\.2 kilometres away/ }).length,
    ).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'See all of Johannesburg' }));
    await waitFor(() =>
      expect(new URLSearchParams(window.location.search).get('canonicalPlaceId')).toBe(
        johannesburgId,
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(pressed('Office', false)).toBeInTheDocument());
    expect(pressed('Any size')).toBeInTheDocument();
  });

  it('switches to a nearby suburb from the nearby areas panel', async () => {
    window.history.replaceState({}, '', `/commercial?canonicalPlaceId=${sandtonId}`);
    render(<CommercialOffice />);

    fireEvent.click(
      screen.getAllByRole('button', { name: /Search Rosebank, 4\.2 kilometres away/ })[0],
    );
    await waitFor(() =>
      expect(new URLSearchParams(window.location.search).get('canonicalPlaceId')).toBe(rosebankId),
    );
  });

  it('finds the city from the suburb page path when the resolved Place has no city id', async () => {
    // Stable object identities: a fresh object per render would loop the page's effects.
    const sandtonNoCity = {
      ...sandton,
      cityPlaceId: null,
      administrativeContext: 'City of Johannesburg, Gauteng',
      canonicalPath: '/gauteng/city-of-johannesburg/sandton',
    };
    const cityPage = {
      placeId: johannesburgId,
      label: 'City of Johannesburg',
      searchScope: 'metro_city',
      path: '/gauteng/city-of-johannesburg',
    };
    resolveSearchPlace.mockImplementation((input: { placeId: string }) => ({
      data: input.placeId === sandtonId ? sandtonNoCity : undefined,
    }));
    resolveCanonicalUrl.mockImplementation((input: { path: string }) => ({
      data: input.path === '/gauteng/city-of-johannesburg' ? cityPage : null,
    }));
    window.history.replaceState(
      {},
      '',
      `/commercial?canonicalPlaceId=${sandtonId}&useTypes=retail`,
    );
    render(<CommercialOffice />);

    const link = await screen.findByRole('button', { name: 'See all of City of Johannesburg' });
    expect(resolveCanonicalUrl).toHaveBeenCalledWith(
      { path: '/gauteng/city-of-johannesburg' },
      expect.objectContaining({ enabled: true }),
    );
    fireEvent.click(link);
    await waitFor(() =>
      expect(new URLSearchParams(window.location.search).get('canonicalPlaceId')).toBe(
        johannesburgId,
      ),
    );
  });

  it('offers no city link when the parent page is not a city', () => {
    const sandtonNoCity = { ...sandton, cityPlaceId: null };
    const provincePage = { placeId: rosebankId, label: 'Somewhere', searchScope: 'province' };
    resolveSearchPlace.mockReturnValue({ data: sandtonNoCity });
    resolveCanonicalUrl.mockReturnValue({ data: provincePage });
    window.history.replaceState({}, '', `/commercial?canonicalPlaceId=${sandtonId}`);
    render(<CommercialOffice />);

    expect(screen.queryByRole('button', { name: /See all of/ })).not.toBeInTheDocument();
  });

  it('ignores a non-numeric budget or size in the URL instead of sending NaN', () => {
    window.history.replaceState(
      {},
      '',
      `/commercial?canonicalPlaceId=${sandtonId}&maxMonthlyBudget=abc&minAreaM2=lots`,
    );
    render(<CommercialOffice />);

    const input = commercialSearch.mock.calls[0][0];
    expect(input.maxMonthlyBudgetMinor).toBeUndefined();
    expect(input.minAreaM2).toBeUndefined();
    expect(pressed('Any budget')).toBeInTheDocument();
  });

  it('does not offer clear filters when no filter is active', () => {
    window.history.replaceState({}, '', `/commercial?canonicalPlaceId=${johannesburgId}`);
    render(<CommercialOffice />);

    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /See all of/ })).not.toBeInTheDocument();
  });

  it('asks for a place before searching when none is chosen', () => {
    render(<CommercialOffice />);

    expect(screen.getByText('Choose a city or suburb to see commercial spaces to let.')).toBeVisible();
    expect(commercialSearch).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: false }),
    );
  });

  it('shows the loading spinner state and the unavailable alert', () => {
    window.history.replaceState({}, '', `/commercial?canonicalPlaceId=${sandtonId}`);
    commercialSearch.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    const { unmount } = render(<CommercialOffice />);
    expect(screen.getByText(/Finding commercial space/)).toBeInTheDocument();
    unmount();

    commercialSearch.mockReturnValue({ data: undefined, isLoading: false, isError: true });
    render(<CommercialOffice />);
    expect(screen.getByRole('alert')).toHaveTextContent('Commercial search is temporarily unavailable');
  });

  it.each(['location=Sandton', 'locationIds=city%3A12', 'city=johannesburg'])(
    'rejects retired geography input: %s',
    retiredQuery => {
      window.history.replaceState({}, '', `/commercial?${retiredQuery}`);
      render(<CommercialOffice />);

      expect(screen.getByRole('alert')).toHaveTextContent('location we no longer support');
      expect(resolveSearchPlace).toHaveBeenCalledWith(
        { placeId: '' },
        expect.objectContaining({ enabled: false }),
      );
      expect(commercialSearch).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ enabled: false }),
      );
    },
  );

  it('rejects a malformed canonicalPlaceId without falling back to its visible name', () => {
    window.history.replaceState({}, '', '/commercial?canonicalPlaceId=city%3A12');
    render(<CommercialOffice />);

    expect(screen.getByRole('alert')).toHaveTextContent('location we no longer support');
    expect(resolveSearchPlace).toHaveBeenCalledWith(
      { placeId: '' },
      expect.objectContaining({ enabled: false }),
    );
  });
});
