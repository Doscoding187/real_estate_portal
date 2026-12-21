import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommercialProduct } from '@/hooks/useCommercialCatalog';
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

import AgentProductLandingPage, { AgentCommercialLandingPage } from './AgentProductLandingPage';

vi.mock('@/hooks/useCommercialCatalog', () => ({
  useCommercialCatalog: vi.fn(),
}));

vi.mock('@/components/advertise/CommercialLandingNavigation', () => ({
  CommercialLandingNavigation: ({
    items,
    signInHref,
    getStartedHref,
    navigationLabel,
    getStartedLabel,
  }: {
    items: Array<{ label: string; href: string }>;
    signInHref: string;
    getStartedHref: string;
    navigationLabel: string;
    getStartedLabel?: string;
  }) => (
    <header>
      <a href="/">Property Listify</a>
      <nav aria-label={navigationLabel}>
        {items.map(item => (
          <a key={item.label} href={item.href}>
            {item.label}
          </a>
        ))}
        <a href={signInHref}>Sign in</a>
        <a href={getStartedHref}>{getStartedLabel || 'Get started'}</a>
      </nav>
    </header>
  ),
}));

vi.mock('@/components/Footer', () => ({
  Footer: () => <footer>Mock footer</footer>,
}));

vi.mock('@/components/advertise/SEOHead', () => ({
  SEOHead: () => null,
}));

import { useCommercialCatalog } from '@/hooks/useCommercialCatalog';

const useCatalogMock = vi.mocked(useCommercialCatalog);

const agentProduct = {
  productId: 'plan:agent_launch_access',
  productKey: 'agent_launch_access',
  productType: 'subscription',
  name: 'agent_launch_access',
  displayName: 'Agent Launch Access',
  description: 'Paid 90-day Agent Launch Access.',
  audience: 'agent',
  active: true,
  popular: false,
  benefits: [
    'Agent listing management',
    'Lead and enquiry access',
    'Agent profile and directory',
    'Agent analytics and reporting',
    'Commission and earnings tracking',
  ],
  limits: { max_active_listings: 50 },
  entitlements: {
    max_active_listings: 50,
    has_commission_tracking: true,
    has_revenue_dashboard: true,
  },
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
  },
  promotion: { status: 'not_configured', offer: null },
  action: {
    mode: 'request_invoice',
    target: { kind: 'route', value: '/contact' },
    requiresAuthentication: false,
  },
} as unknown as CommercialProduct;

