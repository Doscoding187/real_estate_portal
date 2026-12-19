import { useEffect, useState } from 'react';
import { useLocation, useSearch } from 'wouter';
import { AgentAppShell } from '@/components/agent/AgentAppShell';
import { agentPageStyles } from '@/components/agent/agentPageStyles';
import { AgentFeatureLockedState } from '@/components/agent/AgentFeatureLockedState';
import { AgentJourneyStatusErrorState } from '@/components/agent/AgentJourneyStatusErrorState';
import { ShowingsCalendar } from '@/components/agent/ShowingsCalendar';
import { FollowUpQueue } from '@/components/agent/FollowUpQueue';
import { WorkspaceHeader, WorkspaceRetry } from '@/components/agent/WorkspaceHeader';
import { agenda, clockTime, filterPipeline, inbox, matchesTransactionFilter, matchesTransactionOrUnresolved, shiftDay, showingInventoryInput, workspaceInventoryLimit } from '@/components/agent/today/workspace';
import { WorkspaceTransaction, workspaceHref, workspaceTransaction } from '@/components/agent/WorkspaceTransaction';
import { panel, heading } from '@/components/agent/today/styles';
import { Button } from '@/components/ui/button';
import { useAgentOnboardingStatus } from '@/hooks/useAgentOnboardingStatus';
import { followAgentJourneyHref } from '@/lib/agentPlanGate';
import {
  getAgentJourneyAction,
  getAgentProfileCompletionDescription,
  isAgentProfileJourneyStep,
  isAgentPlanEntitled,
} from '@/lib/agentJourney';
import { trpc } from '@/lib/trpc';
import { cn } from '@/lib/utils';
import { ArrowRight, Bell, CalendarDays, ListChecks, CalendarRange, Users } from 'lucide-react';
import {
  calendarDateFromSearch,
  calendarDayHref,
  calendarTimestamp,
  productivityTab,
  productivitySection,
} from '@/lib/agentCalendar';
import { toast } from 'sonner';

const sections = [
  { key: 'tasks', label: 'Follow-ups', icon: ListChecks },
  { key: 'calendar', label: 'Calendar', icon: CalendarDays },
  { key: 'showings', label: 'Viewings', icon: CalendarRange },
  { key: 'alerts', label: 'Alerts', icon: Bell },
];

