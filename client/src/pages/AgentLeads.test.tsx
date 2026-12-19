import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getDashboardStatsQueryMock,
  getLeadResponseSummaryQueryMock,
  getLeadsPipelineQueryMock,
  getNotificationsQueryMock,
  setLocationMock,
  useOnboardingStatusMock,
} = vi.hoisted(() => ({
  getDashboardStatsQueryMock: vi.fn(),
  getLeadResponseSummaryQueryMock: vi.fn(),
  getLeadsPipelineQueryMock: vi.fn(),
  getNotificationsQueryMock: vi.fn(),
  setLocationMock: vi.fn(),
  useOnboardingStatusMock: vi.fn(),
}));

const search = vi.hoisted(() => vi.fn(() => ''));
vi.mock('wouter', () => ({
  useSearch: search,
  useLocation: () => ['/agent/leads', setLocationMock],
}));

vi.mock('@/components/agent/AgentAppShell', () => ({
  AgentAppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/components/agent/LeadPipeline', () => ({
  LeadPipeline: ({
    selectedLeadId,
    propertyId,
  }: {
    selectedLeadId?: number;
    propertyId?: number;
  }) => (
    <div data-lead={selectedLeadId} data-property={propertyId}>
      Lead pipeline
    </div>
  ),
}));

vi.mock('@/hooks/useAgentOnboardingStatus', () => ({
  useAgentOnboardingStatus: (...args: unknown[]) => useOnboardingStatusMock(...args),
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    agent: {
      getLeadResponseSummary: {
        useQuery: (...args: unknown[]) => getLeadResponseSummaryQueryMock(...args),
      },
      getDashboardStats: {
        useQuery: (...args: unknown[]) => getDashboardStatsQueryMock(...args),
      },
      getLeadsPipeline: {
        useQuery: (...args: unknown[]) => getLeadsPipelineQueryMock(...args),
      },
      getNotifications: {
        useQuery: (...args: unknown[]) => getNotificationsQueryMock(...args),
      },
    },
  },
}));

import AgentLeads from './AgentLeads';
import { closePlanGate, usePlanGateOpen } from '@/lib/agentPlanGate';
import { renderHook } from '@testing-library/react';

const emptyPipeline = {
  new: [],
  contacted: [],
  viewing: [],
  offer: [],
  won: [],
  closed: [],
  lost: [],
};

function makeLead(status: string, id: number) {
  return {
    id,
    name: `Walkthrough lead ${id}`,
    email: `walkthrough-${id}@example.test`,
    phone: '+27820000000',
    status,
    source: 'property_detail',
    consent: { capturedAt: null, version: null, source: null },
    delivery: { status: 'delivered', attempts: [], lastAttemptAt: null, lastError: null },
    notes: null,
    createdAt: new Date(),
    property: { id: 996101, title: 'Sample Sandton home', city: 'Sandton', price: 4850000 },
  };
}

