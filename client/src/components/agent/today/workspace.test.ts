import { describe, expect, it } from 'vitest';
import { agenda, filterPipeline, matchesTransactionFilter, transactionType } from './workspace';
import { authoredTransactionType } from './workspace';

describe('workspace transaction filter', () => {
  it('uses only canonical listing type and keeps unclassified records selectable', () => {
    expect(transactionType('rent')).toBe('rent');
    expect(transactionType('sale')).toBe('sale');
    expect(transactionType(undefined)).toBe('unknown');
    expect(matchesTransactionFilter(undefined, 'all')).toBe(true);
    expect(matchesTransactionFilter(undefined, 'unknown')).toBe(true);
    expect(matchesTransactionFilter('rent', 'sale')).toBe(false);
    expect(matchesTransactionFilter('sale', 'sale')).toBe(true);
  });

  it('keeps sale, rent, and unknown enquiries in their own scoped queues and counts', () => {
    const sale = { id: 1, status: 'new', property: { id: 10, listingType: 'sale' } } as never;
    const rent = { id: 2, status: 'new', property: { id: 11, listingType: 'rent' } } as never;
    const unknown = { id: 3, status: 'new', name: 'Unmatched contact' } as never;
    const pipeline = { new: [sale, rent, unknown], contacted: [], viewing: [], offer: [] };

    expect(filterPipeline(pipeline, 'sale').new).toEqual([sale]);
    expect(filterPipeline(pipeline, 'rent').new).toEqual([rent]);
    expect(filterPipeline(pipeline, 'unknown').new).toEqual([unknown]);
  });

  it('resolves a showing by its public property ID even when a private listing shares that ID', () => {
    const showing = {
      id: 7,
      scheduledAt: '2026-12-19T10:00:00.000Z',
      status: 'scheduled',
      propertyId: 24,
      listingId: 24,
    } as never;
    const publicProperty = { id: 24, title: 'Public rental', listingType: 'rent' } as never;
    const authored = [{ id: 24, title: 'Private sale draft' }] as never;

    expect(agenda([showing], {}, [publicProperty], authored)[0]).toMatchObject({
      title: 'Public rental',
      transaction: 'rent',
    });
  });

  it('classifies rent by transaction while retaining monthly rent as its inventory price', async () => {
    const { privateInventoryRow } = await import('../listingWorkspace');
    const rental = {
      id: 24,
      title: 'Garden cottage',
      action: 'rent',
      pricing: { monthlyRent: 12500, askingPrice: 900000 },
      propertyType: 'residential',
      propertyDetails: {},
    } as never;

    expect(authoredTransactionType('rent')).toBe('rent');
    expect(privateInventoryRow(rental)).toMatchObject({ listingType: 'rent', price: 12500 });
  });
});
