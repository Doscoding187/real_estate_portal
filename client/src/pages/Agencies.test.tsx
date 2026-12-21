import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';

const { agenciesQuery, billboardQuery, urlSearch, navigateMock, refetchAgencies } = vi.hoisted(
  () => ({
    agenciesQuery: {
      current: {
        data: [] as Array<Record<string, unknown>> | undefined,
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
      },
    },
    billboardQuery: {
      current: {
        data: null as Record<string, unknown> | null,
        isLoading: false,
        isError: false,
      },
    },
    urlSearch: { value: '' },
    navigateMock: vi.fn(),
    refetchAgencies: vi.fn(),
  }),
);

vi.mock('wouter', () => ({
  Link: ({
    children,
    href,
    ...rest
  }: { children: React.ReactNode; href: string } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useSearch: () => urlSearch.value,
  useLocation: () => ['/agencies', navigateMock],
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    agency: {
      listPublic: { useQuery: () => agenciesQuery.current },
    },
    locationBillboard: {
      public: {
        getForPlace: { useQuery: () => billboardQuery.current },
      },
    },
  },
}));

vi.mock('@/layouts/HomeLayout', () => ({
  HomeLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/components/location/CanonicalPlaceSelector', () => ({
  CanonicalPlaceSelector: ({
    value,
    onChange,
    onQueryChange,
    label,
    inputId,
    placeholder,
  }: {
    value: { label: string } | null;
    onChange: (place: Record<string, unknown> | null) => void;
    onQueryChange?: (query: string) => void;
    label?: string;
    inputId?: string;
    placeholder?: string;
  }) => (
    <div>
      <label htmlFor={inputId}>{label}</label>
      <input
        id={inputId}
        placeholder={placeholder}
        value={value?.label ?? ''}
        onChange={event => {
          onChange(null);
          onQueryChange?.(event.target.value);
        }}
      />
      <span data-testid="selected-place">{value?.label ?? 'none'}</span>
      <button
        type="button"
        onClick={() => {
          onChange({
            canonicalPlaceId: 'pl-place-01-dee61758ef3bda7cd1a258ad',
            label: 'Sandton',
            placeType: 'locality',
            scope: 'locality',
            administrativeContext: null,
          });
          onQueryChange?.('Sandton');
        }}
      >
        Select Sandton
      </button>
      <button
        type="button"
        onClick={() => {
          onChange({
            canonicalPlaceId: 'pl-place-01-131e3e75ad70424e0f9c869a',
            label: 'Gauteng',
            placeType: 'province',
            scope: 'province',
            administrativeContext: null,
            provincePlaceId: 'pl-place-01-131e3e75ad70424e0f9c869a',
          });
          onQueryChange?.('Gauteng');
        }}
      >
        Select Gauteng
      </button>
    </div>
  ),
}));

import Agencies from './Agencies';

const PLACE_SANDTON = 'pl-place-01-dee61758ef3bda7cd1a258ad';
const PLACE_CAPE_TOWN = 'pl-place-01-13ed41eeb1c2f1c0f9dd45b3';
const PLACE_JOHANNESBURG = 'pl-place-01-21f154cd5d0954c29ec7525f';
const PLACE_GAUTENG = 'pl-place-01-131e3e75ad70424e0f9c869a';
const PLACE_WESTERN_CAPE = 'pl-place-01-203f5f71cb3565521db4718f';

const agencies = [
  {
    id: 1,
    slug: 'northline-realty',
    name: 'Northline Realty',
    description: 'Boutique residential agency',
    logoUrl: null,
    city: 'Johannesburg',
    province: 'Gauteng',
    isVerified: 1,
    joinedAt: '2020-01-01T00:00:00.000Z',
    acceptingEnquiries: true,
    agentCount: 2,
    coverageSource: 'agency_declared',
    services: [{ key: 'property_sales', label: 'Property sales' }],
    propertySpecialisations: [{ key: 'residential_property', label: 'Residential property' }],
    coverageAreas: [
      {
        canonicalPlaceId: PLACE_SANDTON,
        label: 'Sandton, Johannesburg, Gauteng',
        scope: 'locality',
        provincePlaceId: PLACE_GAUTENG,
        provinceName: 'Gauteng',
        cityPlaceId: PLACE_JOHANNESBURG,
        cityName: 'Johannesburg',
      },
    ],
  },
  {
    id: 2,
    slug: 'cape-coast-properties',
    name: 'Cape Coast Properties',
    description: null,
    logoUrl: null,
    city: 'Cape Town',
    province: 'Western Cape',
    isVerified: 1,
    joinedAt: '2024-01-15T00:00:00.000Z',
    acceptingEnquiries: true,
    agentCount: 1,
    coverageSource: 'team_derived',
    services: [{ key: 'rentals_and_letting', label: 'Rentals and letting' }],
    propertySpecialisations: [
      { key: 'apartments_and_sectional_title', label: 'Apartments and sectional title' },
    ],
    coverageAreas: [
      {
        canonicalPlaceId: PLACE_CAPE_TOWN,
        label: 'Cape Town, Western Cape',
        scope: 'metro_city',
        provincePlaceId: PLACE_WESTERN_CAPE,
        provinceName: 'Western Cape',
        cityPlaceId: PLACE_CAPE_TOWN,
        cityName: 'Cape Town',
      },
    ],
  },
];

function mockAgencies(
  data: unknown[] | undefined,
  flags: { isLoading?: boolean; isError?: boolean } = {},
) {
  agenciesQuery.current = {
    data,
    isLoading: flags.isLoading ?? false,
    isError: flags.isError ?? false,
    refetch: refetchAgencies,
  };
}

