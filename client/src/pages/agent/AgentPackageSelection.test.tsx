import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommercialProduct } from '@/hooks/useCommercialCatalog';

const {
  apiFetchMock,
  agentWorkspaceMock,
  catalogMock,
  commercialActivationMock,
  setLocationMock,
  submitProofMock,
  useAuthMock,
} = vi.hoisted(() => ({
  apiFetchMock: vi.fn(),
  agentWorkspaceMock: vi.fn(),
  catalogMock: vi.fn(),
  commercialActivationMock: vi.fn(),
  setLocationMock: vi.fn(),
  submitProofMock: vi.fn(),
  useAuthMock: vi.fn(),
}));

vi.mock('@/_core/hooks/useAuth', () => ({
  useAuth: (...args: unknown[]) => useAuthMock(...args),
}));

vi.mock('wouter', () => ({
  useLocation: () => ['/agent/select-package', setLocationMock],
  useSearch: () => '',
}));

vi.mock('@/hooks/useCommercialCatalog', () => ({
  useCommercialCatalog: (...args: unknown[]) => catalogMock(...args),
}));

vi.mock('@/lib/api', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    billing: {
      commercialActivation: {
        useQuery: (...args: unknown[]) => commercialActivationMock(...args),
      },
      agentWorkspace: {
        useQuery: (...args: unknown[]) => agentWorkspaceMock(...args),
      },
      submitLaunchAccessPaymentNotice: {
        useMutation: (...args: unknown[]) => submitProofMock(...args),
      },
    },
  },
}));

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
  },
}));

import AgentPackageSelection, { CommercialAgentPackageSelection } from './AgentPackageSelection';

const product = {
  productId: 'plan:agent_launch_access',
  productKey: 'agent_launch_access',
  displayName: 'Agent Launch Access',
  audience: 'agent',
  benefits: ['Listing creation and management'],
  limits: { max_active_listings: 50 },
  entitlements: { max_active_listings: 50 },
  term: {
    kind: 'paid_launch_access',
    durationDays: 90,
    autoRenews: false,
  },
  pricing: {
    mode: 'fixed',
    billingInterval: 'once',
    basePrice: { amountMinor: 49900, currency: 'ZAR' },
  },
  action: {
    mode: 'request_invoice',
    target: { kind: 'route', value: '/contact' },
  },
  source: { authority: 'canonical_plans', planId: 42, planKey: 'agent_launch_access' },
} as unknown as CommercialProduct;

const PREP_ONLY_MESSAGE =
  'Invoice requests is unavailable while Property Listify is in preparation-only onboarding. Commercial activation is not available yet. Complete your profile and prepare private drafts; publishing becomes available after approved commercial activation.';
const NO_PRODUCT_MESSAGE =
  'Invoice requests requires an approved persisted Paid MVP product and matching owner.';

const invoice = {
  id: 77,
  invoiceNumber: 'PLI-AGENT-77',
  paymentReference: 'PLAG77-TEST',
  amountDue: 49900,
  amountPaid: 0,
  status: 'issued',
  commercialTermKind: 'paid_launch_access',
};

