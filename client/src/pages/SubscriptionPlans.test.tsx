import type { ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CommercialProduct } from '@/hooks/useCommercialCatalog';

const { catalogMock, setLocationMock } = vi.hoisted(() => ({
  catalogMock: vi.fn(),
  setLocationMock: vi.fn(),
}));

vi.mock('wouter', () => ({
  useLocation: () => ['/subscription-plans', setLocationMock],
}));

vi.mock('@/hooks/useCommercialCatalog', () => ({
  useCommercialCatalog: (...args: unknown[]) => catalogMock(...args),
}));

vi.mock('@/layouts/HomeLayout', () => ({
  HomeLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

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



import SubscriptionPlans, { CommercialSubscriptionPlans } from './SubscriptionPlans';

const agentLaunchAccess = {
  productId: 'plan:agent_launch_access',
  productKey: 'agent_launch_access',
  productType: 'subscription',
  source: { authority: 'canonical_plans', planId: 42, planKey: 'agent_launch_access' },
  name: 'agent_launch_access',
  displayName: 'Agent Launch Access',
  description: 'Manage your profile, listings and enquiries.',
  audience: 'agent',
  active: true,
  popular: false,
  benefits: ['Professional profile'],
  limits: { max_active_listings: 50 },
  entitlements: { max_active_listings: 50 },
  trial: { days: 0, available: false },
  term: {
    kind: 'paid_launch_access',
    durationDays: 90,
    requiresVerifiedPayment: true,
    autoRenews: false,
  },
  pricing: {
    mode: 'fixed',
    currency: 'ZAR',
    billingInterval: 'once',
    basePrice: { amountMinor: 49_900, currency: 'ZAR' },
    monthly: null,
    annual: null,
    taxTreatment: 'not_configured',
    displayIncludesVat: null,
    priceSource: 'canonical_plans_and_billing_calculation',
    unavailableReason: null,
  },
  promotion: { status: 'not_configured', offer: null, reason: 'No offer configured.' },
  action: {
    mode: 'request_invoice',
    target: { kind: 'route', value: '/agent/select-package' },
    requiresAuthentication: false,
    reason: 'Canonical agent onboarding route.',
  },
} as CommercialProduct;

describe('SubscriptionPlans preparation-only onboarding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPreparationActivation();
    catalogMock.mockReturnValue({
      data: { products: [agentLaunchAccess] },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
  });

  it('shows only role-specific preparation paths without loading public commercial products', () => {
    render(<SubscriptionPlans />);

    expect(screen.getByTestId('subscription-plans-preparation')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        name: 'Prepare your Property Listify workspace before commercial activation.',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Preparation-only onboarding')).toBeInTheDocument();
    expect(screen.queryByText('Agent Launch Access')).not.toBeInTheDocument();
    expect(screen.queryByText('R499')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /invoice/i })).not.toBeInTheDocument();
    expect(catalogMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Start Agent preparation' }));

    expect(setLocationMock).toHaveBeenCalledWith('/advertise/sell/agents');
  });

  it('removes the preparation notice when agent sales are enabled', () => {
    commercialActivationMock.mockReturnValue({
      data: { enabled: true, productAvailability: { agent_launch_access: true } },
    });
    render(<SubscriptionPlans />);
    expect(screen.getByText('Agent Launch Access')).toBeInTheDocument();
    expect(screen.queryByText('Preparation-only onboarding')).toBeNull();
  });

  it('retains the catalog presentation for a separately enabled commercial runtime', () => {
    render(<CommercialSubscriptionPlans />);

    expect(screen.getByRole('heading', { name: 'Commercial products' })).toBeInTheDocument();
    expect(screen.getByText('Agent Launch Access')).toBeInTheDocument();
    expect(catalogMock).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Prepare workspace' }));

    expect(setLocationMock).toHaveBeenCalledWith('/agent/select-package');
  });
});
