import { describe, expect, it } from 'vitest';
import {
  allowedBillboardActions,
  billboardChecklist,
  billboardScheduleBlockReason,
  type BillboardOperatorCampaign,
} from '../billboardCampaignActions';

const base: BillboardOperatorCampaign = {
  status: 'draft',
  effectiveStatus: 'draft',
  creativeStatus: 'none',
  endsAt: '2099-01-31 00:00:00',
  invoice: null,
};
const actions = (over: Partial<BillboardOperatorCampaign>) => [
  ...allowedBillboardActions({ ...base, ...over }),
];

describe('allowedBillboardActions', () => {
  it('draft: quote, creative entry and cancel only', () => {
    expect(actions({})).toEqual(expect.arrayContaining(['quote', 'setCreative', 'cancel']));
    expect(actions({})).not.toContain('issueInvoice');
    expect(actions({})).not.toContain('activate');
  });
  it('quoted: issue invoice, not quote again', () => {
    expect(actions({ status: 'quoted' })).toContain('issueInvoice');
    expect(actions({ status: 'quoted' })).not.toContain('quote');
  });
  it('invoiced: schedule is offered', () => {
    expect(actions({ status: 'invoiced' })).toContain('schedule');
  });
  it('scheduled: activate; active: pause and end; paused: resume', () => {
    expect(actions({ status: 'scheduled' })).toContain('activate');
    expect(actions({ status: 'active' })).toEqual(expect.arrayContaining(['pause', 'end']));
    expect(actions({ status: 'active' })).not.toContain('resume');
    expect(actions({ status: 'paused' })).toContain('resume');
    expect(actions({ status: 'paused' })).not.toContain('pause');
  });
  it('creative review buttons only when a creative is submitted', () => {
    expect(actions({ creativeStatus: 'none' })).not.toContain('approveCreative');
    expect(actions({ creativeStatus: 'approved' })).not.toContain('approveCreative');
    expect(actions({ creativeStatus: 'submitted' })).toEqual(
      expect.arrayContaining(['approveCreative', 'rejectCreative']),
    );
  });
  it.each(['ended', 'cancelled'])('%s: no actions', status => {
    expect(actions({ status, effectiveStatus: status, creativeStatus: 'submitted' })).toEqual([]);
  });
  it('time-derived expiry hides every action', () => {
    expect(actions({ status: 'active', effectiveStatus: 'ended' })).toEqual([]);
  });
});

describe('billboardChecklist', () => {
  const now = new Date('2030-01-10T00:00:00Z');
  it('shows exactly which gate is failing', () => {
    const list = billboardChecklist({
      advertiserStatus: 'approved',
      invoiceStatus: 'issued',
      creativeStatus: 'approved',
      startsAt: '2030-01-01 00:00:00',
      endsAt: '2030-01-31 00:00:00',
      productEnabled: false,
      now,
    });
    expect(Object.fromEntries(list.map(i => [i.key, i.ok]))).toEqual({
      advertiser: true,
      invoice: false,
      creative: true,
      window: true,
      product: false,
    });
  });
  it('is all green when everything passes', () => {
    const list = billboardChecklist({
      advertiserStatus: 'approved',
      invoiceStatus: 'paid',
      creativeStatus: 'approved',
      startsAt: '2030-01-01 00:00:00',
      endsAt: '2030-01-31 00:00:00',
      productEnabled: true,
      now,
    });
    expect(list.every(i => i.ok)).toBe(true);
  });
});

describe('billboardScheduleBlockReason', () => {
  const invoiced = { ...base, status: 'invoiced', effectiveStatus: 'invoiced' };
  it('names the blocker', () => {
    expect(billboardScheduleBlockReason({ campaign: invoiced, advertiserStatus: 'approved' })).toBe(
      'Invoice not paid',
    );
    expect(
      billboardScheduleBlockReason({
        campaign: { ...invoiced, invoice: { status: 'paid' } },
        advertiserStatus: 'approved',
      }),
    ).toBe('Creative not approved');
  });
  it('is null when ready', () => {
    expect(
      billboardScheduleBlockReason({
        campaign: { ...invoiced, invoice: { status: 'paid' }, creativeStatus: 'approved' },
        advertiserStatus: 'approved',
      }),
    ).toBeNull();
  });
});
