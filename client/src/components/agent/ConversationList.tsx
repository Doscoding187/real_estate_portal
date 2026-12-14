import { ArrowUpRight, Clock3 } from 'lucide-react';
import { calendarTimestamp } from '@/lib/agentCalendar';
import { leadContext, type Lead } from './today/workspace';
import { panel } from './today/styles';
import { cn } from '@/lib/utils';

export function ConversationList({
  groups,
  onOpen,
  filtered,
}: {
  groups: { id: string; title: string; color: string; leads: Lead[] }[];
  onOpen: (lead: Lead) => void;
  filtered: boolean;
}) {
  const now = new Date();
  if (!groups.some(group => group.leads.length))
    return (
      <div className={cn(panel, 'p-8 text-center text-sm text-slate-600')}>
        {filtered
          ? 'No conversations match. Try a different search or source.'
          : 'Your first enquiry will appear here. Share your profile or a published listing to start a conversation.'}
      </div>
    );
  return (
    <section
      aria-label="Conversations"
      className={cn(panel, 'divide-y divide-slate-100 overflow-hidden')}
    >
      <div className="hidden grid-cols-[1fr_8rem_10rem_1rem] gap-3 bg-slate-50/70 px-5 py-3 text-xs font-medium text-slate-500 md:grid">
        <span>Client and enquiry</span>
        <span>Stage</span>
        <span>Next follow-up</span>
      </div>
      {groups.flatMap(stage =>
        stage.leads.map(lead => {
          const closed = ['won', 'closed', 'lost'].includes(stage.id);
          const at = closed ? null : calendarTimestamp(lead.nextFollowUp);
          return (
            <button
              key={lead.id}
              onClick={() => onOpen(lead)}
              className="grid w-full grid-cols-[1fr_auto] items-center gap-3 p-4 text-left text-sm transition-colors hover:bg-blue-50/60 md:grid-cols-[1fr_8rem_10rem_1rem] md:px-5"
            >
              <span className="col-span-2 flex min-w-0 items-center gap-3 md:col-span-1">
                <span
                  aria-hidden
                  className="grid size-10 shrink-0 place-items-center rounded-full bg-blue-50 text-xs font-semibold text-primary"
                >
                  {lead.name
                    ?.split(/\s+/)
                    .slice(0, 2)
                    .map(part => part[0])
                    .join('')
                    .toUpperCase() || '?'}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-slate-950">
                    {lead.name || 'Enquiry'}
                  </span>
                  <span className="mt-1 block truncate text-[13px] text-slate-600">
                    {leadContext(lead)}
                  </span>
                </span>
              </span>
              <span className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <span className={cn('size-2 rounded-full', stage.color)} />
                {stage.title}
              </span>
              <span
                className={cn(
                  'flex items-center gap-1.5 text-xs',
                  at && at < now ? 'font-medium text-rose-700' : 'text-slate-600',
                )}
              >
                {at && <Clock3 size={13} />}
                {at
                  ? at.toLocaleString('en-ZA', {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : closed
                    ? '—'
                    : 'No follow-up set'}
              </span>
              <ArrowUpRight size={16} className="hidden text-slate-400 md:block" />
            </button>
          );
        }),
      )}
    </section>
  );
}
