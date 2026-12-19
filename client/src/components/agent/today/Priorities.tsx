import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import {
  ArrowRight,
  Building2,
  CalendarDays,
  Clock3,
  MessageSquare,
  UserRound,
} from 'lucide-react';
import { followAgentJourneyHref } from '@/lib/agentPlanGate';
import { cn } from '@/lib/utils';
import type { Priority, TransactionFilter } from './workspace';
import { workspaceHref } from '../WorkspaceTransaction';

const kinds = {
  Enquiries: [MessageSquare, 'bg-blue-50 text-blue-700'],
  'Follow-ups': [Clock3, 'bg-violet-50 text-violet-700'],
  Listings: [Building2, 'bg-amber-50 text-amber-800'],
  Calendar: [CalendarDays, 'bg-teal-50 text-teal-700'],
  Setup: [UserRound, 'bg-blue-50 text-blue-700'],
} as const;

import { panel, heading, shortcut } from './styles';
export function Priorities({
  rows,
  enabled,
  unavailable,
  transaction = 'all',
}: {
  rows: Priority[];
  enabled: boolean;
  unavailable: boolean;
  transaction?: TransactionFilter;
}) {
  const [, navigate] = useLocation();
  const [filter, setFilter] = useState('All');
  const [expanded, setExpanded] = useState(false);
  const groups = ['All', ...new Set(rows.map(row => row.group))];
  const selected = groups.includes(filter) ? filter : 'All';
  const visible = selected === 'All' ? rows : rows.filter(row => row.group === selected);
  const count = rows.filter(row => row.group === 'Enquiries' && row.person !== undefined).length;
  return (
    <section className={cn(panel, 'px-4 sm:px-6 pt-4 pb-2')} aria-label="Your priorities">
      <div className="flex items-center justify-between gap-2">
        <h2 className={heading}>Your priorities</h2>
        {enabled && (
          <Link href={workspaceHref('/agent/productivity?tab=tasks', transaction)} className={shortcut}>
            All tasks <ArrowRight size={15} />
          </Link>
        )}
      </div>
      {groups.length > 2 && (
        <div
          role="group"
          aria-label="Filter priorities"
          className="mt-1 flex flex-wrap gap-x-4 border-b border-slate-200 sm:gap-x-6"
        >
          {groups.map(group => (
            <button
              type="button"
              key={group}
              aria-pressed={selected === group}
              onClick={() => {
                setFilter(group);
                setExpanded(false);
              }}
              className="-mb-px flex min-h-11 items-center gap-1.5 border-b-2 border-transparent text-[12px] font-medium text-slate-600 hover:text-primary aria-pressed:border-primary aria-pressed:text-primary sm:text-[13px]"
            >
              {group}
              <span
                aria-hidden
                className={cn(
                  'rounded-md px-1.5 text-[11px] leading-5 tabular-nums',
                  selected === group ? 'bg-blue-50' : 'bg-slate-100',
                )}
              >
                {group === 'All' ? rows.length : rows.filter(row => row.group === group).length}
              </span>
            </button>
          ))}
        </div>
      )}
      {!rows.length && (
        <p role="status" className="py-5 text-sm text-slate-600">
          {unavailable
            ? 'Some work is unavailable. Retry the affected sections.'
            : transaction === 'all' ? 'Checking for work…' : 'No priorities match this filter.'}
        </p>
      )}
      <ul className="divide-y divide-slate-100">
        {visible
          .slice(0, expanded ? undefined : 4)
          .map(({ key, title, person, detail, group, urgent, note, label, href }, i) => {
            const [Icon, tone] = kinds[group];
            return (
              <li key={key} className="flex items-center gap-2 py-4 sm:gap-3.5">
                <span
                  aria-hidden
                  className={cn(
                    'grid size-10 shrink-0 place-items-center rounded-xl text-[13px] font-semibold max-[420px]:hidden',
                    person && 'rounded-full',
                    urgent ? 'bg-rose-50 text-rose-700' : tone,
                  )}
                >
                  {person ? (
                    person
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map(word => word[0])
                      .join('')
                      .toUpperCase()
                  ) : (
                    <Icon size={19} />
                  )}
                </span>
                <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="text-[14px] font-semibold leading-5 text-slate-900">{title}</p>
                    {note && (
                      <span
                        className={cn(
                          'rounded-md px-2 text-[11px] font-medium leading-5',
                          urgent ? 'bg-rose-50 text-rose-700' : tone,
                        )}
                      >
                        {note}
                      </span>
                    )}
                  </div>
                  {detail && <p className="mt-1 text-[13px] leading-5 text-slate-600">{detail}</p>}
                </div>
                {label && href && (
                  <button
                    type="button"
                    className={cn(
                      'min-h-[40px] max-w-[38%] shrink-0 rounded-lg border px-3 py-2 text-[12px] font-semibold transition',
                      i === 0
                        ? 'border-primary bg-primary text-white hover:brightness-90'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50',
                    )}
                    onClick={() => followAgentJourneyHref(href, navigate)}
                  >
                    {label}
                  </button>
                )}
              </li>
            );
          })}
      </ul>
      {(visible.length > 4 || count > 1) && (
        <div className="flex flex-wrap justify-between border-t border-slate-100 pt-1">
          {visible.length > 4 && (
            <button
              type="button"
              aria-expanded={expanded}
              className={shortcut}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? 'Show fewer' : 'Show all ' + visible.length}
            </button>
          )}
          {count > 1 && (
            <button type="button" className={shortcut} onClick={() => navigate('/agent/leads')}>
              Open enquiries
            </button>
          )}
        </div>
      )}
    </section>
  );
}
