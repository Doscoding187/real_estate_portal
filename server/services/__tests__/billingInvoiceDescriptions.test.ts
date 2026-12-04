import { describe, expect, it, vi } from 'vitest';

const labels = vi.hoisted(() => new Map<string, { label: string }>());
vi.mock('../canonicalPlaceSearchService', () => ({
  loadCanonicalPlaceSearchProjection: async () => ({ labels, executions: new Map() }),
}));

import { withInvoiceDescriptions } from '../billingInvoiceDescriptions';

function fakeDb(rows: unknown[]) {
  const chain: any = new Proxy(() => undefined, {
    get(_target, prop) {
      if (prop === 'then') return (resolve: (value: unknown) => void) => resolve(rows);
      return () => chain;
    },
  });
  return { select: () => chain } as any;
}

describe('billing history invoice descriptions', () => {
  it('labels a billboard invoice with its place name and leaves others alone', async () => {
    labels.set('pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa', { label: 'Sandton' });
    const db = fakeDb([{ invoiceId: 11, placeId: 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa' }]);
    const result = await withInvoiceDescriptions(db, [
      { id: 11, commercialTermKind: 'location_billboard' },
      { id: 12, commercialTermKind: 'paid_launch_access' },
      { id: 13, commercialTermKind: null },
    ]);
    expect(result.map(row => row.description)).toEqual(['Location billboard: Sandton', null, null]);
  });

  it('falls back to a plain label when the place name cannot be resolved', async () => {
    labels.clear();
    const db = fakeDb([{ invoiceId: 11, placeId: 'pl-place-01-bbbbbbbbbbbbbbbbbbbbbbbb' }]);
    const [row] = await withInvoiceDescriptions(db, [
      { id: 11, commercialTermKind: 'location_billboard' },
    ]);
    expect(row.description).toBe('Location billboard');
  });

  it('does not query when there is no billboard invoice', async () => {
    const db = {
      select: () => {
        throw new Error('should not query');
      },
    };
    const rows = await withInvoiceDescriptions(db, [{ id: 1, commercialTermKind: null }]);
    expect(rows[0].description).toBeNull();
  });
});
