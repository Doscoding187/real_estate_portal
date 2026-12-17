import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({
  search: '?canonicalPlaceId=pl-place-01-000000000000000000000001',
  navigate: vi.fn(),
  profile: {} as Record<string, unknown>,
  projects: {} as Record<string, unknown>,
  directory: {} as Record<string, unknown>,
  projectLookup: vi.fn(),
  directoryLookup: vi.fn(),
  captureLeadMutate: vi.fn(),
}));
vi.mock('@/components/location/CanonicalPlaceSelector', () => ({
  CanonicalPlaceSelector: ({
    label,
    onChange,
  }: {
    label: string;
    onChange: (value: unknown) => void;
  }) => (
    <button
      type="button"
      onClick={() =>
        onChange({
          canonicalPlaceId: 'pl-place-01-000000000000000000000002',
          label: 'Pretoria',
          placeType: 'metro_city',
          scope: 'metro_city',
          administrativeContext: 'City of Tshwane',
        })
      }
    >
      {label}
    </button>
  ),
}));
vi.mock('wouter', () => ({
  useSearch: () => state.search,
  useLocation: () => ['/developer/local-builder', state.navigate],
  useRoute: () => [true, { slug: 'local-builder' }],
  Link: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('react-helmet-async', () => ({ Helmet: () => null }));
vi.mock('@/components/ListingNavbar', () => ({ ListingNavbar: () => null }));
vi.mock('@/lib/trpc', () => ({
  trpc: {
    properties: {
      searchDevelopments: {
        useQuery: () => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() }),
      },
    },
    developer: {
      getPublicDeveloperBySlug: { useQuery: () => state.profile },
      getPublicDevelopmentsForPublisher: {
        useQuery: (input: unknown, options: unknown) => {
          state.projectLookup(input, options);
          return state.projects;
        },
      },
    },
    cataloguePublisher: {
      listPublishers: {
        useQuery: (input: unknown, options: unknown) => {
          state.directoryLookup(input, options);
          return state.directory;
        },
      },
      captureLead: {
        useMutation: () => ({ mutate: state.captureLeadMutate, isPending: false }),
      },
    },
  },
}));
import DeveloperPublisherPage from '../DeveloperPublisherPage';
import DeveloperDirectoryPage from '../DeveloperDirectoryPage';
import { enquiryOutcomeMessage } from '@/components/developer/DeveloperEnquiryDialog';
const brand = {
  cataloguePublisherId: 44,
  name: 'Local Builder',
  slug: 'local-builder',
  description: 'Published project information.',
  authorityKind: 'platform_reference',
  stats: {
    isContactVerified: true,
    isOrganisationVerified: false,
    isVerified: true,
    isTrusted: false,
  },
  isClaimable: false,
};
const project = {
  id: 77,
  name: 'Local Homes',
  slug: 'local-homes',
  canonicalRoute: '/development/local-homes',
  canonicalPlaceId: 'pl-place-01-000000000000000000000001',
  locationLabels: ['Sandton'],
  images: [],
  priceFrom: 1800000,
  priceTo: 2200000,
  status: 'selling',
  transactionType: 'for_sale',
  rating: 0,
  unitTypes: [{ bedrooms: 2, priceFrom: 1800000, priceTo: 2200000 }],
};
const ready = { isLoading: false, isFetching: false, isError: false, refetch: vi.fn() };
beforeEach(() => {
  state.search = '?canonicalPlaceId=pl-place-01-000000000000000000000001';
  state.navigate.mockClear();
  state.projectLookup.mockClear();
  state.directoryLookup.mockClear();
  state.profile = { ...ready, data: brand };
  state.projects = { ...ready, data: [project] };
  state.directory = {
    ...ready,
    data: [
      {
        id: 44,
        brandName: 'Local Builder',
        slug: 'local-builder',
        brandTier: 'regional',
        propertyFocus: ['apartment'],
      },
    ],
  };
});
describe('Public developer profile', () => {
  it('uses the supplied unit price facts and keeps unpriced rentals on request', () => {
    state.projects = {
      ...ready,
      data: [
        {
          ...project,
          transactionType: 'for_rent',
          priceFrom: 1800000,
          unitTypes: [{ bedrooms: 2, priceFrom: null, priceTo: null }],
        },
      ],
    };
    render(<DeveloperPublisherPage />);
    expect(screen.getByText('Monthly rent on request')).toBeInTheDocument();
    expect(screen.queryByText(/R1.8m/)).not.toBeInTheDocument();
  });
  it('requests the selected canonical Place and opens the development without a fabricated featured badge', () => {
    render(<DeveloperPublisherPage />);
    expect(state.projectLookup).toHaveBeenCalledWith(
      {
        cataloguePublisherId: 44,
        canonicalPlaceId: 'pl-place-01-000000000000000000000001',
        limit: 13,
        offset: 0,
      },
      expect.objectContaining({ enabled: true }),
    );
    expect(
      screen.getByRole('heading', { name: 'Published projects at the selected Place' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Local Homes.*View development/ })).toHaveAttribute(
      'href',
      '/development/local-homes',
    );
    expect(screen.getByRole('heading', { name: 'Local Homes' })).toBeInTheDocument();
    expect(screen.queryByText(/FEATURED DEVELOPER/)).not.toBeInTheDocument();
    expect(screen.getByText('Contact verified')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to developer directory' })).toHaveAttribute(
      'href',
      '/developers?canonicalPlaceId=pl-place-01-000000000000000000000001',
    );
  });
  it('distinguishes a failed project request from an empty project catalogue and retries', () => {
    const retry = vi.fn();
    state.projects = { ...ready, isError: true, refetch: retry };
    render(<DeveloperPublisherPage />);
    expect(screen.getByRole('alert')).toHaveTextContent('Published projects could not be loaded');
    expect(screen.queryByText('No published projects in Gauteng')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalled();
  });
  it('keeps an empty chosen Place until the visitor explicitly requests all projects', () => {
    state.projects = { ...ready, data: [] };
    render(<DeveloperPublisherPage />);
    expect(screen.getByText('No published projects in the selected area')).toBeInTheDocument();
    expect(state.navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'View all published projects' }));
    expect(state.navigate).toHaveBeenCalledWith('/developer/local-builder#developments');
  });
  it('distinguishes profile failure from a confirmed missing profile', () => {
    state.profile = { ...ready, isError: true, error: { data: { code: 'INTERNAL_SERVER_ERROR' } } };
    const view = render(<DeveloperPublisherPage />);
    expect(screen.getByRole('alert')).toHaveTextContent('Developer profile could not be loaded');
    view.unmount();
    state.profile = { ...ready, data: null };
    render(<DeveloperPublisherPage />);
    expect(
      screen.getByRole('heading', { name: 'Developer profile not found' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it('does not widen a malformed canonical Place link to national projects', () => {
    state.search = '?canonicalPlaceId=malformed';
    render(<DeveloperPublisherPage />);
    expect(state.projectLookup).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: false }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Choose an area');
    expect(screen.queryByRole('heading', { name: 'Local Homes' })).not.toBeInTheDocument();
  });
  it('sends a company enquiry through publisher custody with identity intact', () => {
    state.captureLeadMutate.mockClear();
    render(<DeveloperPublisherPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Send enquiry' }));
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Jane Buyer' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'jane@example.com' } });
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '0821234567' } });
    fireEvent.click(screen.getByLabelText(/I agree to Property Listify passing my details/));
    fireEvent.click(screen.getByRole('button', { name: 'Send enquiry to Local Builder' }));
    expect(state.captureLeadMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        cataloguePublisherId: 44,
        name: 'Jane Buyer',
        email: 'jane@example.com',
        sourceSurface: 'developer_profile',
        consent: expect.objectContaining({ accepted: true }),
      }),
    );
  });

  it('paginates at the server and keeps the exact project Place', () => {
    state.projects = {
      ...ready,
      data: Array.from({ length: 13 }, (_, index) => ({
        ...project,
        id: 77 + index,
        name: 'Homes ' + index,
      })),
    };
    render(<DeveloperPublisherPage />);
    expect(screen.getAllByRole('heading', { name: /Homes \d+/ })).toHaveLength(12);
    fireEvent.click(screen.getByRole('button', { name: 'Next projects' }));
    expect(state.projectLookup).toHaveBeenLastCalledWith(
      expect.objectContaining({
        canonicalPlaceId: 'pl-place-01-000000000000000000000001',
        offset: 12,
        limit: 13,
      }),
      expect.anything(),
    );
  });
});
describe('company enquiry outcome wording', () => {
  it('does not represent capture as delivery when notification failed', () => {
    expect(enquiryOutcomeMessage({ delivered: true }, 'Local Builder')).toBe(
      'Your enquiry has been sent to Local Builder.',
    );
    expect(enquiryOutcomeMessage({ delivered: false }, 'Local Builder')).toBe(
      'Your enquiry has been received and saved for Local Builder. The team will follow up shortly.',
    );
    expect(enquiryOutcomeMessage(undefined, 'Local Builder')).toContain('saved for Local Builder');
  });
});

