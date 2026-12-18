import { Link } from 'wouter';
import { CalendarPlus, ChevronLeft, ChevronRight, ArrowUpRight } from 'lucide-react';
import { calendarDayKey, calendarDayHref } from '@/lib/agentCalendar';
import { cn } from '@/lib/utils';
import { shiftDay, clockTime, type Appointment, type TransactionFilter } from './workspace';
import { workspaceHref } from '../WorkspaceTransaction';
import { panel, heading, shortcut } from './styles';

type Props = {
  now: Date;
  selected: Date;
  onSelect: (date: Date | null) => void;
  days: Date[];
  events: Appointment[];
  loading: boolean;
  failed: boolean;
  retry: () => void;
  transaction?: TransactionFilter;
};

export function Agenda({ now, selected, onSelect, days, events, loading, failed, retry, transaction = 'all' }: Props) {
  const key = calendarDayKey(selected);
  const today = calendarDayKey(now);
  const viewing = events.filter(event => event.day === key);
  const marked = new Set(events.map(event => event.day));
  const next = viewing.find(event => event.at >= now && event.status === 'scheduled');
  const dayLabel = selected.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return (
    <section aria-label="Viewing schedule" className={cn(panel, 'overflow-hidden')}>
      <div className="bg-gradient-to-b from-[#edf5ff] to-white px-4 pt-4 sm:px-5">
        <div className="flex items-center justify-between">
          <h2 className={heading}>Schedule</h2>
          <Link href={workspaceHref(calendarDayHref(selected), transaction)} className={shortcut}>
            Calendar <ArrowUpRight size={16} />
          </Link>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 text-sm">
          <strong className="font-semibold text-slate-800">
            {selected.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
          </strong>
          <div className="flex items-center">
            {key !== today && (
              <button
                type="button"
                className="p-2 text-xs font-medium text-primary"
                onClick={() => onSelect(null)}
              >
                Today
              </button>
            )}
            <button
              type="button"
              className="rounded-lg p-2 hover:bg-white"
              aria-label="Previous week"
              onClick={() => onSelect(shiftDay(selected, -7))}
            >
              <ChevronLeft size={17} />
            </button>
            <button
              type="button"
              className="rounded-lg p-2 hover:bg-white"
              aria-label="Next week"
              onClick={() => onSelect(shiftDay(selected, 7))}
            >
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
        <div className="mt-2 grid grid-cols-7 gap-1">
          {days.map(date => {
            const day = calendarDayKey(date);
            const active = day === key;
            return (
              <button
                key={day}
                type="button"
                aria-pressed={active}
                aria-current={day === today ? 'date' : undefined}
                aria-label={date.toDateString() + (marked.has(day) ? ', viewings' : '')}
                onClick={() => onSelect(day === today ? null : date)}
                className={cn(
                  'flex flex-col items-center gap-1 rounded-xl pt-2 pb-1.5 text-[11px] font-medium',
                  active ? 'bg-primary text-white shadow-sm' : 'text-slate-600 hover:bg-blue-50',
                  day === today && !active && 'ring-1 ring-blue-200',
                )}
              >
                {date.toLocaleDateString('en-GB', { weekday: 'short' })}
                <span className="text-sm font-semibold">{date.getDate()}</span>
                <span
                  className={cn(
                    'size-1 rounded-full',
                    marked.has(day) && (active ? 'bg-white' : 'bg-primary'),
                  )}
                />
              </button>
            );
          })}
        </div>
      </div>
      <div className="px-5 pb-4 pt-5">
        <p className="text-xs font-semibold text-slate-600" aria-live="polite">
          {key === today ? 'Today' : selected.toLocaleDateString('en-GB', { weekday: 'long' })} ·{' '}
          {dayLabel}
        </p>
        {failed ? (
          <button className={shortcut} onClick={retry}>
            Retry schedule
          </button>
        ) : loading ? (
          <p className="py-5 text-sm text-slate-500">Loading schedule…</p>
        ) : viewing.length ? (
          <>
          {transaction !== 'all' && viewing.some(event => event.transaction === 'unknown') && (
            <p className="mb-2 text-xs text-slate-600">
              {viewing.filter(event => event.transaction === 'unknown').length} unclassified viewing(s) remain visible.{' '}
              <Link href="/agent/productivity?tab=showings" className="underline">Open all work</Link>
            </p>
          )}
          <ol className="my-2 divide-y divide-slate-100">
            {viewing.map(item => (
              <li key={item.id}>
                <Link
                  href={workspaceHref(calendarDayHref(item.at), transaction)}
                  className="flex items-start gap-4 py-3.5 hover:text-primary"
                >
                  <time
                    className="shrink-0 text-sm font-semibold tabular-nums"
                    dateTime={item.at.toISOString()}
                  >
                    {clockTime(item.at)}
                  </time>
                  <div
                    className={cn(
                      'min-w-0 border-l-[3px] pl-3 [overflow-wrap:anywhere]',
                      item.id === next?.id ? 'border-blue-600' : 'border-slate-200',
                    )}
                  >
                    <p className="text-sm font-semibold">{item.title}</p>
                    <p className="mt-1 text-[12px] leading-5 text-slate-600">
                      {item.name && item.name + ' · '}
                      {item.status === 'completed'
                        ? 'Completed'
                        : item.status === 'no_show'
                          ? 'No show'
                          : item.id === next?.id
                            ? 'Up next'
                            : 'Scheduled'}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ol>
          </>
        ) : (
          <p className="py-5 text-sm text-slate-500">
            {transaction === 'all' ? 'No viewings booked for this day.' : 'No viewings match this filter for the day.'}
          </p>
        )}
        <Link
          className="flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-slate-200 text-[13px] font-semibold text-primary hover:bg-blue-50"
          href={workspaceHref(calendarDayHref(selected) + '&book=1', transaction)}
        >
          <CalendarPlus size={16} />
          Book a viewing
        </Link>
      </div>
    </section>
  );
}