beforeEach(() => {
  vi.clearAllMocks();
  useAuthMock.mockReturnValue({
    user: { id: 7, role: 'agent', name: 'Test payer' },
    loading: false,
  });
  catalogMock.mockReturnValue({
    data: { products: [product] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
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
  agentWorkspaceMock.mockReturnValue({
    data: {
      activeInvoice: null,
      bankDetails: {
        accountName: 'Property Listify Test',
        bankName: 'Local Test Bank',
        accountNumber: '0000000000',
        branchCode: '000000',
        configurationMessage: null,
      },
      proofStorage: { configured: true },
    },
    isLoading: false,
    refetch: vi.fn().mockResolvedValue(undefined),
  });
  submitProofMock.mockReturnValue({
    mutateAsync: vi.fn(),
    isPending: false,
  });
  apiFetchMock.mockImplementation((endpoint: string) => {
    if (endpoint === '/auth/registration-legal')
      return Promise.resolve({
        bundleId: 'synthetic-paid-test',
        terms: { version: 'test-terms' },
        privacy: { version: 'test-privacy' },
      });
    if (endpoint === '/agent/onboarding-status') {
      return Promise.resolve({
        packageSelected: false,
        onboardingComplete: false,
        onboardingStep: 0,
        dashboardUnlocked: false,
        fullFeaturesUnlocked: false,
        approvalStatus: 'approved',
        recommendedNextStep: 'select_package',
        subscriptionTier: 'unassigned',
        subscriptionStatus: 'expired',
        trialStartedAt: null,
        trialEndsAt: null,
      });
    }
    return Promise.resolve({
      ownerType: 'agent',
      ownerId: 7,
      invoice,
      paymentReference: invoice.paymentReference,
      reused: false,
      bankDetails: {
        accountName: 'Property Listify Test',
        bankName: 'Local Test Bank',
        accountNumber: '0000000000',
        branchCode: '000000',
        configurationMessage: null,
      },
    });
  });
});

describe('Agent pre-payment preparation', () => {
  it.each([
    ['pending', 'submitted', 'View approval status', '/agent/dashboard'],
    ['rejected', 'corrections', 'Correct profile', '/agent/setup'],
    ['pending', 'ready', 'Review and submit', '/agent/setup'],
  ])('withholds checkout for %s %s despite a stale purchase step', async (approvalStatus, reviewState, label, href) => {
    const base = apiFetchMock.getMockImplementation()!;
    apiFetchMock.mockImplementation((endpoint: string, ...rest: unknown[]) =>
      endpoint === '/agent/onboarding-status'
        ? Promise.resolve({ approvalStatus, reviewState, recommendedNextStep: 'select_package' })
        : base(endpoint, ...rest),
    );
    render(<CommercialAgentPackageSelection agentLaunchAccessAvailable />);
    fireEvent.click(await screen.findByRole('button', { name: label }));
    expect(setLocationMock).toHaveBeenCalledWith(href);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Get Agent Launch Access/ })).toBeNull();
    expect(apiFetchMock.mock.calls.some(([path]) => path === '/agent/request-launch-access-invoice')).toBe(false);
  });

  it('keeps the issued invoice payable while the profile awaits approval', async () => {
    const base = apiFetchMock.getMockImplementation()!;
    apiFetchMock.mockImplementation((endpoint: string, ...rest: unknown[]) =>
      endpoint === '/agent/onboarding-status'
        ? Promise.resolve({ approvalStatus: 'pending', reviewState: 'submitted', recommendedNextStep: 'await_profile_approval' })
        : base(endpoint, ...rest),
    );
    const workspace = agentWorkspaceMock();
    agentWorkspaceMock.mockReturnValue({ ...workspace, data: { ...workspace.data, activeInvoice: invoice } });
    render(<CommercialAgentPackageSelection agentLaunchAccessAvailable />);
    expect(await screen.findByTestId('payment-reference')).toHaveTextContent(invoice.paymentReference);
    expect(screen.getByRole('button', { name: 'I’ve paid' })).toBeEnabled();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(setLocationMock).not.toHaveBeenCalled();
  });

  it('sends the exact legal bundle and displayed quote only after explicit purchase acceptance', async () => {
    render(<CommercialAgentPackageSelection agentLaunchAccessAvailable />);
    const checkbox = await screen.findByRole('checkbox');
    const request = screen.getByRole('button', { name: /Get Agent Launch Access/i });
    expect(request).toBeDisabled();
    fireEvent.click(checkbox);
    fireEvent.click(request);
    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(
        '/agent/request-launch-access-invoice',
        expect.objectContaining({
          body: JSON.stringify({
            planId: 42,
            legalAcceptance: {
              bundleId: 'synthetic-paid-test',
              termsAccepted: true,
              purchaseAccepted: true,
              quote: { planId: 42, amountDue: 49900, currency: 'ZAR' },
            },
          }),
        }),
      ),
    );
  });
  it('shows a friendly closed notice, not HTTP 409, when paid purchases are closed', async () => {
    const toastModule = await import('sonner');
    const base = apiFetchMock.getMockImplementation()!;
    apiFetchMock.mockImplementation((endpoint: string, ...rest: unknown[]) => {
      if (endpoint === '/agent/request-launch-access-invoice') {
        return Promise.reject(
          Object.assign(new Error(PREP_ONLY_MESSAGE), {
            status: 409,
          }),
        );
      }
      return base(endpoint, ...rest);
    });
    render(<CommercialAgentPackageSelection agentLaunchAccessAvailable />);
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Get Agent Launch Access/i }));
    await waitFor(() => expect(toastModule.toast.info).toHaveBeenCalled());
    const message = String((toastModule.toast.info as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(message).toContain('not open for your account yet');
    expect(message).toContain('support@propertylistifysa.co.za');
    expect(message).not.toMatch(/HTTP 409/);
    expect(toastModule.toast.error).not.toHaveBeenCalled();
  });

  it.each([
    ['preparation-only', PREP_ONLY_MESSAGE],
    ['no approved product', NO_PRODUCT_MESSAGE],
  ])('shows the info toast and refetches for the exact closed message (%s)', async (_l, msg) => {
    const toastModule = await import('sonner');
    const base = apiFetchMock.getMockImplementation()!;
    apiFetchMock.mockImplementation((endpoint: string, ...rest: unknown[]) => {
      if (endpoint === '/agent/request-launch-access-invoice') {
        return Promise.reject(Object.assign(new Error(msg), { status: 409 }));
      }
      return base(endpoint, ...rest);
    });
    render(<CommercialAgentPackageSelection agentLaunchAccessAvailable />);
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Get Agent Launch Access/i }));
    await waitFor(() => expect(toastModule.toast.info).toHaveBeenCalled());
    expect(toastModule.toast.error).not.toHaveBeenCalled();
    expect(agentWorkspaceMock.mock.results[0].value.refetch).toHaveBeenCalled();
  });

  it.each([
    'A previous invoice is closed; the price changed.',
    'Account admitted elsewhere',
  ])('shows the server message and refetches for a generic 409 (%s)', async msg => {
    const toastModule = await import('sonner');
    const base = apiFetchMock.getMockImplementation()!;
    apiFetchMock.mockImplementation((endpoint: string, ...rest: unknown[]) => {
      if (endpoint === '/agent/request-launch-access-invoice') {
        return Promise.reject(Object.assign(new Error(msg), { status: 409 }));
      }
      return base(endpoint, ...rest);
    });
    render(<CommercialAgentPackageSelection agentLaunchAccessAvailable />);
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Get Agent Launch Access/i }));
    await waitFor(() => expect(toastModule.toast.error).toHaveBeenCalledWith(msg));
    expect(toastModule.toast.info).not.toHaveBeenCalled();
    expect(agentWorkspaceMock.mock.results[0].value.refetch).toHaveBeenCalled();
  });

  it('shows the server message for a 409 conflict', async () => {
    const toastModule = await import('sonner');
    const base = apiFetchMock.getMockImplementation()!;
    apiFetchMock.mockImplementation((endpoint: string, ...rest: unknown[]) => {
      if (endpoint === '/agent/request-launch-access-invoice') {
        return Promise.reject(
          Object.assign(new Error('The price changed. Review the new quote.'), { status: 409 }),
        );
      }
      return base(endpoint, ...rest);
    });
    render(<CommercialAgentPackageSelection agentLaunchAccessAvailable />);
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Get Agent Launch Access/i }));
    await waitFor(() =>
      expect(toastModule.toast.error).toHaveBeenCalledWith('The price changed. Review the new quote.'),
    );
  });

  it('shows a generic message, not the closed notice, for a 409 without a server message', async () => {
    const toastModule = await import('sonner');
    const base = apiFetchMock.getMockImplementation()!;
    apiFetchMock.mockImplementation((endpoint: string, ...rest: unknown[]) => {
      if (endpoint === '/agent/request-launch-access-invoice') {
        return Promise.reject(
          Object.assign(new Error('HTTP 409 on /agent/request-launch-access-invoice'), {
            status: 409,
          }),
        );
      }
      return base(endpoint, ...rest);
    });
    render(<CommercialAgentPackageSelection agentLaunchAccessAvailable />);
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Get Agent Launch Access/i }));
    await waitFor(() =>
      expect(toastModule.toast.error).toHaveBeenCalledWith(
        'We could not create your payment reference. Please try again.',
      ),
    );
    expect(toastModule.toast.info).not.toHaveBeenCalled();
  });

  it('disables the request and sends nothing while sales are paused', async () => {
    render(<CommercialAgentPackageSelection agentLaunchAccessAvailable salesPaused />);
    const button = await screen.findByRole('button', { name: /Paid plans open soon/ });
    expect(button).toBeDisabled();
    expect(screen.getByText(/New paid plan purchases are paused for now/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Join the list' })).toHaveAttribute(
      'href',
      expect.stringContaining('mailto:support@propertylistifysa.co.za'),
    );
    fireEvent.click(button);
    expect(
      apiFetchMock.mock.calls.filter(([e]) => e === '/agent/request-launch-access-invoice'),
    ).toHaveLength(0);
  });

  it('maps the exact paused 409 message to the friendly notice', async () => {
    const toastModule = await import('sonner');
    const base = apiFetchMock.getMockImplementation()!;
    apiFetchMock.mockImplementation((endpoint: string, ...rest: unknown[]) => {
      if (endpoint === '/agent/request-launch-access-invoice') {
        return Promise.reject(
          Object.assign(
            new Error('New paid plan purchases are paused for now. Existing access is not affected.'),
            { status: 409 },
          ),
        );
      }
      return base(endpoint, ...rest);
    });
    render(<CommercialAgentPackageSelection agentLaunchAccessAvailable />);
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Get Agent Launch Access/i }));
    await waitFor(() => expect(toastModule.toast.info).toHaveBeenCalled());
    expect(toastModule.toast.error).not.toHaveBeenCalled();
  });

  it('shows the PaidIntakeNotice for the exact intake-closed 409 message, with no generic error text', async () => {
    const toastModule = await import('sonner');
    const { PAID_INTAKE_CLOSED_MESSAGE } = await import('@shared/paidIntakeCopy');
    const base = apiFetchMock.getMockImplementation()!;
    apiFetchMock.mockImplementation((endpoint: string, ...rest: unknown[]) => {
      if (endpoint === '/agent/request-launch-access-invoice') {
        return Promise.reject(Object.assign(new Error(PAID_INTAKE_CLOSED_MESSAGE), { status: 409 }));
      }
      return base(endpoint, ...rest);
    });
    render(<CommercialAgentPackageSelection agentLaunchAccessAvailable />);
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Get Agent Launch Access/i }));
    await waitFor(() => expect(toastModule.toast.error).toHaveBeenCalled());
    const [arg] = (toastModule.toast.error as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(typeof arg).not.toBe('string');
    render(arg);
    expect(screen.getByText(PAID_INTAKE_CLOSED_MESSAGE)).toBeInTheDocument();
    expect(toastModule.toast.error).toHaveBeenCalledTimes(1);
    expect(toastModule.toast.info).not.toHaveBeenCalled();
  });

  it('keeps the direct package route in preparation without loading commercial data', () => {
    render(<AgentPackageSelection />);

    expect(screen.getByTestId('agent-package-preparation')).toBeInTheDocument();
    expect(screen.queryByText(/private inventory|private drafts/i)).toBeNull();
    expect(screen.getByText(/Creating a listing requires active access/i)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        name: 'Prepare your Agent workspace before commercial activation.',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Preparation-only onboarding')).toBeInTheDocument();
    expect(screen.queryByText('Agent Launch Access')).not.toBeInTheDocument();
    expect(screen.queryByText(/manual EFT/i)).not.toBeInTheDocument();
    expect(catalogMock).not.toHaveBeenCalled();
    expect(apiFetchMock).not.toHaveBeenCalled();
    expect(agentWorkspaceMock).not.toHaveBeenCalled();
    expect(submitProofMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Continue Agent setup' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open preparation workspace' }));

    expect(setLocationMock).toHaveBeenNthCalledWith(1, '/agent/setup');
    expect(setLocationMock).toHaveBeenNthCalledWith(2, '/agent/dashboard');
  });

  it('lands a waiting payer on the dashboard while finance verifies the proof', async () => {
    apiFetchMock.mockImplementation((endpoint: string) => {
      if (endpoint === '/agent/onboarding-status') {
        return Promise.resolve({
          packageSelected: true,
          onboardingComplete: true,
          onboardingStep: 4,
          dashboardUnlocked: true,
          fullFeaturesUnlocked: false,
          approvalStatus: 'approved',
          recommendedNextStep: 'await_payment_review',
          subscriptionTier: 'agent_launch_access',
          subscriptionStatus: 'payment_under_review',
          trialStartedAt: null,
          trialEndsAt: null,
        });
      }
      return Promise.resolve({});
    });

    render(<CommercialAgentPackageSelection agentLaunchAccessAvailable />);

    await waitFor(() => {
      expect(setLocationMock).toHaveBeenCalledWith('/agent/dashboard');
    });
  });

  it('does not open individual billing for a current agency member', async () => {
    apiFetchMock.mockImplementation((endpoint: string) => {
      if (endpoint === '/agent/onboarding-status') {
        return Promise.resolve({
          packageSelected: true,
          onboardingComplete: true,
          onboardingStep: 4,
          dashboardUnlocked: true,
          fullFeaturesUnlocked: false,
          approvalStatus: 'approved',
          recommendedNextStep: 'await_agency_activation',
          subscriptionTier: 'agency_launch_access',
          subscriptionStatus: 'pending_payment',
          commercial: {
            ownerType: 'agency',
            ownerId: 88,
            ownerSource: 'agency_membership',
          },
          trialStartedAt: null,
          trialEndsAt: null,
        });
      }
      return Promise.resolve({});
    });

    render(<CommercialAgentPackageSelection agentLaunchAccessAvailable />);

    await waitFor(() => {
      expect(setLocationMock).toHaveBeenCalledWith('/agent/dashboard');
    });

    const options = agentWorkspaceMock.mock.calls.at(-1)?.[1] as { enabled?: boolean };
    expect(options.enabled).toBe(false);
  });

  it('submits I’ve paid without a file, amount or invented reference and reuses an uncertain request', async () => {
    const mutate = vi.fn().mockRejectedValue(new Error('Connection interrupted'));
    submitProofMock.mockReturnValue({ mutateAsync: mutate, isPending: false });
    const workspace = agentWorkspaceMock();
    agentWorkspaceMock.mockReturnValue({
      ...workspace,
      data: { ...workspace.data, activeInvoice: invoice, proofStorage: { configured: false } },
    });
    render(<CommercialAgentPackageSelection agentLaunchAccessAvailable />);
    const button = await screen.findByRole('button', { name: 'I’ve paid' });
    expect(button).toBeEnabled();
    expect(screen.queryByLabelText('Payer / account name')).not.toBeInTheDocument();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(screen.queryByLabelText('Proof of payment')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Bank reference')).not.toBeInTheDocument();
    fireEvent.click(button);
    await waitFor(() => expect(mutate).toHaveBeenCalledTimes(1));
    fireEvent.click(button);
    await waitFor(() => expect(mutate).toHaveBeenCalledTimes(2));
    expect(mutate.mock.calls[1][0]).toEqual(mutate.mock.calls[0][0]);
    expect(mutate.mock.calls[0][0]).toEqual({
      invoiceId: invoice.id,
      payerName: 'Test payer',
      paymentDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      requestId: expect.any(String),
    });
    expect(screen.getByText(invoice.paymentReference)).toBeInTheDocument();
  });

  it('allows corrected proof for a rejected invoice while finance approval remains required', async () => {
    agentWorkspaceMock.mockReturnValue({
      data: {
        activeInvoice: invoice,
        payments: [
          {
            invoiceId: invoice.id,
            state: 'rejected',
            reviewNote: 'Please upload a legible bank-stamped proof.',
            createdAt: '2026-08-01T10:00:00.000Z',
          },
        ],
        bankDetails: {
          accountName: 'Property Listify Test',
          bankName: 'Local Test Bank',
          accountNumber: '0000000000',
          branchCode: '000000',
          configurationMessage: null,
        },
        proofStorage: { configured: true },
      },
      isLoading: false,
      refetch: vi.fn().mockResolvedValue(undefined),
    });

    apiFetchMock.mockImplementation((endpoint: string) => {
      if (endpoint === '/agent/onboarding-status') {
        return Promise.resolve({
          packageSelected: true,
          onboardingComplete: true,
          onboardingStep: 4,
          dashboardUnlocked: true,
          fullFeaturesUnlocked: false,
          approvalStatus: 'approved',
          recommendedNextStep: 'complete_payment',
          subscriptionTier: 'agent_launch_access',
          subscriptionStatus: 'pending_payment',
          trialStartedAt: null,
          trialEndsAt: null,
        });
      }
      return Promise.resolve({});
    });

    render(<CommercialAgentPackageSelection agentLaunchAccessAvailable />);

    expect(await screen.findByText('What happens next')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'I’ve paid' })).toBeInTheDocument();
    expect(screen.getByText('Please upload a legible bank-stamped proof.')).toBeInTheDocument();
  });

  it('opens the mounted paid workflow only for the effective Agent product decision', async () => {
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

    render(<AgentPackageSelection />);

    expect(await screen.findByText('You selected Agent Launch Access.')).toBeInTheDocument();
    expect(screen.queryByTestId('agent-package-preparation')).not.toBeInTheDocument();
  });

  it('keeps the Agent workflow closed when another product is available instead', () => {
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

    render(<AgentPackageSelection />);

    expect(screen.getByTestId('agent-package-preparation')).toBeInTheDocument();
    expect(catalogMock).not.toHaveBeenCalled();
  });

  it('keeps paid actions closed while the effective product decision is loading', () => {
    commercialActivationMock.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      refetch: vi.fn(),
    });

    render(<AgentPackageSelection />);

    expect(screen.getByTestId('agent-package-preparation')).toBeInTheDocument();
    expect(catalogMock).not.toHaveBeenCalled();
  });

  it('keeps paid actions closed and offers a retry when the product decision fails', () => {
    commercialActivationMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    });

    render(<AgentPackageSelection />);

    expect(screen.getByTestId('agent-package-preparation')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Agent Launch Access could not be verified, so paid actions remain unavailable.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(catalogMock).not.toHaveBeenCalled();
  });
});
