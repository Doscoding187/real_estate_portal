import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { commercialActivationMock } = vi.hoisted(() => ({
  commercialActivationMock: vi.fn(),
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    billing: {
      commercialActivation: {
        useQuery: (...args: unknown[]) => commercialActivationMock(...args),
      },
    },
  },
}));

function mockPreparationActivation() {
commercialActivationMock.mockReturnValue({
  data: {
    mode: 'preparation_only',
    enabled: false,
    enabledProductKeys: [],
    productAvailability: {
      agent_launch_access: false,
      agency_launch_access: false,
      developer_launch_access: false,
    },
    locationBillboardEnabled: false,
    salesPaused: false,
    message: 'Commercial activation is not available yet.',
  },
  isError: false,
  refetch: vi.fn(),
});
}



import AdvertiseSellPage from './AdvertiseSellPage';

vi.mock('wouter', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('@/components/EnhancedNavbar', () => ({
  EnhancedNavbar: () => <nav aria-label="Mock navigation" />,
}));

vi.mock('@/components/Footer', () => ({
  Footer: () => <footer>Mock footer</footer>,
}));

vi.mock('@/components/advertise/SEOHead', () => ({
  SEOHead: () => null,
}));

vi.mock('@/components/advertise/VisualPathCard', () => ({
  VisualPathCard: ({ href, ctaText }: { href: string; ctaText: string }) => (
    <a href={href}>{ctaText}</a>
  ),
}));

beforeEach(() => {
  mockPreparationActivation();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('public role-path chooser', () => {
  it('routes every role to preparation rather than a paid commercial path while activation is disabled', () => {
    render(<AdvertiseSellPage />);

    expect(
      screen.getByRole('heading', {
        name: 'Choose your role',
        level: 1,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Publishing is not open yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Set up your agent profile' })).toHaveAttribute(
      'href',
      '/advertise/sell/agents',
    );
    expect(screen.getByRole('link', { name: 'See agency details' })).toHaveAttribute(
      'href',
      '/advertise/sell/agencies',
    );
    expect(screen.getByRole('link', { name: 'See developer details' })).toHaveAttribute(
      'href',
      '/advertise/sell/developers',
    );
    expect(
      screen.getByText(/Publishing and paid plans are not open yet, and will need approval/i),
    ).toBeInTheDocument();
  });

  it('does not advertise a paid term or invoice path while activation is disabled', () => {
    render(<AdvertiseSellPage />);

    expect(screen.queryByText(/Choose Your Launch Access/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Manual EFT/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Request Launch Access invoice/i)).not.toBeInTheDocument();
  });
});
