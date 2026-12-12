import { fireEvent, render, screen, within } from '@testing-library/react';
import { startsAtIsoFor, toDayKey, formatDayLong } from './advertisingUtils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  catalogue: [] as unknown[],
  contexts: [] as unknown[],
  reason: null as string | null,
  agencyName: null as string | null,
  adverts: [] as unknown[],
  availability: { data: undefined as unknown, isError: false, isLoading: false },
  bookable: [] as unknown[],
  bookResult: undefined as unknown,
  bookInput: undefined as unknown,
  getAdvert: undefined as unknown,
  submitInput: undefined as unknown,
  cancelInput: undefined as unknown,
  uploadInputs: [] as Array<{ kind: string }>,
  destinationOptions: [] as unknown[],
  imageSize: { width: 1600, height: 500 } as { width: number; height: number } | null,
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('./imageSize', async importOriginal => ({
  ...(await importOriginal<typeof import('./imageSize')>()),
  readImageSize: async () => state.imageSize,
}));
vi.mock('@/lib/trpc', () => ({
  trpc: {
    useUtils: () => ({
      locationBillboard: { mine: { invalidate: vi.fn() }, workspace: { invalidate: vi.fn() } },
    }),
    locationBillboard: {
      mine: {
        getCampaign: { useQuery: () => ({ data: undefined }) },
        submitPaymentProof: {
          useMutation: (options?: { onSuccess?: () => Promise<void> | void }) => ({
            mutateAsync: async () => {
              await options?.onSuccess?.();
            },
            isPending: false,
          }),
        },
      },
      workspace: {
        context: {
          useQuery: () => ({
            data: {
              contexts: state.contexts,
              reason: state.reason,
              agencyName: state.agencyName,
            },
            isLoading: false,
          }),
        },
        catalogue: { useQuery: () => ({ data: state.catalogue, isLoading: false }) },
        availability: { useQuery: () => state.availability },
        bookablePlaces: { useQuery: () => ({ data: state.bookable, isLoading: false }) },
        myAdverts: { useQuery: () => ({ data: state.adverts, isLoading: false, isError: false }) },
        getAdvert: {
          useQuery: () => ({ data: state.getAdvert, isLoading: false, isError: false }),
        },
        book: {
          useMutation: (options: { onSuccess: (data: unknown) => void }) => ({
            isPending: false,
            mutate: (input: unknown) => {
              state.bookInput = input;
              options.onSuccess(state.bookResult);
            },
          }),
        },
        uploadImage: {
          useMutation: () => ({
            isPending: false,
            mutateAsync: async (input: { kind: string }) => {
              state.uploadInputs.push(input);
              return { key: `properties/billboard/${input.kind}-key.png` };
            },
          }),
        },
        destinationOptions: {
          useQuery: () => ({ data: state.destinationOptions, isLoading: false }),
        },
        submitCreative: {
          useMutation: () => ({
            isPending: false,
            mutate: (input: unknown) => {
              state.submitInput = input;
            },
          }),
        },
        cancelBooking: {
          useMutation: () => ({
            isPending: false,
            mutate: (input: unknown) => {
              state.cancelInput = input;
            },
          }),
        },
      },
    },
  },
}));

import { AdvertisingWorkspace } from './AdvertisingWorkspace';
import { AdvertDetail, AdvertTimeline, canCancelBooking } from './AdvertDetail';
import { AdvertCreativeEditor } from './AdvertCreativeEditor';
import { AvailabilityCalendar } from './AvailabilityCalendar';
import { BookingFlow } from './BookingFlow';
import { PaymentPanel } from './PaymentPanel';
import { advertisingNavItemForRole } from './advertisingNav';
import { buildAdvertTimeline, endDayKeyFor, formatRand } from './advertisingUtils';

const PLACE = 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa';

const BANK = {
  configured: true,
  canIssueInvoices: true,
  localFixture: false,
  accountName: 'Listify (Pty) Ltd',
  bankName: 'Test Bank',
  branchCode: '123456',
  accountNumber: '9988776655',
  maskedAccountNumber: '****6655',
  accountType: 'cheque',
  supportEmail: 'pay@example.test',
  configurationMessage: '',
};

