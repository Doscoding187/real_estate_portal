import { useEffect, useState } from 'react';
import { useLocation, useSearch } from 'wouter';
import { useAuth } from '@/_core/hooks/useAuth';
import { AgentAppShell } from '@/components/agent/AgentAppShell';
import { agentPageStyles } from '@/components/agent/agentPageStyles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { WorkspaceHeader, WorkspaceRetry } from '@/components/agent/WorkspaceHeader';
import { ListingEmptyState } from '@/components/agent/ListingEmptyState';
import {
  enquiryIndex,
  listingTabs,
  listingTabFromSearch,
  privateInventoryRow,
  privateStatus,
  propertyInventoryRow,
  type ListingTab,
} from '@/components/agent/listingWorkspace';
import { panel } from '@/components/agent/today/styles';
import { WorkspaceTransaction, workspaceHref, workspaceTransaction } from '@/components/agent/WorkspaceTransaction';
import { isLiveProperty, matchesTransactionFilter, type TransactionFilter, workspaceInventoryLimit } from '@/components/agent/today/workspace';
import {
  Search,
  Users,
  ArrowLeft,
  Building2,
  List,
  LayoutGrid,
  Clock3,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { toast } from 'sonner';
import { trpc } from '@/lib/trpc';
import { Skeleton } from '@/components/ui/skeleton';
import { AgentListingInventoryCard } from '@/components/agent/AgentListingInventoryCard';
import {
  AgentServicesReferral,
  AgentServicesReferralPanel,
} from '@/components/agent/AgentServicesReferral';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AgentFeatureLockedState } from '@/components/agent/AgentFeatureLockedState';
import { AgentJourneyStatusErrorState } from '@/components/agent/AgentJourneyStatusErrorState';
import { useAgentOnboardingStatus } from '@/hooks/useAgentOnboardingStatus';
import { openPlanGate } from '@/lib/agentPlanGate';
import {
  getAgentJourneyAction,
  isAgentProfileJourneyStep,
  getPublishBlock,
  isAgentPaymentBlocked,
  isAgentPlanEntitled,
  isAgentWorkspaceOpen,
} from '@/lib/agentJourney';
import {
  reviewTargetId,
  getPrivateListingActionIds,
  getPublicAgentListingActionIds,
} from '@/lib/agentListingActionIds';
import { cn } from '@/lib/utils';
import { isLandVerticalAvailable } from '@shared/landLaunchPolicy';
import { AgentLandListings } from '@/components/agent/AgentLandListings';

const PAGE_SIZE = 12;
type SortOrder = 'newest' | 'oldest' | 'title' | 'price_low' | 'price_high';

