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
    label,
  }: {
    value: { label: string } | null;
    onChange: (place: Record<string, unknown> | null) => void;
    label?: string;
  }) => (
    <div>
      <span>{label}</span>
      <span data-testid="selected-place">{value?.label ?? 'none'}</span>
      <button
        type="button"
        onClick={() =>
          onChange({
            canonicalPlaceId: 'pl-place-01-dee61758ef3bda7cd1a258ad',
            label: 'Sandton',
            placeType: 'locality',
            scope: 'locality',
            administrativeContext: null,
          })
        }
      >
        Select Sandton
      </button>
    </div>
  ),
}));

import Agencies from './Agencies';

const PLACE_SANDTON = 'pl-place-01-dee61758ef3bda7cd1a258ad';
const PLACE_CAPE_TOWN = 'pl-place-01-13ed41eeb1c2f1c0f9dd45b3';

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
    coverageAreas: [{ canonicalPlaceId: PLACE_SANDTON, label: 'Sandton, Johannesburg, Gauteng' }],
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
    coverageAreas: [{ canonicalPlaceId: PLACE_CAPE_TOWN, label: 'Cape Town, Western Cape' }],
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
    expect(screen.getByRole('button', { name: /View all 1 agency/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /View all 1 agency/ }));
    expect(screen.getByTestId('agency-result-count').textContent).toBe('1 agency');
    expect(screen.getByRole('button', { name: 'Back to Discovery' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back to Discovery' }));
    expect(screen.queryByTestId('agency-result-count')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View all 1 agency/ })).toBeInTheDocument();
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
});
