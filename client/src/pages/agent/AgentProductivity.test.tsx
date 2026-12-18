import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  completeFollowUpMutationMock,
  pipelineQuery,
  inventoryQuery,
  getNotificationsQueryMock,
  getShowingsQueryMock,
  getUnreadCountQueryMock,
  setLocationMock,
  useOnboardingStatusMock,
} = vi.hoisted(() => ({
  completeFollowUpMutationMock: vi.fn(),
  pipelineQuery: vi.fn(),
  inventoryQuery: vi.fn(),
  getNotificationsQueryMock: vi.fn(),
  getShowingsQueryMock: vi.fn(),
  getUnreadCountQueryMock: vi.fn(),
  setLocationMock: vi.fn(),
  useOnboardingStatusMock: vi.fn(),
}));

let search = '';
vi.mock('wouter', () => ({
  useLocation: () => ['/agent/productivity', setLocationMock],
  useSearch: () => search,
}));

vi.mock('@/components/agent/AgentAppShell', () => ({
  AgentAppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/components/agent/ShowingsCalendar', () => ({
  ShowingsCalendar: () => <div>Calendar</div>,
}));

vi.mock('@/hooks/useAgentOnboardingStatus', () => ({
  useAgentOnboardingStatus: (...args: unknown[]) => useOnboardingStatusMock(...args),
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    useUtils: () => ({
      agent: {
        getActivationMilestones: { invalidate: vi.fn() },
        getLeadsPipeline: { invalidate: vi.fn() },
        getMyFollowUps: { invalidate: vi.fn() },
        getNotifications: { invalidate: vi.fn() },
      },
    }),
    agent: {
      completeLeadFollowUp: { useMutation: () => completeFollowUpMutationMock() },
      markNotificationAsRead: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      getLeadsPipeline: { useQuery: (...args: unknown[]) => pipelineQuery(...args) },
      getMyListings: { useQuery: inventoryQuery },
      getShowingListingOptions: {
        useQuery: () => ({ data: [{ id: 13, title: 'Cedar cottage' }] }),
      },
      getMyShowings: { useQuery: (...args: unknown[]) => getShowingsQueryMock(...args) },
      getNotifications: { useQuery: (...args: unknown[]) => getNotificationsQueryMock(...args) },
      getUnreadNotificationCount: {
        useQuery: (...args: unknown[]) => getUnreadCountQueryMock(...args),
      },
    },
  },
}));

import AgentProductivity from './AgentProductivity';

beforeEach(() => {
  vi.clearAllMocks();
  search = '';
  useOnboardingStatusMock.mockReturnValue({
    status: {
      fullFeaturesUnlocked: false,
      recommendedNextStep: 'select_package',
      subscriptionStatus: 'unassigned',
    },
    isLoading: false,
  });
  completeFollowUpMutationMock.mockReturnValue({ mutate: vi.fn(), isPending: false });
  pipelineQuery.mockReturnValue({ data: [], isLoading: false });
  inventoryQuery.mockReturnValue({ data: [], isLoading: false });
  getShowingsQueryMock.mockReturnValue({ data: [], isLoading: false });
  getNotificationsQueryMock.mockReturnValue({ data: [], isLoading: false });
  getUnreadCountQueryMock.mockReturnValue({ data: { count: 0 }, isLoading: false });
});

afterEach(() => cleanup());

describe('AgentProductivity access handoff', () => {
  it('guides an unactivated agent to preparation without fetching operational data', () => {
    render(<AgentProductivity />);

    expect(screen.getByText('Continue preparation')).toBeInTheDocument();
    for (const queryMock of [
      getShowingsQueryMock,
      getNotificationsQueryMock,
      getUnreadCountQueryMock,
      pipelineQuery,
      inventoryQuery,
    ]) {
      expect(queryMock.mock.calls[0]?.at(-1)).toEqual(expect.objectContaining({ enabled: false }));
    }
  });
});

function paid(tab = 'tasks') {
  search = 'tab=' + tab;
  useOnboardingStatusMock.mockReturnValue({
    status: { fullFeaturesUnlocked: true, subscriptionStatus: 'active' },
    isLoading: false,
  });
}

