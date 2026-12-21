import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { searchMock, setLocationMock } = vi.hoisted(() => ({
  searchMock: vi.fn(() => ''),
  setLocationMock: vi.fn(),
}));

vi.mock('wouter', () => ({
  useLocation: () => ['/login', setLocationMock],
  useSearch: () => searchMock(),
}));

vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
  ApiError: class ApiError extends Error {
    status: number;
    body: unknown;
    constructor(message: string, status: number, body?: unknown) {
      super(message);
      this.status = status;
      this.body = body;
    }
  },
}));

vi.mock('@/hooks/useCommercialCatalog', () => ({
  useCommercialCatalog: () => ({
    data: {
      products: [
        {
          productKey: 'agent_launch_access',
          pricing: {
            mode: 'fixed',
            basePrice: { amountMinor: 49900, currency: 'ZAR' },
            billingInterval: 'once',
          },
          term: { kind: 'paid_launch_access', durationDays: 90, autoRenews: false },
        },
      ],
    },
    isLoading: false,
    isError: false,
  }),
}));
vi.mock('@/hooks/useCommercialProductAvailability', () => ({
  useCommercialProductAvailability: () => ({ isAvailable: true, isLoading: false, isError: false }),
}));

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    message: vi.fn(),
  },
}));

import Login from '../Login';

describe('Login register role preselection', () => {
  beforeEach(() => {
    searchMock.mockReturnValue('');
  });

  it('preselects the Agency role for the agency commercial entry link', () => {
    searchMock.mockReturnValue('?mode=register&role=agency_admin&next=%2Fagency%2Fsetup');
    render(<Login />);

    expect(screen.getByText('Owner name')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Choose your role/i })).not.toBeInTheDocument();
  });

  it('preselects the Developer role for the developer entry link', () => {
    searchMock.mockReturnValue('?mode=register&role=property_developer');
    render(<Login />);

    expect(screen.getByText('Your name')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Choose your role/i })).not.toBeInTheDocument();
  });

  it('preselects other available roles passed through the role parameter', () => {
    searchMock.mockReturnValue('?mode=register&role=agent');
    render(<Login />);

    expect(screen.getByText('Phone number')).toBeInTheDocument();
    expect(screen.queryByLabelText('Owner name')).not.toBeInTheDocument();
  });

  it('keeps the canonical agent offer and assisted activation journey visible during registration', () => {
    searchMock.mockReturnValue('?mode=register&role=agent&next=%2Fagent%2Fselect-package');
    render(<Login />);

    expect(screen.getByTestId('agent-registration-context')).toHaveTextContent('R499');
    expect(screen.getByTestId('agent-registration-context')).toHaveTextContent('90 days');
    expect(
      screen.getByText(/No payment is taken when you create your account/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Review Agent Launch Access details/i }),
    ).toHaveAttribute('href', '/advertise/sell/agents#launch-access');
  });

  it('keeps the neutral role chooser as the default register entry without a role parameter', () => {
    searchMock.mockReturnValue('?mode=register');
    render(<Login />);

    expect(screen.getByRole('heading', { name: /Choose your role/i })).toBeInTheDocument();
    expect(screen.getAllByText('Buyer / User').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Real Estate Agent').length).toBeGreaterThan(0);
    expect(screen.queryByText('Full name')).not.toBeInTheDocument();
  });

  it('ignores unknown or unavailable role parameters and keeps the neutral chooser', () => {
    searchMock.mockReturnValue('?mode=register&role=super_admin');
    render(<Login />);

    expect(screen.getByRole('heading', { name: /Choose your role/i })).toBeInTheDocument();
    expect(screen.getAllByText('Buyer / User').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Real Estate Agent').length).toBeGreaterThan(0);
    expect(screen.queryByText('Full name')).not.toBeInTheDocument();
  });
});
