import { useLocation, useSearch } from 'wouter';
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

const OPERATE_LINKS = [
  { label: 'Today', href: '/agent/dashboard', icon: Home },
  { label: 'Listings', href: '/agent/listings', icon: Building2 },
  { label: 'Shared Living', href: '/shared-living/list', icon: Home },
  { label: 'Leads & CRM', href: '/agent/leads', icon: Users },
  { label: 'Seller Growth', href: '/agent/canvassing', icon: MapPinned },
  { label: 'Calendar', href: '/agent/productivity?tab=calendar', icon: CalendarDays },
] as const;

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
  const { user, logout } = useAuth();
  const { status, isLoading: statusLoading } = useAgentOnboardingStatus();
  const operationalDataEnabled =
    user?.role === 'agent' && !statusLoading && isAgentPlanEntitled(status);

  const { data: stats } = trpc.agent.getDashboardStats.useQuery(undefined, {
    enabled: operationalDataEnabled,
    retry: false,
  });

  const { data: pipelineData } = trpc.agent.getLeadsPipeline.useQuery(
    { filters: {} },
    {
      enabled: operationalDataEnabled,
      retry: false,
    },
  );

  const activeLeadCount = operationalDataEnabled
    ? pipelineData?.new.filter(lead => lead.status === 'new').length
    : undefined;

  const initials = user?.name
    ? user.name
        .split(' ')
        .map(part => part[0])
        .join('')
        .toUpperCase()
        .slice(0, 2)
    : 'AG';

  const search = useSearch();
  const currentPath =
    location === '/agent/productivity'
      ? location + '?tab=' + (new URLSearchParams(search).get('tab') || 'calendar')
      : location.split('?')[0];

  const operateLinks: NavItem[] = [
    {
      ...OPERATE_LINKS[0],
    },
    {
      ...OPERATE_LINKS[1],
      badge: operationalDataEnabled ? stats?.activeListings || undefined : undefined,
    },
    {
      ...OPERATE_LINKS[2],
    },
    {
      ...OPERATE_LINKS[3],
      badge: activeLeadCount || undefined,
    },
    {
      ...OPERATE_LINKS[4],
    },
    {
      ...OPERATE_LINKS[5],
    },
    { label: 'Tasks & follow-ups', href: '/agent/productivity?tab=tasks', icon: ListChecks },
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
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(0,92,168,0.07),transparent_34%)]" />

      <div className="relative z-10 flex h-full min-h-0 flex-col">
        <button
          type="button"
          onClick={() => setLocation('/agent/dashboard')}
          className="flex items-center gap-2 px-5 py-4 text-left"
        >
          <span className="grid size-9 place-items-center rounded-xl bg-primary text-white">
            <Home size={20} />
          </span>
          <span className="text-base font-bold tracking-tight text-slate-900">
            Property Listify
            <span className="block text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
              Agent OS
            </span>
          </span>
        </button>
        <div className="px-3">
          <button
            type="button"
            onClick={() => setLocation('/agent/settings')}
            className="w-full rounded-[10px] border border-[color:color-mix(in_oklab,var(--primary)_20%,white)] bg-[color:color-mix(in_oklab,var(--primary)_6%,white)] px-[14px] py-2 text-left transition hover:bg-[color:color-mix(in_oklab,var(--primary)_10%,white)]"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#5a9bd6] to-[var(--primary)] text-[13px] font-semibold text-white shadow-[0_10px_28px_rgba(0,92,168,0.24)]">
                {initials}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[12.5px] font-semibold leading-[1.25] text-slate-900">
                  {user?.name || 'Agent'}
                </p>
                <p className="truncate text-[10.5px] text-slate-500">
                  {user?.email || 'No email on file'}
                </p>
              </div>
            </div>
          </button>
        </div>

        <nav aria-label="Agent workspace" className="flex-1 overflow-y-auto px-3 py-[10px]">
          <SidebarSection
            title="Workspace"
            items={operateLinks}
            currentPath={currentPath}
            onNavigate={setLocation}
          />
          <SidebarSection
            title="Business"
            items={GROW_LINKS}
            currentPath={currentPath}
            onNavigate={setLocation}
            className="mt-3"
          />
        </nav>

        <div className="relative z-10 border-t border-slate-200 px-4 py-2">
          <p className="px-2 pb-[6px] text-[9px] font-semibold uppercase tracking-[0.18em] text-slate-400">
            Manage
          </p>
          <div className="space-y-1">
            {MANAGE_LINKS.map(item => (
              <button
                key={item.label}
                type="button"
                onClick={() => setLocation(item.href)}
                className="flex w-full items-center gap-3 rounded-[10px] px-[10px] py-2 text-[12.5px] text-slate-500 transition hover:bg-[color:color-mix(in_oklab,var(--primary)_6%,white)] hover:text-slate-900"
              >
                <item.icon className="h-[15px] w-[15px]" />
                <span>{item.label}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex w-full items-center gap-3 rounded-[10px] px-[10px] py-2 text-[12.5px] text-slate-500 transition hover:bg-rose-50 hover:text-rose-700"
            >
              <LogOut className="h-[15px] w-[15px]" />
              <span>Logout</span>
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
      <p className="px-3 pb-[6px] text-[9px] font-semibold uppercase tracking-[0.18em] text-slate-400">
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
                'flex w-full items-center gap-[11px] rounded-[10px] border px-[10px] py-2 text-left text-[13px] transition',
                isActive
                  ? 'border-[color:color-mix(in_oklab,var(--primary)_20%,white)] bg-[color:color-mix(in_oklab,var(--primary)_6%,white)] font-semibold text-[var(--primary)]'
                  : 'border-transparent text-slate-600 hover:bg-[color:color-mix(in_oklab,var(--primary)_6%,white)] hover:text-slate-900',
              )}
            >
              <item.icon
                className={cn('h-4 w-4', isActive ? 'text-[var(--primary)]' : 'text-slate-400')}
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
