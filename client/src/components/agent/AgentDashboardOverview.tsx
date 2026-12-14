import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { calendarTimestamp, calendarDayHref, calendarDateRange } from '@/lib/agentCalendar';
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
import { followAgentJourneyHref } from '@/lib/agentPlanGate';
import { AgentSetupChecklist } from '@/components/agent/AgentSetupChecklist';
import {
  ArrowRight,
  MessagesSquare,
  Clock3,
  AlertCircle,
  UserRound,
  Building2,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Home,
  Lock,
  MapPin,
  X,
} from 'lucide-react';

type PipelineStage = 'new' | 'contacted' | 'viewing' | 'offer' | 'closed';

type LeadItem = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  status: string;
  source: string | null;
  createdAt: string | Date;
  nextFollowUp?: string | Date | null;
  campaignName?: string | null;
  matchConfidence?: 'high' | 'medium' | 'low' | null;
  property?: {
    id: number;
    title: string;
    city: string;
    price: number;
  } | null;
  commercial?: {
    listingTitle: string;
    spaceIdentifier: string;
    useType: string;
    city: string | null;
    province: string | null;
  } | null;
};

type PipelineData = Record<PipelineStage, LeadItem[]>;

type ListingItem = {
  id: number;
  title: string;
  city: string;
  price: number;
  status: string;
  propertyType?: string | null;
  views: number;
  enquiries: number;
  primaryImage?: string | null;
  createdAt?: string | Date;
  updatedAt?: string | Date;
};

type AuthoredListingItem = {
  id: number;
  city?: string | null;
  title: string;
  status: string;
  createdAt?: string | Date;
  updatedAt?: string | Date;
};

type ShowingItem = {
  id: number;
  listingId?: number | null;
  visitorName?: string | null;
  leadId?: number | null;
  status: string;
  scheduledAt?: string | Date;
};

type DashboardGuidanceMode = 'setup';

const GUIDANCE_STORAGE_KEY = 'agent-dashboard-guidance-dismissed';
const SETUP_GUIDANCE_SNOOZE_MS = 24 * 60 * 60 * 1000;

const PIPELINE_CONFIG: Array<{
  key: PipelineStage;
  label: string;
  shellClassName: string;
  dotClassName: string;
}> = [
  {
    key: 'new',
    label: 'New',
    shellClassName: 'border-slate-200 bg-slate-100/80',
    dotClassName: 'bg-slate-400',
  },
  {
    key: 'contacted',
    label: 'Contacted',
    shellClassName:
      'border-[color:color-mix(in_oklab,var(--primary)_24%,white)] bg-[color:color-mix(in_oklab,var(--primary)_8%,white)]',
    dotClassName: 'bg-[var(--primary)]',
  },
  {
    key: 'viewing',
    label: 'Viewing',
    shellClassName: 'border-violet-200 bg-violet-50',
    dotClassName: 'bg-violet-500',
  },
  {
    key: 'offer',
    label: 'Offer',
    shellClassName: 'border-amber-200 bg-amber-50',
    dotClassName: 'bg-amber-500',
  },
  {
    key: 'closed',
    label: 'Closed',
    shellClassName: 'border-emerald-200 bg-emerald-50',
    dotClassName: 'bg-emerald-500',
  },
];

