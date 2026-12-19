import { PROFILE_INTENT_LABELS } from '@shared/agentProfileIntent';
import type { RouterOutputs } from '@/lib/trpc';
import { calendarDayKey, calendarDayHref, calendarTimestamp } from '@/lib/agentCalendar';
import type { agentListingProgress } from '@/lib/agentListingProgress';

type AgentApi = RouterOutputs['agent'];
export type Lead = AgentApi['getLeadsPipeline']['new'][number];
export type Showing = AgentApi['getMyShowings'][number];
export type Property = AgentApi['getMyListings'][number];
export type Authored = RouterOutputs['listing']['myListings'][number];
export type Inventory = ReturnType<typeof agentListingProgress>;

// Keep the inbox in the server's custody order. Only open stages can produce
// work. A completed deal must never be counted as an offer or a callback.
export const openStages = ['new', 'contacted', 'viewing', 'offer'] as const;
export const stages = [...openStages, 'won', 'closed', 'lost'] as const;
export type Stage = (typeof stages)[number];
export type Pipeline = Partial<Record<Stage, readonly Lead[]>>;
export type TransactionFilter = 'all' | 'sale' | 'rent' | 'unknown';
export const workspaceInventoryLimit = 50;
export const showingInventoryInput = { status: 'all', limit: workspaceInventoryLimit };

// Classify only from the canonical listing type. Enquiry wording and contact
// details never imply transaction intent.
export function transactionType(value: unknown): Exclude<TransactionFilter, 'all'> {
  if (value === 'rent') return 'rent';
  if (value === 'sale') return 'sale';
  return 'unknown';
}

export function matchesTransactionFilter(type: unknown, filter: TransactionFilter) {
  return filter === 'all' || transactionType(type) === filter;
}

// Unknown property classification stays visible in scoped workspaces. It is
// never inferred from the booking, contact, or private listing identity.
export function matchesTransactionOrUnresolved(type: unknown, filter: TransactionFilter) {
  return filter === 'all' || transactionType(type) === 'unknown' || transactionType(type) === filter;
}

export function authoredTransactionType(action: unknown) {
  return action === 'sell' ? 'sale' : transactionType(action === 'rent' ? action : null);
}

export function leadTransaction(lead: Lead) {
  if (lead.property) return transactionType(lead.property.listingType);
  if (lead.profileIntent === 'buy' || lead.profileIntent === 'sell') return 'sale';
  if (lead.profileIntent === 'rent' || lead.profileIntent === 'let') return 'rent';
  return 'unknown';
}

export function filterPipeline(pipeline: Pipeline, filter: TransactionFilter) {
  return Object.fromEntries(
    stages.map(stage => [
      stage,
      (pipeline[stage] ?? []).filter(lead =>
        matchesTransactionFilter(leadTransaction(lead), filter),
      ),
    ]),
  ) as Record<Stage, Lead[]>;
}

export function isLiveProperty(status: unknown) {
  return status === 'available' || status === 'published';
}

// Both inputs identify public properties. A showing's private listing ID is
// never used to look up a public property's type.
export function showingProperties(leads: Pipeline, properties: readonly Property[]) {
  const index = new Map<number, NonNullable<Lead['property']> | Property>();
  for (const lead of stages.flatMap(stage => leads[stage] ?? [])) {
    if (lead.property) index.set(lead.property.id, lead.property);
  }
  for (const property of properties) index.set(property.id, property);
  return index;
}

export function conversationHref(id: number) {
  return Number.isSafeInteger(id) && id > 0 ? '/agent/leads?leadId=' + id : '/agent/leads';
}

export function leadContext(lead: Lead) {
  if (!lead.property && lead.profileIntent) {
    const source = lead.source === 'agent_discovery' ? 'Agent discovery' : 'Public profile';
    return PROFILE_INTENT_LABELS[lead.profileIntent] + ' · ' + source;
  }
  if (!lead.property && lead.source === 'agent_discovery') return 'Agent discovery enquiry';
  if (lead.property?.listingType === 'rent') return 'Rental · ' + lead.property.title;
  return (
    lead.property?.title ||
    lead.commercial?.listingTitle ||
    lead.land?.title ||
    (lead.source === 'agent_profile' ? 'Public profile enquiry' : 'General enquiry')
  );
}

