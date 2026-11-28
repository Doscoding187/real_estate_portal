import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { resolveSearchPlace, discoverPlaces, commercialSearch, nearbyPlaces } = vi.hoisted(() => ({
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
    },
  },
}));
vi.mock('wouter', () => ({ Link: ({ children, href }: any) => <a href={href}>{children}</a> }));
vi.mock('@/components/ListingNavbar', () => ({
  ListingNavbar: () => <header data-testid="site-header">Site header</header>,
}));
vi.mock('@/components/Footer', () => ({
  Footer: () => <footer data-testid="site-footer">Site footer</footer>,
}));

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

describe('Commercial leasing results page', () => {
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
    nearbyPlaces.mockReset();
    nearbyPlaces.mockReturnValue({
      data: [{ placeId: rosebankId, name: 'Rosebank', distanceKm: 4.2 }],
    });
  });

  it('resolves the selected Place by canonicalPlaceId and keeps it in the filter URL', async () => {
    window.history.replaceState(
      {},
      '',
      `/commercial?canonicalPlaceId=${sandtonId}&useTypes=retail&minAreaM2=80`,
    );
    render(<CommercialOffice />);

    expect(commercialSearch).toHaveBeenCalledWith(
      expect.objectContaining({ canonicalPlaceId: sandtonId, minAreaM2: 80 }),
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
    expect(screen.getByLabelText('Location')).toBeInTheDocument();
    expect(screen.getByLabelText('Space size')).toHaveValue('80');
    expect(screen.getByLabelText('Retail')).toBeChecked();
  });

  it('renders inside the site shell with a breadcrumb, heading and result count', async () => {
    window.history.replaceState({}, '', `/commercial?canonicalPlaceId=${sandtonId}`);
    render(<CommercialOffice />);

    expect(screen.getByTestId('site-header')).toBeInTheDocument();
    expect(screen.getByTestId('site-footer')).toBeInTheDocument();
    const breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    await waitFor(() => expect(breadcrumb).toHaveTextContent('Home›Commercial›Sandton'));
    expect(
      screen.getByRole('heading', { level: 1, name: 'Commercial space to let in Sandton' }),
    ).toBeInTheDocument();
    expect(screen.getByText('0 spaces available')).toBeInTheDocument();
  });

  it('shows the four hero filters, use type chips and a More filters drawer', () => {
    render(<CommercialOffice />);

    for (const name of ['Space size', 'Monthly budget', 'Availability', 'Parking']) {
      expect(screen.getByLabelText(name)).toBeInTheDocument();
    }
    for (const name of ['Office', 'Industrial & logistics', 'Retail']) {
      expect(screen.getByLabelText(name)).toBeInTheDocument();
    }
    expect(screen.queryByText('Canonical Place')).not.toBeInTheDocument();
    expect(screen.queryByText(/Cost Passport/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Minimum eaves height')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /More filters/ }));
    for (const name of [
      'Minimum eaves height',
      'Minimum power capacity',
      'Minimum loading docks',
      'Yard or hardstand',
      'Extraction capability',
      'Backup power',
      'Backup water',
      'Fibre',
      'Fit-out condition',
      'Rental basis',
    ]) {
      expect(screen.getByLabelText(name)).toBeInTheDocument();
    }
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
    expect(screen.getByRole('button', { name: /Rosebank/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'See all of Johannesburg' }));
    await waitFor(() =>
      expect(new URLSearchParams(window.location.search).get('canonicalPlaceId')).toBe(
        johannesburgId,
      ),
    );

    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
    await waitFor(() => expect(screen.getByLabelText('Office')).not.toBeChecked());
    expect(screen.getByLabelText('Space size')).toHaveValue('');
  });

  it('does not offer clear filters when no filter is active', () => {
    window.history.replaceState({}, '', `/commercial?canonicalPlaceId=${johannesburgId}`);
    render(<CommercialOffice />);

    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /See all of/ })).not.toBeInTheDocument();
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
