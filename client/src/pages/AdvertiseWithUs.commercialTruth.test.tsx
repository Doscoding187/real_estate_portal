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



import AdvertiseWithUs from './AdvertiseWithUs';

vi.mock('@/hooks/useAdvertiseAnalytics', () => ({
  useAdvertiseAnalytics: vi.fn(),
}));

vi.mock('@/hooks/useCommercialCatalog', () => ({
  useCommercialCatalog: vi.fn(),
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

import { useCommercialCatalog } from '@/hooks/useCommercialCatalog';

beforeEach(() => {
  mockPreparationActivation();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('public advertise entry', () => {
  it('shows only the available preparation paths while commercial activation is disabled', () => {
    render(<AdvertiseWithUs />);

    expect(screen.getByTestId('advertise-preparation-page')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        name: 'Set up your Property Listify workspace now. Publishing opens soon.',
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
      screen.getByText(/does not start a payment, grant a paid plan, or make anything public/i),
    ).toBeInTheDocument();
    expect(useCommercialCatalog).not.toHaveBeenCalled();
  });

  it('does not advertise paid terms, invoice handling, or manual EFT while activation is disabled', () => {
    render(<AdvertiseWithUs />);

    expect(screen.queryByText(/90-Day Launch Access/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Manual EFT/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Finance-verified activation/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Request Launch Access invoice/i)).not.toBeInTheDocument();
  });
});