export default function AgentListings() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const transaction = workspaceTransaction(search);
  const activeTab = listingTabFromSearch(search);
  const focusId =
    activeTab === 'pending' || activeTab === 'rejected' ? reviewTargetId(search) : null;
  const { user } = useAuth();
  const {
    status,
    isLoading: statusLoading,
    error: statusError,
    retry: retryStatus,
    agentLaunchAccessAvailable,
  } = useAgentOnboardingStatus({
    requireDashboardUnlocked: true,
  });
  const workspaceOpen = !statusLoading && !statusError && isAgentWorkspaceOpen(status);
  const dashboardUnlocked = !!user && workspaceOpen && isAgentPlanEntitled(status);
  const publishBlock = dashboardUnlocked ? getPublishBlock(status) : null;
  const journeyAction = getAgentJourneyAction(status, { agentLaunchAccessAvailable });
  const needsProfileCompletion = isAgentProfileJourneyStep(status);
  const startListing = () => {
    if (!dashboardUnlocked) return;
    if (publishBlock) {
      setLocation(publishBlock.href);
      return;
    }
    setLocation('/listings/create');
  };

  return (
    <AgentAppShell>
      <main className={agentPageStyles.container}>
        {statusLoading ? (
          <AgentFeatureLockedState
            title="Preparing your listings workspace"
            description="We are checking your onboarding and publishing access before loading inventory management."
            actionLabel="Loading"
            onAction={() => {}}
            isLoading
          />
        ) : statusError ? (
          <AgentJourneyStatusErrorState onRetry={retryStatus} />
        ) : workspaceOpen && !dashboardUnlocked && !isAgentPaymentBlocked(status) ? (
          <AgentFeatureLockedState
            title="Listings unlock with a plan"
            description="Choose a plan to create, manage and publish listings. Only your profile is open before payment."
            actionLabel="Get access"
            onAction={openPlanGate}
          />
        ) : !dashboardUnlocked ? (
          <div className="space-y-4">
            <AgentFeatureLockedState
              title={
                needsProfileCompletion
                  ? 'Complete your profile before opening listings'
                  : journeyAction.title
              }
              description={
                needsProfileCompletion
                  ? 'Complete the remaining professional profile details to unlock your Agent workspace.'
                  : journeyAction.description
              }
              actionLabel={journeyAction.waiting ? 'Return to dashboard' : journeyAction.label}
              onAction={() =>
                setLocation(journeyAction.waiting ? '/agent/dashboard' : journeyAction.href)
              }
            />
            <AgentServicesReferralPanel />
          </div>
        ) : (
          <>
            <WorkspaceHeader
              title="Listings"
              description="Manage your properties from private draft to client enquiries."
            >
              <Button variant="outline" onClick={() => setLocation('/agent/commercial')}>
                <Building2 size={16} />
                Commercial inventory
              </Button>
              {isLandVerticalAvailable() && (
                <Button variant="outline" onClick={() => setLocation('/agent/land/create')}>
                  Land listing
                </Button>
              )}
              <Button onClick={() => setLocation(workspaceHref('/agent/leads', transaction))}>
                <Users size={16} />
                Leads &amp; CRM
              </Button>
            </WorkspaceHeader>
            {publishBlock && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                {publishBlock.description}
              </p>
            )}
            {activeTab !== 'land' && !focusId && <WorkspaceTransaction />}
            <nav
              aria-label="Listing status"
              className={cn(panel, 'grid grid-cols-12 gap-1 p-1.5 xl:flex')}
            >
              {listingTabs
                .filter(([key]) => key !== 'land' || isLandVerticalAvailable())
                .map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-current={activeTab === key ? 'page' : undefined}
                    className={cn(
                      'min-h-10 rounded-xl px-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 aria-[current=page]:bg-blue-50 aria-[current=page]:text-primary sm:px-2 sm:text-[13px] xl:flex-1',
                      !isLandVerticalAvailable() && ['sold', 'let', 'archived'].includes(key)
                        ? 'col-span-4'
                        : 'col-span-3',
                    )}
                    onClick={() => setLocation(workspaceHref('/agent/listings?tab=' + key, transaction))}
                  >
                    {label}
                  </button>
                ))}
            </nav>
            {activeTab === 'land' ? (
              <AgentLandListings />
            ) : (
              <Inventory
                key={activeTab + '-' + focusId}
                activeTab={activeTab}
                focusId={focusId}
                start={startListing}
                startLabel={publishBlock?.label ?? 'Create listing'}
                publishBlock={publishBlock}
                transaction={transaction}
              />
            )}
            <AgentServicesReferralPanel />
          </>
        )}
      </main>
    </AgentAppShell>
  );
}

