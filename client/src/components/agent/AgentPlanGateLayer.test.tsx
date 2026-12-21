import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { statusMock, setLocationMock } = vi.hoisted(() => ({
  statusMock: vi.fn(),
  setLocationMock: vi.fn(),
}));

vi.mock('wouter', () => ({ useLocation: () => ['/agent/dashboard', setLocationMock] }));
vi.mock('@/hooks/useAgentOnboardingStatus', () => ({
  useAgentOnboardingStatus: () => statusMock(),
}));
vi.mock('@/components/agent/PlanGateDialog', () => ({
  PlanGateDialog: ({
    open,
    onOpenChange,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div role="dialog">
        Plan dialog
        <button onClick={() => onOpenChange(false)}>Close plan dialog</button>
      </div>
    ) : null,
}));

import { AgentPlanGateLayer } from './AgentPlanGateLayer';
import {
  markPlanPromptTrigger,
  openPlanGate,
  resetPlanGateForTests,
  usePlanGateOpen,
} from '@/lib/agentPlanGate';

function setStatus(canPublishListings: boolean, extra: Record<string, unknown> = {}) {
  statusMock.mockReturnValue({
    status: {
      approvalStatus: 'approved',
      recommendedNextStep: 'select_package',
      fullFeaturesUnlocked: canPublishListings,
      subscriptionStatus: canPublishListings ? 'active' : 'unassigned',
      entitlements: { canPublishListings },
      ...extra,
    },
    isLoading: false,
    error: null,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  resetPlanGateForTests();
});
afterEach(() => cleanup());

describe('AgentPlanGateLayer', () => {
  it('shows the preview banner and no dialog on first render', () => {
    setStatus(false);
    render(<AgentPlanGateLayer />);
    expect(screen.getByTestId('agent-preview-banner')).toHaveTextContent(
      'Preview mode - choose a plan to publish your listings and receive leads',
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the payment-under-review banner instead of the preview banner', () => {
    setStatus(false, {
      recommendedNextStep: 'await_payment_review',
      subscriptionStatus: 'payment_under_review',
      launchAccess: {
        paid: false,
        state: 'under_review',
        pendingOrder: { reference: 'PLAN990101-8344DC' },
      },
    });
    render(<AgentPlanGateLayer />);
    expect(screen.queryByTestId('agent-preview-banner')).not.toBeInTheDocument();
    expect(screen.getByTestId('agent-payment-review-banner')).toHaveTextContent(
      "Payment under review. Finance is checking your payment (ref PLAN990101-8344DC).",
    );
  });

  it('shows no banner for a server-paid agent', () => {
    setStatus(false, {
      subscriptionStatus: 'active',
      launchAccess: { paid: true, state: 'paid', pendingOrder: null },
    });
    render(<AgentPlanGateLayer />);
    expect(screen.queryByTestId('agent-preview-banner')).not.toBeInTheDocument();
    expect(screen.queryByTestId('agent-payment-review-banner')).not.toBeInTheDocument();
  });

  it('opens from the banner and closing it does not navigate', async () => {
    setStatus(false);
    const user = userEvent.setup();
    render(<AgentPlanGateLayer />);
    await user.click(screen.getByRole('button', { name: 'Choose plan' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close plan dialog' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(setLocationMock).not.toHaveBeenCalled();
  });

  it('does not prompt for payment while waiting for professional approval', () => {
    setStatus(false, { approvalStatus: 'pending', reviewState: 'submitted' });
    markPlanPromptTrigger();
    render(<AgentPlanGateLayer />);
    expect(screen.getByTestId('agent-status-banner')).toHaveTextContent(/once approved/i);
    expect(screen.queryByRole('button', { name: 'Choose plan' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens when a Publish or Leads gate calls openPlanGate', () => {
    setStatus(false);
    render(<AgentPlanGateLayer />);
    act(() => openPlanGate());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(setLocationMock).not.toHaveBeenCalled();
  });

  it('auto-prompts once per session after the trigger, never again after dismissal', async () => {
    setStatus(false);
    markPlanPromptTrigger();
    const user = userEvent.setup();
    const first = render(<AgentPlanGateLayer />);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close plan dialog' }));
    first.unmount();

    markPlanPromptTrigger();
    render(<AgentPlanGateLayer />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows a status banner instead of the preview banner for suspended or rejected agents', () => {
    setStatus(false, { recommendedNextStep: 'contact_support' });
    render(<AgentPlanGateLayer />);
    expect(screen.getByTestId('agent-status-banner')).toHaveTextContent(
      'Your Launch Access needs support',
    );
    expect(screen.queryByTestId('agent-preview-banner')).not.toBeInTheDocument();
  });

  it('renders no banner and no dead control for an unverified agent, and clears a stale open flag', () => {
    openPlanGate();
    setStatus(false, { recommendedNextStep: 'verify_email' });
    render(<AgentPlanGateLayer />);
    expect(screen.queryByTestId('agent-preview-banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => openPlanGate());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('treats fullFeaturesUnlocked as entitled', () => {
    setStatus(true, { fullFeaturesUnlocked: true, subscriptionStatus: 'active' });
    render(<AgentPlanGateLayer />);
    expect(screen.queryByTestId('agent-preview-banner')).not.toBeInTheDocument();
    cleanup();
    setStatus(true, { fullFeaturesUnlocked: true, subscriptionStatus: 'trial' });
    render(<AgentPlanGateLayer />);
    expect(screen.getByTestId('agent-preview-banner')).toBeInTheDocument();
  });

  it('does not auto-prompt without a trigger (first login)', () => {
    setStatus(false);
    render(<AgentPlanGateLayer />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows no banner and no dialog for an entitled agent', () => {
    setStatus(true);
    markPlanPromptTrigger();
    render(<AgentPlanGateLayer />);
    act(() => openPlanGate());
    expect(screen.queryByTestId('agent-preview-banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('clears the open flag when the shell unmounts', () => {
    setStatus(false);
    const gate = renderHook(() => usePlanGateOpen());
    const view = render(<AgentPlanGateLayer />);
    act(() => openPlanGate());
    expect(gate.result.current).toBe(true);
    view.unmount();
    expect(gate.result.current).toBe(false);
  });
});