describe('connected agent tasks', () => {
  it('keeps outstanding work across the complete CRM pipeline and opens the chosen lead', () => {
    paid();
    const now = Date.now();
    const rows = Array.from({ length: 23 }, (_, i) => ({
      id: i + 1,
      name: 'Person ' + i,
      status: 'contacted',
      nextFollowUp: new Date(now - 3600000),
    }));
    pipelineQuery.mockReturnValue({
      data: {
        contacted: rows,
        won: [{ ...rows[0], id: 90, name: 'Won' }],
        offer: [{ ...rows[0], id: 91, name: 'Later', nextFollowUp: new Date(now + 48 * 3600000) }],
      },
    });
    render(<AgentProductivity />);
    expect(screen.getAllByRole('button', { name: 'Complete' })).toHaveLength(24);
    expect(screen.queryByText('Won')).not.toBeInTheDocument();
    expect(screen.getByText('Upcoming')).toBeVisible();
    fireEvent.click(screen.getByText('Person 22'));
    expect(setLocationMock).toHaveBeenCalledWith('/agent/leads?leadId=23');
  });
  it('requires a note and sends the precise original time, including from the old reminders link', () => {
    paid('reminders');
    const mutate = vi.fn();
    completeFollowUpMutationMock.mockReturnValue({ mutate, isPending: false });
    pipelineQuery.mockReturnValue({
      data: { contacted: [{ id: 4, name: 'Example', nextFollowUp: '2026-08-12 10:20:00' }] },
    });
    render(<AgentProductivity />);
    fireEvent.click(screen.getByText('Complete'));
    const save = screen.getByRole('button', { name: 'Save outcome' });
    const note = screen.getByRole('textbox');
    fireEvent.change(note, { target: { value: '   ' } });
    expect(save).toBeDisabled();
    fireEvent.change(note, { target: { value: ' Confirmed visit ' } });
    fireEvent.click(save);
    expect(mutate).toHaveBeenCalledWith({
      leadId: 4,
      expectedNextFollowUp: '2026-08-12T10:20:00.000Z',
      note: 'Confirmed visit',
    });
  });
  it('keeps an unfinished outcome when the lead is rescheduled and prevents stale submission', () => {
    paid();
    const row = {
      id: 4,
      name: 'Example',
      nextAction: 'Call after work',
      nextFollowUp: '2026-08-12 10:20:00',
    };
    pipelineQuery.mockReturnValue({ data: { contacted: [row] } });
    const page = render(<AgentProductivity />);
    expect(screen.getByText('Call after work')).toBeVisible();
    fireEvent.click(screen.getByText('Complete'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Retain this note' } });
    pipelineQuery.mockReturnValue({
      data: { contacted: [{ ...row, nextFollowUp: '2026-08-14 10:20:00' }] },
    });
    page.rerender(<AgentProductivity />);
    expect(screen.getByRole('alert')).toHaveTextContent('Retain this note');
    expect(screen.queryByText('Save outcome')).not.toBeInTheDocument();
  });
  it('distinguishes an outage from an empty queue and supports retry', () => {
    paid();
    const refetch = vi.fn();
    pipelineQuery.mockReturnValue({ error: new Error('offline'), refetch });
    render(<AgentProductivity />);
    expect(screen.queryByText('No follow-ups due today')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Try again'));
    expect(refetch).toHaveBeenCalledOnce();
  });
  it('connects a viewing to the specific local day via the listing and lead IDs', () => {
    paid('showings');
    const at = new Date(Date.now() + 86400000);
    pipelineQuery.mockReturnValue({ data: { viewing: [{ id: 7, name: 'Example' }] } });
    getShowingsQueryMock.mockReturnValue({
      data: [
        { id: 1, listingId: 13, leadId: 7, status: 'scheduled', scheduledAt: at.toISOString() },
      ],
    });
    render(<AgentProductivity />);
    expect(screen.getByText('Example')).toBeVisible();
    fireEvent.click(screen.getByText('Cedar cottage'));
    expect(setLocationMock).toHaveBeenCalledWith(
      '/agent/productivity?tab=calendar&date=' +
        [
          at.getFullYear(),
          String(at.getMonth() + 1).padStart(2, '0'),
          String(at.getDate()).padStart(2, '0'),
        ].join('-'),
    );
  });
});

describe('connected agent viewings', () => {
  it('shows unclassified scheduled viewings in a scoped list with an all work route', () => {
    paid('showings');
    search = 'tab=showings&transaction=rent';
    getShowingsQueryMock.mockReturnValue({
      data: [{ id: 41, propertyId: 990, listingId: null, leadId: null, scheduledAt: new Date(Date.now() + 3600000), status: 'scheduled' }],
      isLoading: false,
    });
    pipelineQuery.mockReturnValue({ data: { new: [], contacted: [], viewing: [], offer: [], closed: [] } });
    inventoryQuery.mockReturnValue({ data: [], isLoading: false });

    render(<AgentProductivity />);

    expect(screen.getByText('Property viewing')).toBeInTheDocument();
    expect(screen.getByText(/unclassified property and remain visible/i)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Open all viewings'));
    expect(setLocationMock).toHaveBeenCalledWith('/agent/productivity?tab=showings');
  });
  it('keeps viewings in a pending state while classification lookup is loading', () => {
    paid('showings');
    search = 'tab=showings&transaction=rent';
    getShowingsQueryMock.mockReturnValue({ data: [], isLoading: false });
    inventoryQuery.mockReturnValue({ isLoading: true });
    render(<AgentProductivity />);
    expect(screen.getByText('Loading viewings…')).toBeInTheDocument();
    expect(screen.queryByText('No upcoming viewings in this period.')).not.toBeInTheDocument();
  });
});
