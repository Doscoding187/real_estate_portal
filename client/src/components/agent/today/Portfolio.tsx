import { useState } from 'react';
import { Link } from 'wouter';
import { ArrowRight, ArrowUpRight, Home } from 'lucide-react';
import { calendarTimestamp } from '@/lib/agentCalendar';
import { cn } from '@/lib/utils';
import { withRentalPeriod } from '@/lib/rentPresentation';
import { workspaceHref } from '../WorkspaceTransaction';
import { propertyInventoryPrice } from '../listingWorkspace';
import {
  conversationHref,
  leadContext,
  openStages,
  stages,
  type Pipeline,
  type Property,
  type Stage,
  type TransactionFilter,
} from './workspace';
import { heading, panel, shortcut } from './styles';

const legend = {
  new: ['New', 'bg-blue-600'],
  contacted: ['Connected', 'bg-sky-400'],
  viewing: ['Viewing', 'bg-violet-500'],
  offer: ['Offer', 'bg-amber-400'],
  won: ['Won', 'bg-emerald-500'],
  closed: ['Closed', 'bg-slate-400'],
  lost: ['Lost', 'bg-rose-400'],
} satisfies Record<Stage, [string, string]>;

export function OpportunityPanel({
  pipeline,
  transaction = 'all',
}: {
  pipeline: Pipeline;
  transaction?: TransactionFilter;
}) {
  const [selected, setSelected] = useState<Stage | null>(null);
  const active = openStages.flatMap(key => pipeline[key] ?? []);
  const leads = selected ? (pipeline[selected] ?? []) : active;
  const recent = [...leads].sort(
    (a, b) =>
      (calendarTimestamp(b.createdAt)?.getTime() ?? 0) -
      (calendarTimestamp(a.createdAt)?.getTime() ?? 0),
  );
  return (
    <section className={cn(panel, 'p-4 sm:px-6')}>
      <div className="flex items-center justify-between">
        <h2 className={heading}>Lead pipeline</h2>
        <Link href={workspaceHref('/agent/leads', transaction)} className={shortcut}>
          Open CRM <ArrowRight size={15} />
        </Link>
      </div>
      <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
        {stages.map(
          key =>
            !!pipeline[key]?.length && (
              <span key={key} className={legend[key][1]} style={{ flex: pipeline[key]?.length }} />
            ),
        )}
      </div>
      <div
        role="group"
        aria-label="Filter pipeline by stage"
        className="my-3 grid grid-cols-4 gap-1 sm:grid-cols-7"
      >
        {stages.map(key => (
          <button
            key={key}
            type="button"
            aria-label={legend[key][0] + ' leads, ' + (pipeline[key]?.length ?? 0)}
            aria-pressed={selected === key}
            onClick={() => setSelected(selected === key ? null : key)}
            className="flex flex-col items-start rounded-lg px-1.5 py-2 hover:bg-slate-50 aria-pressed:bg-blue-50 aria-pressed:ring-1 aria-pressed:ring-blue-200"
          >
            <span className="text-lg font-semibold text-slate-900">
              {pipeline[key]?.length ?? 0}
            </span>
            <span className="flex items-center gap-1 text-[11px] font-medium text-slate-600">
              <span className={cn('size-1.5 shrink-0 rounded-full', legend[key][1])} />
              {legend[key][0]}
            </span>
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs font-semibold text-slate-600">
        <span aria-live="polite">
          {selected ? legend[selected][0] : 'Active leads'} · {leads.length}
        </span>
        {selected && (
          <button onClick={() => setSelected(null)} className="text-primary">
            Clear filter
          </button>
        )}
      </div>
      {recent.length === 0 && (
        <p className="mt-3 text-sm text-slate-600">
          {selected ? 'No leads at this stage.' : 'No active leads in the pipeline yet.'}
        </p>
      )}
      {recent.slice(0, 3).map(lead => (
        <Link
          key={lead.id}
          href={workspaceHref(conversationHref(lead.id), transaction)}
          aria-label={'Open lead for ' + lead.name}
          className="mt-1 flex items-center justify-between gap-3 rounded-lg py-2 text-sm hover:bg-slate-50"
        >
          <span className="min-w-0 break-words font-medium">{lead.name || 'View enquiry'}</span>
          <span className="ml-auto max-w-[55%] truncate text-xs text-slate-600">
            {leadContext(lead)}
          </span>
          <ArrowUpRight size={16} className="shrink-0 text-primary" />
        </Link>
      ))}
      {recent.length > 3 && (
        <Link href={workspaceHref('/agent/leads', transaction)} className={shortcut}>
          See all leads in CRM <ArrowRight size={15} />
        </Link>
      )}
    </section>
  );
}

export function ListingPanel({
  listings,
  transaction = 'all',
}: {
  listings: Property[];
  transaction?: TransactionFilter;
}) {
  if (!listings.length) return null;
  return (
    <section className={cn(panel, 'p-4 sm:px-6')}>
      <div className="flex items-center justify-between">
        <h2 className={heading}>Active listings</h2>
        <Link className={shortcut} href={workspaceHref('/agent/listings', transaction)}>
          Manage all <ArrowRight size={15} />
        </Link>
      </div>
      <ul className="mt-2 divide-y divide-slate-100">
        {listings.slice(0, 5).map(property => {
          const price = propertyInventoryPrice(property);
          return (
          <li key={property.id} className="flex items-center gap-3 py-3">
            <Link
              href={'/property/' + property.id}
              className="flex min-w-0 flex-1 items-center gap-3 hover:text-primary"
            >
              <span className="grid h-12 w-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100 text-slate-500">
                {property.primaryImage ? (
                  <img
                    className="size-full object-cover"
                    src={property.primaryImage}
                    alt=""
                    loading="lazy"
                  />
                ) : (
                  <Home size={18} />
                )}
              </span>
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold">{property.title}</p>
                <p className="mt-1 text-xs text-slate-600">
                  {property.city}{' '}
                  {price > 0 &&
                    ' · ' +
                      withRentalPeriod(new Intl.NumberFormat('en-ZA', {
                        style: 'currency',
                        currency: 'ZAR',
                        maximumFractionDigits: 0,
                      }).format(price), property.listingType)}
                </p>
              </div>
            </Link>
            <Link
              aria-label={'Open leads for ' + property.title}
              className={shortcut}
              href={workspaceHref('/agent/leads?propertyId=' + property.id, 'all')}
            >
              Leads <ArrowUpRight size={14} />
            </Link>
          </li>
          );
        })}
      </ul>
    </section>
  );
}