const invoice = (over: Record<string, unknown> = {}) => ({
  id: 1,
  invoiceNumber: 'INV-9',
  paymentReference: 'REF-9',
  status: 'issued',
  amountDue: 450000,
  amountPaid: 0,
  currency: 'ZAR',
  ...over,
});

const advert = (over: Record<string, unknown> = {}) => ({
  id: 7,
  advertiserName: 'Acme Realty',
  canonicalPlaceId: PLACE,
  placeName: 'Sandton',
  status: 'invoiced',
  effectiveStatus: 'invoiced',
  startsAt: '2030-03-01 00:00:00',
  endsAt: '2030-03-31 00:00:00',
  holdExpiresAt: '2030-02-20 00:00:00',
  bookingSource: 'self_serve',
  creativeStatus: 'none',
  creativeRejectionReason: null,
  creativeType: null,
  creative: null,
  ctaUrl: null,
  invoice: invoice(),
  proofPending: false,
  ...over,
});

beforeEach(() => {
  state.catalogue = [];
  state.contexts = [
    {
      kind: 'agent',
      ownerId: 5,
      label: 'Acme Realty',
      eligible: true,
      advertiserStatus: 'approved',
    },
  ];
  state.adverts = [];
  state.bookable = [];
  state.availability = { data: undefined, isError: false, isLoading: false };
  state.bookResult = undefined;
  state.bookInput = undefined;
  state.getAdvert = undefined;
  state.submitInput = undefined;
  state.cancelInput = undefined;
  state.uploadInputs = [];
  state.destinationOptions = [];
  state.imageSize = { width: 1600, height: 500 };
  window.history.pushState({}, '', '/agent/advertising');
});

describe('catalogue', () => {
  it('shows the enabled product with a from price, a sample preview and a book CTA', () => {
    state.catalogue = [
      {
        key: 'location_billboard',
        title: 'Location billboard',
        description: 'x',
        fromPriceCents: 450000,
        enabled: true,
      },
    ];
    render(<AdvertisingWorkspace kind="agent" />);
    expect(screen.getByTestId('catalogue-from-price')).toHaveTextContent('From R4,500 / 30 days');
    expect(screen.getByRole('link', { name: 'Book a billboard' })).toHaveAttribute(
      'href',
      '/agent/advertising/book',
    );
    expect(screen.queryByTestId('catalogue-preview-disclosure')).toBeNull();
    expect(screen.getByTestId('catalogue-preview').textContent).not.toMatch(/sponsored/i);
    // The sample is inert: no link, so nothing can reach the click endpoint.
    const previewEl = screen.getByTestId('catalogue-preview');
    expect(previewEl.querySelector('a')).toBeNull();
    expect(previewEl.querySelector('[href]')).toBeNull();
    expect(screen.getByTestId('catalogue-preview-cta').tagName).toBe('SPAN');
    expect(screen.getByText(/one advertiser per area, for 30 days/i)).toBeInTheDocument();
  });

  it('shows Coming soon and no booking when the product is disabled', () => {
    state.catalogue = [
      {
        key: 'location_billboard',
        title: 'Location billboard',
        description: 'x',
        fromPriceCents: null,
        enabled: false,
      },
    ];
    render(<AdvertisingWorkspace kind="agent" />);
    expect(screen.getByTestId('catalogue-coming-soon')).toHaveTextContent(
      'No billboards are listed here yet',
    );
    expect(screen.queryByRole('link', { name: 'Book a billboard' })).not.toBeInTheDocument();
  });

  it('lists my adverts with place, dates, status pill and the next action', () => {
    state.catalogue = [];
    state.adverts = [advert()];
    render(<AdvertisingWorkspace kind="agent" />);
    const list = within(screen.getByTestId('my-adverts'));
    expect(list.getByText('Sandton')).toBeInTheDocument();
    expect(list.getByText('Pay and upload proof')).toBeInTheDocument();
    expect(list.getByText(/1 Mar 2030/)).toBeInTheDocument();
  });
});

