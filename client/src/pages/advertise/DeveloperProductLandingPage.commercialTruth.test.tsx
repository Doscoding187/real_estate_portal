import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommercialProduct } from '@/hooks/useCommercialCatalog';
import DeveloperProductLandingPage, {
  DeveloperCommercialLandingPage,
} from './DeveloperProductLandingPage';

const availabilityMock = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useCommercialCatalog', () => ({
  useCommercialCatalog: vi.fn(),
}));

vi.mock('@/hooks/useCommercialProductAvailability', () => ({
  useCommercialProductAvailability: (...args: unknown[]) => availabilityMock(...args),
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

import { useCommercialCatalog } from '@/hooks/useCommercialCatalog';

const useCatalogMock = vi.mocked(useCommercialCatalog);

const developerProduct = {
  productId: 'plan:developer_launch_access',
  productKey: 'developer_launch_access',
  productType: 'subscription',
  name: 'developer_launch_access',
  displayName: 'Developer Launch Access',
  description: 'Paid 90-day Developer Launch Access.',
  audience: 'developer',
  active: true,
  popular: false,
  benefits: [
    'Development portfolio organisation',
    'Structured development inventory',
    'Project-linked enquiries',
    'Developer readiness visibility',
  ],
  limits: { max_active_listings: 0, unlimited_development_portfolio: true },
  entitlements: { unlimited_development_portfolio: true },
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
    basePrice: { amountMinor: 149_900, currency: 'ZAR' },
  },
  promotion: { status: 'not_configured', offer: null },
  action: {
    mode: 'request_invoice',
    target: { kind: 'route', value: '/developer/plans' },
    requiresAuthentication: false,
  },
} as unknown as CommercialProduct;

beforeEach(() => {
  availabilityMock.mockReturnValue({
    isAvailable: false,
    isError: false,
    refetch: vi.fn(),
  });
  useCatalogMock.mockReturnValue({
    data: {
      authority: {
        products: 'canonical_plans',
        entitlements: 'plan_entitlements',
        prices: 'billingFoundationService',
        paidState: 'canonical_subscriptions_and_verified_billing',
      },
      audience: 'developer',
      products: [developerProduct],
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useCommercialCatalog>);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('public Developer product landing page', () => {
  it('shows the approved preparation path while normal runtime commercial activation is disabled', () => {
    render(<DeveloperProductLandingPage />);

    expect(
      screen.getByRole('heading', {
        name: 'Establish your Developer organisation and prepare private projects.',
        level: 1,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Publishing is not open yet')).toBeInTheDocument();
    expect(
      screen.getByText(
        'You can set up your profile and prepare listings privately now. Publishing and paid plans open later.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Prepare private development drafts')).toBeInTheDocument();
    expect(
      screen.getByText('Publishing your developments opens later, after review and approval.'),
    ).toBeInTheDocument();

    // Registration is open: the CTA links to register with the Developer role preselected.
    expect(screen.getAllByTestId('cta-register-role')).toHaveLength(2);
    screen.getAllByRole('link', { name: /Create your Developer account/i }).forEach(link => {
      expect(link).toHaveAttribute('href', '/login?mode=register&role=property_developer');
    });
    expect(screen.queryByTestId('cta-not-open-yet')).not.toBeInTheDocument();

    expect(useCatalogMock).not.toHaveBeenCalled();
  });

  it('does not advertise a paid offer, invoice request, or activation period while activation is disabled', () => {
    render(<DeveloperProductLandingPage />);

    expect(screen.queryByText('R1,499')).not.toBeInTheDocument();
    expect(screen.queryByText(/90 days/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /Request Launch Access invoice/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/manual EFT/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Contact Property Listify/i })[0]).toHaveAttribute(
      'href',
      '/contact',
    );
  });

  it('mounts the paid surface only for the exact Developer Launch Access product', () => {
    availabilityMock.mockReturnValue({
      isAvailable: true,
      isError: false,
      refetch: vi.fn(),
    });

    render(<DeveloperProductLandingPage />);

    expect(availabilityMock).toHaveBeenCalledWith('developer_launch_access');
    expect(screen.getAllByText('Developer Launch Access').length).toBeGreaterThan(0);
    expect(screen.getAllByText('R1,499').length).toBeGreaterThan(0);
    expect(screen.getAllByText('90 days').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/No automatic renewal/i).length).toBeGreaterThan(0);
  });

  it('retains the catalog-driven commercial presentation for a separately enabled runtime', () => {
    render(<DeveloperCommercialLandingPage />);

    expect(
      screen.getByRole('heading', {
        name: 'Run your development portfolio from one connected workspace.',
        level: 1,
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('developer-workspace-preview')).toHaveLength(2);
    expect(screen.getByTestId('developer-operating-model')).toBeInTheDocument();
    expect(screen.getAllByText('Unit types and availability').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Development-linked enquiries').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Readiness and attention').length).toBeGreaterThan(0);
    expect(document.querySelectorAll('#developer-faq details')).toHaveLength(10);
    expect(screen.getByText('How do I pay and when does access begin?')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Explore developments/i })).toHaveAttribute(
      'href',
      '/developer/developments',
    );

    expect(screen.getAllByText('Developer Launch Access').length).toBeGreaterThan(0);
    expect(screen.getAllByText('R1,499').length).toBeGreaterThan(0);
    expect(screen.getAllByText('90 days').length).toBeGreaterThan(0);
    expect(
      screen.getByText(
        /Unlimited legitimate Developer portfolio during the active Launch Access period/i,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Manual EFT · finance-verified activation/i)).toBeInTheDocument();
    expect(screen.getAllByText(/No automatic renewal/i).length).toBeGreaterThan(0);
    const registerCta = screen.getByTestId('cta-register-role');
    expect(
      within(registerCta).getByRole('link', { name: /Create your Developer account/i }),
    ).toHaveAttribute('href', '/login?mode=register&role=property_developer');
    const launchCard = screen.getByTestId('developer-launch-access-card');
    expect(
      within(launchCard).getByRole('link', { name: /Talk to us about listing your development/i }),
    ).toHaveAttribute('href', '/contact');
    expect(screen.queryByText(/Create your owner account/i)).not.toBeInTheDocument();
    expect(
      screen.getAllByRole('link', { name: /Contact Property Listify/i }).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/free trial|Stripe|Coming Soon|waitlist/i)).not.toBeInTheDocument();
    expect(
      screen.getByText('Put the full Developer workspace to work for 90 days.'),
    ).toBeInTheDocument();
  });

  it('keeps catalog-unavailable Launch Access as an intentional assisted path', () => {
    useCatalogMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCommercialCatalog>);

    render(<DeveloperCommercialLandingPage />);

    const card = screen.getByTestId('developer-launch-access-card');
    expect(within(card).getByRole('heading', { name: 'Assisted access path' })).toBeInTheDocument();
    expect(screen.getByText('Manual EFT activation')).toBeInTheDocument();
    expect(screen.getByText('No automatic renewal')).toBeInTheDocument();
    expect(screen.getByText(/catalog details are unavailable/i)).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: /Contact Property Listify/i })).toHaveAttribute(
      'href',
      '/contact',
    );
    expect(screen.queryByText('R1,499')).not.toBeInTheDocument();
    expect(screen.queryByText('90 days')).not.toBeInTheDocument();
    expect(
      screen.getByText(/Put the full Developer workspace to work during a focused launch period/i),
    ).toBeInTheDocument();
  });
});
