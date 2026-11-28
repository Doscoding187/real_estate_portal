import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { usePlaceDiscoveryQuery } = vi.hoisted(() => ({ usePlaceDiscoveryQuery: vi.fn() }));

vi.mock('@/lib/trpc', () => ({
  trpc: { placeAuthority: { discover: { useQuery: usePlaceDiscoveryQuery } } },
}));

import { LocationAutosuggest } from '../LocationAutosuggest';
import { COMMERCIAL_PLACE_HINT, parseCommercialSentence } from '@/lib/commercialSentenceSearch';

const sandtonId = 'pl-place-01-dee61758ef3bda7cd1a258ad';
const sandtonResult = {
  placeId: sandtonId,
  placeType: 'suburb',
  searchScope: 'locality',
  preferredPublicLabel: 'Sandton',
  matchedName: 'Sandton',
  searchEligible: true,
  canonicalPath: '/gauteng/johannesburg/sandton',
  context: { cityPlaceId: null, provincePlaceId: null, administrativeContext: 'Johannesburg' },
};

const commercialProps = {
  placeholder: 'Search commercial space',
  placeQueryFromText: (text: string) => parseCommercialSentence(text).placeText,
  noResultsMessage: COMMERCIAL_PLACE_HINT,
};

describe('LocationAutosuggest commercial sentence search', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePlaceDiscoveryQuery.mockReturnValue({
      data: { results: [sandtonResult] },
      isLoading: false,
    });
  });

  it('looks up only the place text and reports the typed sentence on selection', async () => {
    const onSelect = vi.fn();
    const onTypedTextSelect = vi.fn();
    render(
      <LocationAutosuggest
        {...commercialProps}
        onSelect={onSelect}
        onTypedTextSelect={onTypedTextSelect}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText('Search commercial space'), {
      target: { value: 'office space in Sandton' },
    });
    await waitFor(() => {
      expect(usePlaceDiscoveryQuery).toHaveBeenLastCalledWith(
        { query: 'Sandton' },
        expect.objectContaining({ enabled: true }),
      );
    });
    fireEvent.click(screen.getByRole('option', { name: /Sandton/ }));

    expect(onTypedTextSelect).toHaveBeenCalledWith('office space in Sandton');
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ canonicalPlaceId: sandtonId }));
  });

  it('shows the suburb-or-city hint when nothing matches', async () => {
    usePlaceDiscoveryQuery.mockReturnValue({ data: { results: [] }, isLoading: false });
    render(<LocationAutosuggest {...commercialProps} onSelect={vi.fn()} />);

    fireEvent.change(screen.getByPlaceholderText('Search commercial space'), {
      target: { value: 'hello' },
    });
    expect(await screen.findAllByText('Try a suburb or city name, e.g. Sandton')).not.toHaveLength(
      0,
    );
    expect(screen.queryByText('No locations found')).not.toBeInTheDocument();
  });

  it('keeps the usual message when no commercial options are passed', async () => {
    usePlaceDiscoveryQuery.mockReturnValue({ data: { results: [] }, isLoading: false });
    render(<LocationAutosuggest placeholder="Search" onSelect={vi.fn()} />);

    fireEvent.change(screen.getByPlaceholderText('Search'), { target: { value: 'hello' } });
    expect((await screen.findAllByText('No locations found')).length).toBeGreaterThan(0);
  });
});
