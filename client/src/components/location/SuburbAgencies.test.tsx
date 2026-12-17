import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { agencyQuery, refetchAgencies } = vi.hoisted(() => ({
  agencyQuery: {
    current: {
      data: [] as Array<Record<string, unknown>> | undefined,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    },
  },
  refetchAgencies: vi.fn(),
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    agency: {
      listPublic: { useQuery: () => agencyQuery.current },
    },
  },
}));

vi.mock('wouter', () => ({
  Link: ({
    children,
    href,
    ...rest
  }: { children: ReactNode; href: string } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { SuburbAgencies } from './SuburbAgencies';

const agency = {
  id: 44,
  slug: 'northline-realty',
  name: 'Northline Realty',
  logoUrl: null,
  agentCount: 2,
  coverageSource: 'agency_declared',
};

describe('SuburbAgencies', () => {
  beforeEach(() => {
    refetchAgencies.mockReset();
    agencyQuery.current = {
      data: [agency],
      isLoading: false,
      isError: false,
      refetch: refetchAgencies,
    };
  });

  afterEach(() => cleanup());

  it('renders canonical agency links instead of grouped names for a suburb', () => {
    render(<SuburbAgencies canonicalPlaceId="pl-place-01-abc" suburbName="Sandton" />);

    expect(screen.getByRole('heading', { name: 'Agencies serving Sandton' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Northline Realty' })).toHaveAttribute(
      'href',
      '/agencies/northline-realty',
    );
    expect(screen.getByText(/agency-declared service area/)).toBeInTheDocument();
  });

  it('shows an honest empty state when no eligible agency covers the suburb', () => {
    agencyQuery.current = {
      data: [],
      isLoading: false,
      isError: false,
      refetch: refetchAgencies,
    };
    render(<SuburbAgencies canonicalPlaceId="pl-place-01-abc" suburbName="Sandton" />);
    expect(screen.getByText(/No verified agency currently covers Sandton/)).toBeInTheDocument();
  });

  it('shows a distinct failure state with retry instead of claiming no coverage', () => {
    agencyQuery.current = {
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: refetchAgencies,
    };
    render(<SuburbAgencies canonicalPlaceId="pl-place-01-abc" suburbName="Sandton" />);

    expect(screen.getByRole('alert').textContent).toContain(
      'Agencies serving Sandton could not be loaded right now',
    );
    expect(screen.queryByText(/No verified agency currently covers/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetchAgencies).toHaveBeenCalledTimes(1);
  });

  it('shows a loading status while agency recommendations are pending', () => {
    agencyQuery.current = {
      data: undefined,
      isLoading: true,
      isError: false,
      refetch: refetchAgencies,
    };
    render(<SuburbAgencies canonicalPlaceId="pl-place-01-abc" suburbName="Sandton" />);
    expect(screen.getByRole('status').textContent).toContain('Loading agencies serving Sandton');
  });
});
