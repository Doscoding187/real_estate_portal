import {
  listingReviewHref,
  getPrivateListingActionIds,
  getPublicAgentListingActionIds,
} from './agentListingActionIds';

type Listing = {
  id: number;
  title: string;
  status: string;
  updatedAt?: string | Date;
  createdAt?: string | Date;
};

function latest(rows: Listing[]) {
  const time = (row: Listing) => new Date(row.updatedAt ?? row.createdAt ?? 0).getTime() || 0;
  return [...rows].sort((a, b) => time(b) - time(a))[0];
}

// The authoring feed owns drafts and review. Only a property row can supply
// the public URL. Both feeds are bounded, so an absent row is not a zero count.
export function agentListingProgress(input: {
  authored: Listing[];
  active: Listing[];
  hasHistory: boolean;
  loading: boolean;
  failed: boolean;
}) {
  const { authored, active } = input;
  if (input.failed) {
    return {
      state: 'error' as const,
      eyebrow: 'Listing status unavailable',
      title: 'We couldn’t check your listings.',
      description: 'Check your saved work before starting another listing.',
      actionLabel: 'Open listings',
      actionHref: '/agent/listings',
    };
  }
  if (input.loading) {
    return {
      state: 'loading' as const,
      eyebrow: 'Listings',
      title: 'Checking your listings…',
      description: 'Looking for drafts, review updates and active properties.',
      actionLabel: '',
      actionHref: '',
    };
  }
  const rejected = latest(authored.filter(row => row.status === 'rejected'));
  if (rejected) {
    return {
      state: 'rejected' as const,
      eyebrow: 'Changes requested',
      title: 'Your listing needs attention.',
      description: `Read the feedback for ${rejected.title || 'your property'}, make the changes and resubmit the same listing.`,
      actionLabel: 'Review feedback',
      actionHref: listingReviewHref('rejected', rejected.id),
    };
  }
  const property = latest(active);
  if (property) {
    const { publicPropertyId } = getPublicAgentListingActionIds({
      propertyId: property.id,
      sourceListingId: null,
    });
    if (publicPropertyId) {
      return {
        state: 'active' as const,
        eyebrow: 'Active listing',
        title: 'Check your property page.',
        description: `Open ${property.title || 'your property'} to check the photos and contact details before sharing the link.`,
        actionLabel: 'View property',
        actionHref: `/property/${publicPropertyId}`,
      };
    }
  }
  const draft = latest(authored.filter(row => row.status === 'draft'));
  if (draft) {
    const { editListingId } = getPrivateListingActionIds(draft.id);
    return {
      state: 'draft' as const,
      eyebrow: 'Listing in progress',
      title: 'Continue your listing draft.',
      description: `${draft.title || 'Your property'} is saved privately. Finish the details and submit it for review.`,
      actionLabel: 'Continue draft',
      actionHref: editListingId
        ? `/listings/create?id=${editListingId}&edit=true`
        : '/agent/listings?tab=draft',
    };
  }
  const pending = latest(authored.filter(row => row.status === 'pending_review'));
  if (pending) {
    return {
      state: 'pending' as const,
      eyebrow: 'Listing submitted',
      title: 'Your listing is in review.',
      description: `${pending.title || 'Your property'} is waiting for review. Check your profile while you wait.`,
      actionLabel: 'View review status',
      actionHref: listingReviewHref('pending', pending.id),
    };
  }
  if (input.hasHistory || authored.length || active.length) {
    return {
      state: 'history' as const,
      eyebrow: 'Listing history',
      title: 'Review your inventory.',
      description: 'Check the status of your existing properties or add another listing.',
      actionLabel: 'Manage listings',
      actionHref: '/agent/listings',
    };
  }
  return {
    state: 'empty' as const,
    eyebrow: 'Get started',
    title: 'Get your first property live.',
    description: 'Add property details and photos, then submit your listing for review.',
    actionLabel: 'Add your first listing',
    actionHref: '/listings/create',
  };
}
