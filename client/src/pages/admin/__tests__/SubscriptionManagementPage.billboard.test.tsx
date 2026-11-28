import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  activation: {} as Record<string, unknown>,
  rows: [] as unknown[],
}));

vi.mock('wouter', () => ({ useLocation: () => ['/admin', vi.fn()] }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/components/admin/RecordPaymentByReferenceCard', () => ({
  RecordPaymentByReferenceCard: () => null,
}));
vi.mock('@/components/admin/LaunchAccessRevokeRefund', () => ({
  ApprovedPaymentsRefundCard: () => null,
  RevokeAccessButton: () => null,
}));
vi.mock('@/lib/trpc', () => {
  const query = (get: () => unknown) => ({
    useQuery: () => ({ data: get(), isLoading: false, refetch: vi.fn() }),
  });
  return {
    trpc: {
      useUtils: () => ({}),
      billing: {
        commercialActivation: query(() => state.activation),
        admin: {
          subscriptions: query(() => ({ subscriptions: [], total: 0 })),
          plans: query(() => ({ plans: [] })),
          financeQueue: query(() => ({ payments: state.rows })),
          reviewManualPayment: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
        },
      },
    },
  };
});

import SubscriptionManagementPage from '../SubscriptionManagementPage';

const row = (over: Record<string, unknown>) => ({
  payment: {
    id: 7,
    amount: 49900,
    state: 'under_review',
    createdAt: '2026-11-01T10:00:00Z',
    paymentDate: '2026-11-01',
    paymentReference: 'REF1',
  },
  invoice: { amountDue: 49900, amountPaid: 0, invoiceNumber: 'INV-1' },
  noticeHistory: [],
  ...over,
});

const billboardRow = row({
  commercialProductKey: 'location_billboard',
  billboardAdvertiser: { id: 3, businessName: 'Acme Advertising' },
});
const launchRow = row({
  commercialProductKey: 'agent_launch_access',
  agentUser: { name: 'Agent Smith', email: 'a@example.test' },
});

function renderQueue(rows: unknown[], activation: Record<string, unknown>) {
  state.rows = rows;
  state.activation = activation;
  render(<SubscriptionManagementPage initialTab="verification" />);
}

describe('finance queue: location billboard rows', () => {
  beforeAll(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(cleanup);

  it('is actionable when the billboard product is enabled, and shows the advertiser name', () => {
    renderQueue([billboardRow], { productAvailability: {}, locationBillboardEnabled: true });
    expect(screen.getByText('Acme Advertising')).toBeInTheDocument();
    expect(screen.queryByText(/Finance action is unavailable/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Approve/ })).toBeEnabled();
  });

  it('stays disabled when the billboard product is disabled', () => {
    renderQueue([billboardRow], { productAvailability: {}, locationBillboardEnabled: false });
    expect(screen.getByText(/Finance action is unavailable/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Approve/ })).toBeDisabled();
  });

  it('is not unlocked by Launch Access availability alone', () => {
    renderQueue([billboardRow], {
      productAvailability: { agent_launch_access: true },
      locationBillboardEnabled: false,
    });
    expect(screen.getByRole('button', { name: /Approve/ })).toBeDisabled();
  });

  it('leaves Launch Access rows unchanged: gated only by their own product key', () => {
    renderQueue([launchRow], {
      productAvailability: { agent_launch_access: true },
      locationBillboardEnabled: false,
    });
    expect(screen.getByRole('button', { name: /Approve/ })).toBeEnabled();
    cleanup();
    renderQueue([launchRow], {
      productAvailability: { agent_launch_access: false },
      locationBillboardEnabled: true,
    });
    expect(screen.getByRole('button', { name: /Approve/ })).toBeDisabled();
  });
});
