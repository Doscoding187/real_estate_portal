type PublicAgentListingIdentity = {
  propertyId: number | null | undefined;
  sourceListingId: number | null | undefined;
};

const usableId = (value: number | null | undefined) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;

export function getPrivateListingActionIds(listingId: number | null | undefined) {
  const sourceListingId = usableId(listingId);

  return {
    editListingId: sourceListingId,
    deleteListingId: sourceListingId,
    publicPropertyId: null,
  };
}

export function getPublicAgentListingActionIds({
  propertyId,
  sourceListingId,
}: PublicAgentListingIdentity) {
  return {
    editListingId: usableId(sourceListingId),
    deletePropertyId: usableId(propertyId),
    publicPropertyId: usableId(propertyId),
  };
}

// Only the private authoring feed may resolve this target. Its ID is never
// interchangeable with the ID of a public property, even if the numbers match.
export function listingReviewHref(tab: 'pending' | 'rejected', id: number) {
  const listingId = usableId(id);
  return '/agent/listings?tab=' + tab + (listingId ? '&listingId=' + listingId : '');
}

export function reviewTargetId(search: string) {
  const raw = new URLSearchParams(search).get('listingId');
  return raw && /^[1-9]\d*$/.test(raw) ? usableId(Number(raw)) : null;
}
