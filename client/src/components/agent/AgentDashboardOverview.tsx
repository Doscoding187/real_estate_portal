import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { calendarDayKey, calendarDayHref } from '@/lib/agentCalendar';
import { useAuth } from '@/_core/hooks/useAuth';
import { trpc } from '@/lib/trpc';
import { Badge } from '@/components/ui/badge';
import { AgentPresenceProof } from '@/components/agent/AgentPresenceProof';
import { Button } from '@/components/ui/button';
import { agentListingProgress } from '@/lib/agentListingProgress';
import { cn } from '@/lib/utils';
import type { AgentOnboardingStatus } from '@/hooks/useAgentOnboardingStatus';
import {
  getAgentDashboardJourneyPresentation,
  getAgentJourneyAction,
  getAgentProfileCompletionDescription,
  isAgentProfileJourneyStep,
  isAgentPlanEntitled,
} from '@/lib/agentJourney';

import { AgentSetupChecklist } from '@/components/agent/AgentSetupChecklist';
import {
  ArrowRight,
  MessagesSquare,
  Clock3,
  UserRound,
  Building2,
  CalendarDays,
  CheckCircle2,
  X,
} from 'lucide-react';
import {
  agenda,
  agendaWeek,
  inbox,
  priorityRows,
  clockTime,
  authoredTransactionType,
  filterPipeline,
  isLiveProperty,
  matchesTransactionFilter,
  matchesTransactionOrUnresolved,
  showingInventoryInput,
  workspaceInventoryLimit,
  type Priority,
  type Pipeline,
} from './today/workspace';
import { WorkspaceTransaction, workspaceHref, workspaceTransaction } from './WorkspaceTransaction';
import { Agenda } from './today/Agenda';
import { ListingPanel, OpportunityPanel } from './today/Portfolio';
import { Priorities } from './today/Priorities';
import { Neighbourhood } from './today/Neighbourhood';
import { panel } from './today/styles';

type DashboardGuidanceMode = 'setup';

const GUIDANCE_STORAGE_KEY = 'agent-dashboard-guidance-dismissed';
const SETUP_GUIDANCE_SNOOZE_MS = 24 * 60 * 60 * 1000;

function CardShell({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <section
      className={cn(
        'rounded-[15px] border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06),0_0_0_1px_rgba(15,23,42,0.04)]',
        className,
      )}
    >
      {children}
    </section>
  );
}

function formatSetupFlag(flag: string): string {
  return flag
    .replace(/^missing_/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, char => char.toUpperCase());
}

function getGuidanceSnoozeMs(mode: DashboardGuidanceMode | null) {
  if (mode === 'setup') return SETUP_GUIDANCE_SNOOZE_MS;
  return 0;
}