beforeEach(() => {
  commercialActivationMock.mockReturnValue({
    data: {
      enabled: false,
      productAvailability: {
        agent_launch_access: false,
        agency_launch_access: false,
        developer_launch_access: false,
      },
    },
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
      audience: 'agent',
      products: [agentProduct],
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

describe('public Agent product landing page', () => {
  it('shows the approved preparation path while normal runtime commercial activation is disabled', () => {
    render(<AgentProductLandingPage />);

    expect(
      screen.getByRole('heading', {
        name: 'Grow your property business with Property Listify.',
        level: 1,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Publishing is not open yet')).toBeInTheDocument();
    expect(
      screen.getByText(
        'You can set up your Agent account and professional profile. Publishing and paid plans are not open here.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/draft|prepare listings privately/i)).toBeNull();
    expect(screen.getByText('Publishing opens later.')).toBeInTheDocument();

    const preparationLinks = screen.getAllByRole('link', { name: /Set up your agent profile/i });
    expect(preparationLinks).toHaveLength(3);
    preparationLinks.forEach(link => {
      expect(link).toHaveAttribute('href', '/login?mode=register&next=%2Fagent%2Fsetup&role=agent');
    });
    expect(screen.getByRole('link', { name: /Explore public agent profiles/i })).toHaveAttribute(
      'href',
      '/agents',
    );
    expect(screen.getByRole('link', { name: 'Property Listify' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'For Agents' })).toHaveAttribute('href', '#top');
    expect(screen.getByRole('link', { name: 'Client Acquisition' })).toHaveAttribute(
      'href',
      '#clients',
    );
    expect(screen.getByRole('link', { name: 'Workspace' })).toHaveAttribute(
      'href',
      '#agent-workspace',
    );
    expect(screen.getByRole('link', { name: 'Pricing' })).toHaveAttribute('href', '#launch-access');
    expect(screen.getByRole('link', { name: 'FAQs' })).toHaveAttribute('href', '#agent-faq');

    expect(useCatalogMock).not.toHaveBeenCalled();
  });

  it('does not promise drafts when access cannot be checked', () => {
    commercialActivationMock.mockReturnValue({ isError: true, refetch: vi.fn() });
    render(<AgentProductLandingPage />);
    expect(screen.queryByText(/draft|prepare listings privately|R499/i)).toBeNull();
    expect(screen.getByText(/We could not verify the current commercial details/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry availability check/i })).toBeInTheDocument();
  });

  it('shows a neutral loading state without price or paid actions while commercial availability is unresolved', () => {
    commercialActivationMock.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      refetch: vi.fn(),
    });
    render(<AgentProductLandingPage />);

    expect(screen.getByTestId('agent-commercial-availability-loading')).toBeInTheDocument();
    expect(screen.getByTestId('agent-launch-access-loading-card')).toBeInTheDocument();
    expect(screen.queryByText(/R499|90 days/i)).toBeNull();
    expect(screen.queryByRole('link', { name: /Get Agent Launch Access/i })).toBeNull();
    expect(useCatalogMock).not.toHaveBeenCalled();
  });

  it('does not advertise a paid offer, invoice request, or activation period while activation is disabled', () => {
    render(<AgentProductLandingPage />);

    expect(screen.queryByText('R499')).not.toBeInTheDocument();
    expect(screen.queryByText(/90 days/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /Get Agent Launch Access/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Request an invoice/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/manual EFT/i)).not.toBeInTheDocument();
  });

  it('retains the catalog-driven commercial presentation for a separately enabled runtime', () => {
    const { container } = render(<AgentCommercialLandingPage />);

    expect(screen.getByText('Illustrative Agent microsite')).toBeVisible();
    expect(
      container.querySelector('img[src="/images/agent-acquisition/agent-profile-cover.webp"]'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Illustrative Property Listify Agent dashboard preview')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Today at a glance' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Your priorities' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Viewing schedule' })).toBeInTheDocument();
    expect(screen.getByText(/names, counts and appointments are sample data/i)).toBeVisible();
    expect(
      screen.getByText(/owners can find an approved agent profile and ask about selling before a property is listed/i),
    ).toBeVisible();
    expect(
      screen.getByText(/prospective buyers can ask the listing agent about an approved sale property/i),
    ).toBeVisible();
    expect(screen.getByText(/placement and lead volume are not guaranteed/i)).toBeVisible();
    expect(screen.queryByText(/payout state|complete supported Agent workspace/i)).toBeNull();
    expect(screen.getAllByText('R499').length).toBeGreaterThan(0);
    expect(screen.getByText(/After approval, request an invoice and pay by EFT/i)).toBeVisible();
    expect(screen.getAllByText(/select “I’ve paid”/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/uploading payment proof|submit (the payment )?proof/i)).toBeNull();
    expect(screen.getAllByText('90 days').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Active Listings: 50/i).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /Get Agent Launch Access/i })).toHaveAttribute(
      'href',
      '/agent/select-package',
    );
    const accountStartLinks = screen.getAllByRole('link', { name: /Create your Agent account/i });
    expect(accountStartLinks).toHaveLength(2);
    accountStartLinks.forEach(link => {
      expect(link).toHaveAttribute(
        'href',
        '/login?mode=register&next=%2Fagent%2Fselect-package&role=agent',
      );
    });
    expect(screen.getByRole('link', { name: 'Get started for R499' })).toHaveAttribute(
      'href',
      '/login?mode=register&next=%2Fagent%2Fselect-package&role=agent',
    );
  });

  it('uses the effective Agent product decision rather than another product availability', () => {
    commercialActivationMock.mockReturnValue({
      data: {
        enabled: true,
        productAvailability: {
          agent_launch_access: true,
          agency_launch_access: false,
          developer_launch_access: false,
        },
      },
      isError: false,
      refetch: vi.fn(),
    });

    render(<AgentProductLandingPage />);

    expect(screen.getByRole('link', { name: /Get Agent Launch Access/i })).toHaveAttribute(
      'href',
      '/agent/select-package',
    );
  });

  it('keeps the Agent landing in preparation when only another product is available', () => {
    commercialActivationMock.mockReturnValue({
      data: {
        enabled: true,
        productAvailability: {
          agent_launch_access: false,
          agency_launch_access: true,
          developer_launch_access: false,
        },
      },
      isError: false,
      refetch: vi.fn(),
    });

    render(<AgentProductLandingPage />);

    expect(screen.queryByTestId('agent-launch-access-unavailable-card')).not.toBeInTheDocument();
    expect(screen.getByText('Publishing is not open yet')).toBeInTheDocument();
  });

  it('keeps account creation primary when the separately enabled commercial catalog is unavailable', () => {
    useCatalogMock.mockReturnValue({
      data: {
        authority: {
          products: 'canonical_plans',
          entitlements: 'plan_entitlements',
          prices: 'billingFoundationService',
          paidState: 'canonical_subscriptions_and_verified_billing',
        },
        audience: 'agent',
        products: [],
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCommercialCatalog>);

    render(<AgentCommercialLandingPage />);

    const unavailableCard = screen.getByTestId('agent-launch-access-unavailable-card');
    expect(
      within(unavailableCard).getByRole('link', { name: /Create your Agent account/i }),
    ).toHaveAttribute('href', '/login?mode=register&next=%2Fagent%2Fselect-package&role=agent');
    expect(
      within(unavailableCard).getByRole('link', { name: /Contact Property Listify/i }),
    ).toHaveAttribute('href', '/contact');
  });
});
