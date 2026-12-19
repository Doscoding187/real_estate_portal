import { productivitySection } from '@/lib/agentCalendar';
import { useLocation, useSearch } from 'wouter';
import { workspaceHref, workspaceTransaction } from './WorkspaceTransaction';
import { leadTransaction, matchesTransactionFilter } from './today/workspace';
import { useAuth } from '@/_core/hooks/useAuth';
import { useAgentOnboardingStatus } from '@/hooks/useAgentOnboardingStatus';
import { isAgentPlanEntitled } from '@/lib/agentJourney';
import { trpc } from '@/lib/trpc';
import { cn } from '@/lib/utils';
import {
  BarChart3,
  Building2,
  CalendarDays,
  ListChecks,
  CircleHelp,
  DollarSign,
  Home,
  MapPinned,
  LogOut,
  Megaphone,
  Settings,
  Share2,
  Signpost,
  Users,
} from 'lucide-react';
import { AGENT_ADVERTISING_HREF } from '@/features/advertising/advertisingNav';

type SidebarProps = {
  mode?: 'desktop' | 'sheet';
};

type NavItem = {
  label: string;
  href: string;
  icon: typeof Home;
  badge?: number;
};

const GROW_LINKS = [
  { label: 'Analytics', href: '/agent/analytics', icon: BarChart3 },
  { label: 'Earnings', href: '/agent/earnings', icon: DollarSign },
  { label: 'Distribution Network', href: '/distribution/partner/overview', icon: Share2 },
  { label: 'Marketing Hub', href: '/agent/marketing', icon: Megaphone },
  { label: 'Advertising', href: AGENT_ADVERTISING_HREF, icon: Signpost },
] as const;

const MANAGE_LINKS = [
  { label: 'Settings', href: '/agent/settings', icon: Settings },
  { label: 'Help Center', href: '/agent/training-support', icon: CircleHelp },
] as const;

