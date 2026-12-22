import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AgentStatusStrip } from './AgentStatusStrip';

const { apiFetchMock } = vi.hoisted(() => ({
  apiFetchMock: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}));

vi.mock('wouter', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));

function renderStrip() {
  return render(<AgentStatusStrip />);
}

describe('AgentStatusStrip', () => {
  it('shows setup in progress instead of claiming an incomplete profile is queued for review', async () => {
    apiFetchMock.mockResolvedValue({
      packageSelected: false,
      approvalStatus: 'pending',
      recommendedNextStep: 'complete_profile_basics',
    });
    renderStrip();

    expect(await screen.findByText(/Profile setup in progress/)).toBeTruthy();
    expect(
      screen.getByText(
        /Complete your professional details.*stays private until an authorised reviewer approves it/i,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/queued for review/i)).toBeNull();
  });

  it('distinguishes profile readiness from an active review state using the journey authority', async () => {
    apiFetchMock.mockResolvedValue({
      packageSelected: false,
      approvalStatus: 'pending',
      recommendedNextStep: 'publish_profile',
      profileCompletionScore: 65,
      profileCompletionFlags: ['missing_photo'],
      profile: { profileImage: '', areasServed: [{ placeId: 'jhb' }] },
    });
    renderStrip();

    expect(await screen.findByText(/Profile setup in progress/)).toBeTruthy();
    expect(screen.getByText(/Complete your professional details/i)).toBeTruthy();
  });

  it('shows review readiness only when existing completion evidence meets the publication threshold', async () => {
    apiFetchMock.mockResolvedValue({
      packageSelected: true,
      approvalStatus: 'pending',
      recommendedNextStep: 'publish_profile',
      reviewState: 'ready',
      profileCompletionScore: 80,
      profileCompletionFlags: [],
      profile: { profileImage: '/uploads/agent.png', areasServed: [{ placeId: 'jhb' }] },
    });
    render(<AgentStatusStrip agentLaunchAccessAvailable />);

    expect(await screen.findByText(/Profile ready to submit/)).toBeTruthy();
    expect(screen.getByText(/Submit for review/i)).toBeTruthy();
  });

  it('labels the profile as awaiting approval only when the journey authority recommends review', async () => {
    apiFetchMock.mockResolvedValue({
      packageSelected: true,
      approvalStatus: 'pending',
      subscriptionStatus: 'active',
      launchAccess: { paid: true },
      recommendedNextStep: 'await_profile_approval',
      reviewState: 'submitted',
    });
    render(<AgentStatusStrip agentLaunchAccessAvailable />);
    expect(await screen.findByText(/Profile awaiting approval/)).toBeTruthy();
  });

  it('offers private preparation to agents while commercial activation is disabled', async () => {
    apiFetchMock.mockResolvedValue({
      packageSelected: false,
      approvalStatus: 'approved',
      recommendedNextStep: 'select_package',
    });
    renderStrip();
    expect(await screen.findByText('Continue preparation')).toBeTruthy();
    expect(screen.getByText('Preparation-only onboarding')).toBeTruthy();
  });

  it('shows an expired term while keeping preparation available', async () => {
    apiFetchMock.mockResolvedValue({
      packageSelected: true,
      approvalStatus: 'approved',
      subscriptionStatus: 'expired',
      recommendedNextStep: 'renew_launch_access',
    });
    renderStrip();
    expect(await screen.findByText('Continue preparation')).toBeTruthy();
    expect(screen.getByText('Launch Access expired')).toBeTruthy();
  });

  it('renders evaluated CTA labels only, never raw expressions', async () => {
    apiFetchMock.mockResolvedValue({
      packageSelected: true,
      approvalStatus: 'approved',
      subscriptionStatus: 'active',
      launchAccess: { paid: true },
      recommendedNextStep: 'dashboard',
    });
    renderStrip();
    await waitFor(() => expect(screen.getByText('Launch Access active')).toBeTruthy());
    expect(screen.queryByText(/showRenewalCta/)).toBeNull();
    expect(screen.queryByText(/\? '/)).toBeNull();
  });

  it('does not infer active entitlement from a stale subscription label', async () => {
    apiFetchMock.mockResolvedValue({
      approvalStatus: 'approved',
      subscriptionStatus: 'active',
      launchAccess: { paid: false },
      recommendedNextStep: 'dashboard',
    });
    renderStrip();
    expect(await screen.findByText('Launch Access unavailable')).toBeTruthy();
    expect(screen.queryByText('Launch Access active')).toBeNull();
  });

  it('reports payment review states truthfully', async () => {
    apiFetchMock.mockResolvedValue({
      packageSelected: true,
      approvalStatus: 'pending',
      subscriptionStatus: 'payment_under_review',
      recommendedNextStep: 'await_payment_review',
    });
    renderStrip();
    expect(await screen.findByText('Payment notice under review')).toBeTruthy();
  });

  it('keeps an agency member in the agency activation path', async () => {
    apiFetchMock.mockResolvedValue({
      packageSelected: true,
      approvalStatus: 'approved',
      subscriptionStatus: 'pending_payment',
      recommendedNextStep: 'await_agency_activation',
    });
    renderStrip();
    expect(await screen.findByText('Agency Launch Access pending')).toBeTruthy();
    expect(screen.getByText('Return to dashboard')).toBeTruthy();
  });

  it('tells a current member that the agency owns active Launch Access', async () => {
    apiFetchMock.mockResolvedValue({
      packageSelected: true,
      approvalStatus: 'approved',
      subscriptionStatus: 'active',
      launchAccess: { paid: true },
      recommendedNextStep: 'dashboard',
      commercial: { ownerSource: 'agency_membership' },
    });
    renderStrip();
    expect(await screen.findByText('Your agency manages Launch Access')).toBeTruthy();
  });
});
