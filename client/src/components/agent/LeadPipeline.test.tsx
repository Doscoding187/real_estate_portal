import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LeadPipeline } from './LeadPipeline';

const { pipeline, readiness } = vi.hoisted(() => ({ pipeline: vi.fn(), readiness: vi.fn() }));
vi.mock('@/lib/trpc', () => {
  const mutation = { useMutation: () => ({ isPending: false }) };
  const invalidate = vi.fn();
  const agent = {
    getLeadsPipeline: { useQuery: pipeline, invalidate },
    getLeadActivities: { useQuery: () => ({ data: [] }), invalidate },
    getShowingListingOptions: { useQuery: () => ({ data: [] }) },
    getLeadOfferReadiness: { useQuery: readiness },
    getMyFollowUps: { invalidate },
    getActivationMilestones: { invalidate },
    getDashboardStats: { invalidate },
    moveLeadToStage: mutation,
    bookShowing: mutation,
    addLeadActivity: mutation,
    recordLeadContactAttempt: mutation,
    setLeadOfferReadiness: mutation,
    completeLeadFollowUp: {
      useMutation: ({ onSuccess }: { onSuccess: (data: unknown, input: unknown) => void }) => ({
        mutate: (input: unknown) => onSuccess({}, input),
      }),
    },
    setLeadFollowUp: {
      useMutation: ({ onSuccess }: { onSuccess: (data: unknown, input: unknown) => void }) => ({
        mutate: (input: { nextFollowUp: string }) =>
          onSuccess({ nextFollowUp: input.nextFollowUp }, input),
      }),
    },
  };
  return { trpc: { agent, useUtils: () => ({ agent }) } };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const callback = 'Confirm the valuation time';
async function open(profileIntent: string | null, overrides = {}) {
  readiness.mockReturnValue({});
  const lead = {
    id: 11,
    name: 'Test contact',
    phone: '0800000000',
    status: 'new',
    createdAt: '2026-12-19T10:00:00Z',
    source: 'agent_profile',
    profileIntent,
    property: null,
    message: 'Please call',
    nextAction: callback,
    nextFollowUp: '2026-12-21T10:00:00Z',
    ...overrides,
  };
  pipeline.mockReturnValue({ data: { [lead.status]: [lead] } });
  render(<LeadPipeline selectedLeadId={11} />);
  return within(await screen.findByRole('dialog'));
}

describe('reopening an enquiry from the work queue', () => {
  it.each(['sell', 'let'])('keeps the %s callback without buyer qualification', async intent => {
    const detail = await open(intent);
    expect(detail.getByText(callback)).toBeVisible();
    expect(detail.getByLabelText('Next client action')).toHaveValue(callback);
    expect(detail.getByText('Review follow-up')).toBeVisible();
    expect(detail.queryByText('Schedule showing')).toBeNull();
    expect(detail.queryByText('Offer readiness')).toBeNull();
    expect(readiness).toHaveBeenLastCalledWith({ leadId: 11 }, { enabled: false });
  });

  it('keeps a completed outcome out of the next action and shows a newly scheduled step', async () => {
    const detail = await open('let', { status: 'contacted', nextFollowUp: null });
    const action = detail.getByLabelText('Next client action');
    expect(action).not.toHaveValue(callback);
    expect(detail.queryByText('Schedule showing')).toBeNull();
    fireEvent.change(detail.getByPlaceholderText(/Add the next action/), {
      target: { value: 'Confirm available date' },
    });
    fireEvent.change(document.getElementById('lead-follow-up-11')!, {
      target: { value: '2026-12-24T10:30' },
    });
    fireEvent.click(detail.getByRole('button', { name: 'Schedule follow-up' }));
    expect(detail.getByText('Confirm available date')).toBeVisible();
    expect(action).toHaveValue('Confirm available date');
  });

  it('retains a reminder on a date change and clears it after completion', async () => {
    const detail = await open('sell');
    fireEvent.change(document.getElementById('lead-follow-up-11')!, {
      target: { value: '2026-12-23T11:30' },
    });
    fireEvent.click(detail.getByRole('button', { name: 'Reschedule follow-up' }));
    expect(detail.getByText(callback)).toBeVisible();
    fireEvent.change(detail.getByPlaceholderText(/Add the next action/), {
      target: { value: 'Valuation discussed' },
    });
    fireEvent.click(detail.getByRole('button', { name: 'Complete follow-up' }));
    expect(detail.queryByText(callback)).toBeNull();
    expect(detail.getByLabelText('Next client action')).toHaveValue('');
    expect(detail.getByText('No reminder is set yet.')).toBeVisible();
  });

  it('keeps a pending note separate from work already typed for a new contact', async () => {
    const detail = await open('let');
    const action = detail.getByLabelText('Next client action');
    fireEvent.change(action, { target: { value: 'Send rental estimate' } });
    fireEvent.change(detail.getByPlaceholderText(/Add the next action/), {
      target: { value: 'Call the landlord' },
    });
    fireEvent.click(detail.getByRole('button', { name: 'Reschedule follow-up' }));
    expect(detail.getByText('Call the landlord')).toBeVisible();
    expect(action).toHaveValue('Send rental estimate');
  });

  it.each(['buy', 'rent', null])('preserves viewing options for %s', async intent => {
    const detail = await open(intent, {
      message: 'I own a property',
      nextAction: 'Discuss budget',
    });
    expect(detail.getByText('Schedule showing')).toBeVisible();
    expect(detail.getByText('Offer readiness')).toBeVisible();
    expect(detail.getByLabelText('Next client action')).toHaveValue('Discuss budget');
  });
});
