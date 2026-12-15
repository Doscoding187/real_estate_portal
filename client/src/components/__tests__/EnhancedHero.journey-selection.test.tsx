import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LAND_VERTICAL_LAUNCH_STATE,
  isLandPublicDiscoveryAvailable,
  isLandVerticalAvailable,
} from '@shared/landLaunchPolicy';

const { setLocation, searchDiscoveryQuery } = vi.hoisted(() => ({
  setLocation: vi.fn(),
  searchDiscoveryQuery: vi.fn(() => ({ data: [] })),
}));

const johannesburgId = 'pl-place-01-21f154cd5d0954c29ec7525f';
const sandtonId = 'pl-place-01-dee61758ef3bda7cd1a258ad';
const rosebankId = 'pl-place-01-c07bb29f37ad926848934844';

vi.mock('wouter', () => ({
  useLocation: () => ['/', setLocation],
  Link: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('@/components/LocationAutosuggest', () => ({
  LocationAutosuggest: (props: any) => (
    <>
      <input
        ref={props.inputRef}
        aria-describedby={props.inputAriaDescribedBy}
        aria-label="Search admitted Places"
        onChange={event => props.onChange?.(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter') props.onSubmit?.();
        }}
        placeholder={props.placeholder}
        role="combobox"
      />
      {props.selectedLocations?.map((location: any) => (
        <span key={location.canonicalPlaceId}>
          <span data-testid={`selected-location-${location.canonicalPlaceId}`}>
            {location.name}
          </span>
          <button
            type="button"
            aria-label={`Remove ${location.name}`}
            onClick={() => props.onRemove?.(props.selectedLocations.indexOf(location))}
          >
            Remove
          </button>
        </span>
      ))}
      <button
        type="button"
        data-testid="select-johannesburg"
        onClick={() =>
          props.onSelect?.({
            canonicalPlaceId: johannesburgId,
            name: 'Johannesburg',
            slug: 'johannesburg',
            type: 'city',
            provinceSlug: 'gauteng',
            canonicalPath: '/gauteng/johannesburg',
          })
        }
      >
        Select Johannesburg
      </button>
      <button
        type="button"
        data-testid="select-sandton"
        onClick={() =>
          props.onSelect?.({
            canonicalPlaceId: sandtonId,
            name: 'Sandton',
            slug: 'sandton',
            type: 'suburb',
            provinceSlug: 'gauteng',
            citySlug: 'johannesburg',
            canonicalPath: '/gauteng/johannesburg/sandton',
            parentCanonicalPlaceId: johannesburgId,
          })
        }
      >
        Select Sandton
      </button>
      <button
        type="button"
        data-testid="select-rosebank"
        onClick={() =>
          props.onSelect?.({
            canonicalPlaceId: rosebankId,
            name: 'Rosebank',
            slug: 'rosebank',
            type: 'suburb',
            provinceSlug: 'gauteng',
            citySlug: 'johannesburg',
            canonicalPath: '/gauteng/johannesburg/rosebank',
            parentCanonicalPlaceId: johannesburgId,
          })
        }
      >
        Select Rosebank
      </button>
      <button
        type="button"
        data-testid="select-invalid-location"
        onClick={() =>
          props.onSelect?.({
            id: 'google-place-123',
            name: 'Unresolved place',
            slug: 'unresolved-place',
            type: 'city',
          })
        }
      >
        Select unresolved place
      </button>
    </>
  ),
}));

vi.mock('@/components/location/CanonicalPlaceSelector', () => ({
  CanonicalPlaceSelector: (props: any) => (
    <button
      type="button"
      data-testid="select-development-place"
      onClick={() =>
        props.onChange?.({
          canonicalPlaceId: johannesburgId,
          label: 'Johannesburg',
          placeType: 'city',
          scope: 'metro_city',
          administrativeContext: 'Gauteng',
          canonicalPath: '/gauteng/johannesburg',
        })
      }
    >
      Select canonical development Place
    </button>
  ),
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    location: {
      searchDiscoverySuggestions: {
        useQuery: searchDiscoveryQuery,
      },
      placeSuggestions: {
        useQuery: searchDiscoveryQuery,
      },
    },
  },
}));

import { EnhancedHero } from '../EnhancedHero';

const launchState = LAND_VERTICAL_LAUNCH_STATE as unknown as { enabled: boolean };
function withLandLaunchEnabled(run: () => void) {
  const previous = launchState.enabled;
  launchState.enabled = true;
  try {
    run();
  } finally {
    launchState.enabled = previous;
  }
}

describe('EnhancedHero explicit journey selection', () => {
  beforeEach(() => {
    setLocation.mockClear();
    // Radix Select scrolls the highlighted item; jsdom has no layout engine.
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('starts neutral while keeping location search usable and Search non-submittable', () => {
    render(<EnhancedHero />);

    screen
      .getAllByRole('button', { name: 'Buy' })
      .forEach(button => expect(button).toHaveAttribute('aria-pressed', 'false'));
    screen
      .getAllByRole('button', { name: 'Find an Agent' })
      .forEach(button => expect(button).toHaveAttribute('aria-pressed', 'false'));
    expect(screen.getByRole('combobox')).not.toBeDisabled();
    expect(screen.getByText('Choose how you would like to start.')).toBeInTheDocument();
    screen
      .getAllByRole('button', { name: 'Search', exact: true })
      .forEach(button => expect(button).toBeDisabled());

    fireEvent.submit(screen.getByRole('combobox').closest('form')!);
    expect(setLocation).not.toHaveBeenCalled();
  });

  it('activates Search for a location-first selection without inferring a journey', () => {
    render(<EnhancedHero />);

    fireEvent.click(screen.getByTestId('select-johannesburg'));

    screen
      .getAllByRole('button', { name: 'Search', exact: true })
      .forEach(button => expect(button).not.toBeDisabled());
    expect(setLocation).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('button', { name: 'Search', exact: true })[0]);

    expect(setLocation).toHaveBeenCalledWith('/gauteng/johannesburg');
  });

  it('uses the same neutral destination for Enter as Search click', () => {
    render(<EnhancedHero />);

    fireEvent.click(screen.getByTestId('select-johannesburg'));
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter', code: 'Enter' });

    expect(setLocation).toHaveBeenCalledWith('/gauteng/johannesburg');
  });

  it('keeps one living area for the neutral composer and says so when a second is chosen', () => {
    render(<EnhancedHero />);

    fireEvent.click(screen.getByTestId('select-sandton'));
    fireEvent.click(screen.getByTestId('select-rosebank'));

    // Buy and Rent search one area at a time; nearby areas are added on the
    // results page. The composer never accepts a selection the next step
    // cannot represent, so Sandton stays and Rosebank is refused visibly.
    expect(screen.getByTestId(`selected-location-${sandtonId}`)).toHaveTextContent('Sandton');
    expect(screen.queryByTestId(`selected-location-${rosebankId}`)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Buy and Rent search one area at a time. Remove the current area to choose another.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Search', exact: true })[0]);

    expect(setLocation).toHaveBeenCalledWith('/gauteng/johannesburg/sandton');
  });

  it('resolves a contradictory parent and child to the latest explicit location', () => {
    render(<EnhancedHero />);

    fireEvent.click(screen.getByTestId('select-johannesburg'));
    fireEvent.click(screen.getByTestId('select-sandton'));

    expect(screen.queryByTestId(`selected-location-${johannesburgId}`)).not.toBeInTheDocument();
    expect(screen.getByTestId(`selected-location-${sandtonId}`)).toHaveTextContent('Sandton');
    expect(
      screen.getByText(
        'Sandton replaces the previous selection because the places have different scopes or parents.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Buy' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Search', exact: true })[0]);

    const submittedUrl = new URL(
      String(setLocation.mock.calls.at(-1)?.[0]),
      'https://listify.test',
    );
    expect(submittedUrl.searchParams.get('canonicalPlaceId')).toBe(sandtonId);
    expect(submittedUrl.searchParams.getAll('locationIds')).toEqual([]);
  });

  it('rejects an unresolved location identity from activating Search', () => {
    render(<EnhancedHero />);

    fireEvent.click(screen.getByTestId('select-invalid-location'));

    screen
      .getAllByRole('button', { name: 'Search', exact: true })
      .forEach(button => expect(button).toBeDisabled());
    expect(setLocation).not.toHaveBeenCalled();
  });

  it('routes a broad Buy selection directly to filtered results', () => {
    render(<EnhancedHero />);

    fireEvent.click(screen.getByTestId('select-johannesburg'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Buy' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Search', exact: true })[0]);

    screen
      .getAllByRole('button', { name: 'Buy' })
      .forEach(button => expect(button).toHaveAttribute('aria-pressed', 'true'));
    const submittedUrl = new URL(
      String(setLocation.mock.calls.at(-1)?.[0]),
      'https://listify.test',
    );
    // The city is a valid result scope: its governed member suburbs are
    // included by the results page. No guide diversion, no dialog.
    expect(submittedUrl.pathname).toBe('/property-for-sale');
    expect(submittedUrl.searchParams.get('canonicalPlaceId')).toBe(johannesburgId);
    expect(submittedUrl.searchParams.get('mode')).toBeNull();
    expect(submittedUrl.searchParams.getAll('locationIds')).toEqual([]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('routes a broad Rent selection directly to filtered results', () => {
    render(<EnhancedHero activeTab="rent" />);

    fireEvent.click(screen.getByTestId('select-johannesburg'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Search' })[0]);

    const submittedUrl = new URL(
      String(setLocation.mock.calls.at(-1)?.[0]),
      'https://listify.test',
    );
    expect(submittedUrl.pathname).toBe('/property-to-rent');
    expect(submittedUrl.searchParams.get('canonicalPlaceId')).toBe(johannesburgId);
  });

  it('carries active Buy refinements into the first request', async () => {
    render(<EnhancedHero activeTab="buy" />);

    fireEvent.click(screen.getByTestId('select-johannesburg'));
    fireEvent.click(screen.getByLabelText('Bedrooms'));
    fireEvent.click(await screen.findByRole('option', { name: '2+' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Search', exact: true })[0]);

    const submittedUrl = new URL(
      String(setLocation.mock.calls.at(-1)?.[0]),
      'https://listify.test',
    );
    expect(submittedUrl.searchParams.get('canonicalPlaceId')).toBe(johannesburgId);
    expect(submittedUrl.searchParams.get('minBedrooms')).toBe('2');
  });

  it('removes the duplicate More Filters submit action', () => {
    render(<EnhancedHero activeTab="buy" />);
    expect(screen.queryByRole('button', { name: /More Filters/i })).not.toBeInTheDocument();
  });

  it('carries a monthly rent budget into the first Rent request', async () => {
    render(<EnhancedHero activeTab="rent" />);

    fireEvent.click(screen.getByTestId('select-johannesburg'));
    fireEvent.click(screen.getByLabelText('Monthly budget'));
    fireEvent.click(await screen.findByRole('option', { name: 'R15k' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Search', exact: true })[0]);

    const submittedUrl = new URL(
      String(setLocation.mock.calls.at(-1)?.[0]),
      'https://listify.test',
    );
    expect(submittedUrl.pathname).toBe('/property-to-rent');
    expect(submittedUrl.searchParams.get('canonicalPlaceId')).toBe(johannesburgId);
    expect(submittedUrl.searchParams.get('maxPrice')).toBe('15000');
  });

  it('offers realistic monthly rent budgets for Shared Living', () => {
    render(<EnhancedHero activeTab="shared_living" />);

    fireEvent.click(screen.getByText('Any budget'));
    expect(screen.getByText('R5k')).toBeInTheDocument();
    expect(screen.getByText('R50k')).toBeInTheDocument();
    expect(screen.queryByText('R500k')).not.toBeInTheDocument();
  });

  it('carries the selected area into agent discovery', () => {
    render(<EnhancedHero />);

    fireEvent.click(screen.getByTestId('select-sandton'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Find an Agent' })[0]);

    expect(setLocation).toHaveBeenCalledWith(`/agents?canonicalPlaceId=${sandtonId}`);
  });

  it('keeps an exact Rent locality on the existing exact-place search route', () => {
    render(<EnhancedHero activeTab="rent" />);

    fireEvent.click(screen.getByTestId('select-sandton'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Search' })[0]);

    const submittedUrl = new URL(
      String(setLocation.mock.calls.at(-1)?.[0]),
      'https://listify.test',
    );
    expect(submittedUrl.pathname).toBe('/property-to-rent');
    expect(submittedUrl.searchParams.get('canonicalPlaceId')).toBe(sandtonId);
    expect(submittedUrl.searchParams.get('mode')).toBeNull();
  });

  it('routes an enabled Developments selection to the canonical search URL', () => {
    render(<EnhancedHero activeTab="developments" />);

    fireEvent.click(screen.getByTestId('select-development-place'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Search', exact: true })[0]);

    expect(setLocation).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(`^/new-developments\\?canonicalPlaceId=${johannesburgId}`)),
    );
  });

  it('does not carry invisible Buy price filters into a New Developments search', async () => {
    render(<EnhancedHero />);

    // Choose a Buy price ceiling (visible only on the Buy journey)…
    fireEvent.click(screen.getByRole('button', { name: 'Buy' }));
    fireEvent.click(screen.getByRole('button', { name: /Any price/ }));
    fireEvent.click(screen.getByLabelText('Maximum price'));
    fireEvent.click(await screen.findByRole('option', { name: 'R2m' }));

    // …then switch to New Developments, whose composer has no price filter.
    fireEvent.click(screen.getByRole('button', { name: 'New Developments' }));
    fireEvent.click(screen.getByTestId('select-development-place'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Search', exact: true })[0]);

    const submittedUrl = new URL(
      String(setLocation.mock.calls.at(-1)?.[0]),
      'https://listify.test',
    );
    expect(submittedUrl.pathname).toBe('/new-developments');
    expect(submittedUrl.searchParams.get('canonicalPlaceId')).toBe(johannesburgId);
    expect(submittedUrl.searchParams.get('minPrice')).toBeNull();
    expect(submittedUrl.searchParams.get('maxPrice')).toBeNull();
  });

  it('submits a canonical location through the Commercial Leasing journey', () => {
    render(<EnhancedHero activeTab="commercial" />);

    fireEvent.click(screen.getByTestId('select-johannesburg'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Search', exact: true })[0]);

    expect(setLocation).toHaveBeenCalledWith(`/commercial?canonicalPlaceId=${johannesburgId}`);
  });

  it('takes a broad Land Place directly to its guide without rolling listings up', () => {
    withLandLaunchEnabled(() => {
      render(<EnhancedHero activeTab="plot_land" />);

      expect(isLandPublicDiscoveryAvailable()).toBe(true);
      expect(isLandVerticalAvailable()).toBe(true);
      expect(screen.getByText('Land type')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('select-johannesburg'));

      expect(setLocation).toHaveBeenCalledWith('/gauteng/johannesburg');
    });
  });

  it('keeps exact locality Land search on its selected Place ID', () => {
    withLandLaunchEnabled(() => {
      render(<EnhancedHero activeTab="plot_land" />);

      fireEvent.click(screen.getByTestId('select-sandton'));
      fireEvent.click(screen.getAllByRole('button', { name: 'Search', exact: true })[0]);

      expect(setLocation).toHaveBeenCalledWith(`/plots-and-land?canonicalPlaceId=${sandtonId}`);
    });
  });

  it('exposes Commercial Office filters that map to tenant decisions', () => {
    render(<EnhancedHero activeTab="commercial" />);

    expect(screen.getByText('Space size')).toBeInTheDocument();
    expect(screen.getByText('Monthly occupancy')).toBeInTheDocument();
    expect(screen.getByText('Availability')).toBeInTheDocument();
    expect(screen.getByText('Parking')).toBeInTheDocument();
    expect(screen.queryByText('Bedrooms')).not.toBeInTheDocument();
    expect(screen.queryByText('Bathrooms')).not.toBeInTheDocument();
  });

  it('routes journey-first broad Buy selection to filtered results without a dialog', () => {
    render(<EnhancedHero />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Buy' })[0]);

    screen
      .getAllByRole('button', { name: 'Search', exact: true })
      .forEach(button => expect(button).toBeDisabled());
    expect(setLocation).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('select-johannesburg'));

    screen
      .getAllByRole('button', { name: 'Search', exact: true })
      .forEach(button => expect(button).not.toBeDisabled());

    fireEvent.click(screen.getAllByRole('button', { name: 'Search', exact: true })[0]);
    expect(setLocation).toHaveBeenCalledWith(
      `/property-for-sale?canonicalPlaceId=${johannesburgId}`,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('offers only development types the public search can serve', () => {
    render(<EnhancedHero activeTab="developments" />);

    fireEvent.click(screen.getByLabelText('Development type'));
    expect(screen.getByRole('option', { name: 'Residential' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Mixed use' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Commercial' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Land' })).not.toBeInTheDocument();
  });

  it('exposes the governed bedroom and bathroom filters for Buy', () => {
    render(<EnhancedHero />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Buy' })[0]);

    expect(screen.getByText('Bedrooms')).toBeInTheDocument();
    expect(screen.getByText('Bathrooms')).toBeInTheDocument();
    expect(screen.getByText('Any Bedrooms')).toBeInTheDocument();
    expect(screen.getByText('Any Bathrooms')).toBeInTheDocument();
  });

  it('opens both price boundaries together for the Buy price decision', () => {
    render(<EnhancedHero activeTab="buy" />);

    fireEvent.click(screen.getByText('Any price'));

    expect(screen.getByText('Minimum price')).toBeInTheDocument();
    expect(screen.getByText('Maximum price')).toBeInTheDocument();
    expect(screen.getByText('No min')).toBeInTheDocument();
    expect(screen.getByText('No max')).toBeInTheDocument();
  });

  it('retains a location when Buy is selected after location-first input', () => {
    const onTabChange = vi.fn();
    render(<EnhancedHero onTabChange={onTabChange} />);

    fireEvent.click(screen.getByTestId('select-johannesburg'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Buy' })[0]);

    expect(onTabChange).toHaveBeenCalledWith('buy');
    expect(screen.getByTestId(`selected-location-${johannesburgId}`)).toHaveTextContent(
      'Johannesburg',
    );
    screen
      .getAllByRole('button', { name: 'Search', exact: true })
      .forEach(button => expect(button).not.toBeDisabled());
  });

  it('does not expose unsupported lease-term or furnished Rent controls', () => {
    render(<EnhancedHero activeTab="rent" />);

    expect(screen.queryByText('Lease Term')).not.toBeInTheDocument();
    expect(screen.queryByText('Furnished Only')).not.toBeInTheDocument();

    const source = readFileSync(
      path.join(process.cwd(), 'client/src/components/EnhancedHero.tsx'),
      'utf8',
    );
    const rentPanelStart = source.indexOf("{activeTab === 'rent' && (");
    const developmentsPanelStart = source.indexOf("{activeTab === 'developments' && (");
    const rentPanel = source.slice(rentPanelStart, developmentsPanelStart);

    expect(rentPanel).not.toContain('Lease Term');
    expect(rentPanel).not.toContain('Furnished Only');
  });

  it('labels the journey group and location input, with no List with us link or tools panel', () => {
    render(<EnhancedHero />);

    expect(screen.getByRole('group', { name: 'What are you looking for?' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /list with us/i })).not.toBeInTheDocument();
    expect(
      screen.getByText(/where do you want to look\? search by city, suburb or area/i).tagName,
    ).toBe('LABEL');
    expect(screen.queryByText(/upcoming property tools/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/new developments, explore local insights/i)).not.toBeInTheDocument();
  });
});
