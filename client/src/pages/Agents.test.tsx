import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { listResult, refetch } = vi.hoisted(() => ({
  listResult: {
    current: {
      data: [] as Array<Record<string, unknown>> | undefined,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    },
  },
  refetch: vi.fn(),
}));

const { servingResult, urlSearch } = vi.hoisted(() => ({
  servingResult: {
    current: {
      data: undefined as Array<Record<string, unknown>> | undefined,
      isLoading: false,
      isError: false,
    },
  },
  urlSearch: { value: '' },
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
  useSearch: () => urlSearch.value,
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    agent: {
      list: {
        useQuery: () => listResult.current,
      },
    },
    monetization: {
      getRecommendedAgents: {
        useQuery: () => servingResult.current,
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
            canonicalPlaceId: 'pl-place-01-000000000000000000000011',
            label: 'Bryanston',
            placeType: 'suburb',
            scope: 'locality',
            administrativeContext: null,
          })
        }
      >
        Select Bryanston
      </button>
      <button type="button" onClick={() => onChange(null)}>
        Clear place
      </button>
    </div>
  ),
}));

import Agents from './Agents';

const discoveryAgent = {
  id: 42,
  firstName: 'Jane',
  lastName: 'Agent',
  displayName: null as string | null,
  slug: 'jane-agent-42',
  bio: 'Bryanston specialist.',
  profileImage: null,
  phone: '+27 82 000 0000',
  email: 'jane@example.com',
  role: 'agent',
  focus: 'sales',
  specialization: 'Residential Sales, Sectional Title',
  propertyTypes: null,
  yearsExperience: 12,
  areasServed: [
    {
      canonicalPlaceId: 'pl-place-01-000000000000000000000011',
      label: 'Bryanston, Johannesburg, Gauteng',
    },
  ],
  languages: 'English',
  isVerified: 1,
};

describe('Agents public discovery page', () => {
  beforeEach(() => {
    listResult.current = { data: undefined, isLoading: false, isError: false, refetch };
    servingResult.current = { data: undefined, isLoading: false, isError: false };
    urlSearch.value = '';
  });

  afterEach(() => cleanup());

  it('renders skeleton placeholders while loading', () => {
    listResult.current = { ...listResult.current, isLoading: true };

    const { container } = render(<Agents />);

    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
  });

  it('renders a distinct error state with retry instead of an empty catalogue', () => {
    listResult.current = { ...listResult.current, isError: true, refetch };

    render(<Agents />);

    expect(screen.getByText('Something went wrong')).toBeDefined();
    fireEvent.click(screen.getByText('Try again'));
    expect(refetch).toHaveBeenCalled();
  });

  it('renders the genuine empty state when no approved agents exist', () => {
    listResult.current = { ...listResult.current, data: [] };

    render(<Agents />);

    expect(screen.getByText('No agents found')).toBeDefined();
  });

  it('renders tolerant specialization badges and canonical profile links', () => {
    listResult.current = { ...listResult.current, data: [discoveryAgent] };

    render(<Agents />);

    const badges = screen.getByTestId('agent-specializations');
    expect(badges.textContent).toContain('Residential Sales');
    expect(badges.textContent).toContain('Sectional Title');

    const card = screen.getByTestId('agent-card') as HTMLAnchorElement;
    expect(card.getAttribute('href')).toBe('/agents/jane-agent-42');
    // Jane also appears in the experienced-professionals collection.
    expect(screen.getAllByText('Jane Agent').length).toBeGreaterThan(0);
  });

  it('fails closed on noncanonical legacy JSON-encoded list fields', () => {
    listResult.current = {
      ...listResult.current,
      data: [
        {
          ...discoveryAgent,
          id: 99,
          slug: 'legacy-agent-99',
          firstName: 'Legacy',
          lastName: 'Agent',
          specialization: '["Residential Sales"]',
        },
      ],
    };

    render(<Agents />);

    // The legacy JSON array is never silently reinterpreted into canonical
    // entries; no clean specialization items may appear from it.
    expect(screen.queryByText('Residential Sales')).toBeNull();
    expect(screen.getAllByText('Legacy Agent').length).toBeGreaterThan(0);
  });

  it('filters client-side across name, specialization and served areas', () => {
    listResult.current = {
      ...listResult.current,
      data: [discoveryAgent],
    };

    render(<Agents />);

    const input = screen.getByLabelText('Search agents') as HTMLInputElement;

    fireEvent.change(input, { target: { value: 'Bryanston' } });
    expect(screen.getAllByTestId('agent-card')).toHaveLength(1);

    fireEvent.change(input, { target: { value: 'Cape Town' } });
    expect(screen.queryByTestId('agent-card')).toBeNull();
    expect(screen.getByText('No agents match your search')).toBeDefined();

    fireEvent.change(input, { target: { value: '' } });
    expect(screen.getAllByTestId('agent-card')).toHaveLength(1);
  });
});