describe('unavailable reasons', () => {
  it.each([
    [
      'agency_managed',
      "Advertising for Acme Realty is booked by your agency's admin. Ask them to book a billboard for your area.",
    ],
    ['no_business_profile', 'Finish your profile to start advertising.'],
    ['not_eligible', 'Your account must be approved before you can advertise.'],
  ])('shows the %s copy', (reason, copy) => {
    state.contexts = [];
    state.reason = reason;
    state.agencyName = 'Acme Realty';
    render(<AdvertisingWorkspace kind="agent" />);
    expect(screen.getByTestId('advertising-unavailable-reason')).toHaveTextContent(copy);
    state.reason = null;
    state.agencyName = null;
  });
});

describe('calendar', () => {
  const booked = [
    // Stored instants: 00:00 SAST is 22:00 UTC the day before.
    { startsAt: '2030-01-09 22:00:00', endsAt: '2030-02-08 22:00:00', kind: 'booked' as const },
    { startsAt: '2030-01-02 22:00:00', endsAt: '2030-01-04 22:00:00', kind: 'held' as const },
  ];
  const today = new Date('2030-01-01T08:00:00Z');

  it('greys booked and held ranges and disables overlapping starts', () => {
    render(<AvailabilityCalendar booked={booked} value={null} onChange={vi.fn()} today={today} />);
    const day = (key: string) => document.querySelector(`[data-day="${key}"]`) as HTMLElement;
    expect(day('2030-01-12')).toHaveAttribute('data-status', 'booked');
    expect(day('2030-01-12')).toBeDisabled();
    expect(day('2030-01-04')).toHaveAttribute('data-status', 'held');
    // A free day whose 30 days would run into the booking cannot start.
    expect(day('2030-01-08')).toBeDisabled();
  });

  it('computes end = start + 30 days and reports the picked start', () => {
    const onChange = vi.fn();
    render(<AvailabilityCalendar booked={booked} value={null} onChange={onChange} today={today} />);
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    const feb9 = document.querySelector('[data-day="2030-02-09"]') as HTMLElement;
    expect(feb9).not.toBeDisabled();
    fireEvent.click(feb9);
    expect(onChange).toHaveBeenCalledWith('2030-02-09');
    expect(endDayKeyFor('2030-02-09')).toBe('2030-03-11');
    expect(endDayKeyFor('2030-01-01')).toBe('2030-01-31');
  });
});

describe('book flow', () => {
  it('shows "Not available for booking yet" for a place without an enabled slot', () => {
    state.bookable = [];
    render(<BookingFlow base="/agent/advertising" ownerContext={{ kind: 'agent', ownerId: 5 }} />);
    expect(screen.getByTestId('no-bookable-places')).toHaveTextContent(
      'Not available for booking yet',
    );
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  });

  it('books and shows the invoice, bank details, proof form and the next step', () => {
    state.availability = {
      data: {
        canonicalPlaceId: PLACE,
        placeName: 'Sandton',
        tier: 'suburb',
        priceCents: 450000,
        currency: 'ZAR',
        termDays: 30,
        from: '2030-01-01T00:00:00.000Z',
        to: '2031-01-01T00:00:00.000Z',
        booked: [],
      },
      isError: false,
      isLoading: false,
    };
    state.bookResult = { campaign: advert(), bankDetails: BANK };
    state.bookable = [
      {
        canonicalPlaceId: PLACE,
        placeName: 'Sandton',
        tier: 'suburb',
        priceCents: 450000,
        currency: 'ZAR',
      },
    ];
    render(<BookingFlow base="/agent/advertising" ownerContext={{ kind: 'agent', ownerId: 5 }} />);
    fireEvent.click(within(screen.getByTestId('bookable-places')).getByRole('button'));
    expect(screen.getByTestId('area-price')).toHaveTextContent('R4,500');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByTestId('date-price')).toHaveTextContent('R4,500');
    expect(
      screen.getByText("We'll hold it for 3 business days while you pay."),
    ).toBeInTheDocument();
    const firstFree = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-day]')).find(
      button => !button.disabled,
    )!;
    fireEvent.click(firstFree);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm booking' }));

    expect(state.bookInput).toEqual({
      ownerContext: { kind: 'agent', ownerId: 5 },
      canonicalPlaceId: PLACE,
      startsAt: new Date(`${firstFree.dataset.day}T00:00:00+02:00`).toISOString(),
    });
    const success = within(screen.getByTestId('book-success'));
    expect(success.getByText('INV-9')).toBeInTheDocument();
    expect(success.getAllByText(/R4,500/).length).toBeGreaterThan(0);
    expect(success.getByText('9988776655')).toBeInTheDocument();
    expect(success.getByText('Test Bank')).toBeInTheDocument();
    expect(success.getAllByText('REF-9').length).toBeGreaterThan(0);
    expect(success.getByLabelText('Proof of payment file')).toBeInTheDocument();
    expect(success.getByRole('link', { name: 'Next: add your advert' })).toHaveAttribute(
      'href',
      '/agent/advertising/7',
    );
  });
});

