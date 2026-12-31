import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
    target: { kind: 'route', value: '/agent/select-package' },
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
    expect(screen.getByTestId('agent-launch-access-paused')).toHaveTextContent(
      'Paid access is currently paused',
    );

    const preparationLinks = screen.getAllByRole('link', { name: /Set up your agent profile/i });
    expect(preparationLinks).toHaveLength(1);
    preparationLinks.forEach(link => {
      expect(link).toHaveAttribute('href', '/login?mode=register&next=%2Fagent%2Fsetup&role=agent');
    });
    expect(screen.getByRole('link', { name: /Explore agent profiles/i })).toHaveAttribute(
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

    for (const id of ['top', 'clients', 'agent-workspace', 'launch-access', 'agent-faq']) {
      expect(document.querySelectorAll(`#${id}`), `unique #${id} anchor`).toHaveLength(1);
    }

    expect(useCatalogMock).toHaveBeenCalledWith('agent');
  });

  it('does not promise drafts when access cannot be checked', () => {
    commercialActivationMock.mockReturnValue({ isError: true, refetch: vi.fn() });
    render(<AgentProductLandingPage />);
    expect(screen.queryByText(/draft|prepare listings privately|R499/i)).toBeNull();
    expect(
      screen.getByText(/We could not verify the current offer and included capabilities/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry availability check/i })).toBeInTheDocument();
  });

  it('renders the grouped Agent FAQ collapsed with current pause guidance and official support links', () => {
    render(<AgentProductLandingPage />);

    const faqSection = document.querySelector<HTMLElement>('#agent-faq')!;
    const faq = within(faqSection);
    expect(faq.getByRole('heading', { name: 'Getting started' })).toBeInTheDocument();
    expect(faq.getByRole('heading', { name: 'Growing your business' })).toBeInTheDocument();
    expect(faq.getByRole('heading', { name: 'Pricing and access' })).toBeInTheDocument();
    expect(faq.getByRole('heading', { name: 'Support and our vision' })).toBeInTheDocument();
    expect(faq.getAllByText(/\?/).length).toBeGreaterThanOrEqual(15);

    const disclosureElements = [...faqSection.querySelectorAll('details')];
    expect(disclosureElements).toHaveLength(15);
    expect(disclosureElements.every(disclosure => !disclosure.open)).toBe(true);

    const publishDisclosure = disclosureElements.find(disclosure =>
      disclosure.textContent?.includes('Can I publish a property now?'),
    );
    expect(publishDisclosure).toBeDefined();
    const publishSummary = within(publishDisclosure!).getByText('Can I publish a property now?');
    fireEvent.click(publishSummary);
    expect(publishDisclosure?.open).toBe(true);
    expect(within(publishDisclosure!).getByText(/Paid access is currently paused/)).toBeVisible();

    const noListingsDisclosure = disclosureElements.find(disclosure =>
      disclosure.textContent?.includes('Can I join without any properties to list?'),
    );
    fireEvent.click(
      within(noListingsDisclosure!).getByText('Can I join without any properties to list?'),
    );
    expect(noListingsDisclosure?.open).toBe(true);
    expect(within(noListingsDisclosure!).getByText(/adding your service areas/i)).toBeVisible();
    expect(within(noListingsDisclosure!).queryByText(/specialisations/i)).toBeNull();

    expect(faq.getByRole('link', { name: 'Chat on WhatsApp' })).toHaveAttribute(
      'href',
      'https://wa.me/27640202541',
    );
    expect(faq.getByRole('link', { name: 'Email support' })).toHaveAttribute(
      'href',
      'mailto:support@propertylistifysa.co.za',
    );
  });

  it('preserves the complete square Agent profile artwork and intrinsic layout ratio', () => {
    render(<AgentProductLandingPage />);
    const showcase = screen.getByRole('img', { name: /Thandi Mokoena’s public agent page/ });
    expect(showcase).toHaveAttribute(
      'src',
      '/images/agent-acquisition/thandi-mokoena-property-showcase.webp',
    );
    expect(showcase).toHaveAttribute('width', '1254');
    expect(showcase).toHaveAttribute('height', '1254');
    expect(showcase).toHaveAttribute('loading', 'lazy');
    expect(showcase).toHaveClass('h-auto', 'w-full');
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
    expect(useCatalogMock).toHaveBeenCalledWith('agent');
  });

  it('shows the canonical offer while paused without exposing a paid action', () => {
    render(<AgentProductLandingPage />);

    const propertyMarketing = within(document.querySelector<HTMLElement>('#property-marketing')!);
    expect(propertyMarketing.getByText('Create your listing')).toBeInTheDocument();
    expect(propertyMarketing.getByText('Submit for approval')).toBeInTheDocument();
    expect(propertyMarketing.getByText('Approved listings can appear')).toBeInTheDocument();
    expect(propertyMarketing.getByText('Clients can contact you')).toBeInTheDocument();
    expect(propertyMarketing.queryByText('Share your profile')).not.toBeInTheDocument();
    expect(propertyMarketing.queryByText('Keep the next action visible')).not.toBeInTheDocument();

    expect(screen.getByText('R499')).toBeInTheDocument();
    expect(screen.getByText('once-off for 90 days')).toBeInTheDocument();
    expect(screen.getByText('What’s included')).toBeInTheDocument();
    expect(screen.getAllByText('Up to 50 active sale and rental listings').length).toBeGreaterThan(
      0,
    );
    expect(
      screen.getAllByText('Professional profile and shareable mini-website').length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText('Search visibility for eligible profiles and listings').length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText('Enquiries through eligible listings and profiles').length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText('Lead inbox and contact history').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Follow-up reminders').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Viewing calendar').length).toBeGreaterThan(0);
    expect(screen.getByText('No automatic renewal')).toBeInTheDocument();
    expect(
      screen.getByText('Your 90 days start when we verify your EFT payment.'),
    ).toBeInTheDocument();
    const pausedNotice = screen.getByTestId('agent-launch-access-paused');
    expect(pausedNotice).toBeInTheDocument();
    expect(pausedNotice.querySelector('svg')).toHaveClass('lucide-clock3');
    expect(screen.getByText('What’s included').nextElementSibling).not.toHaveClass('divide-y');
    expect(
      screen.queryByRole('link', { name: /Get Agent Launch Access/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /Request Launch Access invoice/i }),
    ).not.toBeInTheDocument();
  });

  it('keeps paid acquisition paused when the global sales pause overrides product availability', () => {
    commercialActivationMock.mockReturnValue({
      data: {
        enabled: true,
        salesPaused: true,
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

    expect(screen.getByTestId('agent-launch-access-paused')).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /Get Agent Launch Access/i }),
    ).not.toBeInTheDocument();
    const profileSetupLinks = screen.getAllByRole('link', { name: /Set up your agent profile/i });
    expect(profileSetupLinks).toHaveLength(1);
    profileSetupLinks.forEach(link =>
      expect(link).toHaveAttribute('href', '/login?mode=register&next=%2Fagent%2Fsetup&role=agent'),
    );
  });

  it('fails closed when catalogue benefits or the listing limit are missing', () => {
    const incompleteProduct = { ...agentProduct, benefits: [] } as unknown as CommercialProduct;
    useCatalogMock.mockReturnValue({
      data: {
        authority: {
          products: 'canonical_plans',
          entitlements: 'plan_entitlements',
          prices: 'billingFoundationService',
          paidState: 'canonical_subscriptions_and_verified_billing',
        },
        audience: 'agent',
        products: [incompleteProduct],
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCommercialCatalog>);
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

    expect(screen.getByTestId('agent-launch-access-unavailable-card')).toHaveTextContent(
      /current catalogue does not contain the verified Agent capabilities/,
    );
    expect(
      screen.queryByRole('link', { name: /Get Agent Launch Access/i }),
    ).not.toBeInTheDocument();
  });

  it('retains the catalog-driven commercial presentation for a separately enabled runtime', () => {
    const { container } = render(<AgentCommercialLandingPage />);

    expect(
      container.querySelector(
        'img[src="/images/agent-acquisition/thandi-mokoena-property-showcase.webp"]',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('Illustrative Property Listify Agent dashboard preview'),
    ).toBeVisible();
    expect(screen.getByRole('region', { name: 'Today at a glance' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Your priorities' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Viewing schedule' })).toBeInTheDocument();
    expect(screen.getByText(/Illustrative workspace with sample data/i)).toBeVisible();
    const acquisition = within(container.querySelector<HTMLElement>('#clients')!);
    expect(
      acquisition.getByText(/let buyers and tenants enquire about your approved listings/i),
    ).toBeVisible();
    expect(acquisition.queryByText(/illustrations show sample data/i)).toBeNull();
    expect(
      acquisition.queryByText(/connect your public profile and approved listings/i),
    ).toBeNull();
    expect(acquisition.getAllByRole('article')).toHaveLength(4);
    expect(acquisition.getByRole('link', { name: 'List a property' })).toHaveAttribute(
      'href',
      '/listings/create',
    );
    expect(acquisition.getByRole('link', { name: 'Create your profile' })).toHaveAttribute(
      'href',
      '/login?mode=register&next=%2Fagent%2Fsetup&role=agent',
    );
    expect(
      acquisition.getByRole('link', { name: 'Explore marketing opportunities' }),
    ).toHaveAttribute('href', '/agent/marketing');
    expect(acquisition.getByRole('link', { name: 'Explore lead management' })).toHaveAttribute(
      'href',
      '/agent/leads',
    );
    expect(screen.queryByText(/payout state|complete supported Agent workspace/i)).toBeNull();
    expect(screen.getAllByText('R499').length).toBeGreaterThan(0);
    expect(screen.getByText(/Once approved, request an invoice and pay by EFT/i)).toBeVisible();
    expect(screen.queryByText(/uploading payment proof|submit (the payment )?proof/i)).toBeNull();
    expect(screen.getAllByText('90 days').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Up to 50 active sale and rental listings').length).toBeGreaterThan(
      0,
    );
    expect(screen.queryByText('Agent analytics and reporting')).not.toBeInTheDocument();
    expect(screen.queryByText('Commission and earnings tracking')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Get Agent Launch Access/i })).toHaveAttribute(
      'href',
      '/agent/select-package',
    );
    const openFaqSection = container.querySelector<HTMLElement>('#agent-faq')!;
    const openFaqDetails = [...openFaqSection.querySelectorAll('details')];
    expect(openFaqDetails).toHaveLength(15);
    const openPriceAnswer = openFaqDetails.find(detail =>
      detail.textContent?.includes('How much does it cost, and how do I pay?'),
    );
    fireEvent.click(within(openPriceAnswer!).getByText('How much does it cost, and how do I pay?'));
    expect(openPriceAnswer?.open).toBe(true);
    expect(within(openPriceAnswer!).getByText(/R499 once-off for 90 days/)).toBeVisible();
    const openPublicationAnswer = openFaqDetails.find(detail =>
      detail.textContent?.includes('Can I publish a property now?'),
    );
    fireEvent.click(within(openPublicationAnswer!).getByText('Can I publish a property now?'));
    expect(openPublicationAnswer?.open).toBe(true);
    expect(within(openPublicationAnswer!).getByText(/placement is not guaranteed/i)).toBeVisible();
    const accountStartLinks = screen.getAllByRole('link', { name: /Create your Agent account/i });
    expect(accountStartLinks).toHaveLength(1);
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
