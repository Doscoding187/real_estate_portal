import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { agentListQuery, agencyListPublicQuery, refetchAgencies } = vi.hoisted(() => ({
  agentListQuery: vi.fn(),
  agencyListPublicQuery: vi.fn(),
  refetchAgencies: vi.fn(),
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    agent: { list: { useQuery: agentListQuery } },
    agency: { listPublic: { useQuery: agencyListPublicQuery } },
  },
}));

import { AgenciesSection, AgentsSection } from './ProfessionalsSection';
import { rotateAgenciesFairly } from '@/lib/agencyDiscovery';

function mockAgents(data: unknown[]) {
  agentListQuery.mockReturnValue({ data, isLoading: false, isError: false });
}

function mockAgencies(data: unknown[], flags: { isLoading?: boolean; isError?: boolean } = {}) {
  agencyListPublicQuery.mockReturnValue({
    data,
    isLoading: flags.isLoading ?? false,
    isError: flags.isError ?? false,
    refetch: refetchAgencies,
  });
}

describe('AgentsSection and AgenciesSection (separate client types)', () => {
  beforeEach(() => {
    agentListQuery.mockReset();
    agencyListPublicQuery.mockReset();
    refetchAgencies.mockReset();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('renders two distinct sections with distinct headings and destinations', () => {
    mockAgents([]);
    mockAgencies([]);
    render(
      <>
        <AgentsSection selectedProvince="Gauteng" />
        <AgenciesSection selectedProvince="Gauteng" />
      </>,
    );

    expect(
      screen.getByRole('heading', { level: 2, name: 'Estate agents serving Gauteng' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Agencies in Gauteng' }),
    ).toBeInTheDocument();
    // Live empty states stay honest and point at the real directories.
    expect(screen.getByText(/Agent profiles will appear here/)).toBeInTheDocument();
    expect(screen.getByText(/Agency profiles will appear here/)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /browse agents/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /browse agencies/i }).length).toBeGreaterThan(0);
  });

  it('shows live agent cards from the public directory', () => {
    mockAgencies([]);
    mockAgents([
      {
        id: 7,
        slug: 'thandi-mokoena',
        firstName: 'Thandi',
        lastName: 'Mokoena',
        displayName: null,
        specialization: 'Residential sales',
        profileImage: null,
        yearsExperience: 8,
        areasServed: [{ label: 'Sandton, Johannesburg' }],
      },
    ]);

    render(<AgentsSection selectedProvince="Gauteng" />);

    expect(screen.getByText('Thandi Mokoena')).toBeInTheDocument();
    expect(screen.getByText('Residential sales')).toBeInTheDocument();
    // Agents present by company/experience, not office location.
    expect(screen.queryByText('Sandton, Johannesburg')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /view profile/i })).toHaveAttribute(
      'href',
      '/agents/thandi-mokoena',
    );
  });

  it('shows live agency cards from the public agency directory and links to storefronts', () => {
    mockAgents([]);
    mockAgencies([
      {
        id: 42,
        slug: 'northline-realty',
        name: 'Northline Realty',
        description: null,
        logoUrl: null,
        city: 'Johannesburg',
        province: 'Gauteng',
        isVerified: 1,
        acceptingEnquiries: true,
        agentCount: 3,
        coverageAreas: [{ canonicalPlaceId: 'pl-place-01-abc', label: 'Sandton, Johannesburg' }],
      },
    ]);

    render(<AgenciesSection selectedProvince="Gauteng" />);

    expect(screen.getByText('Northline Realty')).toBeInTheDocument();
    expect(screen.getByText('Sandton')).toBeInTheDocument();
    expect(screen.getByText('Listed agents')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /view agency/i })).toHaveAttribute(
      'href',
      '/agencies/northline-realty',
    );
    expect(agencyListPublicQuery).toHaveBeenCalledWith(
      expect.objectContaining({ canonicalPlaceId: expect.any(String) }),
      expect.objectContaining({ enabled: true }),
    );
  });

  it('shows an honest homepage agency failure state with a retry action', () => {
    mockAgents([]);
    mockAgencies([], { isError: true });
    render(<AgenciesSection selectedProvince="Gauteng" />);

    expect(screen.getByRole('alert').textContent).toContain(
      'Agency profiles could not be loaded right now',
    );
    expect(screen.queryByText(/Agency profiles will appear here/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetchAgencies).toHaveBeenCalledTimes(1);
  });

  it('uses the shared fair daily rotation for homepage agency cards', () => {
    mockAgents([]);
    const fiveAgencies = [1, 2, 3, 4, 5].map(id => ({
      id,
      slug: `agency-${id}`,
      name: `Agency ${id}`,
      description: null,
      logoUrl: null,
      city: 'Johannesburg',
      province: 'Gauteng',
      isVerified: 1,
      acceptingEnquiries: true,
      agentCount: id,
      coverageAreas: [],
      services: [],
      propertySpecialisations: [],
    }));
    mockAgencies(fiveAgencies);
    render(<AgenciesSection selectedProvince="Gauteng" />);

    const expectedOrder = rotateAgenciesFairly(fiveAgencies)
      .slice(0, 4)
      .map(agency => `/agencies/${agency.slug}`);
    const renderedOrder = screen
      .getAllByRole('link', { name: /view agency/i })
      .map(link => link.getAttribute('href'));
    expect(renderedOrder).toEqual(expectedOrder);
  });

  it('shows labelled sample professionals in the dev populated preview only', () => {
    mockAgents([]);
    mockAgencies([]);
    window.history.replaceState({}, '', '/?preview=populated');

    render(
      <>
        <AgentsSection selectedProvince="Gauteng" />
        <AgenciesSection selectedProvince="Gauteng" />
      </>,
    );

    expect(screen.getByTestId('home-agents-grid')).toBeInTheDocument();
    expect(screen.getByTestId('home-agencies-grid')).toBeInTheDocument();
    expect(screen.getByText('Thandi Sample')).toBeInTheDocument();
    expect(screen.getAllByText('Sample Realty Group').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Preview data').length).toBeGreaterThan(0);
  });
});
