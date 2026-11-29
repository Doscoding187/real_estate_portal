import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  dayKeyToDate,
  dayStatus,
  endDayKeyFor,
  toDayKey,
  windowOverlaps,
  type BookedRange,
} from './advertisingUtils';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS_AHEAD = 12;

function monthLabel(year: number, month: number) {
  return new Date(Date.UTC(year, month, 1)).toLocaleDateString('en-ZA', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Month calendar for one place. Booked days are greyed, held (unpaid) days are
 * hatched. A start day is selectable only when its whole 30-day window is free.
 */
export function AvailabilityCalendar({
  booked,
  value,
  onChange,
  today = new Date(),
}: {
  booked: BookedRange[];
  value: string | null;
  onChange: (dayKey: string) => void;
  today?: Date;
}) {
  const todayKey = toDayKey(today);
  const firstYear = Number(todayKey.slice(0, 4));
  const firstMonth = Number(todayKey.slice(5, 7)) - 1;
  const [offset, setOffset] = useState(0);
  const year = firstYear + Math.floor((firstMonth + offset) / 12);
  const month = (((firstMonth + offset) % 12) + 12) % 12;

  const lastKey = useMemo(() => {
    const last = dayKeyToDate(todayKey);
    last.setUTCMonth(last.getUTCMonth() + MONTHS_AHEAD);
    return toDayKey(last);
  }, [todayKey]);

  const cells = useMemo(() => {
    const firstOfMonth = new Date(Date.UTC(year, month, 1));
    const leading = (firstOfMonth.getUTCDay() + 6) % 7; // Monday first
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const out: Array<string | null> = Array.from({ length: leading }, () => null);
    for (let day = 1; day <= daysInMonth; day += 1) {
      out.push(toDayKey(new Date(Date.UTC(year, month, day))));
    }
    return out;
  }, [year, month]);

  const endKey = value ? endDayKeyFor(value) : null;

  return (
    <div className="rounded-xl border bg-card p-4" data-testid="availability-calendar">
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          className="rounded-md p-1.5 hover:bg-accent disabled:opacity-40"
          aria-label="Previous month"
          disabled={offset <= 0}
          onClick={() => setOffset(o => Math.max(0, o - 1))}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <p className="text-sm font-semibold" aria-live="polite">
          {monthLabel(year, month)}
        </p>
        <button
          type="button"
          className="rounded-md p-1.5 hover:bg-accent disabled:opacity-40"
          aria-label="Next month"
          disabled={offset >= MONTHS_AHEAD}
          onClick={() => setOffset(o => Math.min(MONTHS_AHEAD, o + 1))}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted-foreground">
        {WEEKDAYS.map(day => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((dayKey, index) => {
          if (!dayKey) return <span key={`blank-${index}`} />;
          const status = dayStatus(dayKey, booked);
          const past = dayKey < todayKey;
          const tooFar = dayKey > lastKey;
          const blocked = windowOverlaps(dayKey, booked);
          const disabled = past || tooFar || blocked;
          const selected = Boolean(value && endKey && dayKey >= value && dayKey < endKey);
          const isStart = dayKey === value;
          return (
            <button
              key={dayKey}
              type="button"
              data-day={dayKey}
              data-status={status ?? (disabled ? 'unavailable' : 'free')}
              aria-label={`${dayKey}${status === 'booked' ? ' booked' : status === 'held' ? ' held' : ''}`}
              aria-pressed={isStart}
              disabled={disabled}
              onClick={() => onChange(dayKey)}
              className={cn(
                'h-9 rounded-md text-sm transition',
                status === 'booked' && 'bg-slate-200 text-slate-400 line-through',
                status === 'held' &&
                  'bg-[repeating-linear-gradient(45deg,#e2e8f0,#e2e8f0_4px,#f8fafc_4px,#f8fafc_8px)] text-slate-500',
                !status && disabled && 'text-slate-300',
                !status && !disabled && 'hover:bg-accent',
                selected && !isStart && 'bg-[var(--primary)]/15 text-foreground',
                isStart && 'bg-[var(--primary)] font-semibold text-white hover:bg-[var(--primary)]',
              )}
            >
              {Number(dayKey.slice(8, 10))}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-slate-200" /> Booked
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-[repeating-linear-gradient(45deg,#e2e8f0,#e2e8f0_2px,#f8fafc_2px,#f8fafc_4px)]" />{' '}
          Held while unpaid
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-[var(--primary)]/15" /> Your 30 days
        </span>
      </div>
    </div>
  );
}