describe('Agents discovery finder', () => {
  const rentalsAgent = {
    ...discoveryAgent,
    id: 43,
    slug: 'sam-renter-43',
    firstName: 'Sam',
    lastName: 'Renter',
    displayName: null as string | null,
    focus: 'rentals',
    specialization: 'Luxury Rentals',
    yearsExperience: 2,
    areasServed: [
      {
        canonicalPlaceId: 'pl-place-01-000000000000000000000099',
        label: 'Umhlanga, Durban, KwaZulu-Natal',
      },
    ],
  };

  beforeEach(() => {
    listResult.current = {
      data: [discoveryAgent, rentalsAgent],
      isLoading: false,
      isError: false,
      refetch,
    };
    servingResult.current = { data: undefined, isLoading: false, isError: false };
    urlSearch.value = '';
  });

  afterEach(() => cleanup());

  it('shows discovery collections in the default view', () => {
    render(<Agents />);

    expect(screen.getByRole('heading', { name: 'Experienced professionals' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Earlier-career practitioners' }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('agent-card')).toHaveLength(2);
    expect(screen.getAllByTestId('agent-collection-card').length).toBeGreaterThan(0);
  });

  it('filters by declared service intent and hides collections while filtering', () => {
    render(<Agents />);

    fireEvent.click(screen.getByRole('button', { name: 'Rent or let out' }));

    expect(screen.getAllByTestId('agent-card')).toHaveLength(1);
    expect(screen.getByText('Sam Renter')).toBeInTheDocument();
    expect(screen.queryByText('Jane Agent')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Experienced professionals' })).toBeNull();
  });

  it('filters by a specialization facet derived from live directory data', () => {
    render(<Agents />);

    const facet = screen.getByRole('button', { name: /Luxury Rentals/ });
    expect(facet.textContent).toContain('1');

    fireEvent.click(facet);

    expect(screen.getAllByTestId('agent-card')).toHaveLength(1);
    expect(screen.getByText('Sam Renter')).toBeInTheDocument();
    expect(screen.queryByText('Jane Agent')).toBeNull();
  });

  it('filters the directory to the exact canonical place selected in the finder', () => {
    render(<Agents />);

    fireEvent.click(screen.getByRole('button', { name: 'Select Bryanston' }));

    expect(screen.getByTestId('selected-place').textContent).toBe('Bryanston');
    expect(screen.getAllByTestId('agent-card')).toHaveLength(1);
    expect(screen.getByText('Jane Agent')).toBeInTheDocument();
    expect(screen.queryByText('Sam Renter')).toBeNull();
  });

  it('renders labelled sample profiles only in the dev populated preview', () => {
    urlSearch.value = 'preview=populated';

    render(<Agents />);

    expect(screen.getByText(/Development preview — sample agent profiles/)).toBeInTheDocument();
    expect(screen.getAllByText('Thandi Mokoena').length).toBeGreaterThan(0);
    // Live directory rows are replaced by preview data in this state.
    expect(screen.queryByText('Sam Renter')).toBeNull();
  });

  it('clears every active filter back to the default directory', () => {
    render(<Agents />);

    fireEvent.click(screen.getByRole('button', { name: 'Rent or let out' }));
    expect(screen.getAllByTestId('agent-card')).toHaveLength(1);

    fireEvent.click(screen.getByText('Clear all filters'));

    expect(screen.getAllByTestId('agent-card')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Experienced professionals' })).toBeInTheDocument();
  });
});

describe('Agents area context', () => {
  const PLACE = 'pl-place-01-dee61758ef3bda7cd1a258ad';

  beforeEach(() => {
    listResult.current = { data: [discoveryAgent], isLoading: false, isError: false, refetch };
    servingResult.current = { data: undefined, isLoading: false, isError: false };
    urlSearch.value = '';
  });

  afterEach(() => cleanup());

  it('shows agents with reviewed coverage for the searched area', () => {
    urlSearch.value = `canonicalPlaceId=${PLACE}`;
    servingResult.current = {
      data: [
        {
          id: 7,
          slug: 'sipho-mokoena-7',
          firstName: 'Sipho',
          lastName: 'Mokoena',
          profileImage: null,
          agencyName: 'Sandton Homes',
          agencyLogoUrl: null,
          isVerified: true,
        },
      ],
      isLoading: false,
      isError: false,
    };

    render(<Agents />);

    expect(screen.getByRole('heading', { name: 'Agents serving this area' })).toBeInTheDocument();
    const card = screen.getByTestId('agent-serving-card');
    expect(card).toHaveAttribute('href', '/agents/sipho-mokoena-7');
    expect(screen.getByText('Sipho Mokoena')).toBeInTheDocument();
  });

  it('says plainly when no approved agent covers the exact area', () => {
    urlSearch.value = `canonicalPlaceId=${PLACE}`;
    servingResult.current = { data: [], isLoading: false, isError: false };

    render(<Agents />);

    expect(
      screen.getByText(
        'No approved agent currently lists this exact area. Browse the directory below.',
      ),
    ).toBeInTheDocument();
    // The national directory remains available.
    expect(screen.getByTestId('agent-card')).toBeInTheDocument();
  });

  it('ignores a malformed area identity instead of querying with it', () => {
    urlSearch.value = 'canonicalPlaceId=sandton';
    servingResult.current = { data: [], isLoading: false, isError: false };

    render(<Agents />);

    expect(
      screen.queryByRole('heading', { name: 'Agents serving this area' }),
    ).not.toBeInTheDocument();
  });
});
