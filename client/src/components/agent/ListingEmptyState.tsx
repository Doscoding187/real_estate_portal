import { ArrowRight, House, Search } from 'lucide-react';
import { useLocation } from 'wouter';
import { trpc } from '@/lib/trpc';
import { agentListingProgress } from '@/lib/agentListingProgress';
import { Button } from '@/components/ui/button';
import { WorkspaceRetry } from './WorkspaceHeader';
import { type ListingTab } from './listingWorkspace';
import { heading, panel } from './today/styles';

const emptyCopy: Record<ListingTab, string> = {
  active: 'No active properties found',
  draft: 'No saved drafts found',
  pending: 'No listings waiting for review',
  rejected: 'No changes requested',
  archived: 'No unpublished properties found',
  sold: 'No sold properties found',
  let: 'No let properties found',
  land: 'No land listings found',
};

// An agent returning to a quiet portfolio may already have a saved property.
// Reuse Today's authoring query and priority order before suggesting another one.
export function ListingEmptyState({
  tab,
  searching,
  clear,
  start,
  startLabel,
}: {
  tab: ListingTab;
  searching: boolean;
  clear: () => void;
  start: () => void;
  startLabel: string;
}) {
  const [, navigate] = useLocation();
  const checkSaved = tab === 'active' && !searching;
  const saved = trpc.listing.myListings.useQuery(
    { limit: 24, offset: 0 },
    { enabled: checkSaved, retry: false },
  );
  if (checkSaved && saved.isError)
    return <WorkspaceRetry label="your saved listings" retry={() => void saved.refetch()} />;
  if (checkSaved && saved.isLoading) return <p role="status">Checking for saved work…</p>;
  const progress = checkSaved
    ? agentListingProgress({
        authored: saved.data ?? [],
        active: [],
        hasHistory: false,
        loading: false,
        failed: false,
      })
    : null;
  const action =
    progress && ['draft', 'pending', 'rejected'].includes(progress.state) ? progress : null;
  return (
    <section className={panel + ' flex flex-col items-center gap-3 px-5 py-12 text-center'}>
      <span className="rounded-2xl bg-blue-50 p-3 text-primary">
        {searching ? <Search /> : <House />}
      </span>
      <h2 className={heading}>
        {searching ? 'No matching listings' : (action?.title ?? emptyCopy[tab])}
      </h2>
      {searching ? (
        <Button variant="outline" onClick={clear}>
          Clear search
        </Button>
      ) : action ? (
        <>
          <p className="max-w-md break-words text-sm text-slate-600">{action.description}</p>
          <Button onClick={() => navigate(action.actionHref)}>
            {action.actionLabel}
            <ArrowRight size={16} />
          </Button>
        </>
      ) : tab === 'active' || tab === 'draft' ? (
        <>
          <p className="max-w-sm text-sm text-slate-600">
            Start privately, add photos and details, then submit for review.
          </p>
          <Button onClick={start}>{startLabel}</Button>
        </>
      ) : (
        <Button variant="outline" onClick={() => navigate('/agent/listings')}>
          Back to active listings
        </Button>
      )}
    </section>
  );
}
