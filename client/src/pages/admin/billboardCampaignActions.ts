import {
  canTransitionLocationBillboardCampaign,
  locationBillboardScheduleBlock,
  type LocationBillboardAdvertiserStatus,
  type LocationBillboardCampaignStatus,
  type LocationBillboardCreativeStatus,
  type LocationBillboardScheduleBlock,
} from '@shared/locationBillboardPolicy';

/**
 * Which operator buttons a campaign shows. This only hides buttons that cannot
 * apply; the server transition table stays the authority and re-checks every
 * action.
 */
export type BillboardCampaignAction =
  | 'quote'
  | 'issueInvoice'
  | 'setCreative'
  | 'approveCreative'
  | 'rejectCreative'
  | 'schedule'
  | 'activate'
  | 'pause'
  | 'resume'
  | 'end'
  | 'cancel';

export type BillboardOperatorCampaign = {
  status: string;
  effectiveStatus: string;
  creativeStatus: string;
  endsAt: string | Date | null;
  invoice: { status: string } | null;
};

const TERMINAL = new Set(['ended', 'cancelled']);

export function allowedBillboardActions(
  campaign: BillboardOperatorCampaign,
): ReadonlySet<BillboardCampaignAction> {
  const actions = new Set<BillboardCampaignAction>();
  const status = campaign.status as LocationBillboardCampaignStatus;
  // Time-derived expiry: past its window nothing further applies.
  if (TERMINAL.has(status) || TERMINAL.has(campaign.effectiveStatus)) return actions;

  const can = (to: LocationBillboardCampaignStatus) =>
    canTransitionLocationBillboardCampaign(status, to);

  if (can('quoted')) actions.add('quote');
  if (can('invoiced')) actions.add('issueInvoice');
  if (can('scheduled')) actions.add('schedule');
  if (status === 'scheduled' && can('active')) actions.add('activate');
  if (status === 'active' && can('paused')) actions.add('pause');
  if (status === 'paused' && can('active')) actions.add('resume');
  if (can('ended')) actions.add('end');
  if (can('cancelled')) actions.add('cancel');

  actions.add('setCreative');
  if (campaign.creativeStatus === 'submitted') {
    actions.add('approveCreative');
    actions.add('rejectCreative');
  }
  return actions;
}

export type BillboardChecklistItem = { key: string; label: string; ok: boolean };

/** Why a campaign is, or is not, live. */
export function billboardChecklist(input: {
  advertiserStatus: LocationBillboardAdvertiserStatus | string | undefined;
  invoiceStatus: string | null;
  creativeStatus: LocationBillboardCreativeStatus | string;
  startsAt: string | Date | null;
  endsAt: string | Date | null;
  productEnabled: boolean | undefined;
  now?: Date;
}): BillboardChecklistItem[] {
  const now = input.now ?? new Date();
  const start = toDate(input.startsAt);
  const end = toDate(input.endsAt);
  const inWindow = Boolean(start && end && start <= now && now < end);
  return [
    { key: 'advertiser', label: 'Advertiser approved', ok: input.advertiserStatus === 'approved' },
    {
      key: 'invoice',
      label: 'Invoice paid and finance-verified',
      ok: input.invoiceStatus === 'paid',
    },
    { key: 'creative', label: 'Creative approved', ok: input.creativeStatus === 'approved' },
    { key: 'window', label: 'Inside its 30-day window', ok: inWindow },
    { key: 'product', label: 'Billboard product enabled', ok: input.productEnabled === true },
  ];
}

function toDate(value: string | Date | null): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  // DB datetimes are UTC without a zone suffix.
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(' ', 'T')}Z`;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const SCHEDULE_BLOCK_LABELS: Record<LocationBillboardScheduleBlock, string> = {
  not_invoiced: 'Not invoiced yet',
  invoice_not_paid: 'Invoice not paid',
  payment_not_verified: 'Payment not verified by finance',
  creative_not_approved: 'Creative not approved',
  advertiser_not_approved: 'Advertiser not approved',
  window_missing: 'No window set',
  window_already_ended: 'Window already ended',
};

/** Why Schedule is blocked (client mirror of the server check), or null when ready. */
export function billboardScheduleBlockReason(input: {
  campaign: BillboardOperatorCampaign;
  advertiserStatus: string | undefined;
  now?: Date;
}): string | null {
  const block = locationBillboardScheduleBlock({
    status: input.campaign.status as LocationBillboardCampaignStatus,
    invoiceStatus: input.campaign.invoice?.status ?? null,
    verifiedPaymentCount: input.campaign.invoice?.status === 'paid' ? 1 : 0,
    creativeStatus: input.campaign.creativeStatus as LocationBillboardCreativeStatus,
    advertiserStatus: (input.advertiserStatus ??
      'pending_review') as LocationBillboardAdvertiserStatus,
    endsAt: toDate(input.campaign.endsAt),
    now: input.now ?? new Date(),
  });
  return block ? SCHEDULE_BLOCK_LABELS[block] : null;
}