describe('book success proof upload', () => {
  it('shows "Proof received" instead of the form after a proof is submitted', async () => {
    state.availability = {
      data: {
        canonicalPlaceId: PLACE,
        placeName: 'Sandton',
        tier: 'suburb',
        priceCents: 450000,
        currency: 'ZAR',
        termDays: 30,
        from: '2030-01-01T00:00:00.000Z',
        to: '2031-01-01T00:00:00.000Z',
        booked: [],
      },
      isError: false,
      isLoading: false,
    };
    state.bookResult = { campaign: advert(), bankDetails: BANK };
    state.bookable = [
      {
        canonicalPlaceId: PLACE,
        placeName: 'Sandton',
        tier: 'suburb',
        priceCents: 450000,
        currency: 'ZAR',
      },
    ];
    render(<BookingFlow base="/agent/advertising" ownerContext={{ kind: 'agent', ownerId: 5 }} />);
    fireEvent.click(within(screen.getByTestId('bookable-places')).getByRole('button'));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(
      Array.from(document.querySelectorAll<HTMLButtonElement>('[data-day]')).find(
        b => !b.disabled,
      )!,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm booking' }));

    const input = screen.getByLabelText('Proof of payment file');
    fireEvent.change(input, {
      target: { files: [new File(['%PDF-1.4'], 'proof.pdf', { type: 'application/pdf' })] },
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit proof/ }));
    expect(await screen.findByTestId('proof-received-7')).toHaveTextContent(
      'Proof received. Finance is reviewing it.',
    );
    expect(screen.queryByLabelText('Proof of payment file')).not.toBeInTheDocument();
  });
});

describe('SAST dates', () => {
  it('maps a start day to 00:00 SAST (22:00 UTC the day before) and displays SAST dates', () => {
    expect(startsAtIsoFor('2026-11-28')).toBe('2026-11-27T22:00:00.000Z');
    expect(toDayKey(new Date('2026-11-27T22:00:00Z'))).toBe('2026-11-28');
    expect(toDayKey(new Date('2026-11-28T21:59:00Z'))).toBe('2026-11-28');
    expect(formatDayLong('2026-11-27 22:00:00')).toMatch(/28 .*2026/);
  });
});

describe('proof of payment', () => {
  it('hides the upload form once a proof is pending', () => {
    render(
      <PaymentPanel
        campaign={{ id: 7, invoice: invoice({ status: 'submitted' }), proofPending: true }}
        bank={BANK}
      />,
    );
    expect(screen.getByTestId('proof-received-7')).toHaveTextContent('Proof received');
    expect(screen.queryByLabelText('Proof of payment file')).not.toBeInTheDocument();
  });

  it('shows the upload form while unpaid with no proof', () => {
    render(
      <PaymentPanel campaign={{ id: 7, invoice: invoice(), proofPending: false }} bank={BANK} />,
    );
    expect(screen.getByLabelText('Proof of payment file')).toBeInTheDocument();
  });
});