describe('Agencies discovery page', () => {
  beforeEach(() => {
    urlSearch.value = '';
    navigateMock.mockReset();
    refetchAgencies.mockReset();
    mockAgencies(agencies);
    billboardQuery.current = { data: null, isLoading: false, isError: false };
    window.history.replaceState({}, '', '/agencies');
    window.scrollTo = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('shows honest loading and error states', () => {
    mockAgencies(undefined, { isLoading: true });
    const { rerender } = render(<Agencies />);
    expect(screen.getByRole('status').textContent).toContain('Loading agencies');

    mockAgencies(undefined, { isError: true });
    rerender(<Agencies />);
    expect(screen.getByRole('alert').textContent).toContain(
      'Agencies could not be loaded right now',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetchAgencies).toHaveBeenCalledTimes(1);
  });

  it('shows an honest empty state without fabricated agencies', () => {
    mockAgencies([]);
    render(<Agencies />);
    expect(screen.getByText('Agency profiles are opening up')).toBeInTheDocument();
    expect(screen.queryByTestId('agency-card')).not.toBeInTheDocument();
  });

  it('moves from a contextual query preview to full results and back to discovery', () => {
    render(<Agencies />);

    expect(screen.getByRole('link', { name: 'Northline Realty' })).toHaveAttribute(
      'href',
      '/agencies/northline-realty',
    );
    expect(screen.getByRole('link', { name: 'Cape Coast Properties' })).toHaveAttribute(
      'href',
      '/agencies/cape-coast-properties',
    );

    fireEvent.change(screen.getByLabelText('Search agencies'), {
      target: { value: 'north' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Find agencies' }));

    expect(
      screen.getAllByRole('heading', { name: 'Agencies matching “north”' }).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByTestId('agency-card')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /View all matching agencies/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /View all matching agencies/ }));
    expect(screen.getByTestId('agency-result-count').textContent).toBe('1 agency');
    expect(screen.getByRole('button', { name: 'Back to Discovery' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back to Discovery' }));
    expect(screen.queryByTestId('agency-result-count')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View all matching agencies/ })).toBeInTheDocument();
  });

  it('restores a shareable canonical place preview from the URL', () => {
    urlSearch.value = `?canonicalPlaceId=${PLACE_SANDTON}`;
    render(<Agencies />);

    expect(screen.getByTestId('selected-place').textContent).toBe('Sandton');
    expect(
      screen.getAllByRole('heading', { name: 'Agencies serving Sandton' }).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByTestId('agency-card')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Northline Realty' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Cape Coast Properties' })).not.toBeInTheDocument();
  });

  it('shows only supported declaration filters and applies them to discovery results', () => {
    render(<Agencies />);

    expect(screen.getByLabelText('Filter by service')).toBeInTheDocument();
    expect(screen.getByLabelText('Filter by property specialisation')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter by service'), {
      target: { value: 'property_sales' },
    });
    expect(
      screen.getAllByRole('heading', { name: 'Agencies offering Property sales' }).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByTestId('agency-card')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Northline Realty' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Cape Coast Properties' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter by service'), {
      target: { value: '' },
    });
    fireEvent.change(screen.getByLabelText('Filter by property specialisation'), {
      target: { value: 'apartments_and_sectional_title' },
    });
    expect(
      screen.getAllByRole('heading', {
        name: 'Agencies specialising in Apartments and sectional title',
      }).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Cape Coast Properties' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Northline Realty' })).not.toBeInTheDocument();
  });

  it('hides declaration filters when no agency has declared data', () => {
    mockAgencies(
      agencies.map(agency => ({ ...agency, services: [], propertySpecialisations: [] })),
    );
    render(<Agencies />);
    expect(screen.queryByLabelText('Filter by service')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Filter by property specialisation')).not.toBeInTheDocument();
  });

  it('renders a clearly labelled development preview populated state without calling the live directory', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 18, 12));
    urlSearch.value = '?preview=populated';
    mockAgencies(undefined, { isError: true });
    render(<Agencies />);
    expect(screen.getByTestId('agency-preview-banner').textContent).toContain(
      'fictional sample agency profiles',
    );
    expect(screen.getAllByTestId('agency-card').length).toBeGreaterThan(0);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Northpoint Realty' })).toHaveAttribute(
      'href',
      '/agencies/preview-northpoint-realty?preview=populated',
    );
    expect(screen.getByRole('heading', { name: 'Agency stories & insights' })).toBeInTheDocument();
    expect(screen.getAllByText('Preview data').length).toBeGreaterThan(0);
  });

  it('shows the richer preview cards, classifications, hero and campaign variants only in preview', () => {
    urlSearch.value = '?preview=populated';
    render(<Agencies />);

    const tabs = within(screen.getByRole('tablist', { name: 'Agency discovery classification' }));
    expect(tabs.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
      'All agencies',
      'Top performing',
      'Top rated',
      'Rising stars',
      'New on Property Listify',
      'Independent agencies',
      'Established agencies',
    ]);
    expect(screen.getAllByTestId('agency-card')).toHaveLength(6);
    expect(
      screen.getAllByAltText(/illustrative cover for development preview/).length,
    ).toBeGreaterThan(0);
    expect(screen.getByTestId('agency-hero-preview-controls')).toBeInTheDocument();
    expect(screen.getByTestId('agency-showcase-brand-preview')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Top rated' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Top rated' }));
    expect(screen.getByRole('tab', { name: 'Top rated', selected: true })).toBeInTheDocument();

    cleanup();
    urlSearch.value = '?preview=populated&showcase=portfolio&hero=office';
    render(<Agencies />);
    expect(screen.getByTestId('agency-showcase-portfolio-preview')).toBeInTheDocument();
    expect(
      screen.getByAltText(/Fictional property professional in a contemporary office/),
    ).toBeInTheDocument();

    cleanup();
    urlSearch.value = '?preview=populated&showcase=fallback';
    render(<Agencies />);
    expect(screen.getByTestId('agency-showcase-fallback')).toBeInTheDocument();
    expect(screen.getByTestId('agency-showcase').textContent).toContain(
      'advertising-acquisition fallback for Gauteng',
    );
  });

  it('composes the approved landing sections in the founder mockup order', () => {
    render(<Agencies />);

    const orderedHeadings = [
      'Find the right estate agency for your next move.',
      'Find agencies by province',
      'Discover estate agencies',
      'Put your agency in the spotlight.',
      'Find an agency by your needs',
      'Why find an agency through Property Listify?',
      'Grow your agency on Property Listify.',
    ].map(name => screen.getByRole('heading', { name }));

    for (let index = 0; index < orderedHeadings.length - 1; index += 1) {
      expect(
        orderedHeadings[index].compareDocumentPosition(orderedHeadings[index + 1]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it('hides the editorial stories collection when the live directory is shown', () => {
    render(<Agencies />);
    expect(
      screen.queryByRole('heading', { name: 'Agency stories & insights' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Preview data')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'List your agency' })).toHaveAttribute(
      'href',
      '/advertise/sell/agencies',
    );
    expect(screen.getByRole('link', { name: 'Learn more' })).toHaveAttribute(
      'href',
      '/advertise/sell/agencies',
    );
  });

  it('renders all nine provinces, switches the province panel and opens contextual city results', () => {
    render(<Agencies />);

    const provinceTabs = within(
      screen.getByRole('tablist', { name: 'Choose a province' }),
    ).getAllByRole('tab');
    expect(provinceTabs.map(tab => tab.textContent)).toEqual([
      'Gauteng',
      'Western Cape',
      'KwaZulu-Natal',
      'Eastern Cape',
      'Free State',
      'Limpopo',
      'Mpumalanga',
      'North West',
      'Northern Cape',
    ]);

    fireEvent.click(screen.getByRole('tab', { name: 'Western Cape' }));
    expect(screen.getByAltText('Western Cape landscape')).toHaveAttribute(
      'src',
      '/images/province-guides-v1/western-cape-desktop.webp',
    );

    const provinceSection = screen
      .getByRole('heading', { name: 'Find agencies by province' })
      .closest('section')!;
    fireEvent.click(within(provinceSection).getByRole('button', { name: 'Cape Town' }));

    expect(
      screen.getAllByRole('heading', { name: 'Agencies serving Cape Town' }).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Cape Coast Properties' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Northline Realty' })).not.toBeInTheDocument();
  });

  it('opens a full province directory from the province panel', () => {
    render(<Agencies />);

    fireEvent.click(screen.getByRole('tab', { name: 'Western Cape' }));
    fireEvent.click(screen.getByRole('button', { name: 'View all agencies in Western Cape' }));

    expect(screen.getByRole('button', { name: 'Back to Discovery' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Agencies in Western Cape' })).toBeInTheDocument();
    expect(screen.getByTestId('agency-result-count').textContent).toBe('1 agency');
    expect(screen.getByRole('link', { name: 'Cape Coast Properties' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Northline Realty' })).not.toBeInTheDocument();
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain(
      'Province: Western Cape',
    );

    fireEvent.click(screen.getByRole('button', { name: /Remove Province: Western Cape filter/ }));
    expect(screen.queryByTestId('agency-applied-filters')).not.toBeInTheDocument();
    expect(screen.getByTestId('agency-result-count').textContent).toBe('2 agencies');
  });

  it('renders applied-filter chips and lets the visitor remove a single search filter', () => {
    render(<Agencies />);

    fireEvent.change(screen.getByLabelText('Search agencies'), {
      target: { value: 'north' },
    });
    fireEvent.change(screen.getByLabelText('Filter by service'), {
      target: { value: 'property_sales' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Find agencies' }));

    const filters = screen.getByTestId('agency-applied-filters');
    expect(filters.textContent).toContain('Search: “north”');
    expect(filters.textContent).toContain('Service: Property sales');

    fireEvent.click(screen.getByRole('button', { name: /Remove Service: Property sales filter/ }));
    expect(screen.getByTestId('agency-applied-filters').textContent).not.toContain(
      'Service: Property sales',
    );
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain('Search: “north”');

    fireEvent.click(screen.getByRole('button', { name: /Remove Search: “north” filter/ }));
    expect(screen.queryByTestId('agency-applied-filters')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Discover estate agencies' })).toBeInTheDocument();
  });

  it('applies customer-need tiles to provisional discovery results', () => {
    render(<Agencies />);

    const needsSection = screen
      .getByRole('heading', { name: 'Find an agency by your needs' })
      .closest('section')!;
    expect(within(needsSection).getAllByRole('button')).toHaveLength(6);

    const buyingTile = within(needsSection).getByRole('button', { name: /Buying a property/ });
    fireEvent.click(buyingTile);

    expect(buyingTile).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('heading', { name: 'Agencies for buying' }).length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByTestId('agency-card')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Northline Realty' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Cape Coast Properties' })).not.toBeInTheDocument();
  });

  it('shows only supported classification tabs and filters to genuinely new agencies', () => {
    render(<Agencies />);
    const liveTabs = within(
      screen.getByRole('tablist', { name: 'Agency discovery classification' }),
    );
    expect(liveTabs.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['All agencies']);
    for (const unsupported of [
      'Top rated',
      'Top performing',
      'Rising stars',
      'Independent',
      'Established',
    ]) {
      expect(screen.queryByRole('tab', { name: unsupported })).not.toBeInTheDocument();
    }

    cleanup();
    mockAgencies([
      ...agencies,
      {
        ...agencies[0],
        id: 3,
        slug: 'urban-nest',
        name: 'Urban Nest',
        joinedAt: new Date().toISOString(),
      },
    ]);
    render(<Agencies />);

    const tabs = screen.getByRole('tablist', { name: 'Agency discovery classification' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map(tab => tab.textContent),
    ).toEqual(['All agencies', 'New on Property Listify']);

    fireEvent.click(within(tabs).getByRole('tab', { name: 'New on Property Listify' }));

    expect(within(tabs).getByRole('tab', { name: 'New on Property Listify' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getAllByTestId('agency-card')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Urban Nest' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Northline Realty' })).not.toBeInTheDocument();

    cleanup();
    urlSearch.value = '?classification=new';
    render(<Agencies />);
    expect(
      screen.getByRole('tab', { name: 'New on Property Listify', selected: true }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('agency-card')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Urban Nest' })).toBeInTheDocument();
  });

  it('shows an honest house advertisement when no province campaign is active', () => {
    render(<Agencies />);

    const showcase = screen.getByTestId('agency-showcase');
    expect(showcase).not.toHaveAttribute('data-commercial-surface', 'sponsored');
    expect(
      screen.getByRole('heading', { name: 'Put your agency in the spotlight.' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Advertise your agency' })).toHaveAttribute(
      'href',
      '/advertise',
    );
    expect(screen.getByRole('link', { name: 'Explore agency options' })).toHaveAttribute(
      'href',
      '/advertise/sell/agencies',
    );
    expect(showcase.textContent).toContain('No active campaign is currently booked for Gauteng');
  });

  it('does not claim no campaign is booked while billboard availability is loading or failed', () => {
    billboardQuery.current = { data: null, isLoading: true, isError: false };
    const { rerender } = render(<Agencies />);
    expect(screen.getByTestId('agency-showcase').textContent).toContain(
      'Checking Agency Showcase availability for Gauteng',
    );
    expect(screen.getByTestId('agency-showcase').textContent).not.toContain(
      'No active campaign is currently booked',
    );

    billboardQuery.current = { data: null, isLoading: false, isError: true };
    rerender(<Agencies />);
    expect(screen.getByTestId('agency-showcase').textContent).toContain(
      'Agency Showcase availability for Gauteng could not be checked right now',
    );
    expect(screen.getByTestId('agency-showcase').textContent).not.toContain(
      'No active campaign is currently booked',
    );
  });

  it('renders the existing sponsored billboard authority when a province campaign is active', () => {
    billboardQuery.current = {
      data: {
        id: 42,
        advertiserName: 'Northpoint Realty',
        creativeType: 'structured',
        headline: 'Your next chapter starts here',
        body: 'Book a consultation with Northpoint Realty.',
        ctaLabel: 'Meet the team',
        imageUrl: null,
        clickHref: '/api/billboard/click/opaque-token',
        external: true,
      },
      isLoading: false,
      isError: false,
    };
    render(<Agencies />);

    const showcase = screen.getByTestId('agency-showcase');
    expect(showcase).toHaveAttribute('data-commercial-surface', 'sponsored');
    expect(
      screen.getByRole('heading', { name: 'Sponsored agency placement in Gauteng' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Your next chapter starts here' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Sponsored', { selector: 'span' })).toBeInTheDocument();
    const sponsoredLink = screen.getByTestId('location-billboard-cta');
    expect(sponsoredLink).toHaveAttribute('href', '/api/billboard/click/opaque-token');
    expect(sponsoredLink).toHaveAttribute('rel', 'sponsored noopener noreferrer');
  });

  it('opens directly in full-results mode from the URL and shows an honest no-match state', () => {
    urlSearch.value = '?q=no-such-agency&mode=results';
    render(<Agencies />);

    expect(screen.getByRole('button', { name: 'Back to Discovery' })).toBeInTheDocument();
    expect(screen.getByTestId('agency-result-count').textContent).toBe('0 agencies');
    expect(
      screen.getByText('No verified agencies match these search filters right now.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('agency-card')).not.toBeInTheDocument();
  });
  it('renders the full Agency Directory without discovery promotion and with working agency CTAs', () => {
    urlSearch.value = '?mode=results&view=all';
    render(<Agencies />);

    expect(screen.getByText('Agency Directory')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Agencies across South Africa' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Find the right estate agency for your next move.' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Find agencies by province' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Agency stories & insights' }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('agency-directory-grid').children).toHaveLength(2);

    const exploreLinks = screen.getAllByRole('link', { name: /Explore agency/ });
    expect(exploreLinks.map(link => link.getAttribute('href')).sort()).toEqual([
      '/agencies/cape-coast-properties',
      '/agencies/northline-realty',
    ]);
    const propertyLinks = screen.getAllByRole('link', { name: /View properties/ });
    expect(propertyLinks.map(link => link.getAttribute('href')).sort()).toEqual([
      '/agencies/cape-coast-properties/properties',
      '/agencies/northline-realty/properties',
    ]);

    const northlineCard = screen
      .getByRole('link', { name: 'Northline Realty' })
      .closest('article')!;
    expect(northlineCard.textContent).toContain('Covers Sandton');
    expect(within(northlineCard).getByText('Office: Johannesburg, Gauteng')).toBeInTheDocument();
    expect(within(northlineCard).getByText('Residential property')).toBeInTheDocument();
  });

  it('refines directory results through canonical province, city or town and suburb filters', () => {
    urlSearch.value = '?mode=results&view=all';
    render(<Agencies />);

    const provinceSelect = screen.getByLabelText('Filter by province');
    const provinceLabels = within(provinceSelect)
      .getAllByRole('option')
      .map(option => option.textContent);
    expect(provinceLabels).toHaveLength(10);
    expect(provinceLabels).toContain('Gauteng (1)');
    expect(provinceLabels).toContain('Western Cape (1)');
    expect(provinceLabels).toContain('Limpopo (no agencies yet)');

    const citySelect = screen.getByLabelText('Filter by city or town');
    const suburbSelect = screen.getByLabelText('Filter by suburb or area');
    expect(citySelect).toBeDisabled();
    expect(suburbSelect).toBeDisabled();

    fireEvent.change(provinceSelect, { target: { value: 'Gauteng' } });
    expect(citySelect).toBeEnabled();
    expect(
      within(citySelect).getByRole('option', { name: 'Johannesburg (1)' }),
    ).toBeInTheDocument();
    expect(within(suburbSelect).getByRole('option', { name: 'Sandton (1)' })).toBeInTheDocument();
    expect(screen.getByTestId('agency-result-count').textContent).toBe('1 agency');
    expect(screen.getByRole('heading', { name: 'Agencies in Gauteng' })).toBeInTheDocument();
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain('Province: Gauteng');

    fireEvent.change(citySelect, { target: { value: PLACE_JOHANNESBURG } });
    expect(
      screen.getByRole('heading', { name: 'Agencies serving Johannesburg' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain(
      'City or town: Johannesburg',
    );

    fireEvent.change(suburbSelect, { target: { value: PLACE_SANDTON } });
    expect(screen.getByRole('heading', { name: 'Agencies serving Sandton' })).toBeInTheDocument();
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain(
      'Suburb or area: Sandton',
    );
    expect(screen.getByRole('link', { name: 'Northline Realty' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Cape Coast Properties' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Remove Suburb or area: Sandton filter/ }));
    expect(screen.getByTestId('agency-applied-filters').textContent).not.toContain(
      'Suburb or area: Sandton',
    );
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain(
      'City or town: Johannesburg',
    );

    fireEvent.click(
      screen.getByRole('button', { name: /Remove City or town: Johannesburg filter/ }),
    );
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain('Province: Gauteng');
    expect(screen.getByTestId('agency-result-count').textContent).toBe('1 agency');

    fireEvent.click(screen.getByRole('button', { name: /Remove Province: Gauteng filter/ }));
    expect(screen.queryByTestId('agency-applied-filters')).not.toBeInTheDocument();
    expect(screen.getByTestId('agency-result-count').textContent).toBe('2 agencies');
  });

  it('restores shareable directory geography, service, specialisation and sort state from the URL', () => {
    urlSearch.value = `?mode=results&province=Gauteng&city=${PLACE_JOHANNESBURG}&suburb=${PLACE_SANDTON}&service=property_sales&specialisation=residential_property&sort=name`;
    render(<Agencies />);

    expect(screen.getByLabelText('Filter by province')).toHaveValue('Gauteng');
    expect(screen.getByLabelText('Filter by city or town')).toHaveValue(PLACE_JOHANNESBURG);
    expect(screen.getByLabelText('Filter by suburb or area')).toHaveValue(PLACE_SANDTON);
    expect(screen.getByLabelText('Sort agencies')).toHaveValue('name');
    expect(screen.getByTestId('agency-result-count').textContent).toBe('1 agency');
    expect(screen.getByRole('link', { name: 'Northline Realty' })).toBeInTheDocument();
  });

  it('filters the directory by declared service, specialisation and agency name with clear-all recovery', () => {
    urlSearch.value = '?mode=results&view=all';
    render(<Agencies />);

    const services = screen.getByRole('group', { name: 'Filter by service' });
    fireEvent.click(within(services).getByRole('button', { name: /Rentals and letting/ }));
    expect(screen.getByTestId('agency-result-count').textContent).toBe('1 agency');
    expect(screen.getByRole('link', { name: 'Cape Coast Properties' })).toBeInTheDocument();
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain(
      'Service: Rentals and letting',
    );

    const specialisations = screen.getByRole('group', {
      name: 'Filter by property specialisation',
    });
    fireEvent.click(within(specialisations).getByRole('button', { name: /Residential property/ }));
    expect(screen.getByTestId('agency-result-count').textContent).toBe('0 agencies');
    expect(
      screen.getByText('No verified agencies match these search filters right now.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByTestId('agency-result-count').textContent).toBe('2 agencies');
    expect(
      screen.getByRole('heading', { name: 'Agencies across South Africa' }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search agencies'), { target: { value: 'north' } });
    expect(screen.getByTestId('agency-result-count').textContent).toBe('1 agency');
    expect(screen.getByRole('heading', { name: 'Agencies matching “north”' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Northline Realty' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Cape Coast Properties' })).not.toBeInTheDocument();
  });

  it('shows preview discovery classifications in the directory and labels them as preview data', () => {
    urlSearch.value = '?preview=populated&mode=results&classification=top_rated';
    render(<Agencies />);

    const tabs = within(screen.getByRole('tablist', { name: 'Agency discovery classification' }));
    expect(tabs.getByRole('tab', { name: 'Top rated', selected: true })).toBeInTheDocument();
    expect(screen.getByTestId('agency-result-count').textContent).toBe('4 agencies');
    expect(screen.getByRole('link', { name: 'Northpoint Realty' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Urban Nest Properties' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Summit Real Estate' })).not.toBeInTheDocument();
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain('Top rated');
    expect(screen.getAllByText('Preview data').length).toBeGreaterThan(0);
  });

  it('progressively loads preview directory results with an accurate remaining count', () => {
    urlSearch.value = '?preview=populated&mode=results&view=all';
    render(<Agencies />);

    expect(screen.getByTestId('agency-result-count').textContent).toBe('8 agencies');
    expect(screen.getByTestId('agency-directory-grid').children).toHaveLength(6);

    fireEvent.click(screen.getByRole('button', { name: /Show more agencies/ }));
    expect(screen.getByTestId('agency-directory-grid').children).toHaveLength(8);
    expect(screen.queryByRole('button', { name: /Show more agencies/ })).not.toBeInTheDocument();

    const summitExplore = screen
      .getAllByRole('link', { name: /Explore agency/ })
      .find(
        link =>
          link.getAttribute('href') === '/agencies/preview-summit-real-estate?preview=populated',
      );
    expect(summitExplore).toBeTruthy();
    const northpointProperties = screen
      .getAllByRole('link', { name: /View properties/ })
      .find(
        link =>
          link.getAttribute('href') ===
          '/agencies/preview-northpoint-realty/properties?preview=populated',
      );
    expect(northpointProperties?.textContent).toContain('View properties');
  });

  it('opens an accessible mobile filter drawer and applies filters from it', () => {
    urlSearch.value = '?preview=populated&mode=results&view=all';
    render(<Agencies />);

    fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    const dialog = screen.getByRole('dialog', { name: 'Filter agencies' });
    expect(dialog).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText('Filter by province'), {
      target: { value: 'Western Cape' },
    });
    expect(screen.getByTestId('agency-result-count').textContent).toBe('2 agencies');
    expect(within(dialog).getByRole('button', { name: 'Show 2 agencies' })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close filters' }));
    expect(screen.queryByRole('dialog', { name: 'Filter agencies' })).not.toBeInTheDocument();
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain(
      'Province: Western Cape',
    );
  });

  it('keeps directory criteria when returning to Agency Discovery and re-entering the directory', () => {
    urlSearch.value = '?preview=populated&mode=results&province=Gauteng';
    render(<Agencies />);

    expect(screen.getByTestId('agency-directory-grid')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Discovery' }));
    expect(screen.queryByTestId('agency-directory-grid')).not.toBeInTheDocument();
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain('Province: Gauteng');
    expect(screen.getByRole('heading', { name: 'Agencies in Gauteng' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /View all matching agencies/ }));
    expect(screen.getByTestId('agency-directory-grid')).toBeInTheDocument();
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain('Province: Gauteng');
  });

  it('keeps live directory classifications to supported claims and exposes explicit sorting', () => {
    mockAgencies([
      ...agencies,
      {
        ...agencies[0],
        id: 3,
        slug: 'fresh-agency',
        name: 'Fresh Agency',
        joinedAt: new Date().toISOString(),
      },
    ]);
    urlSearch.value = '?mode=results&view=all&sort=name';
    render(<Agencies />);

    const tabs = within(screen.getByRole('tablist', { name: 'Agency discovery classification' }));
    expect(tabs.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
      'All agencies',
      'New on Property Listify',
    ]);
    const names = screen
      .getAllByTestId('agency-card')
      .map(card => within(card).getAllByRole('link')[0].textContent?.trim());
    expect(names).toEqual(['Cape Coast Properties', 'Fresh Agency', 'Northline Realty']);

    fireEvent.click(tabs.getByRole('tab', { name: 'New on Property Listify' }));
    expect(screen.getByTestId('agency-result-count').textContent).toBe('1 agency');
    expect(screen.getByRole('link', { name: 'Fresh Agency' })).toBeInTheDocument();
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain(
      'New on Property Listify',
    );
    expect(screen.getByLabelText('Sort agencies')).toHaveValue('name');
  });

  it('reuses the location billboard authority for sponsored directory placement without a house-ad fallback', () => {
    billboardQuery.current = { data: null, isLoading: false, isError: false };
    urlSearch.value = '?mode=results&province=Gauteng';
    const { rerender } = render(<Agencies />);
    expect(screen.queryByTestId('agency-directory-sponsor')).not.toBeInTheDocument();

    billboardQuery.current = {
      data: {
        id: 42,
        advertiserName: 'Northpoint Realty',
        creativeType: 'structured',
        headline: 'Your next chapter starts here',
        body: 'Book a consultation with Northpoint Realty.',
        ctaLabel: 'Meet the team',
        imageUrl: null,
        clickHref: '/api/billboard/click/opaque-token',
        external: true,
      },
      isLoading: false,
      isError: false,
    };
    rerender(<Agencies />);
    expect(screen.getByTestId('agency-directory-sponsor')).toHaveAttribute(
      'data-commercial-surface',
      'sponsored',
    );
    expect(screen.getByText('Sponsored agency placement in Gauteng')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Your next chapter starts here' }),
    ).toBeInTheDocument();
  });
  it('defaults the Agency Directory to a welcoming landing state with search, provinces, specialisations, services and a bounded collection', () => {
    urlSearch.value = '?preview=populated&mode=results';
    render(<Agencies />);

    expect(screen.getByTestId('agency-directory-landing')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        name: 'Find an agency by area, specialisation or service.',
      }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('agency-result-count')).not.toBeInTheDocument();
    expect(screen.queryByTestId('agency-directory-grid')).not.toBeInTheDocument();
    expect(screen.queryByText('Refine agencies')).not.toBeInTheDocument();

    expect(screen.getByLabelText('Agency name')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search agencies' })).toBeInTheDocument();

    const provinceTabs = within(
      screen.getByRole('tablist', { name: 'Choose a province' }),
    ).getAllByRole('tab');
    expect(provinceTabs).toHaveLength(9);
    expect(provinceTabs[0]).toHaveTextContent('Gauteng');
    expect(screen.getByRole('tab', { name: /Gauteng/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: /Johannesburg/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Centurion/ })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'View all agencies in Gauteng' }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('heading', { name: 'Find agencies by property specialisation' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Residential property/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /New developments/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Land and plots/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Industrial property/ })).toBeInTheDocument();

    expect(
      screen.getByRole('heading', { name: 'Find an agency by what you need' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Buying a property/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Selling your property/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Renting a home/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Letting your property/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Property management/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Property valuations/ })).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Discover agencies' })).toBeInTheDocument();
    expect(screen.getAllByTestId('agency-card')).toHaveLength(4);
    expect(screen.getAllByRole('button', { name: /View all agencies/ }).length).toBeGreaterThan(0);
  });

  it('updates province cities dynamically and opens geographically scoped results', () => {
    urlSearch.value = '?preview=populated&mode=results';
    render(<Agencies />);

    fireEvent.click(screen.getByRole('tab', { name: /Western Cape/ }));
    expect(screen.getByRole('button', { name: /Cape Town/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Stellenbosch/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Johannesburg/ })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Western Cape/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    fireEvent.click(screen.getByRole('tab', { name: /Limpopo/ }));
    expect(
      screen.getByText('No agencies currently list coverage in Limpopo yet.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'View all agencies in Limpopo' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Gauteng/ }));
    fireEvent.click(screen.getByRole('button', { name: /Johannesburg/ }));

    expect(screen.getByTestId('agency-result-count').textContent).toBe('2 agencies');
    expect(
      screen.getByRole('heading', { name: 'Agencies serving Johannesburg' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain('Province: Gauteng');
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain(
      'City or town: Johannesburg',
    );
    expect(screen.getByLabelText('Filter by province')).toHaveValue('Gauteng');
    expect(screen.getByLabelText('Filter by city or town')).toHaveValue(PLACE_JOHANNESBURG);
  });

  it('opens province-wide results from the directory landing View all province action', () => {
    urlSearch.value = '?preview=populated&mode=results';
    render(<Agencies />);

    fireEvent.click(screen.getByRole('button', { name: 'View all agencies in Gauteng' }));

    expect(screen.getByRole('heading', { name: 'Agencies in Gauteng' })).toBeInTheDocument();
    expect(screen.getByTestId('agency-result-count').textContent).toBe('3 agencies');
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain('Province: Gauteng');
  });

  it('transitions from specialisation and service discovery tiles into specialised results', () => {
    urlSearch.value = '?preview=populated&mode=results';
    render(<Agencies />);

    fireEvent.click(screen.getByRole('button', { name: /New developments/ }));

    expect(
      screen.getByRole('heading', { name: 'Agencies specialising in New developments' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('agency-result-count').textContent).toBe('2 agencies');
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain(
      'Specialisation: New developments',
    );

    cleanup();
    urlSearch.value = '?preview=populated&mode=results';
    render(<Agencies />);
    fireEvent.click(screen.getByRole('button', { name: /Property valuations/ }));

    expect(
      screen.getByRole('heading', { name: 'Agencies offering Property valuations' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('agency-result-count').textContent).toBe('5 agencies');
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain(
      'Service: Property valuations',
    );
    expect(screen.getByLabelText('Filter by province')).toBeInTheDocument();
  });

  it('filters the bounded landing collection by supported classification and opens full classification results', () => {
    urlSearch.value = '?preview=populated&mode=results';
    render(<Agencies />);

    const tabs = within(screen.getByRole('tablist', { name: 'Agency discovery classification' }));
    fireEvent.click(tabs.getByRole('tab', { name: 'Top rated' }));

    expect(screen.getByRole('heading', { name: 'Top rated agencies' })).toBeInTheDocument();
    expect(screen.getAllByTestId('agency-card')).toHaveLength(4);

    fireEvent.click(screen.getByRole('button', { name: /View all 4 Top rated agencies/ }));

    expect(screen.getByTestId('agency-result-count').textContent).toBe('4 agencies');
    expect(screen.getByRole('heading', { name: 'Top rated agencies' })).toBeInTheDocument();
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain('Top rated');
    expect(
      within(screen.getByRole('tablist', { name: 'Agency discovery classification' })).getByRole(
        'tab',
        { name: 'Top rated', selected: true },
      ),
    ).toBeInTheDocument();
  });

  it('opens explicit nationwide results only when requested from the directory landing', () => {
    urlSearch.value = '?mode=results';
    render(<Agencies />);

    expect(screen.getByTestId('agency-directory-landing')).toBeInTheDocument();
    const liveTabs = within(
      screen.getByRole('tablist', { name: 'Agency discovery classification' }),
    );
    expect(liveTabs.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['All agencies']);
    expect(screen.getAllByTestId('agency-card')).toHaveLength(2);

    fireEvent.click(screen.getAllByRole('button', { name: /View all agencies/ })[0]);

    expect(
      screen.getByRole('heading', { name: 'Agencies across South Africa' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('agency-result-count').textContent).toBe('2 agencies');
    expect(screen.getByTestId('agency-directory-grid').children).toHaveLength(2);
  });

  it('submits agency-name and canonical location searches from the directory landing into results', () => {
    urlSearch.value = '?mode=results';
    render(<Agencies />);

    fireEvent.change(screen.getByLabelText('Agency name'), { target: { value: 'north' } });
    expect(screen.getByTestId('agency-directory-landing')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Search agencies' }));

    expect(screen.getByTestId('agency-result-count').textContent).toBe('1 agency');
    expect(screen.getByRole('heading', { name: 'Agencies matching “north”' })).toBeInTheDocument();
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain('Search: “north”');

    cleanup();
    urlSearch.value = '?mode=results';
    render(<Agencies />);
    fireEvent.click(screen.getByRole('button', { name: 'Select Sandton' }));
    expect(screen.getByTestId('agency-directory-landing')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Search agencies' }));

    expect(screen.getByRole('heading', { name: 'Agencies serving Sandton' })).toBeInTheDocument();
    expect(screen.getByTestId('agency-result-count').textContent).toBe('1 agency');
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain(
      'Suburb or area: Sandton',
    );
  });

  it('returns from the directory landing to the approved Agency Discovery landing', () => {
    urlSearch.value = '?preview=populated&mode=results';
    render(<Agencies />);

    fireEvent.click(screen.getByRole('button', { name: 'Back to Agency Discovery' }));
    expect(
      screen.getByRole('heading', { name: 'Find the right estate agency for your next move.' }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('agency-directory-landing')).not.toBeInTheDocument();
  });
  it('restores classification tabs in contextual matching without a visible scrollbar and balances four-card previews', () => {
    urlSearch.value = '?preview=populated&specialisation=residential_property';
    render(<Agencies />);

    const heading = screen.getByRole('heading', {
      name: 'Agencies specialising in Residential property',
    });
    expect(heading).toBeInTheDocument();
    const subtitle = screen.getByText(
      'Verified agencies matching your selected service or specialisation.',
    );
    const tabs = screen.getByRole('tablist', { name: 'Agency discovery classification' });
    expect(tabs.className).toContain('[scrollbar-width:none]');
    expect(tabs.className).toContain('[&::-webkit-scrollbar]:hidden');
    expect(tabs.className).toContain('overflow-x-auto');
    expect(tabs.className).toContain('md:flex-wrap');
    expect(tabs.className).toContain('md:overflow-visible');
    expect(tabs.className).not.toContain('pb-1');
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map(tab => tab.textContent),
    ).toEqual([
      'All agencies',
      'Top performing',
      'Top rated',
      'Rising stars',
      'New on Property Listify',
      'Independent agencies',
      'Established agencies',
    ]);
    expect(within(tabs).getByRole('tab', { name: 'All agencies' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const filters = screen.getByTestId('agency-applied-filters');
    expect(filters.textContent).toContain('Specialisation: Residential property');
    expect(screen.getByRole('button', { name: /View all matching agencies/ })).toBeInTheDocument();
    expect(
      heading.compareDocumentPosition(subtitle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(subtitle.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tabs.compareDocumentPosition(filters) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    let cards = screen.getAllByTestId('agency-card');
    expect(cards).toHaveLength(4);
    expect(
      filters.compareDocumentPosition(cards[0]) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const grid = cards[0].parentElement!;
    expect(grid).toHaveAttribute('data-balanced', 'four');
    expect(grid.className).toContain('sm:grid-cols-2');
    expect(grid.className).toContain('max-w-[920px]');
    expect(screen.getAllByAltText(/ logo$/)[0].className).toContain('object-contain');
    expect(
      screen.queryByText(/self-reported|independently verified credentials/i),
    ).not.toBeInTheDocument();

    fireEvent.click(within(tabs).getByRole('tab', { name: 'Top rated' }));
    expect(within(tabs).getByRole('tab', { name: 'Top rated' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    cards = screen.getAllByTestId('agency-card');
    expect(cards).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Northpoint Realty' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Legacy & Co. Properties' })).toBeInTheDocument();
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain('Top rated');
    expect(
      screen.getByRole('button', { name: /View all matching agencies/ }).textContent,
    ).toContain('2');

    fireEvent.click(within(tabs).getByRole('tab', { name: 'All agencies' }));
    expect(screen.getAllByTestId('agency-card')).toHaveLength(4);
    expect(screen.getByTestId('agency-applied-filters').textContent).not.toContain('Top rated');
  });

  it('keeps contextual classification tabs to production-supported eligibility', () => {
    urlSearch.value = '?province=Gauteng';
    render(<Agencies />);

    const tabs = screen.getByRole('tablist', { name: 'Agency discovery classification' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map(tab => tab.textContent),
    ).toEqual(['All agencies']);
    expect(screen.getByRole('heading', { name: 'Agencies in Gauteng' })).toBeInTheDocument();
    expect(screen.getAllByTestId('agency-card')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Northline Realty' })).toBeInTheDocument();
  });

  it('treats unconfirmed location text as not applied and restricts contextual results to a confirmed province', () => {
    urlSearch.value = '?preview=populated';
    render(<Agencies />);

    fireEvent.change(screen.getByLabelText('Where are you looking?'), {
      target: { value: 'Gauteng' },
    });
    expect(screen.getByText(/Location not applied yet — choose a suggestion/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter by service'), {
      target: { value: 'property_valuations' },
    });
    expect(screen.queryByRole('heading', { name: 'Agencies in Gauteng' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Agencies offering Property valuations' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Find agencies' }));
    expect(screen.getByRole('alert').textContent).toContain('Select a location from the list');

    fireEvent.click(screen.getByRole('button', { name: 'Select Gauteng' }));
    expect(screen.queryByText(/Location not applied yet/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Agencies in Gauteng' })).toBeInTheDocument();
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain('Province: Gauteng');
    expect(screen.getByTestId('agency-applied-filters').textContent).toContain(
      'Service: Property valuations',
    );
    expect(screen.getAllByTestId('agency-card')).toHaveLength(3);
    expect(screen.getByRole('link', { name: 'Northpoint Realty' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Urban Nest Properties' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Vela New Developments' })).not.toBeInTheDocument();
  });

  it('refines Agency Stories & Insights for editorial formats and labels paid showcase previews separately', () => {
    urlSearch.value = '?preview=populated';
    render(<Agencies />);

    expect(screen.getByRole('heading', { name: 'Agency stories & insights' })).toBeInTheDocument();
    for (const label of [
      'Agency spotlight',
      'Founder interview',
      'Independent agency story',
      'Local market expertise',
    ]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.getByText(/Separate from paid placements/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Editorial · preview/).length).toBe(4);

    const showcase = screen.getByTestId('agency-showcase-brand-preview');
    expect(showcase.textContent).toMatch(/Paid placement preview/i);
    expect(showcase.textContent).toMatch(
      /separate from independent editorial stories and earned performance classifications/i,
    );
  });
});