export function AgentSidebar({ mode = 'desktop' }: SidebarProps) {
  const [location, setLocation] = useLocation();
  const search = useSearch();
  const transaction = workspaceTransaction(search);
  const { user, logout } = useAuth();
  const { status, isLoading: statusLoading, error: statusError } = useAgentOnboardingStatus();
  const operationalDataEnabled =
    user?.role === 'agent' && !statusLoading && !statusError && isAgentPlanEntitled(status);

  const { data: stats, isError: statsFailed } = trpc.agent.getDashboardStats.useQuery(undefined, {
    enabled: operationalDataEnabled && transaction === 'all',
    retry: false,
  });

  const { data: pipelineData, isError: leadsFailed } = trpc.agent.getLeadsPipeline.useQuery(
    { filters: {} },
    {
      enabled: operationalDataEnabled,
      retry: false,
    },
  );

  const activeLeadCount =
    operationalDataEnabled && !leadsFailed
      ? pipelineData?.new.filter(
          lead => lead.status === 'new' && matchesTransactionFilter(leadTransaction(lead), transaction),
        ).length
      : undefined;

  const initials = user?.name
    ? user.name
        .split(' ')
        .map(part => part[0])
        .join('')
        .toUpperCase()
        .slice(0, 2)
    : 'AG';

  const navigate = (href: string) => setLocation(workspaceHref(href, transaction));
  const currentPath =
    location === '/agent/productivity'
      ? location + '?tab=' + productivitySection(search)
      : location.split('?')[0];

  const operateLinks: NavItem[] = [
    { label: 'Today', href: '/agent/dashboard', icon: Home },
    {
      label: 'Leads & CRM',
      href: '/agent/leads',
      icon: Users,
      badge: activeLeadCount || undefined,
    },
    { label: 'Calendar', href: '/agent/productivity?tab=calendar', icon: CalendarDays },
    { label: 'Tasks & follow-ups', href: '/agent/productivity?tab=tasks', icon: ListChecks },
  ];
  const listings: NavItem[] = [
    {
      label: 'Listings',
      href: '/agent/listings',
      icon: Building2,
      badge:
        operationalDataEnabled && transaction === 'all' && !statsFailed
          ? stats?.activeListings || undefined
          : undefined,
    },
    { label: 'Shared Living', href: '/shared-living/list', icon: Home },
    { label: 'Seller Growth', href: '/agent/canvassing', icon: MapPinned },
  ];

  const handleLogout = async () => {
    await logout();
    setLocation('/login');
  };

  return (
    <aside
      className={cn(
        'relative overflow-hidden border-r border-slate-200 bg-white',
        mode === 'desktop'
          ? 'hidden lg:fixed lg:inset-y-0 lg:z-20 lg:flex lg:w-[232px] lg:flex-col'
          : 'flex h-full w-[232px] flex-col',
      )}
    >
      <div className="flex h-full min-h-0 flex-col">
        <button
          type="button"
          onClick={() => setLocation('/agent/dashboard')}
          className="flex h-[76px] shrink-0 items-center px-6"
          aria-label="Property Listify home"
        >
          <img alt="Property Listify" className="w-[150px]" src="/brand/logo-full-blue.svg" />
        </button>
        <nav aria-label="Agent workspace" className="flex-1 overflow-y-auto px-3 py-[10px]">
          <SidebarSection
            title="Workspace"
            items={operateLinks}
            currentPath={currentPath}
            onNavigate={navigate}
          />
          <SidebarSection
            title="Property"
            items={listings}
            currentPath={currentPath}
            onNavigate={navigate}
            className="mt-5"
          />
          <SidebarSection
            title="Business"
            items={GROW_LINKS}
            currentPath={currentPath}
            onNavigate={setLocation}
            className="mt-5"
          />
        </nav>

        <div className="shrink-0 border-t border-slate-100 p-3">
          {MANAGE_LINKS.map(item => (
            <button
              key={item.href}
              type="button"
              onClick={() => setLocation(item.href)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-50"
            >
              <item.icon size={17} />
              {item.label}
            </button>
          ))}
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-slate-50 px-2 py-2">
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
              onClick={() => setLocation('/agent/settings')}
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#d8eafd] text-sm font-semibold text-primary">
                {initials}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold text-slate-900">
                  {user?.name || 'Agent'}
                </span>
                <span className="block text-xs text-slate-500">Agent workspace</span>
              </span>
            </button>
            <button
              type="button"
              aria-label="Logout"
              className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
              onClick={() => void handleLogout()}
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}

function SidebarSection({
  title,
  items,
  currentPath,
  onNavigate,
  className,
}: {
  title: string;
  items: ReadonlyArray<NavItem>;
  currentPath: string;
  onNavigate: (path: string) => void;
  className?: string;
}) {
  return (
    <div className={className}>
      <p className="px-3 pb-[6px] text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
        {title}
      </p>
      <div className="space-y-1">
        {items.map(item => {
          const isActive =
            currentPath === item.href ||
            (item.href === AGENT_ADVERTISING_HREF && currentPath.startsWith(`${item.href}/`));

          return (
            <button
              key={item.label}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onNavigate(item.href)}
              className={cn(
                'flex w-full items-center gap-[11px] rounded-[10px] border px-[10px] py-2 text-left text-[13px] font-medium transition',
                isActive
                  ? 'border-primary bg-primary font-semibold text-white shadow-sm'
                  : 'border-transparent text-slate-600 hover:bg-[color:color-mix(in_oklab,var(--primary)_6%,white)] hover:text-slate-900',
              )}
            >
              <item.icon
                className={cn('h-[17px] w-[17px]', isActive ? 'text-white' : 'text-slate-500')}
              />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.badge ? (
                <span className="flex h-[18px] min-w-[20px] items-center justify-center rounded-full bg-[var(--primary)] px-[5px] text-[10px] font-bold text-white">
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
