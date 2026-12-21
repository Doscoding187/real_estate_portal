import {
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock3,
  MessageSquareText,
  UserRound,
} from 'lucide-react';

const NAVIGATION = [
  { label: 'Today', active: true },
  { label: 'Inbox', active: false },
  { label: 'Listings', active: false },
  { label: 'Calendar', active: false },
] as const;

const METRICS = [
  { label: 'Active listings', value: '3', icon: Building2, tone: 'bg-amber-50 text-amber-700' },
  { label: 'New enquiries', value: '2', icon: MessageSquareText, tone: 'bg-blue-50 text-blue-700' },
  { label: 'Follow-ups due', value: '4', icon: Clock3, tone: 'bg-violet-50 text-violet-700' },
  { label: 'Viewings today', value: '1', icon: CalendarDays, tone: 'bg-teal-50 text-teal-700' },
] as const;

function NavigationRail() {
  return (
    <aside
      aria-label="Illustrative Agent workspace navigation"
      className="hidden w-40 shrink-0 border-r border-slate-200 bg-white p-3 sm:block"
    >
      <p className="px-3 pb-3 pt-1 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
        Workspace
      </p>
      <nav className="space-y-1">
        {NAVIGATION.map(item => (
          <span
            key={item.label}
            className={`flex min-h-10 items-center rounded-lg px-3 text-xs font-semibold ${
              item.active ? 'bg-blue-50 text-[var(--brand-blue)]' : 'text-slate-600'
            }`}
          >
            {item.label}
          </span>
        ))}
      </nav>
    </aside>
  );
}

export function AgentWorkspacePreview() {
  return (
    <div
      data-testid="agent-workspace-preview"
      aria-label="Illustrative Property Listify Agent dashboard preview"
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
    >
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-blue-50 text-[var(--brand-blue)]">
            <Building2 className="size-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-bold text-slate-950">Agent workspace</p>
            <p className="text-[10px] text-slate-500">Illustrative dashboard · sample data</p>
          </div>
        </div>
        <span className="hidden rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[var(--brand-blue)] sm:inline-flex sm:items-center sm:gap-2">
          <UserRound className="size-4" aria-hidden="true" />
          View profile
        </span>
      </div>

      <div className="flex min-w-0 bg-[#f5f7fb]">
        <NavigationRail />
        <div className="min-w-0 flex-1 p-3 sm:p-4 lg:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d7e7f7] bg-gradient-to-r from-[#f1f8ff] via-[#e6f2ff] to-white px-4 py-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
                Today · Sample agent
              </p>
              <h3 className="mt-1 text-lg font-bold tracking-tight text-slate-950 sm:text-xl">
                Good morning, Alex.
              </h3>
            </div>
            <span className="inline-flex min-h-9 items-center rounded-lg border border-blue-100 bg-white px-3 text-xs font-semibold text-slate-700">
              All work
            </span>
          </div>

          <section
            aria-label="Today at a glance"
            className="mt-3 grid grid-cols-2 overflow-hidden rounded-xl border border-slate-200 bg-white md:grid-cols-4"
          >
            {METRICS.map(({ label, value, icon: Icon, tone }) => (
              <div
                key={label}
                className="flex min-w-0 flex-col gap-2 border-slate-100 p-3 [&:nth-child(n+3)]:border-t md:border-t-0 md:[&:not(:first-child)]:border-l"
              >
                <p className="flex items-center gap-2 text-[11px] font-medium text-slate-600">
                  <span
                    className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${tone}`}
                  >
                    <Icon className="size-3.5" aria-hidden="true" />
                  </span>
                  {label}
                </p>
                <strong className="pl-9 text-2xl font-semibold leading-7 tabular-nums text-slate-950">
                  {value}
                </strong>
              </div>
            ))}
          </section>

          <div className="mt-3 grid gap-3 xl:grid-cols-[1.35fr_1fr]">
            <section
              className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4"
              aria-label="Your priorities"
            >
              <div className="flex items-center justify-between gap-3">
                <h4 className="text-sm font-semibold tracking-tight text-slate-950">
                  Your priorities
                </h4>
                <span className="text-[11px] font-semibold text-[var(--brand-blue)]">
                  All tasks
                </span>
              </div>
              <div className="mt-2 divide-y divide-slate-100">
                {[
                  ['New enquiry', 'Reply to a buyer enquiry'],
                  ['Follow-up', 'Call an owner about selling'],
                  ['Calendar', 'Confirm a property viewing'],
                ].map(([group, task]) => (
                  <div key={task} className="flex items-center gap-2.5 py-2.5">
                    <CheckCircle2 className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-xs font-medium text-slate-800">
                      {task}
                    </span>
                    <span className="hidden rounded-md bg-slate-50 px-2 py-1 text-[10px] font-medium text-slate-500 sm:inline-flex">
                      {group}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section
              className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4"
              aria-label="Viewing schedule"
            >
              <div className="flex items-center justify-between gap-3">
                <h4 className="text-sm font-semibold tracking-tight text-slate-950">Schedule</h4>
                <span className="text-[11px] font-semibold text-[var(--brand-blue)]">Calendar</span>
              </div>
              <div className="mt-2 rounded-lg bg-[#edf5ff] p-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
                  Today · Sample viewing
                </p>
                <p className="mt-1 text-xs font-semibold text-slate-900">
                  10:30 · Example property
                </p>
                <p className="mt-1 text-[11px] text-slate-600">
                  Appointment details appear in your calendar.
                </p>
              </div>
            </section>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
            <span className="text-xs font-semibold text-slate-800">Active listings</span>
            <span className="text-[11px] text-slate-600">
              Example sale and rental inventory · Manage listings
            </span>
          </div>
        </div>
      </div>
      <div className="flex justify-center gap-5 border-t border-slate-200 bg-white px-3 py-2 text-[10px] font-medium text-slate-500 sm:hidden">
        <span className="text-[var(--brand-blue)]">Today</span>
        <span>Inbox</span>
        <span>Listings</span>
        <span>Calendar</span>
        <span>More</span>
      </div>
    </div>
  );
}
