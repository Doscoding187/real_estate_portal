import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getListingsQueryMock,
  getPipelineQueryMock,
  getShowingsQueryMock,
  notificationCenterMock,
  setLocationMock,
  useAuthMock,
  useOnboardingStatusMock,
} = vi.hoisted(() => ({
  getListingsQueryMock: vi.fn(),
  getPipelineQueryMock: vi.fn(),
  getShowingsQueryMock: vi.fn(),
  notificationCenterMock: vi.fn(),
  setLocationMock: vi.fn(),
  useAuthMock: vi.fn(),
  useOnboardingStatusMock: vi.fn(),
}));

vi.mock('wouter', () => ({
  useLocation: () => ['/agent/dashboard', setLocationMock],
}));

vi.mock('@/_core/hooks/useAuth', () => ({
  useAuth: (...args: unknown[]) => useAuthMock(...args),
}));

vi.mock('@/hooks/useAgentOnboardingStatus', () => ({
  useAgentOnboardingStatus: (...args: unknown[]) => useOnboardingStatusMock(...args),
}));

vi.mock('@/lib/trpc', () => ({
  trpc: {
    agent: {
      getMyListings: { useQuery: (...args: unknown[]) => getListingsQueryMock(...args) },
      getLeadsPipeline: { useQuery: (...args: unknown[]) => getPipelineQueryMock(...args) },
      getMyShowings: { useQuery: (...args: unknown[]) => getShowingsQueryMock(...args) },
    },
  },
}));

vi.mock('./NotificationCenter', () => ({
  NotificationCenter: (props: { enabled?: boolean }) => {
    notificationCenterMock(props);
    return <span data-testid="notification-center" data-enabled={String(props.enabled)} />;
  },
}));

import { AgentTopNav } from './AgentTopNav';
import { closePlanGate, usePlanGateOpen } from '@/lib/agentPlanGate';
import { renderHook } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

beforeEach(() => {
  vi.clearAllMocks();
  useAuthMock.mockReturnValue({ user: { id: 7, role: 'agent' } });
  useOnboardingStatusMock.mockReturnValue({
    status: {
      fullFeaturesUnlocked: false,
      recommendedNextStep: 'select_package',
      subscriptionStatus: 'unassigned',
    },
    isLoading: false,
  });
  getListingsQueryMock.mockReturnValue({ data: [], isLoading: false });
  getPipelineQueryMock.mockReturnValue({
    data: { new: [], contacted: [], viewing: [], offer: [], closed: [] },
    isLoading: false,
  });
  getShowingsQueryMock.mockReturnValue({ data: [], isLoading: false });
});

afterEach(() => cleanup());

describe('AgentTopNav access handoff', () => {
  it('does not pretend that locked workspace records are searchable, but keeps account notifications available', () => {
    render(<AgentTopNav />);

    const search = screen.getByRole('textbox', { name: 'Search your agent workspace' });
    expect(search).toBeDisabled();
    expect(search).toHaveAttribute('placeholder', 'Continue preparation to search your workspace');
    // Account notifications (approval, payment review, activation) must reach
    // agents before commercial activation; only lead content stays gated
    // server-side. Workspace record search remains locked.
    expect(screen.getByTestId('notification-center')).toHaveAttribute('data-enabled', 'true');
    expect(getListingsQueryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: false }),
    );
    expect(getPipelineQueryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: false }),
    );
    expect(getShowingsQueryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: false }),
    );
  });

  it('does not turn an unavailable status into a misleading activation prompt', () => {
    useOnboardingStatusMock.mockReturnValue({
      status: null,
      isLoading: false,
      error: 'Unable to load workspace status',
      retry: vi.fn(),
    });

    render(<AgentTopNav />);

    expect(screen.getByRole('textbox', { name: 'Search your agent workspace' })).toHaveAttribute(
      'placeholder',
      'Workspace status unavailable — retry on this page',
    );
    expect(screen.getByRole('button', { name: 'Status unavailable' })).toBeDisabled();
    expect(screen.getByTestId('notification-center')).toHaveAttribute('data-enabled', 'false');
  });

  it('opens the plan dialog instead of navigating when a non-entitled agent adds a listing', async () => {
    useOnboardingStatusMock.mockReturnValue({
      status: {
        fullFeaturesUnlocked: false,
        recommendedNextStep: 'select_package',
        subscriptionStatus: 'unassigned',
        entitlements: { canPublishListings: false },
      },
      isLoading: false,
    });
    const gate = renderHook(() => usePlanGateOpen());
    render(<AgentTopNav />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Choose plan' }));
    expect(gate.result.current).toBe(true);
    expect(setLocationMock).not.toHaveBeenCalled();
    closePlanGate();
  });
});

it('resolves a viewing from authorised IDs and opens the selected day when nested records are null', async () => {
  useOnboardingStatusMock.mockReturnValue({
    status: {
      launchAccess: { paid: true },
      recommendedNextStep: 'dashboard',
      entitlements: { canPublishListings: true },
    },
    isLoading: false,
  });
  getListingsQueryMock.mockReturnValue({ data: [{ id: 15, title: 'Amberfield' }] });
  getPipelineQueryMock.mockReturnValue({ data: { new: [{ id: 91, name: 'Lerato' }] } });
  getShowingsQueryMock.mockReturnValue({
    data: [
      {
        id: 22,
        propertyId: 15,
        leadId: 91,
        client: null,
        property: null,
        scheduledAt: new Date(2026, 11, 14, 11),
        status: 'scheduled',
      },
    ],
  });
  render(<AgentTopNav />);
  const user = userEvent.setup();
  await user.type(screen.getByRole('textbox'), 'Lerato');
  await user.click(screen.getByRole('option', { name: /Amberfield.*Appointment/ }));
  expect(setLocationMock).toHaveBeenCalledWith('/agent/productivity?tab=calendar&date=2026-12-14');
  await user.click(screen.getByRole('button', { name: 'Book viewing' }));
  expect(setLocationMock).toHaveBeenCalledWith('/agent/productivity?tab=calendar&book=1');
});
