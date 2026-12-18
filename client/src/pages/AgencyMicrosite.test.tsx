import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';

const PLACE_JOHANNESBURG = 'pl-place-01-111111111111111111111111';
const PLACE_SANDTON = 'pl-place-01-222222222222222222222222';
const PLACE_BRYANSTON = 'pl-place-01-333333333333333333333333';
const PLACE_CENTURION = 'pl-place-01-444444444444444444444444';

type MockInventoryItem = {
  id: number;
  title: string;
  price: number;
  listingType: 'sale' | 'rent';
  propertyType: string;
  bedrooms: number;
  bathrooms: number;
  area: number;
  city: string;
  suburb: string;
  location: string;
  canonicalPlaceId: string;
  images: Array<{ url: string; isPrimary: number }>;
  detailPresentation: { location: { label: string } };
};

const {
  routeState,
  urlSearch,
  profileQuery,
  brandingQuery,
  inventoryState,
  locationsState,
  leadMutation,
  inventoryInputs,
  refetchProfile,
  refetchInventory,
  refetchInventoryLocations,
} = vi.hoisted(() => ({
  routeState: { current: { slug: 'northline-realty', isProperties: false } },
  urlSearch: { value: '' },
  profileQuery: {
    current: {
      data: null as Record<string, unknown> | null,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    },
  },
  brandingQuery: {
    current: {
      data: null as Record<string, unknown> | null,
      isLoading: false,
      isError: false,
    },
  },
  inventoryState: {
    current: {
      items: [] as MockInventoryItem[],
      isLoading: false,
      isError: false,
      nextCursorOverride: undefined as number | null | undefined,
      refetch: vi.fn(),
    },
  },
  locationsState: {
    current: {
      data: [] as Array<{ canonicalPlaceId: string; label: string }>,
      refetch: vi.fn(),
    },
  },
  leadMutation: {
    options: null as any,
    mutate: vi.fn(),
    isPending: false,
  },
  inventoryInputs: [] as Array<Record<string, any>>,
  refetchProfile: vi.fn(),
  refetchInventory: vi.fn(),
  refetchInventoryLocations: vi.fn(),
}));

const TEST_PLACE_MEMBERS: Record<string, string[]> = {
  [PLACE_JOHANNESBURG]: [PLACE_JOHANNESBURG, PLACE_SANDTON, PLACE_BRYANSTON],
  [PLACE_CENTURION]: [PLACE_CENTURION],
};