export default function AgentProductivity() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const transaction = workspaceTransaction(search);
  const active = productivityTab(search);
  const calendarDate = calendarDateFromSearch(search);
  const bookingOpen = new URLSearchParams(search).get('book') === '1';
  const inTasks = productivitySection(search) === 'tasks';
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  const {
    status,
    isLoading: statusLoading,
    error: statusError,
    retry: retryStatus,
    agentLaunchAccessAvailable,
  } = useAgentOnboardingStatus({
    requireDashboardUnlocked: true,
  });
  const productivityLocked = !statusLoading && !isAgentPlanEntitled(status);
  const operationalDataEnabled = !statusLoading && !statusError && !productivityLocked;
  const journeyAction = getAgentJourneyAction(status, { agentLaunchAccessAvailable });
  const needsProfileCompletion = isAgentProfileJourneyStep(status);

  const fetchOptions = { retry: false, enabled: operationalDataEnabled };
  const pipeline = trpc.agent.getLeadsPipeline.useQuery(
    { filters: {} },
    {
      ...fetchOptions,
      enabled: operationalDataEnabled && (active === 'tasks' || active === 'showings'),
    },
  );
  const notifications = trpc.agent.getNotifications.useQuery(
    { limit: 12, unreadOnly: false },
    { ...fetchOptions, enabled: operationalDataEnabled && active === 'alerts' },
  );
  const unread = trpc.agent.getUnreadNotificationCount.useQuery(undefined, fetchOptions);
  const viewingOptions = {
    ...fetchOptions,
    enabled: operationalDataEnabled && active === 'showings',
  };
  const showings = trpc.agent.getMyShowings.useQuery(
    {
      startDate: shiftDay(now, 0).toISOString(),
      endDate: new Date(shiftDay(now, 30).getTime() - 1).toISOString(),
      status: 'all',
    },
    viewingOptions,
  );
  const listings = trpc.agent.getShowingListingOptions.useQuery(undefined, viewingOptions);
  const inventory = trpc.agent.getMyListings.useQuery(showingInventoryInput, {
    ...viewingOptions,
    enabled: viewingOptions.enabled && transaction !== 'all',
  });
  const utils = trpc.useUtils();
  const markRead = trpc.agent.markNotificationAsRead.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.agent.getNotifications.invalidate(),
        utils.agent.getUnreadNotificationCount.invalidate(),
      ]);
    },
    onError: error => toast.error(error.message || 'Unable to mark notification as read'),
  });
  const leads = pipeline.error ? {} : (pipeline.data ?? {});
  const mail = inbox(filterPipeline(leads, transaction), now);
  const upcoming = agenda(
    showings.data ?? [],
    leads,
    inventory.error || transaction === 'all' ? [] : (inventory.data ?? []),
    listings.error ? [] : (listings.data ?? []),
  ).filter(
    row => row.status === 'scheduled' && row.at >= now && matchesTransactionOrUnresolved(row.transaction, transaction),
  );
  return (
    <AgentAppShell>
      <main className={agentPageStyles.container}>
        {statusLoading ? (
          <AgentFeatureLockedState
            title="Preparing your productivity workspace"
            description="We are confirming your onboarding access before loading live calendar and reminder data."
            actionLabel="Loading"
            onAction={() => {}}
            isLoading
          />
        ) : statusError ? (
          <AgentJourneyStatusErrorState onRetry={retryStatus} />
        ) : productivityLocked ? (
          <AgentFeatureLockedState
            title={
              needsProfileCompletion
                ? 'Complete your profile before using your calendar'
                : journeyAction.title
            }
            description={
              needsProfileCompletion
                ? getAgentProfileCompletionDescription({ agentLaunchAccessAvailable })
                : journeyAction.description
            }
            actionLabel={journeyAction.waiting ? 'Return to dashboard' : journeyAction.label}
            onAction={() =>
              followAgentJourneyHref(
                journeyAction.waiting ? '/agent/dashboard' : journeyAction.href,
                setLocation,
              )
            }
          />
        ) : (
          <>
            <WorkspaceHeader
              title={inTasks ? 'Tasks & follow-ups' : 'Calendar'}
              description={
                inTasks
                  ? 'See who needs a call and record what happens next.'
                  : 'Plan viewings and open the client’s conversation.'
              }
            >
              <Button variant="outline" onClick={() => setLocation(workspaceHref('/agent/leads', transaction))}>
                <Users size={16} />
                Leads &amp; CRM
              </Button>
              {active !== 'calendar' && (
                <Button
                  className="xl:hidden"
                  onClick={() => setLocation(workspaceHref(calendarDayHref(now) + '&book=1', transaction))}
                >
                  <CalendarDays size={16} />
                  Book viewing
                </Button>
              )}
            </WorkspaceHeader>
            <nav
              aria-label="Schedule and tasks"
              className={cn(panel, 'grid grid-cols-4 gap-1 p-1.5 sm:flex sm:w-fit')}
            >
              {sections.map(({ key, label, icon: Icon }) => {
                const count =
                  key === 'alerts' && !unread.error
                    ? unread.data?.count
                    : key === 'tasks' && active === 'tasks' && !pipeline.error
                      ? mail.due.length
                      : 0;
                return (
                  <button
                    key={key}
                    aria-current={key === active ? 'page' : undefined}
                    onClick={() => setLocation(workspaceHref('/agent/productivity?tab=' + key, transaction))}
                    className="flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl py-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 aria-[current=page]:bg-blue-50 aria-[current=page]:text-primary sm:flex-row sm:gap-2 sm:px-4 sm:text-sm"
                  >
                    <span className="relative">
                      <Icon size={16} />
                      {!!count && (
                        <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-rose-500 sm:hidden" />
                      )}
                    </span>
                    {label}
                    {!!count && (
                      <span className="hidden rounded-full bg-slate-100 px-2 text-xs sm:block">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            {active !== 'alerts' && <WorkspaceTransaction />}
            {active === 'calendar' && (
              <ShowingsCalendar
                key={`${calendarDate?.getTime()}-${bookingOpen}`}
                initialDate={calendarDate}
                initialBookingOpen={bookingOpen}
                transaction={transaction}
              />
            )}
            {active === 'tasks' &&
              (pipeline.error ? (
                <WorkspaceRetry label="follow-ups" retry={() => void pipeline.refetch()} />
              ) : pipeline.isLoading ? (
                <p role="status">Loading follow-ups…</p>
              ) : (
                <FollowUpQueue
                  mail={mail}
                  now={now}
                  transaction={transaction}
                  scheduled={transaction === 'all' ? mail.scheduled : inbox(leads, now).scheduled}
                />
              ))}
            {active === 'showings' && (
              <section className={panel}>
                <h2 className={cn(heading, 'p-5')}>Viewings in the next 30 days</h2>
                {showings.error ? (
                  <WorkspaceRetry label="viewings" retry={() => void showings.refetch()} />
                ) : showings.isLoading || (transaction !== 'all' && (inventory.isLoading || pipeline.isLoading)) ? (
                  <p className="p-5" role="status">
                    Loading viewings…
                  </p>
                ) : (
                  <>
                    {transaction !== 'all' && inventory.error && (
                      <WorkspaceRetry label="some viewing property types" retry={() => void inventory.refetch()} />
                    )}
                    {transaction !== 'all' && (inventory.data?.length ?? 0) >= workspaceInventoryLimit && (
                      <p className="px-5 pb-4 text-sm text-slate-600">Older properties can appear under Unknown type.</p>
                    )}
                    {(pipeline.error || listings.error) && (
                      <WorkspaceRetry
                        label="some client or property names"
                        retry={() => {
                          void pipeline.refetch();
                          void listings.refetch();
                        }}
                      />
                    )}
                    {transaction !== 'all' && upcoming.some(row => row.transaction === 'unknown') && (
                      <p className="px-5 pb-3 text-sm text-slate-600">Some viewings have an unclassified property and remain visible. <button className="underline" onClick={() => setLocation('/agent/productivity?tab=showings')}>Open all viewings</button></p>
                    )}
                    {!upcoming.length && (
                      <p className="px-5 pb-6 text-sm text-slate-600">
                        {transaction === 'all' ? 'No upcoming viewings in this period.' : 'No upcoming viewings match this filter.'}
                      </p>
                    )}
                    {upcoming.map(viewing => (
                      <button
                        key={viewing.id}
                        className="flex w-full items-center gap-4 border-t border-slate-100 p-5 text-left hover:bg-slate-50"
                        onClick={() => setLocation(workspaceHref(calendarDayHref(viewing.at), transaction))}
                      >
                        <time className="w-20 shrink-0 rounded-xl bg-blue-50 p-2 text-center text-xs font-medium text-primary">
                          {viewing.at.toLocaleDateString('en-ZA', {
                            month: 'short',
                            day: 'numeric',
                          })}
                          <span className="block text-base font-semibold">
                            {clockTime(viewing.at)}
                          </span>
                        </time>
                        <span className="min-w-0 flex-1 break-words text-sm font-semibold">
                          {viewing.title}
                          <span className="mt-1 block font-normal text-slate-600">
                            {viewing.name}
                          </span>
                        </span>
                        <ArrowRight size={16} className="text-primary" />
                      </button>
                    ))}
                  </>
                )}
              </section>
            )}
            {active === 'alerts' && (
              <section className={panel}>
                <h2 className={cn(heading, 'px-5 pt-5')}>Latest alerts</h2>
                <p className="p-5 pt-1 text-sm text-slate-600">
                  Marking an alert as read leaves the client’s follow-up open.
                </p>
                {notifications.error ? (
                  <WorkspaceRetry
                    label="notifications"
                    retry={() => void notifications.refetch()}
                  />
                ) : notifications.isLoading ? (
                  <p role="status" className="p-5">
                    Loading alerts…
                  </p>
                ) : !notifications.data?.length ? (
                  <p className="p-5">No alerts yet.</p>
                ) : (
                  notifications.data.map(item => (
                    <article
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 p-5 text-sm"
                    >
                      <div className="min-w-0 flex-1 basis-52 break-words">
                        <h3 className="font-semibold">{item.title}</h3>
                        <p className="my-1 text-slate-600">{item.content}</p>
                        <span className="text-xs text-slate-500">
                          {calendarTimestamp(item.createdAt)?.toLocaleString('en-ZA')}
                        </span>
                      </div>
                      {item.isRead === 1 ? (
                        'Read'
                      ) : (
                        <Button
                          variant="outline"
                          disabled={markRead.isPending}
                          onClick={() => markRead.mutate({ notificationId: item.id })}
                        >
                          Mark as read
                        </Button>
                      )}
                    </article>
                  ))
                )}
              </section>
            )}
          </>
        )}
      </main>
    </AgentAppShell>
  );
}