// This subtree is mounted only after the account gate has succeeded. A lapse
// removes the rows and dialogs, including any data still held by React Query.
function Inventory({
  activeTab,
  focusId,
  start,
  startLabel,
  publishBlock,
  transaction,
}: {
  activeTab: Exclude<ListingTab, 'land'>;
  focusId: number | null;
  start: () => void;
  startLabel: string;
  publishBlock: ReturnType<typeof getPublishBlock>;
  transaction: TransactionFilter;
}) {
  const [, setLocation] = useLocation();
  const [searchQuery, setSearchQuery] = useState('');
  const [view, setView] = useState<'list' | 'grid'>('list');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [page, setPage] = useState(1);

  const status = privateStatus(activeTab);
  const isDraftOrPending = !!status;
  const publicStatus = activeTab === 'let' ? 'rented' : activeTab;
  const properties = trpc.agent.getMyListings.useQuery(
    { status: publicStatus, limit: workspaceInventoryLimit },
    { enabled: !status, retry: false },
  );
  const authored = trpc.listing.myListings.useQuery(
    { status, limit: workspaceInventoryLimit },
    { enabled: !!status, retry: false },
  );
  const pipeline = trpc.agent.getLeadsPipeline.useQuery(
    { filters: {} },
    { enabled: !status, retry: false },
  );
  const inventory = status ? authored : properties;
  const utils = trpc.useUtils();
  const refresh = () =>
    Promise.all([
      utils.agent.getMyListings.invalidate(),
      utils.listing.myListings.invalidate(),
      utils.agent.getDashboardStats.invalidate(),
      utils.agent.getShowingListingOptions.invalidate(),
      utils.agent.getActivationMilestones.invalidate(),
    ]);
  const removed = async () => {
    await refresh();
    toast.success('Listing removed.');
  };
  const removeFailed = () =>
    toast.error('Couldn’t remove this listing. Check its current status and try again.');
  const deleteProperty = trpc.agent.deleteProperty.useMutation({
    onSuccess: removed,
    onError: removeFailed,
  });
  const deleteListing = trpc.listing.delete.useMutation({
    onSuccess: removed,
    onError: removeFailed,
  });
  const lifecycleMutation = trpc.listing.setLifecycle.useMutation({
    onSuccess: async result => {
      await refresh();
      toast.success(
        result.status === 'pending_review'
          ? 'Listing resubmitted for review.'
          : result.status === 'archived'
            ? 'Listing unpublished.'
            : result.status === 'sold'
              ? 'Listing marked as sold.'
              : 'Listing marked as let.',
      );
    },
    onError: error => toast.error(error.message || 'Could not change the listing status.'),
  });
  const busy = deleteProperty.isPending || deleteListing.isPending || lifecycleMutation.isPending;

  const counts = !status && pipeline.data && !pipeline.isError ? enquiryIndex(pipeline.data) : null;
  const listings = status
    ? (authored.data ?? []).filter(row => row.status === status).map(privateInventoryRow)
    : (properties.data ?? [])
        .filter(row =>
          activeTab === 'active'
            ? isLiveProperty(row.status)
            : row.status === publicStatus,
        )
        .map(row => propertyInventoryRow(row, counts));
  const query = searchQuery.trim().toLowerCase();
  const sortedListings = listings.filter(row =>
    focusId != null
      ? row.listingId === focusId
      : matchesTransactionFilter(row.listingType, transaction) && [row.title, row.address, row.suburb, row.city].some(value =>
          value?.toLowerCase().includes(query),
        ),
  );
  if (sortOrder === 'oldest') sortedListings.reverse();
  if (sortOrder === 'title') sortedListings.sort((a, b) => a.title.localeCompare(b.title));
  if (sortOrder === 'price_low' || sortOrder === 'price_high') {
    sortedListings.sort((a, b) =>
      String(a.listingType ?? '').localeCompare(String(b.listingType ?? '')) ||
      (a.price - b.price) * (sortOrder === 'price_low' ? 1 : -1),
    );
  }
  const pageCount = Math.max(1, Math.ceil(sortedListings.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageListings = sortedListings.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const loadedCount = inventory.data?.length ?? 0;
  const bounded = loadedCount >= workspaceInventoryLimit;
  useEffect(() => setPage(1), [searchQuery, sortOrder, transaction]);

  if (inventory.isError)
    return <WorkspaceRetry label="listings" retry={() => void inventory.refetch()} />;
  const isLoading = inventory.isLoading;
  return (
    <>
      {focusId ? (
        <div>
          <Button variant="outline" onClick={() => setLocation(workspaceHref('/agent/listings?tab=' + activeTab, transaction))}>
            <ArrowLeft size={15} />
            Show all {activeTab === 'pending' ? 'in review' : 'needing changes'}
          </Button>
        </div>
      ) : (
        <div className={cn(agentPageStyles.controls, 'flex flex-wrap items-center gap-3')}>
          <div className="relative min-w-0 flex-1 basis-60">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              aria-label="Search loaded listings"
              placeholder="Search by title or location…"
              className="rounded-xl border-slate-200 bg-slate-50 pl-10"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </div>
          <Select value={sortOrder} onValueChange={value => setSortOrder(value as SortOrder)}>
            <SelectTrigger aria-label="Sort listings" className="w-fit min-w-32 rounded-xl">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Newest first</SelectItem>
              <SelectItem value="oldest">Oldest first</SelectItem>
              <SelectItem value="title">Title A–Z</SelectItem>
              <SelectItem value="price_low">Price within type: low to high</SelectItem>
              <SelectItem value="price_high">Price within type: high to low</SelectItem>
            </SelectContent>
          </Select>
          <div
            className="flex rounded-xl border border-slate-200 bg-slate-50 p-1"
            role="group"
            aria-label="Listing layout"
          >
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={view === 'list'}
              className={cn(
                'gap-1.5 rounded-lg',
                view === 'list' && 'bg-white text-[var(--primary)] shadow-sm',
              )}
              onClick={() => setView('list')}
            >
              <List className="h-4 w-4" />
              List
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={view === 'grid'}
              className={cn(
                'gap-1.5 rounded-lg',
                view === 'grid' && 'bg-white text-[var(--primary)] shadow-sm',
              )}
              onClick={() => setView('grid')}
            >
              <LayoutGrid className="h-4 w-4" />
              Grid
            </Button>
          </div>
        </div>
      )}
      {!status && pipeline.isError && (
        <WorkspaceRetry label="enquiry counts" retry={() => void pipeline.refetch()} />
      )}
      <div className="min-w-0 space-y-4">
        {activeTab === 'pending' && sortedListings.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <Clock3 className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              <span className="font-medium">Awaiting admin review.</span> These listings are private
              until approved and published.
            </p>
          </div>
        )}
        {!isLoading && !focusId && (sortedListings.length > 0 || bounded) && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <p role="status">
              {sortedListings.length === 0
                ? '0 matching loaded listings'
                : `Showing ${(currentPage - 1) * PAGE_SIZE + 1}–${Math.min(currentPage * PAGE_SIZE, sortedListings.length)} of ${sortedListings.length} ${bounded ? 'loaded ' : ''}listings`}
            </p>
            {bounded && (
              <p>Latest {workspaceInventoryLimit} records loaded · filters apply to these records.</p>
            )}
          </div>
        )}

        {focusId && !isLoading && !sortedListings.length ? (
          <div role="status" className={panel + ' p-6'}>
            <h2 className="font-semibold">This listing isn’t in the current results.</h2>
            <p className="mt-1 text-sm text-slate-600">
              Its status may have changed or it may fall outside the latest 50 records. Check the
              other tabs before creating a new listing.
            </p>
            <Button className="mt-4" variant="outline" onClick={() => void authored.refetch()}>
              Refresh status
            </Button>
          </div>
        ) : isLoading ? (
          <div className="flex flex-col gap-4">
            {[1, 2, 3].map(i => (
              <div key={i} className={cn(agentPageStyles.panel, 'flex gap-4 p-4')}>
                <Skeleton className="h-32 w-48 rounded-xl shrink-0" />
                <div className="flex-1 space-y-3">
                  <Skeleton className="h-6 w-3/4" />
                  <Skeleton className="h-4 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : sortedListings.length === 0 ? (
          <ListingEmptyState
            tab={activeTab}
            searching={!!query || transaction !== 'all'}
            clear={() => {
              setSearchQuery('');
              if (transaction !== 'all') setLocation('/agent/listings?tab=' + activeTab);
            }}
            start={start}
            startLabel={startLabel}
          />
        ) : (
          <div
            className={
              view === 'grid'
                ? 'grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3'
                : 'flex flex-col gap-3'
            }
          >
            {pageListings.map(listing => {
              const privateActionIds = isDraftOrPending
                ? getPrivateListingActionIds(listing.listingId)
                : null;
              const publicActionIds = isDraftOrPending
                ? null
                : getPublicAgentListingActionIds({
                    propertyId: listing.publicPropertyId,
                    sourceListingId: listing.listingId,
                  });
              const editListingId =
                privateActionIds?.editListingId ?? publicActionIds?.editListingId ?? null;
              const deleteId =
                privateActionIds?.deleteListingId ?? publicActionIds?.deletePropertyId ?? null;
              const publicPropertyId = publicActionIds?.publicPropertyId ?? null;
              const editUnavailableLabel =
                !isDraftOrPending && editListingId == null
                  ? 'This public listing no longer has a source listing that can be edited.'
                  : undefined;

              return (
                <AgentListingInventoryCard
                  key={listing.id}
                  busy={busy}
                  highlighted={focusId != null}
                  onLeads={
                    publicPropertyId
                      ? () => setLocation('/agent/leads?propertyId=' + publicPropertyId)
                      : undefined
                  }
                  onCopyLink={
                    publicPropertyId && activeTab === 'active'
                      ? async () => {
                          try {
                            await navigator.clipboard.writeText(
                              new URL('/property/' + publicPropertyId, window.location.origin).href,
                            );
                            toast.success('Property link copied.');
                          } catch {
                            toast.error(
                              'Couldn’t copy the link. Open the property and copy its address.',
                            );
                          }
                        }
                      : undefined
                  }
                  listing={listing}
                  view={view}
                  editUnavailableLabel={editUnavailableLabel}
                  onEdit={
                    editListingId == null
                      ? undefined
                      : publishBlock
                        ? () => setLocation(publishBlock.href)
                        : () => setLocation(`/listings/create?id=${editListingId}&edit=true`)
                  }
                  onDelete={
                    deleteId == null
                      ? undefined
                      : () => {
                          if (
                            busy ||
                            !window.confirm(
                              'Delete “' + listing.title + '”? This cannot be undone.',
                            )
                          )
                            return;
                          if (isDraftOrPending) deleteListing.mutate({ id: deleteId });
                          else deleteProperty.mutate({ id: deleteId });
                        }
                  }
                  onLifecycle={
                    isDraftOrPending || editListingId == null
                      ? undefined
                      : change => {
                          if (change === 'republish' && publishBlock)
                            return setLocation(publishBlock.href);
                          if (!busy) lifecycleMutation.mutate({ id: editListingId, change });
                        }
                  }
                  onView={
                    publicPropertyId == null || activeTab !== 'active'
                      ? undefined
                      : () => setLocation(`/property/${publicPropertyId}`)
                  }
                  servicesReferral={
                    listing.status &&
                    ['draft', 'pending', 'pending_review', 'rejected'].includes(
                      String(listing.status).toLowerCase(),
                    ) ? (
                      <AgentServicesReferral
                        listingId={listing.listingId}
                        propertyId={publicPropertyId}
                        canonicalPlaceId={listing.canonicalPlaceId}
                      />
                    ) : null
                  }
                />
              );
            })}
          </div>
        )}
        {!isLoading && pageCount > 1 && (
          <nav
            aria-label="Listing pages"
            className="flex items-center justify-between gap-3 border-t border-slate-200 pt-4"
          >
            <p className="text-xs text-slate-500">
              Page {currentPage} of {pageCount} · {PAGE_SIZE} per page
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={currentPage === 1}
                onClick={() => setPage(currentPage - 1)}
              >
                <ChevronLeft className="mr-1 h-4 w-4" />
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={currentPage === pageCount}
                onClick={() => setPage(currentPage + 1)}
              >
                Next
                <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            </div>
          </nav>
        )}
      </div>
    </>
  );
}
