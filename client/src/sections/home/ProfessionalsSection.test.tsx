import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { useQuery } = vi.hoisted(() => ({ useQuery: vi.fn() }));

vi.mock('@/lib/trpc', () => ({
  trpc: { agent: { list: { useQuery } } },
}));

import { AgenciesSection, AgentsSection } from './ProfessionalsSection';

function mockAgents(data: unknown[]) {
  useQuery.mockReturnValue({ data, isLoading: false, isError: false });
}

describe('AgentsSection and AgenciesSection (separate client types)', () => {
  beforeEach(() => {
    useQuery.mockReset();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('renders two distinct sections with distinct headings and destinations', () => {
    mockAgents([]);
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
    expect(
      screen.getByText(/Agent profiles will appear here/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Agency profiles will appear here/)).toBeInTheDocument();
    expect(
      screen.getAllByRole('link', { name: /browse agents/i }).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /browse agencies/i }).length).toBeGreaterThan(0);
  });

  it('shows live agent cards from the public directory', () => {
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

  it('shows labelled sample professionals in the dev populated preview only', () => {
    mockAgents([]);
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
