import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';

const {
  profileQuery,
  inventoryQuery,
  locationsQuery,
  leadMutation,
  urlSearch,
  refetchInventory,
  refetchProfile,
  routeState,
} = vi.hoisted(() => ({
  routeState: { slug: 'northline-realty' },
  profileQuery: {
    current: {
      data: null as Record<string, unknown> | null,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    },
  },
  inventoryQuery: {
    current: {
      data: { items: [] as Array<Record<string, unknown>>, nextCursor: null as number | null },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    },
  },
  locationsQuery: {
    current: { data: [] as Array<Record<string, unknown>> },
  },
  leadMutation: {
    options: null as any,
    mutate: vi.fn(),
    isPending: false,
  },
  urlSearch: { value: '' },
  refetchInventory: vi.fn(),
  refetchProfile: vi.fn(),
}));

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
  useRoute: () => [true, { slug: routeState.slug }],
  useSearch: () => urlSearch.value,
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    agency: {
      getPublicProfileBySlug: { useQuery: () => profileQuery.current },
      getPublicInventoryPageForAgency: { useQuery: () => inventoryQuery.current },
      getPublicInventoryLocationsForAgency: { useQuery: () => locationsQuery.current },
    },
    leads: {
      create: {
        useMutation: (options: any) => {
          leadMutation.options = options;
          return {
            mutate: (input: Record<string, unknown>) => {
              leadMutation.mutate(input);
              options?.onSuccess?.({ success: true, leadId: 812 });
            },
            isPending: leadMutation.isPending,
          };
        },
      },
    },
    analytics: { track: { useMutation: () => ({ mutate: vi.fn() }) } },
  },
}));

vi.mock('@/layouts/HomeLayout', () => ({
  HomeLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/components/SimpleHomeListingCard', () => ({
  SimpleHomeListingCard: ({ title }: { title: string }) => (
    <div data-testid="listing-card">{title}</div>
  ),
}));