describe('timeline', () => {
  const states = (a: Parameters<typeof buildAdvertTimeline>[0], now?: Date) =>
    Object.fromEntries(buildAdvertTimeline(a, now).map(step => [step.key, step.state]));

  it('walks Booked, Paid, Advert approved, Live, Ended', () => {
    const base = { status: 'invoiced', effectiveStatus: 'invoiced', creativeStatus: 'none' };
    expect(states({ ...base, invoice: { status: 'issued' } })).toMatchObject({
      booked: 'done',
      paid: 'current',
      approved: 'pending',
      live: 'pending',
      ended: 'pending',
    });
    expect(states({ ...base, invoice: { status: 'paid' } })).toMatchObject({
      paid: 'done',
      approved: 'current',
    });
    expect(
      states({
        ...base,
        creativeStatus: 'approved',
        status: 'scheduled',
        effectiveStatus: 'scheduled',
        invoice: { status: 'paid' },
      }),
    ).toMatchObject({ approved: 'done', live: 'current' });
    expect(
      states({
        ...base,
        creativeStatus: 'approved',
        status: 'active',
        effectiveStatus: 'active',
        invoice: { status: 'paid' },
      }),
    ).toMatchObject({ live: 'done', ended: 'pending' });
    expect(
      states({
        ...base,
        creativeStatus: 'approved',
        status: 'active',
        effectiveStatus: 'ended',
        invoice: { status: 'paid' },
      }),
    ).toMatchObject({ live: 'done', ended: 'done' });
  });

  it('shows Cancelled and Hold expired as the final step', () => {
    const cancelled = {
      status: 'cancelled',
      effectiveStatus: 'cancelled',
      creativeStatus: 'none',
      bookingSource: 'self_serve',
      invoice: { status: 'issued' },
    };
    const last = (
      cancelReason: 'hold_expired' | 'cancelled_by_advertiser' | 'cancelled_by_admin' | null,
    ) => buildAdvertTimeline({ ...cancelled, cancelReason }).at(-1);
    expect(last('cancelled_by_advertiser')).toMatchObject({
      label: 'Cancelled by you',
      state: 'failed',
    });
    expect(last('cancelled_by_admin')).toMatchObject({ label: 'Cancelled by Listify' });
    expect(last('hold_expired')).toMatchObject({ label: 'Hold expired', state: 'failed' });
    expect(last(null)).toMatchObject({ label: 'Cancelled' });
  });

  it('renders the steps', () => {
    render(<AdvertTimeline advert={advert() as never} />);
    const timeline = within(screen.getByTestId('advert-timeline'));
    for (const label of ['Booked', 'Paid (verified)', 'Advert approved', 'Live', 'Ended']) {
      expect(timeline.getByText(label)).toBeInTheDocument();
    }
  });
});

describe('advert detail', () => {
  const report = {
    campaignId: 7,
    totalClicks: 12,
    byDay: [{ day: '2030-03-02', clicks: 12 }],
    label: 'x',
  };

  it('offers cancel only before payment', () => {
    state.getAdvert = { advert: advert(), report, bankDetails: BANK };
    const { unmount } = render(<AdvertDetail id={7} base="/agent/advertising" />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel booking' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, cancel booking' }));
    expect(state.cancelInput).toEqual({ campaignId: 7 });
    unmount();

    state.getAdvert = {
      advert: advert({
        status: 'scheduled',
        effectiveStatus: 'scheduled',
        invoice: invoice({ status: 'paid', amountPaid: 450000 }),
      }),
      report,
      bankDetails: BANK,
    };
    render(<AdvertDetail id={7} base="/agent/advertising" />);
    expect(screen.queryByRole('button', { name: 'Cancel booking' })).not.toBeInTheDocument();
    // Paid: no invoice payment panel either.
    expect(screen.queryByLabelText('Proof of payment file')).not.toBeInTheDocument();
  });

  it('canCancelBooking is false once a proof is pending or paid', () => {
    expect(canCancelBooking({ status: 'invoiced', invoice: { status: 'issued' } })).toBe(true);
    expect(
      canCancelBooking({
        status: 'invoiced',
        invoice: { status: 'submitted' },
        proofPending: true,
      }),
    ).toBe(false);
    expect(canCancelBooking({ status: 'scheduled', invoice: { status: 'paid' } })).toBe(false);
  });

  it('hides the proof form when proof is pending and shows the honest click label', () => {
    state.getAdvert = {
      advert: advert({ proofPending: true, invoice: invoice({ status: 'submitted' }) }),
      report,
      bankDetails: BANK,
    };
    render(<AdvertDetail id={7} base="/agent/advertising" />);
    expect(screen.getByTestId('proof-received-7')).toBeInTheDocument();
    expect(screen.queryByLabelText('Proof of payment file')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel booking' })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Server-counted clicks, deduplicated per visitor per day. Not unique people. Impressions not measured.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('12', { selector: 'span' })).toBeInTheDocument();
  });
});