export function AgentDashboardOverview({
  compactStatus = false,
  onboardingStatus,
  agentLaunchAccessAvailable = false,
}: {
  compactStatus?: boolean;
  onboardingStatus: AgentOnboardingStatus;
  agentLaunchAccessAvailable?: boolean;
}) {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const transaction = workspaceTransaction(useSearch());

  const [chosenDay, setChosenDay] = useState<Date | null>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);
  const [dismissedGuidance, setDismissedGuidance] = useState<{
    signature: string;
    dismissedAt: number;
  } | null>(null);
  const operationalDataEnabled = user?.role === 'agent' && isAgentPlanEntitled(onboardingStatus);

  const recordSurfaceView = trpc.agent.recordSurfaceView.useMutation();
  useEffect(() => {
    recordSurfaceView.mutate({ surface: 'dashboard' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data: listingStats, isLoading: statsLoading, isError: statsFailed, refetch: retryStats } =
    trpc.agent.getDashboardStats.useQuery(undefined, {
      enabled: operationalDataEnabled && transaction === 'all',
      retry: false,
    });

  const {
    data: cachedPipelineData,
    isError: pipelineFailed,
    isLoading: pipelineLoading,
    refetch: retryPipeline,
  } = trpc.agent.getLeadsPipeline.useQuery(
    { filters: {} },
    { enabled: operationalDataEnabled, retry: false },
  );

  const {
    data: cachedListingsData,
    isError: listingsFailed,
    isLoading: listingsLoading,
    refetch: retryListings,
  } = trpc.agent.getMyListings.useQuery(
    { status: 'active', limit: workspaceInventoryLimit },
    { enabled: operationalDataEnabled, retry: false },
  );
  const showingInventory = trpc.agent.getMyListings.useQuery(showingInventoryInput, {
    enabled: operationalDataEnabled,
    retry: false,
  });

  // Published inventory is intentionally projected into `properties`, while
  // drafts and submitted listings remain in the canonical Listing lifecycle.
  // Read both surfaces so the agent dashboard can acknowledge work that is
  // complete and awaiting review instead of treating the agent as brand new.
  const {
    data: cachedAuthoredListingsData,
    isLoading: authoredListingsLoading,
    isError: authoredFailed,
    refetch: retryAuthored,
  } = trpc.listing.myListings.useQuery(
    { limit: 24, offset: 0 },
    { retry: false, enabled: operationalDataEnabled },
  );

  // Keep today pinned when browsing the agenda. The two observers share a
  // React Query entry unless the selected date belongs to a different week.
  const selected = chosenDay ?? now;
  const week = agendaWeek(selected);
  const scheduleOptions = { enabled: operationalDataEnabled, retry: false };
  const todayQuery = trpc.agent.getMyShowings.useQuery(agendaWeek(now).input, scheduleOptions);
  const weekQuery = trpc.agent.getMyShowings.useQuery(week.input, scheduleOptions);
  // Disabling a query doesn't remove its cached customer data. Gate every
  // projection before building the UI, even on the first render after lapse.
  const leadsReady = operationalDataEnabled && !pipelineFailed && !pipelineLoading;
  const pipeline: Pipeline = leadsReady && cachedPipelineData ? cachedPipelineData : {};
  const scopedPipeline = filterPipeline(pipeline, transaction);
  const mail = inbox(scopedPipeline, now);
  const listingsData = operationalDataEnabled && !listingsFailed ? cachedListingsData : undefined;
  const showingPropertiesData = operationalDataEnabled && !showingInventory.isError
    ? showingInventory.data ?? []
    : [];
  const authoredListings =
    operationalDataEnabled && !authoredFailed ? (cachedAuthoredListingsData ?? []) : [];
  const activeListings = (listingsData ?? []).filter(
    row =>
      isLiveProperty(row.status) &&
      matchesTransactionFilter(row.listingType, transaction) &&
      Number.isSafeInteger(row.id) &&
      row.id > 0,
  );
  const todayReady = operationalDataEnabled && !todayQuery.isError && !todayQuery.isLoading;
  const todaysShowings = agenda(
    todayReady ? (todayQuery.data ?? []) : [],
    pipeline,
    showingPropertiesData,
    authoredListings,
  ).filter(row => row.day === calendarDayKey(now) && matchesTransactionOrUnresolved(row.transaction, transaction));
  const events = agenda(
    !operationalDataEnabled || weekQuery.isError ? [] : (weekQuery.data ?? []),
    pipeline,
    showingPropertiesData,
    authoredListings,
  ).filter(row => matchesTransactionOrUnresolved(row.transaction, transaction));
  const nextViewing = todaysShowings.find(item => item.status === 'scheduled' && item.at >= now);
  const entitlements = onboardingStatus?.entitlements;
  const profileCompletionScore = onboardingStatus?.profileCompletionScore ?? 0;
  const profileSetupFlags = onboardingStatus?.profileCompletionFlags ?? [];

  const needsProfileCompletion = isAgentProfileJourneyStep(onboardingStatus);
  const journeyAction = getAgentJourneyAction(onboardingStatus, { agentLaunchAccessAvailable });
  const dashboardJourney = getAgentDashboardJourneyPresentation(journeyAction);
  // Paid is the plan rule; publishing additionally needs the server's canPublishListings.
  const canPublishListings = operationalDataEnabled && Boolean(entitlements?.canPublishListings);
  const setupPriorityFlags = profileSetupFlags.slice(0, 3).map(formatSetupFlag);
  const guidanceMode: DashboardGuidanceMode | null = needsProfileCompletion ? 'setup' : null;
  const guidanceSignature = JSON.stringify({
    mode: guidanceMode,
    onboardingStep: onboardingStatus?.onboardingStep ?? 0,
    profileCompletionScore,
    profileSetupFlags,
  });
  const guidanceSnoozeMs = getGuidanceSnoozeMs(guidanceMode);
  const guidanceDismissed =
    guidanceMode != null &&
    dismissedGuidance?.signature === guidanceSignature &&
    Date.now() - dismissedGuidance.dismissedAt < guidanceSnoozeMs;
  const showFeatureBanner = Boolean(onboardingStatus) && guidanceMode != null && !guidanceDismissed;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(GUIDANCE_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { signature?: string; dismissedAt?: number };
      if (typeof parsed?.signature === 'string' && typeof parsed?.dismissedAt === 'number') {
        setDismissedGuidance({
          signature: parsed.signature,
          dismissedAt: parsed.dismissedAt,
        });
      }
    } catch {
      // Ignore corrupt local state and fall back to visible guidance.
    }
  }, []);

  const dismissGuidance = () => {
    if (typeof window === 'undefined' || !guidanceMode) return;
    const next = {
      signature: guidanceSignature,
      dismissedAt: Date.now(),
    };
    setDismissedGuidance(next);
    window.localStorage.setItem(GUIDANCE_STORAGE_KEY, JSON.stringify(next));
  };

  const checkingStats = transaction === 'all' && statsLoading;
  const inventoryStatsFailed = transaction === 'all' && statsFailed;
  const inventoryLoading = Boolean(listingsLoading || authoredListingsLoading || checkingStats);
  const inventoryFailed = operationalDataEnabled && Boolean(listingsFailed || authoredFailed || inventoryStatsFailed);
  const listingsAreBounded =
    (listingsData?.length ?? 0) >= workspaceInventoryLimit ||
    (listingStats?.activeListings ?? 0) > activeListings.length;
  const scopedAuthored = authoredListings.filter(row =>
    matchesTransactionFilter(authoredTransactionType(row.action), transaction),
  );
  const inventory = agentListingProgress({
    authored: scopedAuthored,
    active: activeListings,
    hasHistory: Boolean(listingsData?.length || (operationalDataEnabled && listingStats?.activeListings)),
    loading: inventoryLoading,
    failed: inventoryFailed,
  });
  const inventoryStatus = {
    error: 'Unavailable',
    loading: 'Loading',
    rejected: 'Edit needed',
    pending: 'In review',
    draft: 'Draft',
    active: 'Active',
    history: 'Manage',
    empty: 'Start',
  }[inventory.state];

  const inventoryHref =
    canPublishListings && ['rejected', 'draft', 'pending'].includes(inventory.state)
      ? inventory.actionHref
      : '/agent/listings';

  const pageDateLabel = new Date().toLocaleDateString('en-ZA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const firstName = user?.name?.trim().split(/\s+/)[0] || 'Agent';
  const publicSlug =
    onboardingStatus?.approvalStatus === 'approved' ? onboardingStatus.profile?.slug : null;
  const publicProfileHref = publicSlug ? `/agents/${publicSlug}` : '/agent/settings';
  const publicProfileLabel = publicSlug ? 'View public profile' : 'Review your profile';

  const setup: Priority | undefined = canPublishListings
    ? undefined
    : {
        key: 'setup',
        group: 'Setup',
        title: needsProfileCompletion
          ? 'Finish setting up your professional presence.'
          : dashboardJourney.title,
        detail: needsProfileCompletion
          ? getAgentProfileCompletionDescription({ agentLaunchAccessAvailable })
          : dashboardJourney.description,
        label: needsProfileCompletion ? 'Continue setup' : dashboardJourney.label,
        href: needsProfileCompletion ? '/agent/setup' : dashboardJourney.href,
      };
  const scopedInventory = transaction !== 'all' && ['empty', 'history'].includes(inventory.state)
    ? undefined
    : inventory;
  const priorities = priorityRows(mail, scopedInventory, nextViewing, now, setup).map(row => ({
    ...row,
    href: row.href && workspaceHref(row.href, transaction),
  }));
  const metrics = [
    {
      label: 'New enquiries',
      value: leadsReady ? mail.fresh.length : null,
      hint: mail.fresh.length ? 'Awaiting a reply' : 'Inbox up to date',
      icon: MessagesSquare,
      href: '/agent/leads',
      tone: 'bg-blue-50 text-blue-700',
      failed: pipelineFailed,
    },
    {
      label: 'Follow-ups due',
      value: leadsReady ? mail.due.length : null,
      hint: mail.overdue
        ? mail.overdue + ' overdue'
        : mail.due.length
          ? 'Due today'
          : 'Nothing due today',
      icon: Clock3,
      href: '/agent/productivity?tab=tasks',
      tone: 'bg-violet-50 text-violet-700',
      failed: pipelineFailed,
    },
    {
      label: 'Active listings',
      value: inventoryLoading || inventoryFailed || !listingsData ? null : activeListings.length,
      hint: listingsAreBounded ? 'In the latest loaded records' : transaction === 'all' ? inventoryStatus : 'Open inventory',
      icon: Building2,
      href: inventoryHref,
      tone: 'bg-teal-50 text-teal-700',
      failed: inventoryFailed,
    },
    {
      label: 'Viewings today',
      value: todayReady && !showingInventory.isLoading && !showingInventory.isError ? todaysShowings.length : null,
      hint: nextViewing ? 'Next at ' + clockTime(nextViewing.at) : 'Open calendar',
      icon: CalendarDays,
      href: calendarDayHref(now),
      tone: 'bg-amber-50 text-amber-700',
      failed: todayQuery.isError,
    },
  ];
  const greeting =
    now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="min-h-screen min-w-0 bg-[#f5f7fb]">
      <main className="mx-auto flex max-w-[1500px] flex-col gap-5 px-4 py-5 md:px-7 md:py-7 xl:px-7 xl:pb-10">
        {!canPublishListings && (
          <AgentSetupChecklist
            status={onboardingStatus}
            hasDraft={authoredListings.length > 0 || activeListings.length > 0}
            agentLaunchAccessAvailable={agentLaunchAccessAvailable}
          />
        )}
        {showFeatureBanner ? (
          <CardShell className="overflow-hidden border-transparent bg-gradient-to-r from-slate-950 via-slate-900 to-[#0f4c81] text-white shadow-[0_20px_50px_rgba(15,23,42,0.18)]">
            <div className="grid gap-6 px-6 py-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)] lg:px-7">
              <div>
                <div className="flex items-start justify-between gap-4">
                  <div className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/8 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/72">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Workspace setup
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={dismissGuidance}
                    className="h-8 w-8 rounded-full border border-white/10 bg-white/6 text-white/72 hover:bg-white/12 hover:text-white"
                    aria-label="Dismiss dashboard guidance"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
                <h2 className="mt-4 text-[24px] font-semibold tracking-[-0.04em] text-white">
                  Finish the last profile details before you put your work live.
                </h2>
                <p className="mt-3 max-w-3xl text-sm leading-6 text-white/72">
                  Your profile is {profileCompletionScore}% complete. Add the remaining professional
                  details so your listings, directory presence and operating workspace can work
                  together.
                </p>

                <div className="mt-5 flex flex-wrap gap-2">
                  {setupPriorityFlags.map(flag => (
                    <Badge
                      key={flag}
                      variant="outline"
                      className="rounded-full border-white/14 bg-white/8 px-3 py-1 text-[11px] font-medium text-white/78"
                    >
                      Add {flag}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="rounded-[20px] border border-white/12 bg-white/8 p-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/52">
                  Recommended next step
                </p>
                <p className="mt-2 text-lg font-semibold text-white">Finish your profile setup</p>
                <p className="mt-2 text-sm leading-6 text-white/68">
                  Complete the remaining items, then come back here to list, receive enquiries and
                  manage the day from one place.
                </p>
                <Button
                  type="button"
                  onClick={() => setLocation('/agent/setup')}
                  className="mt-5 rounded-full bg-white text-slate-950 hover:bg-white/92"
                >
                  Continue setup
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </div>
            </div>
          </CardShell>
        ) : null}

        <div className="relative isolate flex items-center justify-between gap-2 overflow-hidden rounded-2xl border border-[#d7e7f7] bg-gradient-to-r from-[#f1f8ff] via-[#e1efff] to-[#edf6ff] px-4 py-5 sm:px-6 sm:py-6">
          <Neighbourhood />
          <div className="relative min-w-0 min-[1180px]:max-w-[38%]">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
              {pageDateLabel}
            </p>
            <h1 className="mt-1 break-words text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              {greeting}, {firstName}.
            </h1>
            {compactStatus && (
              <p className="mt-2 flex items-center gap-1.5 text-[12px] text-slate-600">
                <CheckCircle2 size={14} className="text-emerald-600" />
                <span>
                  <span className="hidden sm:inline">Profile approved · </span>Launch Access active
                </span>
              </p>
            )}
          </div>
          <Button
            variant="outline"
            className="relative min-h-10 rounded-lg border-blue-100 bg-white text-sm font-semibold text-primary shadow-sm"
            aria-label={publicProfileLabel}
            onClick={() => setLocation(publicProfileHref)}
          >
            <UserRound className="size-4" />
            <span className="hidden sm:inline">{publicProfileLabel}</span>
            <span className="sm:hidden">Profile</span>
          </Button>
        </div>

        {operationalDataEnabled && <WorkspaceTransaction />}
        {operationalDataEnabled && (
          <section
            aria-label="Today at a glance"
            className={cn(panel, 'grid grid-cols-2 overflow-hidden md:grid-cols-4')}
          >
            {metrics.map(({ label, value, hint, icon: Icon, href, tone, failed }, i) => (
              <Link
                key={label}
                href={workspaceHref(href, transaction)}
                aria-label={'Open ' + label.toLowerCase()}
                aria-describedby={'metric-' + i}
                className={cn(
                  'group relative flex flex-col gap-2 p-4 hover:bg-blue-50/50 sm:px-5 sm:py-[18px]',
                  i > 1 && 'max-md:border-t border-slate-100',
                  i !== 0 &&
                    'md:before:absolute md:before:inset-y-5 md:before:left-0 md:before:w-px md:before:bg-slate-200',
                  i % 2 === 1 && 'max-md:border-l border-slate-100',
                )}
              >
                <div className="flex items-center gap-2 text-[13px] font-medium text-slate-600">
                  <span
                    className={cn(
                      'grid size-8 shrink-0 place-items-center rounded-[10px] max-[415px]:size-6',
                      tone,
                    )}
                  >
                    <Icon size={17} />
                  </span>
                  {label}
                </div>
                <div id={'metric-' + i} className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <strong className="text-[29px] font-semibold leading-9 tracking-tight text-slate-950 tabular-nums">
                    {value ?? '–'}
                  </strong>{' '}
                  <span
                    className={cn(
                      'text-[12px] font-medium text-slate-600',
                      value != null &&
                        hint.includes('overdue') &&
                        'rounded-md bg-rose-50 px-2 py-1 text-rose-700',
                      value != null && hint === 'Edit needed' && 'text-amber-700',
                    )}
                  >
                    {failed ? 'Unavailable' : value == null ? 'Checking…' : hint}
                  </span>
                </div>
              </Link>
            ))}
          </section>
        )}
        {operationalDataEnabled && (pipelineFailed || inventoryFailed || todayQuery.isError || showingInventory.isError) && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"
          >
            Some work couldn’t load.
            {pipelineFailed && (
              <Button variant="outline" onClick={() => void retryPipeline()}>
                Retry enquiries
              </Button>
            )}
            {inventoryFailed && (
              <Button
                variant="outline"
                onClick={() => {
                  if (listingsFailed) void retryListings();
                  if (authoredFailed) void retryAuthored();
                  if (inventoryStatsFailed) void retryStats();
                }}
              >
                Retry listings
              </Button>
            )}
            {todayQuery.isError && (
              <Button variant="outline" onClick={() => void todayQuery.refetch()}>
                Retry today's viewings
              </Button>
            )}
            {showingInventory.isError && (
              <Button variant="outline" onClick={() => void showingInventory.refetch()}>
                Retry viewing property details
              </Button>
            )}
          </div>
        )}
        <div
          className={cn(
            'grid items-start gap-5',
            operationalDataEnabled && 'min-[1140px]:grid-cols-[minmax(0,1.7fr)_minmax(320px,1fr)]',
          )}
        >
          <div className="grid min-w-0 gap-5">
            <Priorities
              rows={priorities}
              enabled={operationalDataEnabled}
              unavailable={!!pipelineFailed || inventoryFailed || !!todayQuery.isError}
              transaction={transaction}
            />
            {leadsReady && <OpportunityPanel pipeline={scopedPipeline} transaction={transaction} />}
          </div>
          {operationalDataEnabled && (
            <div className="grid min-w-0 gap-5">
              <Agenda
                now={now}
                selected={selected}
                onSelect={setChosenDay}
                days={week.days}
                events={events}
                loading={weekQuery.isLoading}
                failed={weekQuery.isError}
                retry={() => void weekQuery.refetch()}
                transaction={transaction}
              />
              {canPublishListings && !inventoryFailed && (
                <ListingPanel listings={activeListings} transaction={transaction} />
              )}
            </div>
          )}
        </div>
        {onboardingStatus?.approvalStatus === 'approved' && operationalDataEnabled && (
          <AgentPresenceProof />
        )}
      </main>
    </div>
  );
}