const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function toDate(value: unknown): Date | null {
  if (!value) return null;
  const date = new Date(value as string);
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

function formatPrice(value: number | null | undefined): string {
  return new Intl.NumberFormat('en-ZA', {
    style: 'currency',
    currency: 'ZAR',
    maximumFractionDigits: 0,
  }).format(value || 0);
}

function formatStatus(value: string | null | undefined): string {
  if (!value) return 'Unknown';
  return value.replace(/_/g, ' ').replace(/\b\w/g, char => char.toUpperCase());
}

function isActiveListingStatus(value: string | null | undefined): boolean {
  const normalized = String(value || '').toLowerCase();
  return ['available', 'published', 'active'].includes(normalized);
}

function formatPropertyType(value: string | null | undefined): string {
  if (!value) return 'Property';
  return formatStatus(value);
}

function getScheduleTime(showing: ShowingItem): Date | null {
  return calendarTimestamp(showing.scheduledAt);
}

function getLeadStage(status: string): PipelineStage {
  switch (status) {
    case 'contacted':
    case 'qualified':
      return 'contacted';
    case 'viewing_scheduled':
      return 'viewing';
    case 'offer_sent':
    case 'converted':
      return 'offer';
    case 'closed':
      return 'closed';
    default:
      return 'new';
  }
}

function getLeadStageBadgeClass(stage: PipelineStage): string {
  switch (stage) {
    case 'contacted':
      return 'border-[color:color-mix(in_oklab,var(--primary)_24%,white)] bg-[color:color-mix(in_oklab,var(--primary)_8%,white)] text-[var(--primary)]';
    case 'viewing':
      return 'border-violet-200 bg-violet-50 text-violet-700';
    case 'offer':
      return 'border-amber-200 bg-amber-50 text-amber-700';
    case 'closed':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    default:
      return 'border-rose-200 bg-rose-50 text-rose-700';
  }
}

function getListingStatusBadgeClass(status: string): string {
  switch (status) {
    case 'available':
    case 'published':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    case 'pending':
    case 'pending_review':
      return 'border-amber-200 bg-amber-50 text-amber-700';
    case 'sold':
    case 'rented':
      return 'border-slate-200 bg-slate-100 text-slate-700';
    default:
      return 'border-[color:color-mix(in_oklab,var(--primary)_24%,white)] bg-[color:color-mix(in_oklab,var(--primary)_8%,white)] text-[var(--primary)]';
  }
}

function getShowingBadgeClass(status: string): string {
  switch (status) {
    case 'completed':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    case 'cancelled':
      return 'border-rose-200 bg-rose-50 text-rose-700';
    default:
      return 'border-[color:color-mix(in_oklab,var(--primary)_24%,white)] bg-[color:color-mix(in_oklab,var(--primary)_8%,white)] text-[var(--primary)]';
  }
}

function getDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function buildCalendarDays(month: Date): Array<Date | null> {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const firstDay = new Date(year, monthIndex, 1);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const leadingEmptyDays = firstDay.getDay();
  const days: Array<Date | null> = [];

  for (let index = 0; index < leadingEmptyDays; index += 1) {
    days.push(null);
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    days.push(new Date(year, monthIndex, day));
  }

  while (days.length % 7 !== 0) {
    days.push(null);
  }

  return days;
}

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

function FeatureLockOverlay({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string | null;
  onAction?: () => void;
}) {
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center rounded-[15px] bg-white/88 p-6 backdrop-blur-[2px]">
      <div className="max-w-md text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-950 text-white shadow-sm">
          <Lock className="h-5 w-5" />
        </div>
        <h3 className="mt-4 text-lg font-semibold tracking-[-0.03em] text-slate-950">{title}</h3>
        <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
        {actionLabel && onAction ? (
          <Button className="mt-5 rounded-full px-5" onClick={onAction}>
            {actionLabel}
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        ) : null}
      </div>
    </div>
  );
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
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [calendarMonth, setCalendarMonth] = useState<Date>(
    new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [dismissedGuidance, setDismissedGuidance] = useState<{
    signature: string;
    dismissedAt: number;
  } | null>(null);
  const operationalDataEnabled = Boolean(user && isAgentPlanEntitled(onboardingStatus));

  const { data: cachedStats, isLoading: statsLoading } = trpc.agent.getDashboardStats.useQuery(
    undefined,
    {
      enabled: operationalDataEnabled,
      retry: false,
    },
  );
  const recordSurfaceView = trpc.agent.recordSurfaceView.useMutation();
  useEffect(() => {
    recordSurfaceView.mutate({ surface: 'dashboard' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    { status: 'all', limit: 24 },
    { enabled: operationalDataEnabled, retry: false },
  );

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

  const calendarRange = useMemo(() => {
    const range = calendarDateRange(calendarMonth, 'month');
    return { startDate: range.start, endDate: range.end };
  }, [calendarMonth]);

  const {
    data: cachedShowingsData = [],
    isError: scheduleFailed,
    isLoading: scheduleLoading,
    refetch: retrySchedule,
  } = trpc.agent.getMyShowings.useQuery(
    {
      startDate: calendarRange.startDate,
      endDate: calendarRange.endDate,
      status: 'all',
    },
    { enabled: operationalDataEnabled, retry: false },
  );

  // Disabled queries can still return cached data after entitlement changes.
  // Keep private rows out of the DOM, including behind lock overlays.
  const stats = operationalDataEnabled ? cachedStats : undefined;
  const pipelineData = operationalDataEnabled && !pipelineFailed ? cachedPipelineData : undefined;
  const listingsData = operationalDataEnabled && !listingsFailed ? cachedListingsData : undefined;
  const authoredListingsData =
    operationalDataEnabled && !authoredFailed ? cachedAuthoredListingsData : undefined;
  const showingsData = operationalDataEnabled && !scheduleFailed ? cachedShowingsData : [];

  const pipeline = useMemo(
    () =>
      (pipelineData || {
        new: [],
        contacted: [],
        viewing: [],
        offer: [],
        closed: [],
      }) as PipelineData,
    [pipelineData],
  );

  const allLeads = useMemo(
    () =>
      [
        ...pipeline.new,
        ...pipeline.contacted,
        ...pipeline.viewing,
        ...pipeline.offer,
        ...pipeline.closed,
      ] as LeadItem[],
    [pipeline],
  );

  const activeLeads = useMemo(
    () =>
      pipeline.new.length +
      pipeline.contacted.length +
      pipeline.viewing.length +
      pipeline.offer.length,
    [pipeline],
  );

  const activeListings = useMemo(
    () =>
      ((listingsData || []) as ListingItem[]).filter(listing =>
        isActiveListingStatus(listing.status),
      ),
    [listingsData],
  );

  const authoredListings = useMemo(
    () => (authoredListingsData || []) as AuthoredListingItem[],
    [authoredListingsData],
  );

  const listingsTableRows = useMemo(() => {
    return [...activeListings]
      .sort((a, b) => b.enquiries - a.enquiries || b.views - a.views)
      .slice(0, 5);
  }, [activeListings]);

  const showings = (showingsData as ShowingItem[]).filter(
    showing => showing.status !== 'cancelled',
  );

  const showingsByDate = useMemo(() => {
    const grouped = new Map<string, ShowingItem[]>();

    for (const showing of showings) {
      const scheduled = getScheduleTime(showing);
      if (!scheduled) continue;

      const key = getDateKey(startOfDay(scheduled));
      const current = grouped.get(key) || [];
      current.push(showing);
      grouped.set(key, current);
    }

    for (const [, dayShowings] of grouped) {
      dayShowings.sort((left, right) => {
        const leftTime = getScheduleTime(left)?.getTime() || 0;
        const rightTime = getScheduleTime(right)?.getTime() || 0;
        return leftTime - rightTime;
      });
    }

    return grouped;
  }, [showings]);

  const selectedDayShowings = useMemo(() => {
    return showingsByDate.get(getDateKey(startOfDay(selectedDate))) || [];
  }, [selectedDate, showingsByDate]);

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);
  const today = useMemo(() => startOfDay(now), [now]);

  const todaysShowings = useMemo(() => {
    return showingsByDate.get(getDateKey(today)) || [];
  }, [showingsByDate, today]);

  const upcomingShowings = useMemo(() => {
    return showings
      .filter(showing => {
        const scheduled = getScheduleTime(showing);
        return (
          showing.status === 'scheduled' &&
          !!scheduled &&
          scheduled.getTime() > new Date().getTime()
        );
      })
      .sort((left, right) => {
        const leftTime = getScheduleTime(left)?.getTime() || 0;
        const rightTime = getScheduleTime(right)?.getTime() || 0;
        return leftTime - rightTime;
      })
      .slice(0, 3);
  }, [showings]);

  const pipelineLeadPreview = useMemo(() => {
    return [...allLeads]
      .filter(lead => getLeadStage(lead.status) !== 'closed')
      .sort((left, right) => {
        const leftTime = toDate(left.createdAt)?.getTime() || 0;
        const rightTime = toDate(right.createdAt)?.getTime() || 0;
        return rightTime - leftTime;
      })
      .slice(0, 3);
  }, [allLeads]);

  const additionalPipelineLeadCount = Math.max(activeLeads - pipelineLeadPreview.length, 0);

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

  const activeListingCount = stats?.activeListings ?? activeListings.length;
  const inventoryLoading = Boolean(listingsLoading || authoredListingsLoading || statsLoading);
  const inventoryFailed = operationalDataEnabled && Boolean(listingsFailed || authoredFailed);
  const inventory = agentListingProgress({
    authored: authoredListings,
    active: activeListings,
    hasHistory: Boolean(listingsData?.length || activeListingCount > 0),
    loading: inventoryLoading,
    failed: inventoryFailed,
  });
  const newEnquiries = pipeline.new.filter(lead => lead.status === 'new');
  const enquiryId = newEnquiries[0]?.id;
  const showEnquiry = !pipelineFailed && !pipelineLoading && newEnquiries.length > 0;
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

  const selectedDateLabel = selectedDate.toLocaleDateString('en-ZA', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  const pageDateLabel = new Date().toLocaleDateString('en-ZA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const firstName = user?.name?.trim().split(/\s+/)[0] || 'Agent';
  const publicProfileHref = onboardingStatus?.profile?.slug
    ? `/agents/${onboardingStatus.profile.slug}`
    : '/agent/settings';
  const publicProfileLabel = onboardingStatus?.profile?.slug
    ? 'View public profile'
    : 'Review your profile';
  const [filter, setFilter] = useState('All');
  const [expanded, setExpanded] = useState(false);
  const due = allLeads
    .flatMap(lead => {
      const date = calendarTimestamp(lead.nextFollowUp);
      return date &&
        !['closed', 'lost', 'converted'].includes(lead.status) &&
        (date < now || sameDay(date, now))
        ? [{ lead, date }]
        : [];
    })
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const overdue = due.filter(item => item.date < now).length;
  const leadsReady = operationalDataEnabled && !pipelineFailed && !pipelineLoading;
  const scheduleReady =
    operationalDataEnabled &&
    !scheduleFailed &&
    !scheduleLoading &&
    calendarMonth.getMonth() === today.getMonth() &&
    calendarMonth.getFullYear() === today.getFullYear();
  const metrics = [
    {
      label: 'New enquiries',
      value: leadsReady ? newEnquiries.length : null,
      hint: newEnquiries.length ? 'Awaiting a response' : 'Inbox up to date',
      icon: MessagesSquare,
      href: '/agent/leads',
      tone: 'bg-blue-50 text-blue-700',
    },
    {
      label: 'Follow-ups due',
      value: leadsReady ? due.length : null,
      hint: overdue ? overdue + ' overdue' : due.length ? 'Due today' : 'Nothing due today',
      icon: Clock3,
      href: '/agent/productivity?tab=tasks',
      tone: overdue ? 'bg-rose-50 text-rose-700' : 'bg-violet-50 text-violet-700',
    },
    {
      label: 'Active listings',
      value:
        operationalDataEnabled && !inventoryLoading && !inventoryFailed ? activeListingCount : null,
      hint: inventoryStatus,
      icon: Building2,
      href: inventoryHref,
      tone: 'bg-teal-50 text-teal-700',
    },
    {
      label: 'Viewings today',
      value: scheduleReady ? todaysShowings.length : (stats?.showingsToday ?? null),
      hint: 'Open calendar',
      icon: CalendarDays,
      href: calendarDayHref(today),
      tone: 'bg-orange-50 text-orange-700',
    },
  ];
  const priorities: Array<{
    group: string;
    icon: typeof MessagesSquare;
    tone: string;
    title: string;
    detail?: string | null;
    label?: string | null;
    href?: string | null;
  }> = [];
  if (showEnquiry && operationalDataEnabled) {
    priorities.push({
      group: 'Enquiries',
      icon: MessagesSquare,
      tone: 'bg-blue-50 text-blue-700',
      title:
        newEnquiries.length === 1
          ? 'New enquiry from ' + (newEnquiries[0].name || 'a customer')
          : newEnquiries.length + ' new enquiries',
      detail:
        newEnquiries.length === 1
          ? newEnquiries[0].property?.title ||
            newEnquiries[0].commercial?.listingTitle ||
            'Review the message and respond'
          : 'Open your inbox to review each request',
      label: newEnquiries.length === 1 ? 'Open enquiry' : 'Open enquiries',
      href:
        newEnquiries.length === 1 && Number.isSafeInteger(enquiryId) && enquiryId > 0
          ? '/agent/leads?leadId=' + enquiryId
          : '/agent/leads',
    });
  }
  const followUps = due.map(({ lead, date }) => ({
    group: 'Follow-ups',
    icon: Clock3,
    tone: date < now ? 'bg-rose-50 text-rose-700' : 'bg-violet-50 text-violet-700',
    title: 'Follow up with ' + (lead.name || 'your client'),
    detail:
      (date < now ? 'Overdue · ' : 'Today · ') +
      date.toLocaleString('en-ZA', {
        ...(!sameDay(date, now) ? ({ day: 'numeric', month: 'short' } as const) : {}),
        hour: '2-digit',
        minute: '2-digit',
      }),
    label: 'Follow up',
    href:
      Number.isSafeInteger(lead.id) && lead.id > 0
        ? '/agent/leads?leadId=' + lead.id
        : '/agent/productivity?tab=tasks',
  }));
  if (leadsReady) priorities.push(...followUps.slice(0, 1));
  if (!canPublishListings) {
    priorities.push({
      group: 'Setup',
      icon: UserRound,
      tone: 'bg-blue-50 text-blue-700',
      title: needsProfileCompletion
        ? 'Finish setting up your professional presence.'
        : dashboardJourney.title,
      detail: needsProfileCompletion
        ? getAgentProfileCompletionDescription({ agentLaunchAccessAvailable })
        : dashboardJourney.description,
      label: needsProfileCompletion ? 'Continue setup' : dashboardJourney.label,
      href: needsProfileCompletion ? '/agent/setup' : dashboardJourney.href,
    });
  } else if (!showEnquiry && leadsReady && activeLeads && !due.length) {
    priorities.push({
      group: 'Enquiries',
      icon: MessagesSquare,
      tone: 'bg-blue-50 text-blue-700',
      title: 'Review your active leads',
      detail: 'Check your conversations and schedule the next follow-up.',
      label: 'Work your leads',
      href: '/agent/leads',
    });
  }
  if (canPublishListings) {
    const correction = inventory.state === 'rejected';
    priorities.push({
      group: 'Listings',
      icon: correction ? AlertCircle : Building2,
      tone: correction ? 'bg-amber-50 text-amber-800' : 'bg-teal-50 text-teal-700',
      title: inventory.title,
      detail: inventory.description,
      label: inventory.actionLabel,
      href: inventory.actionHref,
    });
  }
  const nextViewing = todaysShowings.find(
    item => item.status !== 'completed' && (getScheduleTime(item)?.getTime() ?? 0) >= now.getTime(),
  );
  if (scheduleReady && nextViewing) {
    priorities.push({
      group: 'Calendar',
      icon: CalendarDays,
      tone: 'bg-violet-50 text-violet-700',
      title: 'Prepare for your next viewing',
      detail: getScheduleTime(nextViewing)?.toLocaleTimeString('en-ZA', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      label: 'Open calendar',
      href: calendarDayHref(today),
    });
  }
  if (leadsReady) priorities.push(...followUps.slice(1));
  const groups = ['All', ...new Set(priorities.map(row => row.group))];
  const currentFilter = groups.includes(filter) ? filter : 'All';
  const visible =
    currentFilter === 'All' ? priorities : priorities.filter(row => row.group === currentFilter);
  const greeting =
    now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="min-h-screen min-w-0 bg-[#f4f7fb]">
      <main className="mx-auto flex max-w-[1480px] flex-col gap-5 px-4 py-5 md:px-7 md:py-7 xl:px-7 xl:pb-10">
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

        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-slate-500">
              {pageDateLabel}
            </p>
            <h1 className="mt-1 break-words text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              {greeting}, {firstName}.
            </h1>
            {compactStatus && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-600">
                <CheckCircle2 size={14} className="text-emerald-600" />
                Profile approved · Launch Access active
              </p>
            )}
          </div>
          <Button
            variant="outline"
            className="rounded-lg bg-white text-sm"
            aria-label={publicProfileLabel}
            onClick={() => setLocation(publicProfileHref)}
          >
            <UserRound className="size-4" />
            <span className="hidden sm:inline">{publicProfileLabel}</span>
            <span className="sm:hidden">Profile</span>
          </Button>
        </div>
        {operationalDataEnabled && (
          <section aria-label="Today at a glance" className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {metrics.map(({ label, value, hint, icon: Icon, href, tone }) => (
              <Link
                key={label}
                href={href}
                aria-label={'Open ' + label.toLowerCase()}
                aria-describedby={'metric-' + label.replace(/ /g, '-')}
                className="group relative rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 shadow-sm transition hover:border-blue-300 hover:shadow-md"
              >
                <span className="text-[13px] font-semibold text-slate-600">{label}</span>
                <div
                  id={'metric-' + label.replace(/ /g, '-')}
                  className="my-1 flex items-center justify-between"
                >
                  <strong className="text-2xl sm:text-[30px] tabular-nums tracking-tight text-slate-950">
                    {value ?? '–'}
                  </strong>
                  <span className={cn('grid size-8 place-items-center rounded-xl', tone)}>
                    <Icon size={17} />
                  </span>
                </div>
                <span
                  className={cn(
                    'text-xs text-slate-500',
                    value != null && hint.includes('overdue') && 'font-medium text-rose-700',
                  )}
                >
                  {value == null ? 'Awaiting data' : hint}
                </span>
              </Link>
            ))}
          </section>
        )}
        <section className="grid gap-[18px] xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col gap-[18px]">
            <CardShell className="overflow-hidden px-4 py-5 sm:px-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold tracking-tight text-slate-900">
                  Your priorities
                </h2>
                {operationalDataEnabled && (
                  <Link
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary"
                    href="/agent/productivity?tab=tasks"
                  >
                    All tasks <ArrowRight size={15} />
                  </Link>
                )}
              </div>
              {groups.length > 2 && (
                <div
                  role="group"
                  aria-label="Filter priorities"
                  className="mt-3 flex flex-wrap gap-1.5"
                >
                  {groups.map(group => (
                    <button
                      type="button"
                      key={group}
                      aria-pressed={currentFilter === group}
                      onClick={() => {
                        setFilter(group);
                        setExpanded(false);
                      }}
                      className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-blue-50 aria-pressed:bg-blue-100 aria-pressed:text-blue-900"
                    >
                      {group}
                    </button>
                  ))}
                </div>
              )}
              <ul className="mt-3 divide-y divide-slate-100">
                {visible
                  .slice(0, expanded ? undefined : 4)
                  .map(({ title, detail, icon: Icon, tone, label, href }, i) => (
                    <li key={href || i} className="flex items-center gap-3 py-4 last:pb-1">
                      <span
                        className={cn(
                          'hidden size-10 shrink-0 place-items-center rounded-xl sm:grid',
                          tone,
                        )}
                      >
                        <Icon size={19} />
                      </span>
                      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                        <p className="text-sm font-semibold text-slate-900">{title}</p>
                        <p className="mt-1 text-xs leading-5 text-slate-600">{detail}</p>
                      </div>
                      {label && href && (
                        <Button
                          variant={i === 0 ? 'default' : 'outline'}
                          className="h-auto max-w-[40%] whitespace-normal rounded-lg px-3 py-2 text-xs"
                          onClick={() => followAgentJourneyHref(href, setLocation)}
                        >
                          {label}
                        </Button>
                      )}
                    </li>
                  ))}
              </ul>
              {visible.length > 4 && (
                <button
                  type="button"
                  className="mt-4 text-sm font-semibold text-primary"
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded ? 'Show fewer' : 'Show all ' + visible.length}
                </button>
              )}
            </CardShell>
            <CardShell className="relative px-[22px] py-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--primary)]">
                    Client enquiries
                  </p>
                  <h2 className="mt-1 text-[17px] font-semibold tracking-[-0.03em] text-slate-900">
                    Leads &amp; Pipeline
                  </h2>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setLocation('/agent/leads')}
                  className="h-auto rounded-full px-0 text-sm font-medium text-[var(--primary)] hover:bg-transparent hover:text-[var(--primary)]"
                >
                  Open leads
                  <ArrowRight className="ml-1 h-4 w-4" />
                </Button>
              </div>

              {leadsReady && allLeads.length > 0 && (
                <div
                  aria-hidden="true"
                  className="mt-4 flex h-2 gap-0.5 overflow-hidden rounded-full"
                >
                  {PIPELINE_CONFIG.map(
                    stage =>
                      pipeline[stage.key].length > 0 && (
                        <span
                          key={stage.key}
                          className={stage.dotClassName}
                          style={{ flex: pipeline[stage.key].length }}
                        />
                      ),
                  )}
                </div>
              )}
              <div className="mt-4 grid grid-cols-2 gap-[6px] sm:grid-cols-5">
                {PIPELINE_CONFIG.map(stage => (
                  <Link
                    href="/agent/leads"
                    aria-label={`Open CRM for ${stage.label.toLowerCase()} leads`}
                    key={stage.key}
                    className={cn(
                      'rounded-[9px] border px-2 py-[9px] transition duration-200 hover:-translate-y-0.5 hover:shadow-soft',
                      stage.shellClassName,
                    )}
                  >
                    <div className="flex items-center justify-between gap-1 sm:flex-col sm:items-start">
                      <div className="flex items-center gap-1">
                        <span className={cn('h-2.5 w-2.5 rounded-full', stage.dotClassName)} />
                        <span className="text-[11px] font-semibold text-slate-700">
                          {stage.label}
                        </span>
                      </div>
                      <span className="text-[18px] font-semibold tracking-[-0.05em] text-slate-900">
                        {!operationalDataEnabled || pipelineFailed || pipelineLoading
                          ? '–'
                          : pipeline[stage.key].length}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>

              <div className="mt-4 border-t border-slate-200 pt-[14px]">
                {!operationalDataEnabled ? (
                  <p>Enquiries are available with active access.</p>
                ) : pipelineFailed ? (
                  <div role="alert">
                    <p>We couldn’t load your enquiries.</p>
                    <Button variant="outline" onClick={() => void retryPipeline()}>
                      Retry enquiries
                    </Button>
                  </div>
                ) : pipelineLoading ? (
                  <p role="status">Checking enquiries…</p>
                ) : pipelineLeadPreview.length > 0 ? (
                  <div className="divide-y divide-slate-200">
                    {pipelineLeadPreview.map(lead => {
                      const stage = getLeadStage(lead.status);
                      const initials = lead.name
                        .split(' ')
                        .map(part => part[0])
                        .join('')
                        .slice(0, 2)
                        .toUpperCase();

                      return (
                        <Link
                          href={`/agent/leads?leadId=${lead.id}`}
                          aria-label={`Open lead for ${lead.name}`}
                          key={lead.id}
                          className="flex items-center gap-3 rounded-lg py-[9px] transition hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#5a9bd6] to-[var(--primary)] text-[10px] font-semibold text-white shadow-[0_8px_24px_rgba(0,92,168,0.2)]">
                            {initials}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {lead.name}
                            </p>
                            <p className="truncate text-xs text-slate-500">
                              {lead.commercial?.listingTitle ||
                                lead.property?.title ||
                                'General enquiry'}
                              {lead.commercial?.city || lead.property?.city
                                ? ` - ${lead.commercial?.city || lead.property?.city}`
                                : ''}
                            </p>
                          </div>
                          <Badge
                            variant="outline"
                            className={cn(
                              'rounded-full border px-[9px] py-[3px] text-[10px] font-semibold',
                              getLeadStageBadgeClass(stage),
                            )}
                          >
                            {PIPELINE_CONFIG.find(item => item.key === stage)?.label ||
                              formatStatus(lead.status)}
                          </Badge>
                        </Link>
                      );
                    })}

                    {additionalPipelineLeadCount > 0 && (
                      <div className="flex items-center gap-3 py-[9px]">
                        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-500">
                          +{additionalPipelineLeadCount}
                        </span>
                        <p className="flex-1 text-sm text-slate-500">
                          {additionalPipelineLeadCount} more lead
                          {additionalPipelineLeadCount === 1 ? '' : 's'} in the pipeline
                        </p>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => setLocation('/agent/leads')}
                          className="h-auto rounded-full px-0 text-sm font-medium text-[var(--primary)] hover:bg-transparent hover:text-[var(--primary)]"
                        >
                          View all
                          <ArrowRight className="ml-1 h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/90 px-5 py-8 text-center">
                    <p className="text-sm font-medium text-slate-700">
                      No active leads in the pipeline yet.
                    </p>
                    <p className="mt-1 text-sm text-slate-500">
                      New enquiries will appear here as soon as they are assigned.
                    </p>
                  </div>
                )}
              </div>
            </CardShell>

            <CardShell className="px-[22px] py-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--primary)]">
                    Inventory Overview
                  </p>
                  <h2 className="mt-1 text-[17px] font-semibold tracking-[-0.03em] text-slate-900">
                    Active Listings
                  </h2>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setLocation('/agent/listings')}
                  className="h-auto rounded-full px-0 text-sm font-medium text-[var(--primary)] hover:bg-transparent hover:text-[var(--primary)]"
                >
                  Manage all
                  <ArrowRight className="ml-1 h-4 w-4" />
                </Button>
              </div>

              {canPublishListings &&
                listingsTableRows.length > 0 &&
                inventory.state === 'rejected' && (
                  <Button
                    variant="outline"
                    className="mt-4"
                    onClick={() => setLocation(inventory.actionHref)}
                  >
                    Review requested changes
                  </Button>
                )}
              {listingsTableRows.length > 0 ? (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full border-collapse table-fixed [&_th:first-child]:w-[58%] sm:[&_th:first-child]:w-[42%] [&_tr>*:nth-child(2)]:hidden [&_tr>*:nth-child(6)]:hidden max-sm:[&_tr>*:nth-child(3)]:hidden max-sm:[&_tr>*:nth-child(4)]:hidden">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                        <th className="pb-3 pr-4">Property</th>
                        <th className="pb-3 pr-4">Type</th>
                        <th className="pb-3 pr-4">Price</th>
                        <th className="pb-3 pr-4">Leads</th>
                        <th className="pb-3 pr-4">Status</th>
                        <th className="pb-3">Listed</th>
                      </tr>
                    </thead>
                    <tbody>
                      {listingsTableRows.map(listing => {
                        const listedDate = toDate(listing.createdAt ?? listing.updatedAt);

                        return (
                          <tr
                            key={listing.id}
                            className="border-b border-slate-100 last:border-b-0 hover:bg-[color:color-mix(in_oklab,var(--primary)_3%,white)]"
                          >
                            <td className="py-3 pr-4">
                              <div className="flex items-center gap-3">
                                <span className="hidden sm:flex h-8 w-10 flex-shrink-0 items-center justify-center overflow-hidden rounded-[6px] bg-[color:color-mix(in_oklab,var(--primary)_8%,white)] text-[var(--primary)]">
                                  {listing.primaryImage ? (
                                    <img
                                      src={listing.primaryImage}
                                      alt={listing.title}
                                      className="h-full w-full object-cover"
                                      loading="lazy"
                                    />
                                  ) : (
                                    <Home className="h-5 w-5" />
                                  )}
                                </span>
                                <div className="min-w-0">
                                  <Link
                                    href={`/property/${listing.id}`}
                                    className="block break-words text-sm font-semibold text-slate-900 hover:text-primary hover:underline"
                                  >
                                    {listing.title}
                                  </Link>
                                  <p className="truncate text-xs text-slate-500">{listing.city}</p>
                                  <p className="text-xs text-slate-600 sm:hidden">
                                    {formatPrice(listing.price)} · {listing.enquiries || 0}{' '}
                                    enquiries
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 pr-4 text-[13px] text-slate-600">
                              {formatPropertyType(listing.propertyType)}
                            </td>
                            <td className="py-3 pr-1 text-xs font-semibold text-slate-900">
                              {formatPrice(listing.price)}
                            </td>
                            <td className="py-3 pr-4 text-[13px] text-slate-600">
                              {listing.enquiries || 0} lead{listing.enquiries === 1 ? '' : 's'}
                            </td>
                            <td className="py-3 pr-4">
                              <Badge
                                variant="outline"
                                className={cn(
                                  'rounded-full border px-[9px] py-[3px] text-[10.5px] font-semibold',
                                  getListingStatusBadgeClass(listing.status),
                                )}
                              >
                                {formatStatus(listing.status)}
                              </Badge>
                            </td>
                            <td className="py-3 text-[12px] text-slate-500">
                              {listedDate
                                ? listedDate.toLocaleDateString('en-ZA', {
                                    day: 'numeric',
                                    month: 'short',
                                  })
                                : '-'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="mt-5 rounded-2xl border border-dashed border-slate-200 bg-slate-50/90 px-5 py-8 text-center">
                  {canPublishListings && (
                    <>
                      <p className="text-sm font-medium text-slate-700">{inventory.title}</p>
                      <p className="mt-1 break-words text-sm text-slate-600">
                        {inventory.description}
                      </p>
                      {inventoryFailed ? (
                        <Button
                          type="button"
                          variant="outline"
                          className="mt-4"
                          onClick={() => {
                            if (listingsFailed) void retryListings();
                            if (authoredFailed) void retryAuthored();
                          }}
                        >
                          Retry listings
                        </Button>
                      ) : inventory.actionHref ? (
                        <Button
                          type="button"
                          variant="outline"
                          className="mt-4 rounded-full"
                          onClick={() => setLocation(inventory.actionHref)}
                        >
                          {inventory.actionLabel}
                          <ArrowRight className="ml-2 h-4 w-4" />
                        </Button>
                      ) : null}
                    </>
                  )}
                </div>
              )}

              {!canPublishListings ? (
                <FeatureLockOverlay
                  title={
                    needsProfileCompletion
                      ? 'Listing publishing is still locked'
                      : onboardingStatus?.recommendedNextStep === 'dashboard'
                        ? 'Listing publishing is unavailable'
                        : dashboardJourney.title
                  }
                  description={
                    needsProfileCompletion
                      ? getAgentProfileCompletionDescription({ agentLaunchAccessAvailable })
                      : onboardingStatus?.recommendedNextStep === 'dashboard'
                        ? 'Your business overview is available. Listing publishing will appear here when this account has publishing access.'
                        : dashboardJourney.description
                  }
                  actionLabel={needsProfileCompletion ? 'Finish setup' : dashboardJourney.label}
                  onAction={
                    needsProfileCompletion
                      ? () => setLocation('/agent/setup')
                      : dashboardJourney.href
                        ? () => followAgentJourneyHref(dashboardJourney.href!, setLocation)
                        : undefined
                  }
                />
              ) : null}
            </CardShell>
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <CardShell className="px-[22px] py-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--primary)]">
                    Calendar View
                  </p>
                  <h2 className="mt-1 text-[15px] font-semibold tracking-[-0.03em] text-slate-900">
                    Schedule
                  </h2>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setLocation('/agent/productivity')}
                  className="h-auto rounded-full px-0 text-sm font-medium text-[var(--primary)] hover:bg-transparent hover:text-[var(--primary)]"
                >
                  Full calendar
                  <ArrowRight className="ml-1 h-4 w-4" />
                </Button>
              </div>

              <div className="mt-4">
                <div className="mb-[10px] flex items-center justify-between">
                  <span className="text-[12.5px] font-semibold text-slate-900">
                    {calendarMonth.toLocaleDateString('en-ZA', {
                      month: 'long',
                      year: 'numeric',
                    })}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCalendarMonth(currentMonth => addMonths(currentMonth, -1))}
                      className="flex h-6 w-6 items-center justify-center rounded-[6px] border border-slate-200 bg-white text-slate-500 transition hover:border-[color:color-mix(in_oklab,var(--primary)_24%,white)] hover:text-[var(--primary)]"
                      aria-label="Previous month"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCalendarMonth(currentMonth => addMonths(currentMonth, 1))}
                      className="flex h-6 w-6 items-center justify-center rounded-[6px] border border-slate-200 bg-white text-slate-500 transition hover:border-[color:color-mix(in_oklab,var(--primary)_24%,white)] hover:text-[var(--primary)]"
                      aria-label="Next month"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-7 gap-[2px]">
                  {DAY_LABELS.map((dayLabel, index) => (
                    <span
                      key={`${dayLabel}-${index}`}
                      className="pb-1 text-center text-[9.5px] font-semibold uppercase tracking-[0.14em] text-slate-400"
                    >
                      {dayLabel}
                    </span>
                  ))}

                  {buildCalendarDays(calendarMonth).map((date, index) => {
                    if (!date) {
                      return <span key={`empty-${index}`} className="h-9 rounded-lg" />;
                    }

                    const dateKey = getDateKey(startOfDay(date));
                    const hasEvents = (showingsByDate.get(dateKey) || []).length > 0;
                    const isToday = sameDay(date, today);
                    const isSelected = sameDay(date, selectedDate);

                    return (
                      <button
                        key={dateKey}
                        type="button"
                        onClick={() => setSelectedDate(date)}
                        className={cn(
                          'relative flex h-8 items-center justify-center rounded-[6px] text-[11.5px] transition',
                          isSelected
                            ? 'bg-[var(--primary)] font-semibold text-white shadow-[0_10px_24px_rgba(0,92,168,0.22)]'
                            : isToday
                              ? 'border border-[color:color-mix(in_oklab,var(--primary)_24%,white)] bg-[color:color-mix(in_oklab,var(--primary)_8%,white)] font-semibold text-[var(--primary)]'
                              : 'text-slate-600 hover:bg-[color:color-mix(in_oklab,var(--primary)_6%,white)] hover:text-[var(--primary)]',
                        )}
                      >
                        {date.getDate()}
                        {hasEvents && (
                          <span
                            className={cn(
                              'absolute bottom-1.5 h-1 w-1 rounded-full',
                              isSelected ? 'bg-white' : 'bg-[var(--primary)]',
                            )}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 h-px bg-slate-200" />

              <div className="mt-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                  {sameDay(selectedDate, today)
                    ? `Today - ${selectedDateLabel}`
                    : selectedDateLabel}
                </p>
                <div className="mt-3 space-y-[7px]">
                  {scheduleFailed ? (
                    <Button variant="outline" onClick={() => void retrySchedule()}>
                      Retry schedule
                    </Button>
                  ) : scheduleLoading ? (
                    <p>Loading schedule…</p>
                  ) : selectedDayShowings.length > 0 ? (
                    selectedDayShowings.map(showing => {
                      const scheduled = getScheduleTime(showing);
                      const listing = showing.listingId
                        ? authoredListings.find(listing => listing.id === showing.listingId)
                        : undefined;

                      return (
                        <Link
                          href={
                            scheduled
                              ? calendarDayHref(scheduled)
                              : '/agent/productivity?tab=calendar'
                          }
                          aria-label={`Open viewing for ${listing?.title || `viewing ${showing.id}`}`}
                          key={showing.id}
                          className={cn(
                            'flex items-start gap-3 rounded-[9px] border px-3 py-[10px]',
                            showing.status === 'completed'
                              ? 'border-emerald-200 bg-emerald-50/70'
                              : 'border-[color:color-mix(in_oklab,var(--primary)_24%,white)] bg-[color:color-mix(in_oklab,var(--primary)_8%,white)]',
                          )}
                        >
                          <div
                            className={cn(
                              'flex h-8 w-8 flex-shrink-0 flex-col items-center justify-center rounded-[7px] text-[9.5px] font-semibold leading-tight',
                              showing.status === 'completed'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-[var(--primary)] text-white',
                            )}
                          >
                            <span>
                              {scheduled
                                ? scheduled.toLocaleTimeString('en-ZA', {
                                    hour: 'numeric',
                                    minute: '2-digit',
                                  })
                                : 'TBD'}
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {listing?.title || `Viewing #${showing.id}`}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-slate-500">
                              {allLeads.find(lead => lead.id === showing.leadId)?.name ||
                                showing.visitorName ||
                                'Prospective client'}
                            </p>
                            {listing?.city && (
                              <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-400">
                                <MapPin className="h-3 w-3" />
                                {listing.city}
                              </p>
                            )}
                          </div>
                          <Badge
                            variant="outline"
                            className={cn(
                              'rounded-full border px-[9px] py-[3px] text-[9.5px] font-semibold',
                              getShowingBadgeClass(showing.status),
                            )}
                          >
                            {formatStatus(showing.status)}
                          </Badge>
                        </Link>
                      );
                    })
                  ) : (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/90 px-4 py-5 text-sm text-slate-500">
                      No appointments scheduled for this day.
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-[14px]">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                  Upcoming
                </p>
                <div className="mt-3 space-y-[7px]">
                  {upcomingShowings.length > 0 ? (
                    upcomingShowings.map(showing => {
                      const scheduled = getScheduleTime(showing);
                      const listing = showing.listingId
                        ? authoredListings.find(listing => listing.id === showing.listingId)
                        : undefined;

                      return (
                        <Link
                          href={
                            scheduled
                              ? calendarDayHref(scheduled)
                              : '/agent/productivity?tab=calendar'
                          }
                          aria-label={`Open upcoming viewing for ${listing?.title || `viewing ${showing.id}`}`}
                          key={`upcoming-${showing.id}`}
                          className="flex items-center gap-3 rounded-[9px] border border-slate-200 bg-slate-50/80 px-3 py-[9px]"
                        >
                          <div className="flex h-8 w-8 flex-shrink-0 flex-col items-center justify-center rounded-[7px] bg-white text-[9.5px] font-semibold text-slate-600 shadow-sm">
                            <span>
                              {scheduled
                                ? scheduled.toLocaleDateString('en-ZA', { weekday: 'short' })
                                : 'TBD'}
                            </span>
                            <span>
                              {scheduled
                                ? scheduled.toLocaleDateString('en-ZA', { day: 'numeric' })
                                : '--'}
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {listing?.title || `Viewing #${showing.id}`}
                            </p>
                            <p className="truncate text-xs text-slate-500">
                              {scheduled
                                ? `${scheduled.toLocaleTimeString('en-ZA', {
                                    hour: 'numeric',
                                    minute: '2-digit',
                                  })}${listing?.city ? ` - ${listing.city}` : ''}`
                                : 'Time to be confirmed'}
                            </p>
                          </div>
                        </Link>
                      );
                    })
                  ) : (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/90 px-4 py-5 text-sm text-slate-500">
                      {scheduleFailed
                        ? 'Schedule unavailable.'
                        : scheduleLoading
                          ? 'Checking appointments…'
                          : 'No upcoming appointments in this calendar view.'}
                    </div>
                  )}
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                onClick={() => setLocation('/agent/productivity?tab=calendar&book=1')}
                className="mt-3 h-10 w-full rounded-[9px] border-dashed border-[color:color-mix(in_oklab,var(--primary)_24%,white)] bg-transparent text-[12px] font-medium text-[var(--primary)] hover:bg-[color:color-mix(in_oklab,var(--primary)_6%,white)] hover:text-[var(--primary)]"
              >
                <CalendarPlus className="mr-2 h-4 w-4" />
                Add new appointment
              </Button>
            </CardShell>
            {onboardingStatus?.approvalStatus === 'approved' && operationalDataEnabled && (
              <AgentPresenceProof />
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
