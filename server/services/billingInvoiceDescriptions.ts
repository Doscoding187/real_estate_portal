import { inArray } from 'drizzle-orm';
import { locationBillboardCampaigns } from '../../drizzle/schema';
import { loadCanonicalPlaceSearchProjection } from './canonicalPlaceSearchService';

export const LOCATION_BILLBOARD_INVOICE_KIND = 'location_billboard';

/**
 * Adds a customer-facing `description` to invoices in billing history. A
 * location billboard invoice reads "Location billboard: {place name}"; every
 * other invoice gets `description: null` and keeps its existing label.
 */
export async function withInvoiceDescriptions<
  T extends { id: number; commercialTermKind?: string | null },
>(db: any, invoices: T[]): Promise<Array<T & { description: string | null }>> {
  const billboardIds = invoices
    .filter(invoice => invoice.commercialTermKind === LOCATION_BILLBOARD_INVOICE_KIND)
    .map(invoice => Number(invoice.id));
  const names = new Map<number, string>();
  if (billboardIds.length) {
    try {
      const campaigns: Array<{ invoiceId: number | null; placeId: string }> = await db
        .select({
          invoiceId: locationBillboardCampaigns.invoiceId,
          placeId: locationBillboardCampaigns.canonicalPlaceId,
        })
        .from(locationBillboardCampaigns)
        .where(inArray(locationBillboardCampaigns.invoiceId, billboardIds));
      const placeIds = Array.from(new Set(campaigns.map(row => String(row.placeId))));
      const projection = placeIds.length
        ? await loadCanonicalPlaceSearchProjection(undefined, { placeIds })
        : null;
      for (const row of campaigns) {
        const label = projection?.labels.get(String(row.placeId))?.label;
        if (row.invoiceId != null) names.set(Number(row.invoiceId), label ?? '');
      }
    } catch (error) {
      console.error('[Billing] Billboard invoice description lookup failed', {
        message: error instanceof Error ? error.message : 'unknown',
      });
    }
  }
  return invoices.map(invoice => {
    if (invoice.commercialTermKind !== LOCATION_BILLBOARD_INVOICE_KIND) {
      return { ...invoice, description: null };
    }
    const place = names.get(Number(invoice.id));
    return {
      ...invoice,
      description: place ? `Location billboard: ${place}` : 'Location billboard',
    };
  });
}
