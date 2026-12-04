import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

function renderWith(campaigns: unknown[], slots: unknown[] = []) {
  data.queries = {
    'locationBillboard.admin.listAdvertisers': [advertiser],
    'locationBillboard.admin.listCampaigns': campaigns,
    'locationBillboard.admin.listSlots': slots,
    'locationBillboard.admin.status': { productEnabled: false },
  };
  return render(<BillboardsAdminPage />);
}

describe('BillboardsAdminPage slots', () => {
  it('shows each slot 30-day price next to its status', async () => {
    const user = userEvent.setup();
    renderWith(
      [],
      [
        { canonicalPlaceId: 'pl_1', status: 'enabled', priceMinor: 450000 },
        { canonicalPlaceId: 'pl_2', status: 'disabled', priceMinor: null },
      ],
    );
    await user.click(screen.getByRole('tab', { name: 'Slots' }));
    expect(screen.getByTestId('slot-price-pl_1')).toHaveTextContent('R4,500 / 30 days');
    expect(screen.getByTestId('slot-price-pl_2')).toHaveTextContent('No price set');
  });
});

describe('BillboardsAdminPage creative editor', () => {
  const openEditor = async () => {
    const user = userEvent.setup();
    renderWith([campaign({ id: 20, status: 'invoiced', effectiveStatus: 'invoiced' })]);
    const card = within(screen.getByTestId('campaign-20'));
    await user.click(card.getByRole('button', { name: 'Creative' }));
    return { user, editor: within(screen.getByTestId('creative-editor-20')) };
  };

  it('structured is submittable and previews without an image', async () => {
    const { user, editor } = await openEditor();
    await user.selectOptions(editor.getByLabelText('Type'), 'structured');
    const submit = editor.getByRole('button', { name: 'Submit creative' });
    expect(submit).toBeDisabled();
    await user.type(editor.getByLabelText('Headline (70 max)'), 'Spring launch');
    await user.type(editor.getByLabelText('Supporting copy (160 max)'), 'Homes from R1m');
    await user.type(editor.getByLabelText('Button label (30 max)'), 'View');
    await user.type(editor.getByLabelText('Destination (https only)'), 'https://example.org/x');
    expect(submit).toBeEnabled();
    expect(editor.getByTestId('billboard-preview-20')).toHaveTextContent('Spring launch');
    expect(editor.queryByText('Upload an image to preview.')).not.toBeInTheDocument();
  });

  it('structured limits match the server (70/160/30) and the copy is required', async () => {
    const { user, editor } = await openEditor();
    await user.selectOptions(editor.getByLabelText('Type'), 'structured');
    expect(editor.getByLabelText('Headline (70 max)')).toHaveAttribute('maxlength', '70');
    expect(editor.getByLabelText('Supporting copy (160 max)')).toHaveAttribute('maxlength', '160');
    expect(editor.getByLabelText('Button label (30 max)')).toHaveAttribute('maxlength', '30');
    await user.type(editor.getByLabelText('Headline (70 max)'), 'Spring launch');
    await user.type(editor.getByLabelText('Button label (30 max)'), 'View');
    await user.type(editor.getByLabelText('Destination (https only)'), 'https://example.org/x');
    expect(editor.getByRole('button', { name: 'Submit creative' })).toBeDisabled();
  });

  it('artwork is not submittable without an image', async () => {
    const { user, editor } = await openEditor();
    await user.type(editor.getByLabelText('Alt text'), 'Banner');
    await user.type(editor.getByLabelText('Destination (https only)'), 'https://example.org/x');
    expect(editor.getByRole('button', { name: 'Submit creative' })).toBeDisabled();
    expect(editor.getByText('Upload an image to preview.')).toBeInTheDocument();
  });
});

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