export function inbox(pipeline: Pipeline, now: Date) {
  const active = openStages
    .flatMap(key => pipeline[key] ?? [])
    .filter(lead => !['converted', 'closed', 'lost'].includes(lead.status));
  const fresh = (pipeline.new ?? []).filter(lead => lead.status === 'new');
  const today = calendarDayKey(now);
  const scheduled = active
    .flatMap(lead => {
      const at = calendarTimestamp(lead.nextFollowUp);
      if (!at) return [];
      return [{ lead, at, overdue: at < now }];
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const due = scheduled.filter(row => calendarDayKey(row.at) <= today);
  const upcoming = scheduled.slice(due.length);
  return {
    active,
    fresh,
    scheduled,
    upcoming,
    due,
    overdue: due.filter(row => row.overdue).length,
  };
}

export function shiftDay(date: Date, offset: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
}

// Local calendar days, UTC wire values. The server's upper bound is inclusive.
export function agendaWeek(date: Date) {
  const monday = shiftDay(date, -((date.getDay() + 6) % 7));
  const days = Array.from({ length: 7 }, (_, index) => shiftDay(monday, index));
  return {
    days,
    input: {
      startDate: monday.toISOString(),
      endDate: new Date(shiftDay(monday, 7).getTime() - 1).toISOString(),
      status: 'all' as const,
    },
  };
}

export function agenda(
  rows: readonly Showing[],
  leads: Pipeline,
  properties: readonly Property[],
  authored: readonly Pick<Authored, 'id' | 'title'>[],
) {
  const names = new Map(
    stages.flatMap(stage => leads[stage] ?? []).map(lead => [lead.id, lead.name]),
  );
  // Private authoring and public property IDs belong to separate namespaces.
  const publicProperties = showingProperties(leads, properties);
  const drafts = new Map(authored.map(listing => [listing.id, listing.title]));
  return rows
    .flatMap(row => {
      const at = calendarTimestamp(row.scheduledAt);
      if (!at || row.status === 'cancelled') return [];
      const name = row.client?.name || (row.leadId && names.get(row.leadId)) || '';
      const property = row.propertyId == null ? undefined : publicProperties.get(row.propertyId);
      const title =
        row.property?.title ||
        property?.title ||
        (row.listingId && drafts.get(row.listingId)) ||
        'Property viewing';
      return [{ id: row.id, at, day: calendarDayKey(at), status: row.status, name, title, transaction: transactionType(property?.listingType) }];
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

export type Appointment = ReturnType<typeof agenda>[number];
export type Priority = {
  key: string;
  group: 'Enquiries' | 'Follow-ups' | 'Listings' | 'Calendar' | 'Setup';
  title: string;
  detail?: string | null;
  person?: string;
  note?: string;
  urgent?: boolean;
  label?: string | null;
  href?: string | null;
};

export function priorityRows(
  mail: ReturnType<typeof inbox>,
  inventory: Inventory | undefined,
  next: Appointment | undefined,
  now: Date,
  setup?: Priority,
) {
  const enquiries: Priority[] = mail.fresh.map(lead => ({
    key: 'new-' + lead.id,
    group: 'Enquiries',
    person: lead.name,
    title: lead.name || 'New enquiry',
    detail: leadContext(lead),
    label: 'Open enquiry',
    href: conversationHref(lead.id),
    note: 'New enquiry',
  }));
  const followUps: Priority[] = mail.due.map(({ lead, at, overdue }) => ({
    key: 'follow-' + lead.id,
    group: 'Follow-ups',
    person: lead.name,
    title: 'Follow up with ' + (lead.name || 'your client'),
    detail: leadContext(lead),
    urgent: overdue,
    note:
      (overdue ? 'Overdue · ' : 'Due · ') +
      (calendarDayKey(at) === calendarDayKey(now)
        ? clockTime(at)
        : at.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' })),
    label: 'Follow up',
    href: conversationHref(lead.id),
  }));
  const items: Priority[] = [];
  // Give each kind of time-sensitive work a place before filling the page
  // with the rest of a busy inbox. Filters always include the whole queue.
  if (enquiries.length) items.push(enquiries[0]);
  if (followUps.length) items.push(followUps[0]);
  if (setup) items.push(setup);
  else if (inventory && !['loading', 'error'].includes(inventory.state)) {
    items.push({
      key: 'inventory',
      group: 'Listings',
      title: inventory.title,
      detail: inventory.description,
      label: inventory.actionLabel,
      href: inventory.actionHref,
      note: inventory.eyebrow,
    });
  }
  if (next)
    items.push({
      key: 'viewing',
      group: 'Calendar',
      title: next.title,
      detail: next.name,
      note: 'Viewing · ' + clockTime(next.at),
      label: 'Open calendar',
      href: calendarDayHref(next.at),
    });
  if (!mail.fresh.length && !mail.due.length && mail.active.length)
    items.push({
      key: 'review',
      group: 'Enquiries',
      title: 'Review your conversations',
      detail: 'Schedule a next step for each open opportunity.',
      label: 'Work your leads',
      href: '/agent/leads',
    });
  return [...items, ...enquiries.slice(1), ...followUps.slice(1)];
}

export function clockTime(value: Date) {
  return value.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}