vi.mock('@/lib/seo', () => ({ applySeo: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import AgencyProfile from './AgencyProfile';

const PLACE_SANDTON = 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa';

const profile = {
  id: 601,
  slug: 'northline-realty',
  name: 'Northline Realty',
  description: 'Boutique residential agency',
  logoUrl: null,
  website: 'https://northline.example.test',
  email: 'hello@northline.example.test',
  phone: '+27110000000',
  city: 'Johannesburg',
  province: 'Gauteng',
  isVerified: 1,
  acceptingEnquiries: true,
  agentCount: 1,
  coverageSource: 'team_derived',
  services: [{ key: 'property_sales', label: 'Property sales' }],
  propertySpecialisations: [{ key: 'residential_property', label: 'Residential property' }],
  coverageAreas: [
    {
      canonicalPlaceId: PLACE_SANDTON,
      name: 'Sandton, Johannesburg, Gauteng',
      type: 'suburb',
      url: '/gauteng/johannesburg/sandton',
    },
  ],
  team: [
    {
      id: 42,
      slug: 'thandi-mokoza',
      firstName: 'Thandi',
      lastName: 'Mokoza',
      displayName: 'Thandi Mokoza',
      profileImage: null,
      role: 'principal_agent',
      specialization: 'Residential sales',
      areasServed: [{ canonicalPlaceId: PLACE_SANDTON, label: 'Sandton, Johannesburg' }],
      isVerified: 1,
    },
  ],
};

const inventoryItem = {
  id: 501,
  title: 'Sandton Family Home',
  price: 2500000,
  listingType: 'sale',
  propertyType: 'house',
  bedrooms: 3,
  bathrooms: 2,
  city: 'Johannesburg',
  suburb: 'Sandton',
  location: 'Sandton',
  images: [],
  detailPresentation: { location: { label: 'Sandton' } },
};

function setQueries(options: {
  profile?: Record<string, unknown> | null;
  profileLoading?: boolean;
  profileError?: boolean;
  inventoryItems?: Array<Record<string, unknown>>;
  inventoryError?: boolean;
}) {
  profileQuery.current = {
    data: options.profile === undefined ? profile : options.profile,
    isLoading: options.profileLoading ?? false,
    isError: options.profileError ?? false,
    refetch: refetchProfile,
  };
  inventoryQuery.current = {
    data: { items: options.inventoryItems ?? [inventoryItem], nextCursor: null },
    isLoading: false,
    isError: options.inventoryError ?? false,
    refetch: refetchInventory,
  };
}

describe('AgencyProfile page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    urlSearch.value = '';
    routeState.slug = 'northline-realty';
    locationsQuery.current = {
      data: [{ canonicalPlaceId: PLACE_SANDTON, label: 'Sandton' }],
    };
    setQueries({});
  });

  afterEach(() => {
    cleanup();
  });

  it('shows loading and unavailable states honestly', () => {
    setQueries({ profileLoading: true });
    const { rerender } = render(<AgencyProfile />);
    expect(screen.getByRole('status').textContent).toContain('Loading agency profile');

    setQueries({ profile: null });
    rerender(<AgencyProfile />);
    expect(screen.getByText('Agency profile not available')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Browse agencies/ })).toHaveAttribute(
      'href',
      '/agencies',
    );
  });

  it('shows a distinct profile failure state with a working retry action', () => {
    setQueries({ profile: null, profileError: true });
    render(<AgencyProfile />);

    expect(
      screen.getByRole('heading', { name: 'Agency profile could not be loaded' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert').textContent).toContain(
      'This agency profile could not be loaded right now',
    );
    expect(screen.queryByText('Agency profile not available')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetchProfile).toHaveBeenCalledTimes(1);
  });

  it('shows honest empty coverage, team and inventory states for a newly eligible agency', () => {
    setQueries({
      profile: {
        ...profile,
        coverageSource: 'team_derived',
        coverageAreas: [],
        team: [],
        services: [],
        propertySpecialisations: [],
      },
      inventoryItems: [],
    });
    render(<AgencyProfile />);

    expect(
      screen.getByRole('heading', { name: 'Areas covered by listed agents' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /No current listed agents have public service areas for Northline Realty yet/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/does not have any publicly listed team members yet/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/No current public properties match these filters for Northline Realty/),
    ).toBeInTheDocument();
  });

  it('presents the public profile, team-derived coverage, team links and public inventory', () => {
    render(<AgencyProfile />);

    expect(screen.getByRole('heading', { level: 1, name: 'Northline Realty' })).toBeInTheDocument();
    expect(screen.getByText('hello@northline.example.test')).toBeInTheDocument();
    expect(screen.getByText(/Office location: Johannesburg, Gauteng/)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Areas covered by listed agents' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/team-derived fallback/i)).toBeInTheDocument();
    expect(screen.getByTestId('agency-team-member').textContent).toContain('Thandi Mokoza');
    expect(screen.getByRole('link', { name: 'Thandi Mokoza' })).toHaveAttribute(
      'href',
      '/agents/thandi-mokoza',
    );
    expect(screen.getByTestId('listing-card').textContent).toBe('Sandton Family Home');
    expect(screen.getByLabelText('Filter by area')).toBeInTheDocument();
  });

  it('renders agency-declared coverage and clearly labels self-declared services', () => {
    setQueries({
      profile: {
        ...profile,
        coverageSource: 'agency_declared',
        coverageAreas: [
          {
            canonicalPlaceId: PLACE_SANDTON,
            name: 'Sandton, Johannesburg, Gauteng',
            type: 'suburb',
            url: '/gauteng/johannesburg/sandton',
          },
        ],
      },
    });
    render(<AgencyProfile />);

    expect(
      screen.getByRole('heading', { name: 'Agency-declared service areas' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/self-declared coverage and not independently verified/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Services and specialisations' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Property sales')).toBeInTheDocument();
    expect(screen.getByText('Residential property')).toBeInTheDocument();
    expect(
      screen.getByText(/self-declared and are not independently verified credentials/i),
    ).toBeInTheDocument();
  });

  it('shows an explicit empty state when the agency cleared its declared coverage', () => {
    setQueries({
      profile: {
        ...profile,
        coverageSource: 'agency_declared',
        coverageAreas: [],
      },
    });
    render(<AgencyProfile />);
    expect(
      screen.getByRole('heading', { name: 'Agency-declared service areas' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/declared no service areas/i)).toBeInTheDocument();
    expect(screen.queryByText(/Areas covered by listed agents/i)).not.toBeInTheDocument();
  });

  it('renders the development preview sample profile with a clear preview label', () => {
    urlSearch.value = '?preview=populated';
    routeState.slug = 'preview-northpoint-realty';
    setQueries({ profile: null });
    render(<AgencyProfile />);
    expect(screen.getByTestId('agency-profile-preview-banner').textContent).toContain(
      'fictional sample agency profile',
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'Northpoint Realty' }),
    ).toBeInTheDocument();
  });

  it('shows an inventory error with a working retry action', () => {
    setQueries({ inventoryError: true });
    render(<AgencyProfile />);

    expect(screen.getByRole('alert').textContent).toContain(
      'Properties could not be loaded right now',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetchInventory).toHaveBeenCalledTimes(1);
  });

  it('opens and submits a consent-aware agency enquiry with the canonical agency target', () => {
    render(<AgencyProfile />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Send an enquiry' })[0]);
    const dialog = screen.getByTestId('agency-profile-enquiry-dialog');
    expect(within(dialog).getByText(/goes directly to Northline Realty/i)).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText(/Your name/i), {
      target: { value: 'Agency Buyer' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Phone number/i), {
      target: { value: '082 123 4567' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Email address/i), {
      target: { value: 'buyer@example.test' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Message/i), {
      target: { value: 'Looking for a family home in Sandton.' },
    });
    fireEvent.click(within(dialog).getByLabelText(/I agree to be contacted/i));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send enquiry' }));

    expect(leadMutation.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        agencyId: 601,
        source: 'agency_profile',
        sourceSurface: 'agency_profile_enquiry',
        leadSource: 'agency_profile',
        name: 'Agency Buyer',
        email: 'buyer@example.test',
        phone: '082 123 4567',
        consent: expect.objectContaining({ accepted: true }),
      }),
    );
    expect(within(dialog).getByText('Enquiry received')).toBeInTheDocument();
  });

  it('captures the visitor intent within the existing agency lead message', () => {
    render(<AgencyProfile />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Send an enquiry' })[0]);
    const dialog = screen.getByTestId('agency-profile-enquiry-dialog');
    fireEvent.change(within(dialog).getByLabelText(/What can the agency help with/i), {
      target: { value: 'buying' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Your name/i), {
      target: { value: 'Agency Buyer' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Phone number/i), {
      target: { value: '082 123 4567' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Email address/i), {
      target: { value: 'buyer@example.test' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Message/i), {
      target: { value: 'Looking for a family home in Sandton.' },
    });
    fireEvent.click(within(dialog).getByLabelText(/I agree to be contacted/i));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send enquiry' }));

    expect(leadMutation.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        agencyId: 601,
        message: 'Enquiry type: Buying a property\n\nLooking for a family home in Sandton.',
      }),
    );
  });

  it('auto-opens the enquiry dialog for a shared contact link', () => {
    urlSearch.value = '?contact=1';
    render(<AgencyProfile />);
    expect(screen.getByTestId('agency-profile-enquiry-dialog')).toBeInTheDocument();
  });
});