function computeInventoryPage(input: Record<string, any>) {
  const state = inventoryState.current;
  let matching = state.items.filter(item => {
    if (input.listingType && item.listingType !== input.listingType) return false;
    if (input.propertyType && item.propertyType !== input.propertyType) return false;
    if (input.canonicalPlaceId) {
      const members = TEST_PLACE_MEMBERS[input.canonicalPlaceId] ?? [input.canonicalPlaceId];
      if (!members.includes(item.canonicalPlaceId)) return false;
    }
    return true;
  });
  const sort = input.sort ?? 'newest';
  matching = matching.slice().sort((a, b) => (sort === 'oldest' ? a.id - b.id : b.id - a.id));
  if (input.cursor) {
    matching =
      sort === 'oldest'
        ? matching.filter(item => item.id > input.cursor)
        : matching.filter(item => item.id < input.cursor);
  }
  const limit = input.limit ?? 6;
  const items = matching.slice(0, limit);
  const nextCursor =
    state.nextCursorOverride !== undefined
      ? state.nextCursorOverride
      : matching.length > items.length && items.length > 0
        ? items[items.length - 1].id
        : null;
  return {
    data: state.isLoading || state.isError ? undefined : { items, nextCursor },
    isLoading: state.isLoading,
    isError: state.isError,
    refetch: state.refetch,
  };
}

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
  useRoute: (pattern: string) => {
    if (pattern === '/agencies/:slug/properties') {
      return routeState.current.isProperties
        ? [true, { slug: routeState.current.slug }]
        : [false, null];
    }
    if (pattern === '/agencies/:slug') {
      return !routeState.current.isProperties
        ? [true, { slug: routeState.current.slug }]
        : [false, null];
    }
    return [false, null];
  },
  useSearch: () => urlSearch.value,
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    agency: {
      getPublicProfileBySlug: {
        useQuery: (_input: unknown, _options?: unknown) => profileQuery.current,
      },
      getPublicBrandingForAgency: {
        useQuery: (_input: unknown, _options?: unknown) => brandingQuery.current,
      },
      getPublicInventoryLocationsForAgency: {
        useQuery: (_input: unknown, _options?: unknown) => locationsState.current,
      },
      getPublicInventoryPageForAgency: {
        useQuery: (input: Record<string, any>, options?: { enabled?: boolean }) => {
          inventoryInputs.push({ ...input, __enabled: options?.enabled });
          return computeInventoryPage(input);
        },
      },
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

vi.mock('@/lib/seo', () => ({ applySeo: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import AgencyMicrosite from './AgencyMicrosite';

const baseBranding = {
  primaryColor: '#B2553B',
  secondaryColor: '#6E7355',
  accentColor: '#96432C',
  logoUrl: '/logo.svg',
  tagline: 'Homes with a sense of place.',
};

const baseProfile = {
  id: 601,
  slug: 'northline-realty',
  name: 'Northline Realty',
  description:
    'Northline Realty is a boutique residential agency serving Johannesburg’s northern suburbs.\n\nWe believe property advice should be honest and considered.',
  logoUrl: '/logo.png',
  website: 'https://northline.example.test',
  email: 'hello@northline.example.test',
  phone: '+27110000000',
  city: 'Johannesburg',
  province: 'Gauteng',
  isVerified: 1,
  joinedAt: '2019-06-01T00:00:00.000Z',
  acceptingEnquiries: true,
  agentCount: 3,
  coverageSource: 'agency_declared',
  coverageAreas: [
    {
      canonicalPlaceId: PLACE_JOHANNESBURG,
      name: 'Johannesburg, Gauteng',
      type: 'city',
      url: null,
    },
    { canonicalPlaceId: PLACE_CENTURION, name: 'Centurion, Gauteng', type: 'city', url: null },
  ],
  services: [
    { key: 'property_valuations', label: 'Property valuations' },
    { key: 'property_sales', label: 'Property sales' },
    { key: 'rentals_and_letting', label: 'Rentals and letting' },
    { key: 'property_management', label: 'Property management' },
  ],
  propertySpecialisations: [
    { key: 'residential_property', label: 'Residential property' },
    { key: 'apartments_and_sectional_title', label: 'Apartments and sectional title' },
  ],
  team: [
    {
      id: 42,
      slug: 'thandi-mokoza',
      firstName: 'Thandi',
      lastName: 'Mokoza',
      displayName: 'Thandi Mokoza',
      profileImage: '/team/thandi.jpg',
      role: 'principal_agent',
      specialization: 'Residential sales',
      areasServed: [{ canonicalPlaceId: PLACE_SANDTON, label: 'Sandton, Johannesburg, Gauteng' }],
      isVerified: 1,
    },
    {
      id: 43,
      slug: 'pieter-smith',
      firstName: 'Pieter',
      lastName: 'Smith',
      displayName: 'Pieter Smith',
      profileImage: null,
      role: 'agent',
      specialization: null,
      areasServed: [{ canonicalPlaceId: PLACE_CENTURION, label: 'Centurion, Gauteng' }],
      isVerified: 1,
    },
    {
      id: 44,
      slug: 'nandi-dlamini',
      firstName: 'Nandi',
      lastName: 'Dlamini',
      displayName: 'Nandi Dlamini',
      profileImage: null,
      role: 'agent',
      specialization: 'Luxury property',
      areasServed: [
        { canonicalPlaceId: PLACE_BRYANSTON, label: 'Bryanston, Johannesburg, Gauteng' },
      ],
      isVerified: 1,
    },
  ],
};

function makeItem(partial: Partial<MockInventoryItem> & Pick<MockInventoryItem, 'id' | 'title'>) {
  return {
    price: 2_500_000,
    listingType: 'sale' as const,
    propertyType: 'house',
    bedrooms: 3,
    bathrooms: 2,
    area: 210,
    city: 'Johannesburg',
    suburb: 'Sandton',
    location: 'Sandton, Johannesburg',
    canonicalPlaceId: PLACE_SANDTON,
    images: [{ url: `/img/${partial.id}.jpg`, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Sandton, Johannesburg' } },
    ...partial,
  } as MockInventoryItem;
}

const baseInventory: MockInventoryItem[] = [
  makeItem({ id: 501, title: 'Sandton family home' }),
  makeItem({
    id: 502,
    title: 'Bryanston garden apartment',
    price: 1_850_000,
    propertyType: 'apartment',
    bedrooms: 2,
    suburb: 'Bryanston',
    location: 'Bryanston, Johannesburg',
    canonicalPlaceId: PLACE_BRYANSTON,
    detailPresentation: { location: { label: 'Bryanston, Johannesburg' } },
  }),
  makeItem({
    id: 503,
    title: 'Bryanston townhouse',
    price: 2_150_000,
    propertyType: 'townhouse',
    suburb: 'Bryanston',
    location: 'Bryanston, Johannesburg',
    canonicalPlaceId: PLACE_BRYANSTON,
    detailPresentation: { location: { label: 'Bryanston, Johannesburg' } },
  }),
  makeItem({
    id: 504,
    title: 'Centurion family rental',
    price: 24_000,
    listingType: 'rent',
    bedrooms: 4,
    bathrooms: 3,
    area: 280,
    city: 'Centurion',
    suburb: 'Centurion',
    location: 'Centurion, Gauteng',
    canonicalPlaceId: PLACE_CENTURION,
    detailPresentation: { location: { label: 'Centurion, Gauteng' } },
  }),
  makeItem({
    id: 505,
    title: 'Sandton loft rental',
    price: 17_500,
    listingType: 'rent',
    propertyType: 'apartment',
    bedrooms: 2,
    bathrooms: 1,
    area: 80,
    detailPresentation: { location: { label: 'Sandton, Johannesburg' } },
  }),
];

function setLive(
  options: {
    profile?: Record<string, unknown> | null;
    profileLoading?: boolean;
    profileError?: boolean;
    branding?: Record<string, unknown> | null;
    inventory?: MockInventoryItem[];
    inventoryLoading?: boolean;
    inventoryError?: boolean;
    nextCursorOverride?: number | null;
    isProperties?: boolean;
    slug?: string;
    search?: string;
  } = {},
) {
  routeState.current = {
    slug: options.slug ?? 'northline-realty',
    isProperties: options.isProperties ?? false,
  };
  urlSearch.value = options.search ?? '';
  profileQuery.current = {
    data:
      options.profile === undefined
        ? options.profileLoading
          ? null
          : baseProfile
        : options.profile,
    isLoading: options.profileLoading ?? false,
    isError: options.profileError ?? false,
    refetch: refetchProfile,
  };
  brandingQuery.current = {
    data: options.branding === undefined ? baseBranding : options.branding,
    isLoading: false,
    isError: false,
  };
  inventoryState.current = {
    items: options.inventory ?? baseInventory,
    isLoading: options.inventoryLoading ?? false,
    isError: options.inventoryError ?? false,
    nextCursorOverride: options.nextCursorOverride,
    refetch: refetchInventory,
  };
  locationsState.current = {
    data: [
      { canonicalPlaceId: PLACE_JOHANNESBURG, label: 'Johannesburg, Gauteng' },
      { canonicalPlaceId: PLACE_CENTURION, label: 'Centurion, Gauteng' },
    ],
    refetch: refetchInventoryLocations,
  };
}

function setPreview(slug: string, state: 'populated' | 'sparse' | 'empty') {
  routeState.current = { slug, isProperties: false };
  urlSearch.value = `?preview=${state}`;
  profileQuery.current = {
    data: null,
    isLoading: false,
    isError: false,
    refetch: refetchProfile,
  };
  brandingQuery.current = { data: null, isLoading: false, isError: false };
  inventoryState.current = {
    items: [],
    isLoading: false,
    isError: false,
    nextCursorOverride: undefined,
    refetch: refetchInventory,
  };
  locationsState.current = { data: [], refetch: refetchInventoryLocations };
  inventoryInputs.length = 0;
}

const portfolioInputs = () => inventoryInputs.filter(input => input.limit === 4);
const areaInputs = () => inventoryInputs.filter(input => input.limit === 24);
const searchInputs = () => inventoryInputs.filter(input => input.limit === 12);

function fillAndSubmitEnquiry(dialog: HTMLElement) {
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
    target: { value: 'Looking for a family home.' },
  });
  fireEvent.click(within(dialog).getByLabelText(/I agree to be contacted/i));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Send enquiry' }));
}

describe('AgencyMicrosite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    inventoryInputs.splice(0, inventoryInputs.length);
    leadMutation.isPending = false;
    setLive();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows honest loading, unavailable and retry states', () => {
    setLive({ profileLoading: true });
    const { rerender } = render(<AgencyMicrosite />);
    expect(screen.getByRole('status').textContent).toContain('Loading agency profile');

    setLive({ profile: null });
    rerender(<AgencyMicrosite />);
    expect(
      screen.getByRole('heading', { name: 'Agency profile not available' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Browse agencies/ })).toHaveAttribute(
      'href',
      '/agencies',
    );

    setLive({ profile: null, profileError: true });
    rerender(<AgencyMicrosite />);
    expect(
      screen.getByRole('heading', { name: 'Agency profile could not be loaded' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert').textContent).toContain(
      'This agency profile could not be loaded right now',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetchProfile).toHaveBeenCalled();
  });

  it('renders the live microsite from real DTO fields with factual credibility signals only', () => {
    const { container } = render(<AgencyMicrosite />);

    expect(screen.getByRole('heading', { level: 1, name: 'Northline Realty' })).toBeInTheDocument();
    expect(screen.getAllByText('Homes with a sense of place.').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/boutique residential agency serving Johannesburg/i)).toHaveLength(
      1,
    );
    expect(screen.getByText(/honest and considered/i)).toBeInTheDocument();

    const hero = container.querySelector('.ams-hero') as HTMLElement;
    expect(within(hero).getByRole('button', { name: 'Request a valuation' })).toBeInTheDocument();
    expect(within(hero).getByText('Verified agency')).toBeInTheDocument();
    expect(hero.querySelector('.ams-hero-kicker')?.textContent).toContain(
      'On Property Listify since 2019',
    );
    expect(within(hero).getByText('2019')).toBeInTheDocument();
    expect(within(hero).getByText('3')).toBeInTheDocument();
    expect(within(hero).getAllByText('2').length).toBeGreaterThan(0);
    expect(screen.queryByText(/free valuation/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/years in property/i)).not.toBeInTheDocument();

    // Latest published listing powers the Just listed promotion.
    const justListed = container.querySelector('.ams-hero-card') as HTMLElement;
    expect(justListed).toHaveAttribute('href', '/property/505');
    expect(justListed.textContent).toContain('Just listed');
    expect(justListed.textContent).toContain('Sandton loft rental');

    // Portfolio cards use canonical public property links.
    const cards = screen.getAllByTestId('agency-inventory-card');
    expect(cards).toHaveLength(3);
    expect(cards[0].querySelector('.ams-prop-title a')).toHaveAttribute('href', '/property/503');
    expect(screen.getByRole('link', { name: /View all properties/ })).toHaveAttribute(
      'href',
      '/agencies/northline-realty/properties',
    );

    // Team links go to canonical agent microsites; no invented quotes.
    expect(screen.getByRole('link', { name: 'Thandi Mokoza' })).toHaveAttribute(
      'href',
      '/agents/thandi-mokoza',
    );
    expect(screen.getAllByTestId('agency-team-member')).toHaveLength(3);
    expect(screen.getByText('Principal Property Practitioner')).toBeInTheDocument();
    expect(screen.getByText('Residential sales')).toBeInTheDocument();

    // Contact details are the agency's own; optional editorial is absent in production.
    const phoneLinks = screen.getAllByRole('link', { name: '+27110000000' });
    expect(phoneLinks[0]).toHaveAttribute('href', 'tel:+27110000000');
    const emailLinks = screen.getAllByRole('link', { name: 'hello@northline.example.test' });
    expect(emailLinks[0]).toHaveAttribute('href', 'mailto:hello@northline.example.test');
    expect(
      screen.queryByRole('heading', { name: /Notes from the neighbourhood/i }),
    ).not.toBeInTheDocument();
  });

  it('uses accessible fallback brand tokens when the agency has no branding record', () => {
    setLive({ branding: null });
    const { container } = render(<AgencyMicrosite />);
    const root = container.querySelector('[data-testid="agency-microsite"]') as HTMLElement;
    expect(root.style.getPropertyValue('--ams-brand')).toBe('#005CA8');
    expect(screen.queryByText('Homes with a sense of place.')).not.toBeInTheDocument();
  });

  it('filters one unified portfolio by sale/rental intent and canonical property type', () => {
    const { container } = render(<AgencyMicrosite />);
    const portfolio = container.querySelector('#portfolio') as HTMLElement;

    expect(portfolioInputs().length).toBeGreaterThan(0);
    expect(portfolioInputs().at(-1)).toMatchObject({
      listingType: 'sale',
      sort: 'newest',
      __enabled: true,
    });
    expect(within(portfolio).getAllByTestId('agency-inventory-card')).toHaveLength(3);

    fireEvent.click(within(portfolio).getByRole('button', { name: 'To rent' }));
    expect(portfolioInputs().at(-1)).toMatchObject({ listingType: 'rent' });
    expect(within(portfolio).getAllByTestId('agency-inventory-card')).toHaveLength(2);
    expect(within(portfolio).getByText('Centurion family rental')).toBeInTheDocument();

    fireEvent.click(within(portfolio).getByRole('button', { name: 'Apartments' }));
    expect(portfolioInputs().at(-1)).toMatchObject({
      listingType: 'rent',
      propertyType: 'apartment',
    });
    expect(within(portfolio).getAllByTestId('agency-inventory-card')).toHaveLength(1);
    expect(within(portfolio).getByText('Sandton loft rental')).toBeInTheDocument();

    fireEvent.click(within(portfolio).getByRole('button', { name: 'Townhouses' }));
    expect(within(portfolio).queryAllByTestId('agency-inventory-card')).toHaveLength(0);
    expect(
      within(portfolio).getByText(/No published properties match these filters/i),
    ).toBeInTheDocument();
    fireEvent.click(within(portfolio).getByRole('button', { name: 'Show all homes' }));
    expect(within(portfolio).getAllByTestId('agency-inventory-card')).toHaveLength(2);
  });

  it('shows portfolio loading, retry and honest empty states', () => {
    setLive({ inventoryLoading: true });
    const { container, rerender } = render(<AgencyMicrosite />);
    expect(
      within(container.querySelector('#portfolio') as HTMLElement).getByRole('status').textContent,
    ).toContain('Loading properties');

    setLive({ inventoryError: true });
    rerender(<AgencyMicrosite />);
    const portfolio = container.querySelector('#portfolio') as HTMLElement;
    expect(within(portfolio).getByRole('alert').textContent).toContain(
      'Properties could not be loaded right now',
    );
    fireEvent.click(within(portfolio).getByRole('button', { name: 'Try again' }));
    expect(refetchInventory).toHaveBeenCalled();

    setLive({ inventory: [], nextCursorOverride: null });
    rerender(<AgencyMicrosite />);
    expect(
      screen.getByText('Northline Realty has no published properties at the moment.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /View all properties/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Just listed')).not.toBeInTheDocument();
  });

  it('renders declared services and keeps seller valuation copy conditional', () => {
    const { container } = render(<AgencyMicrosite />);
    const services = container.querySelector('#services') as HTMLElement;
    expect(
      within(services).getByRole('heading', { name: 'Property valuations' }),
    ).toBeInTheDocument();
    expect(within(services).getByRole('heading', { name: 'Property sales' })).toBeInTheDocument();
    expect(
      within(services).getByRole('heading', { name: 'Rentals and letting' }),
    ).toBeInTheDocument();
    expect(
      within(services).getByRole('heading', { name: 'Property management' }),
    ).toBeInTheDocument();
    expect(within(services).getByText('Residential property')).toBeInTheDocument();
    expect(
      within(services).getByText(
        /declared by Northline Realty and are not independently verified/i,
      ),
    ).toBeInTheDocument();
    expect(within(services).getByText('For sellers')).toBeInTheDocument();
    expect(within(services).getByText('For landlords')).toBeInTheDocument();
    expect(within(services).getByText('Find out what your home is worth.')).toBeInTheDocument();

    cleanup();
    inventoryInputs.splice(0, inventoryInputs.length);
    setLive({
      profile: {
        ...baseProfile,
        services: [{ key: 'property_sales', label: 'Property sales' }],
        propertySpecialisations: [],
      },
    });
    const { container: salesOnly } = render(<AgencyMicrosite />);
    const salesServices = salesOnly.querySelector('#services') as HTMLElement;
    expect(
      within(salesServices).queryByRole('heading', { name: 'Property valuations' }),
    ).not.toBeInTheDocument();
    expect(
      within(salesServices).getByText('Thinking of selling your property?'),
    ).toBeInTheDocument();
    expect(
      within(salesServices).getByRole('button', { name: /Discuss selling your property/ }),
    ).toBeInTheDocument();
    expect(within(salesServices).queryByText('For landlords')).not.toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: /Request a valuation/ })).toHaveLength(0);
  });

  it('explores canonical regions and suburbs and filters properties and agents', () => {
    const { container } = render(<AgencyMicrosite />);
    const areas = container.querySelector('#areas') as HTMLElement;

    expect(
      within(areas).getByText(/self-declared coverage and not independently verified/i),
    ).toBeInTheDocument();
    expect(areaInputs().at(-1)).toMatchObject({
      canonicalPlaceId: PLACE_JOHANNESBURG,
      limit: 24,
    });
    expect(within(areas).getByRole('heading', { name: 'Johannesburg' })).toBeInTheDocument();
    expect(within(areas).getByRole('button', { name: 'Bryanston' })).toBeInTheDocument();
    expect(within(areas).getByRole('button', { name: 'Sandton' })).toBeInTheDocument();
    expect(within(areas).getByText('Nandi Dlamini')).toBeInTheDocument();
    expect(within(areas).getByText('Thandi Mokoza')).toBeInTheDocument();
    expect(within(areas).getByText('Sandton loft rental')).toBeInTheDocument();

    fireEvent.click(within(areas).getByRole('button', { name: 'Bryanston' }));
    const blocks = areas.querySelectorAll('.ams-area-block');
    expect(within(blocks[0] as HTMLElement).getByText('Bryanston townhouse')).toBeInTheDocument();
    expect(
      within(blocks[0] as HTMLElement).getByText('Bryanston garden apartment'),
    ).toBeInTheDocument();
    expect(
      within(blocks[0] as HTMLElement).queryByText('Sandton loft rental'),
    ).not.toBeInTheDocument();
    expect(within(blocks[1] as HTMLElement).getByText('Nandi Dlamini')).toBeInTheDocument();
    expect(within(blocks[1] as HTMLElement).queryByText('Thandi Mokoza')).not.toBeInTheDocument();
    expect(within(areas).getByRole('link', { name: /Explore properties/ })).toHaveAttribute(
      'href',
      `/agencies/northline-realty/properties?canonicalPlaceId=${PLACE_BRYANSTON}`,
    );
    expect(within(areas).getByRole('link', { name: /Meet our agents/ })).toHaveAttribute(
      'href',
      '#team',
    );

    fireEvent.click(within(areas).getByRole('button', { name: /Centurion/ }));
    expect(areaInputs().at(-1)).toMatchObject({ canonicalPlaceId: PLACE_CENTURION });
    expect(within(areas).getByRole('heading', { name: 'Centurion' })).toBeInTheDocument();
    expect(within(areas).getByText('Centurion family rental')).toBeInTheDocument();
    expect(within(areas).getByText('Pieter Smith')).toBeInTheDocument();
  });

  it('preserves explicit coverage clearing and the team-derived fallback rules', () => {
    setLive({
      profile: { ...baseProfile, coverageSource: 'agency_declared', coverageAreas: [] },
    });
    const { container, rerender } = render(<AgencyMicrosite />);
    const areas = container.querySelector('#areas') as HTMLElement;
    expect(within(areas).getByText(/declared no service areas/i)).toBeInTheDocument();
    expect(within(areas).getByText(/Team-derived coverage is not used/i)).toBeInTheDocument();
    expect(within(areas).queryByText(/team-derived fallback/i)).not.toBeInTheDocument();
    expect(areaInputs().filter(input => input.__enabled)).toHaveLength(0);

    inventoryInputs.splice(0, inventoryInputs.length);
    setLive({
      profile: { ...baseProfile, coverageSource: 'team_derived', coverageAreas: [], team: [] },
    });
    rerender(<AgencyMicrosite />);
    const derivedAreas = container.querySelector('#areas') as HTMLElement;
    expect(within(derivedAreas).getByText(/team-derived fallback/i)).toBeInTheDocument();
    expect(
      within(derivedAreas).getByText(/No current listed agents have public service areas/i),
    ).toBeInTheDocument();
  });

  it('gracefully omits optional sections for a sparse, newly configured agency', () => {
    setLive({
      profile: {
        ...baseProfile,
        description: null,
        logoUrl: null,
        coverageSource: 'team_derived',
        coverageAreas: [],
        services: [],
        propertySpecialisations: [],
        team: [],
      },
      branding: null,
      inventory: [],
      nextCursorOverride: null,
    });
    const { container } = render(<AgencyMicrosite />);

    expect(screen.getByRole('heading', { level: 1, name: 'Northline Realty' })).toBeInTheDocument();
    expect(container.querySelector('#story')).toBeNull();
    expect(container.querySelector('#services')).toBeNull();
    expect(container.querySelector('#team')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Our story' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Services' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Our people' })).not.toBeInTheDocument();
    expect(
      screen.getByText('Northline Realty has no published properties at the moment.'),
    ).toBeInTheDocument();
    expect(
      within(container.querySelector('.ams-hero') as HTMLElement).getByRole('button', {
        name: 'Send an enquiry',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('link', { name: 'hello@northline.example.test' }).length,
    ).toBeGreaterThan(0);
    // Still four customer journeys in the contact close.
    expect(screen.getByRole('button', { name: /Sell your property/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Let your property/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Buying a home/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Renting a home/ })).toBeInTheDocument();
  });

  it('wires seller and landlord acquisition panels into the consent-aware enquiry flow', async () => {
    const { container } = render(<AgencyMicrosite />);
    const services = container.querySelector('#services') as HTMLElement;

    fireEvent.click(within(services).getByRole('button', { name: /Request a valuation/ }));
    let dialog = screen.getByTestId('agency-profile-enquiry-dialog');
    expect(within(dialog).getByText(/goes directly to Northline Realty/i)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/What can the agency help with/i)).toHaveValue('selling');

    fillAndSubmitEnquiry(dialog);
    expect(leadMutation.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        agencyId: 601,
        source: 'agency_profile',
        leadSource: 'agency_profile',
        name: 'Agency Buyer',
        email: 'buyer@example.test',
        phone: '082 123 4567',
        message: 'Enquiry type: Selling a property\n\nLooking for a family home.',
        consent: expect.objectContaining({ accepted: true }),
      }),
    );
    expect(within(dialog).getByText('Enquiry received')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() =>
      expect(screen.queryByTestId('agency-profile-enquiry-dialog')).not.toBeInTheDocument(),
    );

    fireEvent.click(within(services).getByRole('button', { name: /Arrange a consultation/ }));
    dialog = screen.getByTestId('agency-profile-enquiry-dialog');
    expect(within(dialog).getByLabelText(/What can the agency help with/i)).toHaveValue('letting');
  });

  it('preserves the four buying, selling, renting and letting journeys with preset intents', async () => {
    const { container } = render(<AgencyMicrosite />);
    const journeys = container.querySelector('.ams-journeys') as HTMLElement;
    expect(within(journeys).getByRole('link', { name: /Browse properties/ })).toHaveAttribute(
      'href',
      '/agencies/northline-realty/properties',
    );
    expect(within(journeys).getByRole('link', { name: /View rentals/ })).toHaveAttribute(
      'href',
      '/agencies/northline-realty/properties?listingType=rent',
    );

    fireEvent.click(within(journeys).getByRole('button', { name: /Buying a home/ }));
    let dialog = screen.getByTestId('agency-profile-enquiry-dialog');
    expect(within(dialog).getByLabelText(/What can the agency help with/i)).toHaveValue('buying');
    fillAndSubmitEnquiry(dialog);
    expect(leadMutation.mutate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        agencyId: 601,
        message: 'Enquiry type: Buying a property\n\nLooking for a family home.',
      }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() =>
      expect(screen.queryByTestId('agency-profile-enquiry-dialog')).not.toBeInTheDocument(),
    );

    fireEvent.click(within(journeys).getByRole('button', { name: /Renting a home/ }));
    dialog = screen.getByTestId('agency-profile-enquiry-dialog');
    expect(within(dialog).getByLabelText(/What can the agency help with/i)).toHaveValue('renting');
  });

  it('auto-opens the consent-aware enquiry dialog for a shared contact link', () => {
    setLive({ search: '?contact=1' });
    render(<AgencyMicrosite />);
    expect(screen.getByTestId('agency-profile-enquiry-dialog')).toBeInTheDocument();
    expect(screen.getByLabelText(/What can the agency help with/i)).toHaveValue('general');
  });

  it('runs an agency-scoped property search with area, intent, type, sort and pagination', () => {
    setLive({
      isProperties: true,
      search: `?listingType=rent&canonicalPlaceId=${PLACE_SANDTON}&propertyType=apartment`,
    });
    const { container } = render(<AgencyMicrosite />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Northline Realty properties' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Back to Northline Realty/ })).toHaveAttribute(
      'href',
      '/agencies/northline-realty',
    );
    expect(searchInputs().at(-1)).toMatchObject({
      slug: 'northline-realty',
      limit: 12,
      listingType: 'rent',
      propertyType: 'apartment',
      canonicalPlaceId: PLACE_SANDTON,
      sort: 'newest',
    });
    expect((screen.getByLabelText('Filter by area') as HTMLSelectElement).value).toBe(
      PLACE_SANDTON,
    );
    expect(screen.getAllByTestId('agency-inventory-card')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Sandton loft rental' })).toHaveAttribute(
      'href',
      '/property/505',
    );

    fireEvent.click(screen.getByRole('button', { name: 'For sale' }));
    expect(searchInputs().at(-1)).toMatchObject({ listingType: 'sale' });
    expect(
      screen.getByText(/No current public properties match these filters/i),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(searchInputs().at(-1)).toMatchObject({ listingType: undefined, limit: 12 });
    expect(searchInputs().at(-1).canonicalPlaceId).toBeUndefined();
    expect(screen.getAllByTestId('agency-inventory-card').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Filter by area'), {
      target: { value: PLACE_CENTURION },
    });
    expect(searchInputs().at(-1)).toMatchObject({ canonicalPlaceId: PLACE_CENTURION });
    expect(screen.getByRole('link', { name: 'Centurion family rental' })).toBeInTheDocument();
  });

  it('pages agency-scoped property search results with cursor state', () => {
    setLive({ isProperties: true, nextCursorOverride: 503 });
    render(<AgencyMicrosite />);
    const next = screen.getByRole('button', { name: /Next/ });
    expect(next).toBeEnabled();
    fireEvent.click(next);
    expect(searchInputs().at(-1)).toMatchObject({ cursor: 503 });
    const previous = screen.getByRole('button', { name: 'Previous' });
    expect(previous).toBeEnabled();
    fireEvent.click(previous);
    expect(searchInputs().at(-1).cursor).toBeUndefined();
  });

  it('renders the populated development preview with clearly labelled fictional fixtures', () => {
    setPreview('preview-northpoint-realty', 'populated');
    const { container } = render(<AgencyMicrosite />);
    expect(screen.getByTestId('agency-profile-preview-banner').textContent).toContain(
      'fictional sample agency profile',
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'Northpoint Realty' }),
    ).toBeInTheDocument();
    expect(container.querySelector('.ams-hero-card')).toHaveAttribute('href', '/property/9905');
    expect(screen.getAllByTestId('agency-inventory-card')).toHaveLength(4);
    expect(screen.getAllByTestId('agency-team-member')).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: 'Request a valuation' }).length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByText('Preview only').length).toBeGreaterThan(0);
    // Preview fixtures never touch live tRPC procedures.
    expect(inventoryInputs.every(input => input.__enabled === false)).toBe(true);
  });

  it('renders the rental-focused preview with a letting-first CTA and rent-first portfolio', () => {
    setPreview('preview-urban-nest-properties', 'populated');
    const { container } = render(<AgencyMicrosite />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Urban Nest Properties' }),
    ).toBeInTheDocument();
    const hero = container.querySelector('.ams-hero') as HTMLElement;
    expect(within(hero).getByRole('button', { name: 'Let your property' })).toBeInTheDocument();
    const portfolio = container.querySelector('#portfolio') as HTMLElement;
    expect(within(portfolio).getByRole('button', { name: 'To rent' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(portfolio).getAllByTestId('agency-inventory-card')).toHaveLength(4);
    const services = container.querySelector('#services') as HTMLElement;
    expect(within(services).getByText('For landlords')).toBeInTheDocument();
    expect(within(services).queryByText('For sellers')).not.toBeInTheDocument();
  });

  it('renders the sparse small-agency preview without optional filler', () => {
    setPreview('preview-karoo-country-collective', 'sparse');
    const { container } = render(<AgencyMicrosite />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Karoo & Country Collective' }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('agency-inventory-card')).toHaveLength(2);
    expect(screen.getAllByTestId('agency-team-member')).toHaveLength(2);
    expect(
      within(container.querySelector('.ams-hero') as HTMLElement).getByRole('button', {
        name: 'Request a valuation',
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Preview only/)).not.toBeInTheDocument();
  });

  it('renders the newly onboarded preview with honest empty states and no invented claims', () => {
    setPreview('preview-new-agency', 'empty');
    const { container } = render(<AgencyMicrosite />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'New Horizon Realty' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('New Horizon Realty has no published properties at the moment.'),
    ).toBeInTheDocument();
    expect(container.querySelector('#team')).toBeNull();
    expect(container.querySelector('#story')).toBeNull();
    expect(container.querySelector('#insights')).toBeNull();
    expect(screen.getByTestId('agency-coverage-empty').textContent).toMatch(
      /declared no service areas/i,
    );
    expect(
      screen.getAllByRole('button', { name: 'Discuss selling your property' }).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/Request a valuation/i)).not.toBeInTheDocument();
  });
});
