import { productivitySection } from '@/lib/agentCalendar';
import type { ReactNode } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { Home, Users, Building2, CalendarDays, ListChecks, Menu } from 'lucide-react';
import { AgentSidebar } from '@/components/agent/AgentSidebar';
import { AgentTopNav } from '@/components/agent/AgentTopNav';
import { AgentPlanGateLayer } from '@/components/agent/AgentPlanGateLayer';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { workspaceHref, workspaceTransaction } from './WorkspaceTransaction';

export function AgentAppShell({ children }: { children: ReactNode }) {
  const [path] = useLocation();
  const search = useSearch();
  const transaction = workspaceTransaction(search);
  const inTasks = path === '/agent/productivity' && productivitySection(search) === 'tasks';
  const tabs = [
    { title: 'Today', href: '/agent/dashboard', icon: Home },
    { title: 'Inbox', href: '/agent/leads', icon: Users },
    { title: 'Listings', href: '/agent/listings', icon: Building2 },
    inTasks
      ? { title: 'Tasks', href: '/agent/productivity?tab=tasks', icon: ListChecks }
      : { title: 'Calendar', href: '/agent/productivity?tab=calendar', icon: CalendarDays },
  ];
  const showQuickNav = tabs.some(tab => tab.href.split('?')[0] === path);
  return (
    <div className="flex min-h-screen min-w-0 bg-[#f4f7fb]">
      <AgentSidebar />

      <Sheet key={path + search}>
        <SheetTrigger asChild className="fixed left-2 top-2 z-40 lg:hidden">
          <Button
            className="bg-white text-slate-800"
            aria-label="Open agent navigation"
            variant="ghost"
            size="icon"
          >
            <Menu className="h-6 w-6" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="w-[232px] p-0">
          <SheetTitle className="sr-only">Agent navigation</SheetTitle>
          <AgentSidebar mode="sheet" />
        </SheetContent>
        {showQuickNav && (
          <nav
            aria-label="Quick navigation"
            className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(15,23,42,0.05)] lg:hidden"
          >
            {tabs.map(({ title, href, icon: Icon }) => (
              <Link
                key={href}
                href={workspaceHref(href, transaction)}
                aria-current={path === href.split('?')[0] ? 'page' : undefined}
                className="flex flex-col items-center gap-1 py-3 text-[11px] font-medium text-slate-600 aria-[current=page]:text-primary"
              >
                <Icon size={19} />
                {title}
              </Link>
            ))}
            <SheetTrigger className="flex flex-col items-center gap-1 py-3 text-[11px] font-medium text-slate-600">
              <Menu size={19} />
              More
            </SheetTrigger>
          </nav>
        )}
      </Sheet>

      <div className="min-w-0 flex-1 lg:pl-[232px]">
        <AgentTopNav />
        <AgentPlanGateLayer />
        {children}
        {showQuickNav && <div className="h-[calc(5rem+env(safe-area-inset-bottom))] lg:hidden" />}
      </div>
    </div>
  );
}