function setOnboardingStatus(canAccessExistingLeads: boolean, canReceiveLeads: boolean) {
  useOnboardingStatusMock.mockReturnValue({
    status: {
      recommendedNextStep: 'await_agency_activation',
      fullFeaturesUnlocked: canAccessExistingLeads,
      subscriptionStatus: canAccessExistingLeads ? 'active' : 'unassigned',
      entitlements: {
        canPublishListings: canAccessExistingLeads,
        canAccessExistingLeads,
        canReceiveLeads,
      },
    },
    isLoading: false,
    error: null,
    retry: vi.fn(),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  search.mockReturnValue('');
  getLeadResponseSummaryQueryMock.mockReturnValue({ data: undefined, isLoading: false });
  getDashboardStatsQueryMock.mockReturnValue({ data: undefined, isLoading: false });
  getLeadsPipelineQueryMock.mockReturnValue({ data: emptyPipeline, isLoading: false });
  getNotificationsQueryMock.mockReturnValue({ data: [], isLoading: false });
});

afterEach(() => cleanup());

describe('AgentLeads', () => {
  it('keeps the CRM available for existing custody when new enquiries are commercially paused', () => {
    setOnboardingStatus(true, false);

    render(<AgentLeads />);

    expect(screen.getByText('New marketplace enquiries are paused')).toBeInTheDocument();
    expect(screen.getByText(/Continue working leads already assigned to you/i)).toBeInTheDocument();
    expect(screen.getByText('Lead pipeline')).toBeInTheDocument();
    expect(getLeadsPipelineQueryMock).toHaveBeenCalledWith(
      { filters: { propertyId: undefined } },
      expect.objectContaining({ enabled: true }),
    );
  });

  it('keeps CRM queries locked when there is no current existing-custody authority', () => {
    setOnboardingStatus(false, false);

    render(<AgentLeads />);

    expect(screen.queryByText('Lead pipeline')).not.toBeInTheDocument();
    expect(screen.getByText('Your agency manages Launch Access')).toBeInTheDocument();
    expect(getLeadsPipelineQueryMock).toHaveBeenCalledWith(
      { filters: { propertyId: undefined } },
      expect.objectContaining({ enabled: false }),
    );
  });

  it('includes Won and Lost in the shared funnel and excludes terminal outcomes from active leads', async () => {
    setOnboardingStatus(true, true);
    getLeadsPipelineQueryMock.mockReturnValue({
      data: {
        ...emptyPipeline,
        new: [makeLead('new', 1)],
        won: [makeLead('converted', 2)],
        lost: [makeLead('lost', 3)],
      },
      isLoading: false,
    });

    render(<AgentLeads />);

    expect(screen.getByText('Active Leads').nextElementSibling).toHaveTextContent('1');

    await userEvent.setup().click(screen.getByRole('tab', { name: /insights/i }));

    expect(screen.getByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('Won')).toBeInTheDocument();
    expect(screen.getByText('Lost')).toBeInTheDocument();
  });

  it('reports outreach attempts separately from two-way connections', async () => {
    setOnboardingStatus(true, true);
    getLeadResponseSummaryQueryMock.mockReturnValue({
      data: {
        windowDays: 30,
        totalLeads: 4,
        outreachAttemptedLeads: 3,
        awaitingFirstOutreach: 1,
        medianHoursToFirstOutreach: 0.5,
        connectedLeads: 1,
        awaitingTwoWayConnection: 3,
        medianHoursToConnection: 2,
      },
      isLoading: false,
    });

    render(<AgentLeads />);
    await userEvent.setup().click(screen.getByRole('tab', { name: /insights/i }));

    expect(screen.getByText('First outreach logged')).toBeInTheDocument();
    expect(screen.getByText('Two-way connections')).toBeInTheDocument();
    expect(screen.getByText('1 awaiting first outreach')).toBeInTheDocument();
    expect(screen.getByText('3 awaiting connection')).toBeInTheDocument();
    expect(
      screen.getByText(/An outreach attempt includes calls or messages logged without a reply/),
    ).toBeInTheDocument();
  });

  it('fires no lead, showing or notification query and mounts no pipeline for an unpaid agent', () => {
    useOnboardingStatusMock.mockReturnValue({
      status: {
        recommendedNextStep: 'select_package',
        fullFeaturesUnlocked: false,
        entitlements: {
          canAccessExistingLeads: true,
          canReceiveLeads: true,
          canPublishListings: false,
        },
      },
      isLoading: false,
      error: null,
      retry: vi.fn(),
    });
    render(<AgentLeads />);
    expect(screen.queryByText('Lead pipeline')).not.toBeInTheDocument();
    for (const mock of [
      getLeadResponseSummaryQueryMock,
      getLeadsPipelineQueryMock,
      getNotificationsQueryMock,
    ]) {
      expect(mock).toHaveBeenCalled();
      for (const call of mock.mock.calls) {
        expect(call[1]).toEqual(expect.objectContaining({ enabled: false }));
      }
    }
    expect(getDashboardStatsQueryMock).not.toHaveBeenCalled();
  });

  it('locks leads for a verified, non-entitled agent and opens the plan dialog', async () => {
    useOnboardingStatusMock.mockReturnValue({
      status: {
        recommendedNextStep: 'select_package',
        fullFeaturesUnlocked: false,
        entitlements: { canAccessExistingLeads: false, canReceiveLeads: false },
      },
      isLoading: false,
      error: null,
      retry: vi.fn(),
    });
    const gate = renderHook(() => usePlanGateOpen());
    render(<AgentLeads />);
    expect(screen.getByText('Leads unlock with a plan')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Get access' }));
    expect(gate.result.current).toBe(true);
    expect(setLocationMock).not.toHaveBeenCalled();
    closePlanGate();
  });

  it('keeps leads open for a paid agent whose profile is below the publish threshold', () => {
    useOnboardingStatusMock.mockReturnValue({
      status: {
        recommendedNextStep: 'dashboard',
        fullFeaturesUnlocked: true,
        subscriptionStatus: 'active',
        profileCompletionScore: 65,
        entitlements: { canPublishListings: false, canReceiveLeads: true },
      },
      isLoading: false,
      error: null,
      retry: vi.fn(),
    });
    render(<AgentLeads />);
    expect(screen.getByText('Lead pipeline')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Get access' })).not.toBeInTheDocument();
  });
});

it('updates dashboard handoffs when only the query string changes', async () => {
  setOnboardingStatus(true, true);
  search.mockReturnValue('propertyId=123');
  const page = render(<AgentLeads />);
  expect(screen.getByText('Lead pipeline')).toHaveAttribute('data-property', '123');
  await userEvent.setup().click(screen.getByRole('tab', { name: /insights/i }));
  expect(screen.queryByText('Lead pipeline')).toBeNull();
  search.mockReturnValue('leadId=45');
  page.rerender(<AgentLeads />);
  expect(screen.getByText('Lead pipeline')).toHaveAttribute('data-lead', '45');
  expect(screen.getByText('Lead pipeline')).not.toHaveAttribute('data-property');
  search.mockReturnValue('leadId=4.5&propertyId=-1');
  page.rerender(<AgentLeads />);
  expect(screen.getByText('Lead pipeline')).not.toHaveAttribute('data-lead');
  expect(screen.getByText('Lead pipeline')).not.toHaveAttribute('data-property');
});

it('names the selected property from the authorised conversation and links back to inventory', async () => {
  setOnboardingStatus(true, true);
  search.mockReturnValue('propertyId=996101');
  getLeadsPipelineQueryMock.mockReturnValue({
    data: {
      new: [makeLead('new', 5)],
      contacted: [],
      viewing: [],
      offer: [],
      won: [],
      closed: [],
      lost: [],
    },
  });
  render(<AgentLeads />);
  expect(screen.getByText('Enquiries for Sample Sandton home')).toBeVisible();
  await userEvent.setup().click(screen.getByRole('button', { name: 'Listings' }));
  expect(setLocationMock).toHaveBeenCalledWith('/agent/listings');
});
