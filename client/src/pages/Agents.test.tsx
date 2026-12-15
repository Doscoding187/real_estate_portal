import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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

const { navigateMock } = vi.hoisted(() => ({
  navigateMock: vi.fn(),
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
  useLocation: () => ['/agents', navigateMock],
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

const rentalsAgent = {
  ...discoveryAgent,
  id: 43,
  slug: 'sam-renter-43',
  firstName: 'Sam',
  lastName: 'Renter',
  focus: 'rentals',
  isVerified: 0,
  specialization: 'Luxury Rentals',
  languages: 'English, isiZulu',
  yearsExperience: 2,
  areasServed: [
    {
      canonicalPlaceId: 'pl-place-01-000000000000000000000099',
      label: 'Umhlanga, Durban, KwaZulu-Natal',
    },
  ],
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

  it('presents the agent as a person with profile and contact actions', () => {
    listResult.current = { ...listResult.current, data: [discoveryAgent] };

    render(<Agents />);

    const card = screen.getByTestId('agent-card');
    expect(card.textContent).toContain('Jane Agent');
    expect(card.textContent).toContain('Residential Sales');
    expect(card.textContent).toContain('Bryanston');
    expect(within(card).getByTestId('agent-profile-link')).toHaveAttribute(
      'href',
      '/agents/jane-agent-42',
    );
    expect(within(card).getByTestId('agent-contact-link')).toHaveAttribute(
      'href',
      '/agents/jane-agent-42?contact=1',
    );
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
    expect(screen.getByText('Legacy Agent')).toBeDefined();
    // …and it never becomes a specialisation discovery tile either.
    expect(screen.queryByRole('button', { name: /Residential Sales/ })).toBeNull();
  });

  it('moves from the landing search into focused results, then back on clear', () => {
    listResult.current = {
      ...listResult.current,
      data: [discoveryAgent],
    };

    render(<Agents />);

    fireEvent.click(screen.getByRole('button', { name: /Search by agent name/ }));
    const input = screen.getByLabelText('Search agents') as HTMLInputElement;

    fireEvent.change(input, { target: { value: 'Bryanston' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find agents', exact: true }));
    expect(screen.getAllByTestId('agent-card')).toHaveLength(1);

    fireEvent.change(screen.getByLabelText('Search agents'), {
      target: { value: 'Cape Town' },
    });
    expect(screen.queryByTestId('agent-card')).toBeNull();
    expect(screen.getByText('No agents match those filters')).toBeDefined();

    fireEvent.change(screen.getByLabelText('Search agents'), { target: { value: '' } });
    expect(screen.getByTestId('agent-card')).toBeInTheDocument();
  });
});

describe('Agents discovery landing and focused results', () => {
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

  it('opens as a discovery landing: hero intent pills and one mixed set of people', () => {
    render(<Agents />);

    // Intent lives in the hero pills now — no separate journey section.
    expect(screen.queryByRole('heading', { name: 'What is your next move?' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Rent', exact: true })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Discover property professionals' }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('agent-card')).toHaveLength(2);
    // No career-tier hierarchy sections, and nobody is shown twice.
    expect(screen.queryByRole('heading', { name: 'Experienced professionals' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Earlier-career practitioners' })).toBeNull();
    expect(screen.getAllByText('Jane Agent')).toHaveLength(1);
    expect(screen.queryByTestId('agent-result-card')).toBeNull();
  });

  it('keeps a landlord request distinct from a tenant request', () => {
    render(<Agents />);
    fireEvent.click(screen.getByRole('button', { name: 'Let', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Find agents', exact: true }));
    expect(screen.getByTestId('agent-contact-link')).toHaveAttribute(
      'href', '/agents/sam-renter-43?contact=1&intent=let',
    );
  });

  it('does not assume a visitor filtering rentals is a tenant', () => {
    urlSearch.value = 'service=rent_or_let&mode=results';
    render(<Agents />);
    expect(screen.getByTestId('agent-contact-link')).toHaveAttribute(
      'href', '/agents/sam-renter-43?contact=1',
    );
  });

  it('a hero intent pill plus submit shows a contextual preview in place', () => {
    render(<Agents />);

    fireEvent.click(screen.getByRole('button', { name: 'Rent', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Find agents', exact: true }));

    expect(
      screen.getByRole('heading', { name: 'Find an agent to help you find a rental' }),
    ).toBeInTheDocument();
    // Preview uses portrait cards in place; spec/geo sections remain.
    expect(screen.getAllByTestId('agent-card')).toHaveLength(1);
    expect(
      screen.getByRole('heading', { name: 'Find an agent by specialisation' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Sam Renter')).toBeInTheDocument();
    expect(screen.queryByText('Jane Agent')).toBeNull();
    expect(screen.getByTestId('agent-contact-link')).toHaveAttribute(
      'href',
      '/agents/sam-renter-43?contact=1&intent=rent',
    );
    // Discovery sections are gone in focused results.
    expect(screen.queryByRole('heading', { name: 'What is your next move?' })).toBeNull();
  });

  it('a specialisation tile shows a contextual preview for that specialisation', () => {
    render(<Agents />);

    fireEvent.click(screen.getByRole('button', { name: /Luxury Rentals/ }));

    expect(
      screen.getByRole('heading', { name: 'Discover Luxury Rentals specialists' }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('agent-card')).toHaveLength(1);
    expect(screen.getByText('Sam Renter')).toBeInTheDocument();
    expect(screen.queryByTestId('agent-result-card')).toBeNull();
  });

  it('a geography tile filters results to that exact canonical area', () => {
    render(<Agents />);

    fireEvent.click(screen.getByRole('button', { name: /Find agents in Bryanston/ }));

    expect(
      screen.getByRole('heading', { name: 'Find property professionals in Bryanston' }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('agent-card')).toHaveLength(1);
    expect(screen.getByText('Jane Agent')).toBeInTheDocument();
    expect(screen.queryByText('Sam Renter')).toBeNull();
  });

  it('picking a place in the finder then submitting previews that exact area', () => {
    render(<Agents />);

    fireEvent.click(screen.getByRole('button', { name: 'Select Bryanston' }));

    expect(screen.getByTestId('selected-place').textContent).toBe('Bryanston');
    fireEvent.click(screen.getByRole('button', { name: 'Find agents', exact: true }));
    expect(screen.getAllByTestId('agent-card')).toHaveLength(1);
    expect(screen.getByText('Jane Agent')).toBeInTheDocument();
  });

  it('clearing filters returns to the discovery landing', () => {
    render(<Agents />);

    fireEvent.click(screen.getByRole('button', { name: 'Rent', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Find agents', exact: true }));
    expect(screen.getAllByTestId('agent-card')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));

    expect(
      screen.getByRole('heading', { name: 'Discover property professionals' }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('agent-card')).toHaveLength(2);
  });

  it('filters the mixed landing set by the verified-agents tab only', () => {
    render(<Agents />);

    // Experience-band tabs are not exposed: only supported classifications.
    expect(screen.queryByRole('button', { name: /years' experience/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Experienced agents/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Verified agents' }));

    expect(screen.getAllByTestId('agent-card')).toHaveLength(1);
    expect(screen.getByText('Jane Agent')).toBeInTheDocument();
    expect(screen.queryByText('Sam Renter')).toBeNull();
  });

  it('restores a focused search from the URL query state', () => {
    urlSearch.value = 'intent=sell&spec=Residential+Sales';

    render(<Agents />);

    expect(
      screen.getByRole('heading', { name: 'Find an agent to help you sell your property' }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('agent-card')).toHaveLength(1);
    expect(screen.getByText('Jane Agent')).toBeInTheDocument();
    expect(screen.getByTestId('agent-contact-link')).toHaveAttribute(
      'href',
      expect.stringContaining('intent=sell'),
    );
  });

  it('sorts focused results by name when requested', () => {
    urlSearch.value = 'mode=results';
    render(<Agents />);
    fireEvent.change(screen.getByLabelText('Sort agents'), { target: { value: 'name' } });

    const cards = screen.getAllByTestId('agent-result-card');
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).toContain('Jane Agent');
    expect(cards[1].textContent).toContain('Sam Renter');
  });

  it('refines focused results by declared language', () => {
    urlSearch.value = 'mode=results';
    render(<Agents />);
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'isiZulu' } });

    expect(screen.getAllByTestId('agent-result-card')).toHaveLength(1);
    expect(screen.getByText('Sam Renter')).toBeInTheDocument();
    expect(screen.queryByText('Jane Agent')).toBeNull();
  });

  it('adapts the heading to a combined place, intent and specialisation search', () => {
    urlSearch.value =
      'canonicalPlaceId=pl-place-01-000000000000000000000011&intent=sell&spec=Residential+Sales&mode=results';

    render(<Agents />);

    expect(
      screen.getByRole('heading', {
        name: 'Find an agent to help you sell your property in Bryanston',
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('agent-result-card')).toHaveLength(1);
    expect(screen.getByText('Jane Agent')).toBeInTheDocument();
    expect(screen.getByTestId('agent-contact-link')).toHaveAttribute(
      'href',
      expect.stringContaining('place=Bryanston'),
    );
  });

  it('view-all transitions to full results and back preserves criteria', () => {
    listResult.current = {
      data: [
        discoveryAgent,
        rentalsAgent,
        { ...discoveryAgent, id: 51, slug: 'agent-51', firstName: 'Extra', lastName: 'One' },
        { ...discoveryAgent, id: 52, slug: 'agent-52', firstName: 'Extra', lastName: 'Two' },
        { ...discoveryAgent, id: 53, slug: 'agent-53', firstName: 'Extra', lastName: 'Three' },
        { ...discoveryAgent, id: 54, slug: 'agent-54', firstName: 'Extra', lastName: 'Four' },
      ],
      isLoading: false,
      isError: false,
      refetch,
    };
    render(<Agents />);

    // Default landing shows a bounded collection of four.
    expect(screen.getAllByTestId('agent-card')).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: /Explore all agents/ }));
    expect(screen.getAllByTestId('agent-result-card')).toHaveLength(6);

    fireEvent.click(screen.getByRole('button', { name: 'Back to Discovery' }));
    expect(
      screen.getByRole('heading', { name: 'Discover property professionals' }),
    ).toBeInTheDocument();
  });

  it('refining specialisation from the preview preserves place and intent', () => {
    urlSearch.value =
      'canonicalPlaceId=pl-place-01-000000000000000000000011&intent=sell&mode=results';

    render(<Agents />);

    // Full results restore from the shared link…
    expect(screen.getAllByTestId('agent-result-card')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Back to Discovery' }));

    // …and the contextual preview still carries place + sell intent,
    // with the specialisation tile refining (not resetting) the search.
    expect(
      screen.getByRole('heading', {
        name: 'Find an agent to help you sell your property in Bryanston',
      }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Residential Sales/ }));
    expect(
      screen.getByRole('heading', {
        name: 'Find an agent to help you sell your property in Bryanston',
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('agent-card')).toHaveLength(1);
  });

  it('caps specialisations at ten with a working view-all expansion', () => {
    listResult.current = {
      data: Array.from({ length: 12 }, (_, index) => ({
        ...discoveryAgent,
        id: 100 + index,
        slug: `spec-agent-${index}`,
        firstName: `Spec${index}`,
        specialization: `Specialism ${String(index).padStart(2, '0')}`,
        areasServed: [
          {
            canonicalPlaceId: `pl-place-01-0000000000000000000000${String(index).padStart(2, '0')}`,
            label: `Area ${index}, Gauteng`,
          },
        ],
      })),
      isLoading: false,
      isError: false,
      refetch,
    };

    render(<Agents />);

    const viewAll = screen.getByRole('button', { name: /View all 12 specializations/ });
    const spec11Tiles = () =>
      screen
        .getAllByRole('button')
        .filter(button => button.textContent?.includes('Specialism 111'));
    expect(spec11Tiles()).toHaveLength(0);

    fireEvent.click(viewAll);

    expect(spec11Tiles().length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Show fewer specializations/ })).toBeInTheDocument();
  });

  it('shows live neighbourhood guides and hides preview-only editorial sections live', () => {
    render(<Agents />);

    expect(
      screen.getByRole('heading', { name: 'Featured neighbourhood guides' }),
    ).toBeInTheDocument();
    expect(document.querySelector('a[href="/gauteng/johannesburg"]')).not.toBeNull();
    expect(screen.queryByRole('heading', { name: 'What local agents are saying' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Agent stories' })).toBeNull();
    expect(
      screen.getByRole('heading', { name: 'How agent discovery works' }),
    ).toBeInTheDocument();
  });

  it('renders labelled sample profiles only in the dev populated preview', () => {
    urlSearch.value = 'preview=populated';

    render(<Agents />);

    expect(screen.getByText(/Development preview — sample agent profiles/)).toBeInTheDocument();
    expect(screen.getAllByTestId('agent-card')).toHaveLength(4);
    expect(screen.queryByText('Sam Renter')).toBeNull();
    // Editorial sections exist only as labelled preview fixtures.
    expect(
      screen.getByRole('heading', { name: 'What local agents are saying' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Agent stories' })).toBeInTheDocument();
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
    // The discovery landing remains available below the serving rail.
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
