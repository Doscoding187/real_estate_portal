import { describe, expect, it } from 'vitest';
import { matchesTransactionFilter, transactionType } from './workspace';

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
});