describe('Developer directory', () => {
  it('retains the exact project Place in its API and profile links (full results)', () => {
    state.search = '?canonicalPlaceId=pl-place-01-000000000000000000000001&mode=results';
    render(<DeveloperDirectoryPage />);
    expect(state.directoryLookup).toHaveBeenCalledWith(
      expect.objectContaining({
        canonicalPlaceId: 'pl-place-01-000000000000000000000001',
        offset: 0,
        limit: 25,
      }),
      expect.objectContaining({ enabled: true }),
    );
    expect(screen.getByRole('link', { name: 'View developer' })).toHaveAttribute(
      'href',
      '/developer/local-builder?canonicalPlaceId=pl-place-01-000000000000000000000001',
    );
    expect(screen.getByRole('link', { name: 'Local Builder' })).toHaveAttribute(
      'href',
      '/developer/local-builder?canonicalPlaceId=pl-place-01-000000000000000000000001',
    );
    expect(screen.queryByText(/trusted property developers/)).not.toBeInTheDocument();
    // Ungoverned reach tiers are no longer public filters or badges.
    expect(screen.queryByLabelText('Developer reach')).not.toBeInTheDocument();
    expect(screen.queryByText('regional')).not.toBeInTheDocument();
  });
  it('shows retry for an API failure rather than a no-developers message', () => {
    const retry = vi.fn();
    state.directory = { ...ready, isError: true, refetch: retry };
    render(<DeveloperDirectoryPage />);
    expect(screen.getByRole('alert')).toHaveTextContent('Developer directory could not be loaded');
    expect(screen.queryByText('No matching developers found')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalled();
  });
  it('retains the selected Place when clearing other filters in URL state', () => {
    state.search = '?canonicalPlaceId=pl-place-01-000000000000000000000001&sector=commercial';
    state.directory = { ...ready, data: [] };
    render(<DeveloperDirectoryPage />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear search' })[0]);
    // Clearing writes URL state with the selected Place preserved.
    expect(state.navigate).toHaveBeenLastCalledWith(
      '/developers?canonicalPlaceId=pl-place-01-000000000000000000000001',
      { replace: true },
    );
  });

  it('writes sector selection to URL state with the Place preserved', () => {
    render(<DeveloperDirectoryPage />);
    fireEvent.change(screen.getByLabelText('Development sector'), { target: { value: 'commercial' } });
    expect(state.navigate).toHaveBeenCalledWith(
      '/developers?canonicalPlaceId=pl-place-01-000000000000000000000001&sector=commercial',
      { replace: true },
    );
  });

  it('renders labelled preview publishers without live queries', () => {
    window.history.replaceState({}, '', '/?preview=populated');
    try {
      render(<DeveloperDirectoryPage />);
      // Amberfield appears in the collection and the Behind-the-development spotlight.
      expect(screen.getAllByText('Sample Amberfield Homes')).toHaveLength(2);
      // Harbour appears in the collection and in New-to-Property-Listify.
      expect(screen.getAllByText('Sample Harbour Workspace')).toHaveLength(2);
      expect(screen.getAllByText('Preview data').length).toBeGreaterThan(0);
      expect(
        state.directoryLookup.mock.calls.every(([, options]) => options.enabled === false),
      ).toBe(true);
    } finally {
      window.history.replaceState({}, '', '/');
    }
  });
  it('paginates real requests without counting the lookahead record as displayed', () => {
    state.search = '?canonicalPlaceId=pl-place-01-000000000000000000000001&mode=results';
    state.directory = {
      ...ready,
      data: Array.from({ length: 25 }, (_, index) => ({
        id: index + 1,
        brandName: 'Developer ' + index,
        slug: 'developer-' + index,
      })),
    };
    render(<DeveloperDirectoryPage />);
    expect(screen.getAllByRole('link', { name: /View developer/ })).toHaveLength(24);
    fireEvent.click(screen.getByRole('button', { name: 'Next developers' }));
    // Page lives in URL state; the next fetch uses offset 24 once applied.
    expect(state.navigate).toHaveBeenCalledWith(
      '/developers?canonicalPlaceId=pl-place-01-000000000000000000000001&page=1&mode=results',
      { replace: true },
    );
  });
  it('updates the location URL through an explicit canonical Place choice', () => {
    render(<DeveloperDirectoryPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Where are you looking?' }));
    expect(state.navigate).toHaveBeenCalledWith(
      '/developers?canonicalPlaceId=pl-place-01-000000000000000000000002',
      { replace: true },
    );
  });
});