describe('creative editor', () => {
  const imageAdvert = (over: Record<string, unknown> = {}) => ({
    id: 7,
    advertiserName: 'Acme Realty',
    creativeStatus: 'rejected',
    creativeRejectionReason: 'Logo is unreadable',
    creativeType: 'artwork',
    creative: {
      type: 'artwork',
      imageKey: 'properties/billboard/old.png',
      mobileImageKey: null,
      altText: 'Acme towers at dusk',
    },
    ctaUrl: null,
    destinationKind: 'internal',
    destinationEntityType: 'development',
    destinationEntityId: 4,
    ...over,
  });
  const owner = { kind: 'developer' as const, ownerId: 3 };

  it('offers only the image billboard, shows the rejection reason and resubmits with an internal page', () => {
    state.destinationOptions = [
      { entityType: 'development', entityId: 4, label: 'Sandton Towers', path: '/development/x' },
    ];
    render(
      <AdvertCreativeEditor advert={imageAdvert()} placeName="Sandton" ownerContext={owner} />,
    );
    expect(screen.getByTestId('creative-rejected-reason')).toHaveTextContent('Logo is unreadable');
    // No structured/text option is offered to advertisers.
    expect(screen.queryByLabelText('Headline (70 max)')).not.toBeInTheDocument();
    expect(screen.queryByText(/structured/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Resubmit for review' }));
    expect(state.submitInput).toEqual({
      campaignId: 7,
      creative: {
        type: 'artwork',
        imageKey: 'properties/billboard/old.png',
        mobileImageKey: null,
        altText: 'Acme towers at dusk',
      },
      destination: { kind: 'internal', entityType: 'development', entityId: 4 },
    });
  });

  it('submits an external https destination as a link, not a path', () => {
    render(
      <AdvertCreativeEditor
        advert={imageAdvert({
          destinationKind: 'external',
          destinationEntityType: null,
          destinationEntityId: null,
          ctaUrl: 'https://acme.example/offer',
        })}
        placeName="Sandton"
        ownerContext={owner}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Resubmit for review' }));
    expect(state.submitInput).toMatchObject({ ctaUrl: 'https://acme.example/offer' });
    expect(state.submitInput).not.toHaveProperty('destination');
    fireEvent.change(screen.getByLabelText('Website address (https only)'), {
      target: { value: 'http://insecure.example' },
    });
    expect(screen.getByRole('button', { name: 'Resubmit for review' })).toBeDisabled();
  });

  it('uploads the desktop and mobile images, warns when the ratio is off, and shows the safe area', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:preview');
    URL.revokeObjectURL = vi.fn();
    state.imageSize = { width: 1000, height: 1000 };
    render(
      <AdvertCreativeEditor
        advert={{
          id: 9,
          advertiserName: 'Acme Realty',
          creativeStatus: 'none',
          creativeRejectionReason: null,
        }}
        placeName="Sandton"
        ownerContext={owner}
      />,
    );
    const png = new File(['x'], 'a.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Desktop image'), { target: { files: [png] } });
    expect(await screen.findByTestId('desktop-image-warning')).toHaveTextContent(
      'should be 1600 x 500 px (16:5)',
    );
    fireEvent.change(screen.getByLabelText('Mobile image'), { target: { files: [png] } });
    expect(await screen.findByTestId('mobile-image-warning')).toHaveTextContent('1080 x 1350');
    // Upload completion is async and can lag the warning render on slow CI.
    await vi.waitFor(() => {
      expect(state.uploadInputs.map(input => input.kind)).toEqual(['desktop', 'mobile']);
    });
    expect(await screen.findByTestId('safe-area-overlay')).toBeInTheDocument();
    // Same 16:5 box as the image; 15% top inset (site menu overlays the top), 10% elsewhere.
    const overlay = screen.getByTestId('safe-area-overlay');
    expect(overlay).toHaveStyle({ aspectRatio: '16 / 5' });
    expect(screen.getByTestId('safe-area-box')).toHaveStyle({
      top: '15%',
      right: '10%',
      bottom: '10%',
      left: '10%',
    });
    // The preview is inert and has no disclosure bar or Sponsored wording.
    const preview = screen.getByTestId('advert-preview-9');
    expect(preview.querySelector('[href]')).toBeNull();
    expect(screen.queryByTestId('advert-preview-9-disclosure')).toBeNull();
    expect(preview.textContent).not.toMatch(/sponsored/i);
    expect(preview.querySelector('source')).toHaveAttribute('srcset', 'blob:preview');
  });

  it('shows the help panel with sizes, and the Canva tip, with no Sponsored mention', () => {
    render(
      <AdvertCreativeEditor
        advert={{
          id: 9,
          advertiserName: 'Acme Realty',
          creativeStatus: 'none',
          creativeRejectionReason: null,
        }}
        placeName="Sandton"
        ownerContext={owner}
      />,
    );
    const help = within(screen.getByTestId('billboard-help'));
    expect(help.getByText(/1600 x 500 px \(16:5\)/)).toBeInTheDocument();
    expect(help.getByText(/1080 x 1350 px \(4:5\)/)).toBeInTheDocument();
    expect(help.getByText(/start from a custom size of 1600 x 500 px/)).toBeInTheDocument();
    expect(help.queryByText(/sponsored/i)).toBeNull();
    expect(help.getByText("The whole image is the link. Don't draw buttons.")).toBeInTheDocument();
    expect(
      help.getByText(/site menu sits over the top of your banner.*top 15% \(about 75px of 500\)/),
    ).toBeInTheDocument();
  });

  it('warns when the linked page is no longer published, and notes a legacy text advert', () => {
    render(
      <AdvertCreativeEditor
        advert={imageAdvert({ destinationUnpublished: true, creativeType: 'structured' })}
        placeName="Sandton"
        ownerContext={owner}
      />,
    );
    expect(screen.getByTestId('destination-unpublished-warning')).toHaveTextContent(
      "Your billboard's link is no longer valid",
    );
    expect(screen.getByTestId('legacy-text-note')).toBeInTheDocument();
  });

  it('keeps submit disabled until the advert is complete', () => {
    render(
      <AdvertCreativeEditor
        advert={{
          id: 8,
          advertiserName: 'Acme Realty',
          creativeStatus: 'none',
          creativeRejectionReason: null,
        }}
        placeName="Sandton"
      />,
    );
    expect(screen.getByRole('button', { name: 'Submit for review' })).toBeDisabled();
  });
});

describe('navigation', () => {
  it('shows Advertising for agent, agency admin and developer, not for a buyer', () => {
    expect(advertisingNavItemForRole('agent')).toEqual({
      label: 'Advertising',
      href: '/agent/advertising',
    });
    expect(advertisingNavItemForRole('agency_admin')).toEqual({
      label: 'Advertising',
      href: '/agency/advertising',
    });
    expect(advertisingNavItemForRole('property_developer')).toEqual({
      label: 'Advertising',
      href: '/developer/advertising',
    });
    expect(advertisingNavItemForRole('visitor')).toBeNull();
    expect(advertisingNavItemForRole(undefined)).toBeNull();
  });

  it('formats money as R with thousands separators', () => {
    expect(formatRand(450000)).toBe('R4,500');
    expect(formatRand(150000000)).toBe('R1,500,000');
    expect(formatRand(450050)).toBe('R4,500.50');
  });
});
