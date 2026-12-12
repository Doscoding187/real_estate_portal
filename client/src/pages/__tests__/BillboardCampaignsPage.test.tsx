import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  campaigns: [] as unknown[],
  contexts: [] as Array<{ kind: string; ownerId: number }>,
}));

vi.mock('wouter', () => ({
  Redirect: ({ to }: { to: string }) => <div data-testid="redirect">{to}</div>,
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/_core/hooks/useAuth', () => ({
  useAuth: () => ({ isAuthenticated: true, loading: false }),
}));
vi.mock('@/components/ListingNavbar', () => ({ ListingNavbar: () => null }));
vi.mock('@/components/Footer', () => ({ Footer: () => null }));
vi.mock('@/lib/trpc', () => ({
  trpc: {
    useUtils: () => ({
      locationBillboard: { mine: { invalidate: vi.fn() }, workspace: { invalidate: vi.fn() } },
    }),
    locationBillboard: {
      workspace: {
        context: { useQuery: () => ({ data: { contexts: state.contexts } }) },
      },
      mine: {
        listCampaigns: { useQuery: () => ({ data: state.campaigns, isError: false }) },
        getCampaign: { useQuery: () => ({ data: undefined }) },
        submitPaymentProof: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
      },
    },
  },
}));

import BillboardCampaignsPage from '../BillboardCampaignsPage';

const campaign = (over: Record<string, unknown>) => ({
  id: 10,
  advertiserName: 'Acme',
  canonicalPlaceId: 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa',
  placeName: 'Sandton',
  status: 'invoiced',
  effectiveStatus: 'invoiced',
  startsAt: '2030-01-01 00:00:00',
  endsAt: '2030-01-31 00:00:00',
  quoteAmountCents: 100000,
  quoteCurrency: 'ZAR',
  creativeStatus: 'none',
  creativeRejectionReason: null,
  invoice: {
    id: 1,
    invoiceNumber: 'INV-1',
    paymentReference: 'REF1',
    status: 'issued',
    amountDue: 100000,
    amountPaid: 0,
    currency: 'ZAR',
  },
  proofPending: false,
  ...over,
});

describe('BillboardCampaignsPage', () => {
  it('redirects an agency, agent or developer to their advertising page', () => {
    state.contexts = [{ kind: 'agency', ownerId: 3 }];
    render(<BillboardCampaignsPage />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/agency/advertising');
    state.contexts = [];
  });

  it('shows the place name, not the canonical id, and the upload form before proof', () => {
    state.campaigns = [campaign({})];
    render(<BillboardCampaignsPage />);
    const card = screen.getByTestId('my-campaign-10');
    expect(card).toHaveTextContent('Acme · Sandton');
    expect(card).not.toHaveTextContent('pl-place-01-');
    expect(screen.getByLabelText('Proof of payment file')).toBeInTheDocument();
    expect(screen.queryByText('Proof received. Finance is reviewing it.')).not.toBeInTheDocument();
  });

  it('hides the upload form once a proof is awaiting review', () => {
    state.campaigns = [campaign({ proofPending: true })];
    render(<BillboardCampaignsPage />);
    expect(screen.getByText('Proof received. Finance is reviewing it.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Proof of payment file')).not.toBeInTheDocument();
  });
});
