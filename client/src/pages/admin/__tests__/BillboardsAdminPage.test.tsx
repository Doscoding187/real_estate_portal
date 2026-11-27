import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const data = vi.hoisted(() => ({ queries: {} as Record<string, unknown> }));

vi.mock('@/lib/trpc', () => {
  const make = (path: string[]): unknown =>
    new Proxy(() => undefined, {
      get: (_target, key: string) => {
        if (key === 'useQuery') {
          return () => ({
            data: data.queries[path.join('.')],
            isLoading: false,
            isError: false,
            isPending: false,
          });
        }
        if (key === 'useMutation')
          return () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
        if (key === 'useUtils')
          return () => ({ locationBillboard: { admin: { invalidate: vi.fn() } } });
        return make([...path, key]);
      },
      apply: () => make(path),
    });
  return { trpc: make([]) };
});

import BillboardsAdminPage from '../BillboardsAdminPage';

const advertiser = {
  id: 1,
  businessName: 'Acme',
  category: 'developer',
  status: 'approved',
  statusReason: null,
};
const campaign = (over: Record<string, unknown>) => ({
  id: 10,
  advertiserId: 1,
  advertiserName: 'Acme',
  canonicalPlaceId: 'pl_1',
  status: 'draft',
  effectiveStatus: 'draft',
  startsAt: '2030-01-01 00:00:00',
  endsAt: '2030-01-31 00:00:00',
  quoteAmountCents: null,
  quoteCurrency: 'ZAR',
  quoteExpiresAt: null,
  creativeStatus: 'none',
  creativeRejectionReason: null,
  invoice: null,
  ...over,
});

function renderWith(campaigns: unknown[]) {
  data.queries = {
    'locationBillboard.admin.listAdvertisers': [advertiser],
    'locationBillboard.admin.listCampaigns': campaigns,
    'locationBillboard.admin.listSlots': [],
    'locationBillboard.admin.status': { productEnabled: false },
  };
  return render(<BillboardsAdminPage />);
}

describe('BillboardsAdminPage campaign buttons', () => {
  it('draft shows quote and cancel, not activate or pause', () => {
    renderWith([campaign({})]);
    const card = within(screen.getByTestId('campaign-10'));
    expect(card.getByRole('button', { name: 'Quote and reserve' })).toBeInTheDocument();
    expect(card.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(card.queryByRole('button', { name: 'Activate' })).not.toBeInTheDocument();
    expect(card.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
  });

  it('active shows pause and end; paused shows resume', () => {
    renderWith([
      campaign({ id: 11, status: 'active', effectiveStatus: 'active' }),
      campaign({ id: 12, status: 'paused', effectiveStatus: 'paused' }),
    ]);
    const active = within(screen.getByTestId('campaign-11'));
    expect(active.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(active.getByRole('button', { name: 'End' })).toBeInTheDocument();
    expect(active.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
    const paused = within(screen.getByTestId('campaign-12'));
    expect(paused.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    expect(paused.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
  });

  it('ended and cancelled campaigns offer no lifecycle buttons', () => {
    renderWith([
      campaign({ id: 13, status: 'ended', effectiveStatus: 'ended', creativeStatus: 'submitted' }),
      campaign({ id: 14, status: 'active', effectiveStatus: 'ended' }),
    ]);
    for (const id of ['campaign-13', 'campaign-14']) {
      const card = within(screen.getByTestId(id));
      expect(
        card.queryByRole('button', { name: /Pause|End|Cancel|Approve creative|Creative/ }),
      ).not.toBeInTheDocument();
    }
  });

  it('creative approval only when submitted, and schedule explains its blocker', () => {
    renderWith([
      campaign({
        id: 15,
        status: 'invoiced',
        effectiveStatus: 'invoiced',
        creativeStatus: 'submitted',
        invoice: {
          id: 1,
          invoiceNumber: 'INV-1',
          paymentReference: 'REF1',
          status: 'issued',
          amountDue: 100,
          amountPaid: 0,
          currency: 'ZAR',
        },
      }),
    ]);
    const card = within(screen.getByTestId('campaign-15'));
    expect(card.getByRole('button', { name: 'Approve creative' })).toBeInTheDocument();
    expect(
      card.getByRole('button', { name: /Schedule \(blocked: Invoice not paid\)/ }),
    ).toBeDisabled();
    expect(card.getByTestId('checklist-15')).toHaveTextContent('Billboard product enabled');
    expect(card.getByText(/Open finance queue/)).toHaveAttribute('href', '/admin/finance');
  });
});
