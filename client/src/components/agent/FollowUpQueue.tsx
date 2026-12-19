import { useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowUpRight, Check, CheckCheck, Clock3 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { trpc } from '@/lib/trpc';
import { calendarDayKey } from '@/lib/agentCalendar';
import { clockTime, conversationHref, inbox, leadContext, type TransactionFilter } from './today/workspace';
import { workspaceHref } from './WorkspaceTransaction';
import { heading, panel, shortcut } from './today/styles';

type Queue = ReturnType<typeof inbox>;
export function FollowUpQueue({ mail, now, transaction = 'all', scheduled = mail.scheduled }: {
  mail: Queue;
  now: Date;
  transaction?: TransactionFilter;
  scheduled?: Queue['scheduled'];
}) {
  const [path, navigate] = useLocation();
  const crm = workspaceHref('/agent/leads', transaction);
  const utils = trpc.useUtils();
  const [draft, setDraft] = useState<{ id: number; expected: string; note: string } | null>(null);
  const [problem, setProblem] = useState('');
  const complete = trpc.agent.completeLeadFollowUp.useMutation({
    onSuccess: async (_, input) => {
      setDraft(null);
      toast.success('Outcome added to the lead’s history');
      await Promise.all([
        utils.agent.getLeadActivities.invalidate({ leadId: input.leadId }),
        utils.agent.getLeadsPipeline.invalidate(),
        utils.agent.getMyFollowUps.invalidate(),
        utils.agent.getActivationMilestones.invalidate(),
      ]);
    },
    onError: error => {
      if (error.data?.code === 'CONFLICT') void utils.agent.getLeadsPipeline.invalidate();
      setProblem(error.message || 'Couldn’t save the outcome. Please retry.');
    },
  });
  const groups = [
    {
      title: 'Overdue',
      items: mail.due.filter(row => row.overdue),
      color: 'text-rose-700 bg-rose-50',
    },
    {
      title: 'Later today',
      items: mail.due.filter(row => !row.overdue),
      color: 'text-blue-700 bg-blue-50',
    },
    { title: 'Upcoming', items: mail.upcoming, color: 'text-teal-700 bg-teal-50' },
  ];
  const changed =
    draft &&
    !scheduled.some(
      row => row.lead.id === draft.id && row.at.toISOString() === draft.expected,
    );
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_276px]">
      <div className="min-w-0 space-y-4">
        {changed && (
          <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
            This follow-up has changed. Check the lead before recording your outcome.
            <p className="my-2 break-words">{draft.note}</p>
            <Button variant="outline" onClick={() => setDraft(null)}>
              Dismiss
            </Button>
          </div>
        )}
        {draft && !changed && !mail.scheduled.some(row => row.lead.id === draft.id) && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm" role="status">
            Your follow-up outcome is still open.
            <Button className="ml-2" variant="outline" onClick={() => navigate(path + '?tab=tasks')}>
              Return to outcome
            </Button>
          </div>
        )}
        {!mail.due.length && (
          <section className={panel + ' p-6'}>
            <CheckCheck className="mb-3 text-emerald-600" />
            <h2 className={heading}>{transaction === 'all' ? 'No follow-ups due today' : 'No follow-ups due today in this filter'}</h2>
            <p className="mt-1 text-sm text-slate-600">
              Schedule a next step from a conversation in Leads &amp; CRM.
            </p>
            <button className={shortcut} onClick={() => navigate(crm)}>
              Open leads <ArrowUpRight size={15} />
            </button>
          </section>
        )}
        {groups
          .filter(group => group.items.length)
          .map(group => (
            <section key={group.title} className={panel}>
              <header className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
                <h2 className={heading}>{group.title}</h2>
                <span className={'rounded-full px-2 py-0.5 text-xs font-semibold ' + group.color}>
                  {group.items.length}
                </span>
              </header>
              <ul className="divide-y divide-slate-100">
                {group.items.map(({ lead, at }) => {
                  const active = draft?.id === lead.id && !changed;
                  const date =
                    calendarDayKey(now) === calendarDayKey(at)
                      ? 'Today'
                      : at.toLocaleDateString('en-ZA', {
                          day: 'numeric',
                          month: 'short',
                          ...(at.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
                        });
                  return (
                    <li key={lead.id} className="p-4 sm:px-5">
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                        <div className="min-w-0 flex-1 basis-44">
                          <button
                            onClick={() => navigate(workspaceHref(conversationHref(lead.id), transaction))}
                            className="break-words text-left text-[15px] font-semibold text-slate-950 hover:text-primary hover:underline"
                          >
                            {lead.name || 'Open conversation'}{' '}
                            <ArrowUpRight className="inline text-primary" size={14} />
                          </button>
                          <p className="mt-1 break-words text-sm text-slate-600">
                            {leadContext(lead)}
                          </p>
                          {lead.nextAction && (
                            <p className="mt-1.5 break-words text-[13px] font-medium text-slate-800">
                              {lead.nextAction}
                            </p>
                          )}
                        </div>
                        <time
                          dateTime={at.toISOString()}
                          className={
                            'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ' +
                            group.color
                          }
                        >
                          <Clock3 size={14} />
                          {date} · {clockTime(at)}
                        </time>
                        {!active && (
                          <Button
                            variant="outline"
                            disabled={!!draft || complete.isPending}
                            onClick={() => {
                              setProblem('');
                              setDraft({ id: lead.id, expected: at.toISOString(), note: '' });
                            }}
                          >
                            <Check size={15} />
                            Complete
                          </Button>
                        )}
                      </div>
                      {active && (
                        <form
                          className="mt-4 space-y-3 rounded-xl bg-slate-50 p-4"
                          onSubmit={e => {
                            e.preventDefault();
                            if (draft.note.trim() && !complete.isPending)
                              complete.mutate({
                                leadId: draft.id,
                                expectedNextFollowUp: draft.expected,
                                note: draft.note.trim(),
                              });
                          }}
                        >
                          <label className="block text-sm font-semibold">
                            What was the outcome?
                            <Textarea
                              autoFocus
                              className="mt-2 bg-white font-normal"
                              placeholder="Add a note to the lead’s history"
                              value={draft.note}
                              disabled={complete.isPending}
                              maxLength={1000}
                              required
                              onChange={event => setDraft({ ...draft, note: event.target.value })}
                            />
                          </label>
                          {problem && (
                            <p role="alert" className="text-sm text-rose-700">
                              {problem}
                            </p>
                          )}
                          <div className="flex flex-wrap justify-end gap-2">
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={complete.isPending}
                              onClick={() => setDraft(null)}
                            >
                              Cancel
                            </Button>
                            <Button disabled={complete.isPending || !draft.note.trim()}>
                              {complete.isPending ? 'Saving…' : 'Save outcome'}
                            </Button>
                          </div>
                        </form>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
      </div>
      <aside className={panel + ' p-5'}>
        <h2 className={heading}>New enquiries</h2>
        <p className="mt-1 text-sm text-slate-600">
          Open a conversation to plan your next call or viewing.
        </p>
        <div className="mt-3 divide-y divide-slate-100">
          {mail.fresh.slice(0, 3).map(lead => (
            <button
              key={lead.id}
              className="block w-full break-words py-3 text-left text-sm font-semibold text-slate-900 hover:text-primary"
              onClick={() => navigate(workspaceHref(conversationHref(lead.id), transaction))}
            >
              {lead.name}
              <span className="mt-1 block text-xs font-normal text-slate-600">
                {leadContext(lead)}
              </span>
            </button>
          ))}
        </div>
        <button className={shortcut} onClick={() => navigate(crm)}>
          View all leads <ArrowUpRight size={15} />
        </button>
      </aside>
    </div>
  );
}
