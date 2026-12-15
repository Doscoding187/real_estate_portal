import { readCorePropertyInformation } from '@shared/core-property-information';
import { isLandVerticalAvailable } from '@shared/landLaunchPolicy';
import { authoredTransactionType, stages, type Pipeline, type Property, type Authored } from './today/workspace';

export const listingTabs = [
  ['active', 'Active'],
  ['draft', 'Drafts'],
  ['pending', 'In review'],
  ['rejected', 'Changes needed'],
  ['sold', 'Sold'],
  ['let', 'Let'],
  ['archived', 'Unpublished'],
  ['land', 'Land'],
] as const;
export type ListingTab = (typeof listingTabs)[number][0];
export function listingTabFromSearch(search: string): ListingTab {
  const tab = new URLSearchParams(search).get('tab');
  if (tab === 'land' && !isLandVerticalAvailable()) return 'active';
  return listingTabs.find(([key]) => key === tab)?.[0] ?? 'active';
}
export function privateStatus(tab: ListingTab) {
  if (tab === 'pending') return 'pending_review';
  if (tab === 'draft' || tab === 'rejected') return tab;
  return undefined;
}

// Numbers on the inventory card must describe the exact CRM filter it opens.
// In particular, a property's lifetime counter need not reflect current custody.
export function enquiryIndex(pipeline: Pipeline) {
  const counts = new Map<number, { total: number; fresh: number }>();
  for (const stage of stages) {
    for (const lead of pipeline[stage] ?? []) {
      const id = lead.property?.id;
      if (!id || !Number.isSafeInteger(id) || id < 1) continue;
      const count = counts.get(id) ?? { total: 0, fresh: 0 };
      count.total++;
      if (stage === 'new' && lead.status === 'new') count.fresh++;
      counts.set(id, count);
    }
  }
  return counts;
}

export function privateInventoryRow(listing: Authored) {
  const core = readCorePropertyInformation(listing.propertyType, listing.propertyDetails);
  // The summary returns only a cover image. Full media readiness belongs to the editor.
  return {
    id: listing.id,
    listingId: listing.id,
    publicPropertyId: null,
    title: listing.title || 'Untitled listing',
    action: listing.action,
    listingType: authoredTransactionType(listing.action),
    address: listing.address,
    city: listing.city,
    suburb: listing.suburb,
    province: listing.province,
    price: Number((listing.action === 'rent'
      ? listing.pricing?.monthlyRent
      : listing.action === 'auction'
        ? listing.pricing?.startingBid
        : listing.pricing?.askingPrice) ?? 0),
    bedrooms: core.bedrooms?.status === 'known' ? core.bedrooms.value : null,
    bathrooms: core.bathrooms?.status === 'known' ? core.bathrooms.value : null,
    houseAreaM2: core.internalArea?.status === 'known' ? core.internalArea.valueM2 : null,
    erfSizeM2: core.erfArea?.status === 'known' ? core.erfArea.valueM2 : null,
    primaryImage: listing.primaryImage,
    status: listing.status,
    approvalStatus: listing.approvalStatus,
    canonicalPlaceId: listing.canonicalPlaceId,
    rejectionReason: listing.rejectionReason,
    rejectionReasons: listing.rejectionReasons,
    rejectionNote: listing.rejectionNote,
  };
}

export function propertyInventoryPrice(listing: Property) {
  const price = listing.listingType === 'rent'
    ? listing.pricing?.monthlyRent
    : listing.listingType === 'auction'
      ? listing.pricing?.startingBid
      : listing.listingType === 'sale'
        ? listing.pricing?.askingPrice
        : null;
  return Number(price ?? listing.price ?? 0);
}

export function propertyInventoryRow(
  listing: Property,
  counts: ReturnType<typeof enquiryIndex> | null,
) {
  const count = counts?.get(listing.id);
  return {
    ...listing,
    title: listing.title || 'Untitled property',
    listingId: listing.sourceListingId == null ? null : Number(listing.sourceListingId),
    publicPropertyId: listing.id,
    houseAreaM2: listing.internalAreaM2 ?? listing.area,
    price: propertyInventoryPrice(listing),
    enquiries: counts ? (count?.total ?? 0) : null,
    newEnquiries: count?.fresh,
  };
}
