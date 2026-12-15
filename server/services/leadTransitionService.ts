import { sql } from 'drizzle-orm';
import { TRPCError } from '@trpc/server';
import { leads } from '../../drizzle/schema';

export const FIRST_RESPONSE_SLA_MINUTES = 15;

/** Outcomes that confirm a two-way buyer interaction, rather than an outreach attempt only. */
export function isTwoWayContactOutcome(outcome: string) {
  return ['reached', 'replied', 'viewing_booked', 'not_interested'].includes(outcome);
}

/**
 * Single source of truth for lead lifecycle rules. Both the Agency workspace
 * and the Agent pipeline enforce these transitions, timestamps and readiness
 * gates so first-outreach measurement cannot be corrupted by whichever
 * surface performed the update.
 */

export type LeadTransitionStatus =
  | 'new'
  | 'contacted'
  | 'qualified'
  | 'converted'
  | 'closed'
  | 'viewing_scheduled'
  | 'offer_sent'
  | 'lost';

export const LEAD_TRANSITIONS: Record<LeadTransitionStatus, LeadTransitionStatus[]> = {
  new: ['contacted', 'qualified', 'viewing_scheduled', 'lost'],
  contacted: ['qualified', 'viewing_scheduled', 'lost'],
  qualified: ['viewing_scheduled', 'offer_sent', 'converted', 'lost'],
  viewing_scheduled: ['offer_sent', 'converted', 'lost'],
  offer_sent: ['converted', 'closed', 'lost'],
  converted: ['closed'],
  closed: [],
  lost: [],
};

export function firstResponseOverdueSql() {
  return sql<number>`CASE
    WHEN ${leads.status} IN ('new', 'contacted', 'qualified', 'viewing_scheduled', 'offer_sent')
      AND ${leads.firstRespondedAt} IS NULL
      AND ${leads.createdAt} <= DATE_SUB(NOW(), INTERVAL ${FIRST_RESPONSE_SLA_MINUTES} MINUTE)
    THEN 1
    ELSE 0
  END`;
}

/** A live first-outreach queue: a recorded attempt clears it, even without a reply. */
export function firstOutreachOverdueSql() {
  return sql<number>`CASE
    WHEN ${leads.status} IN ('new', 'contacted', 'qualified', 'viewing_scheduled', 'offer_sent')
      AND ${leads.firstRespondedAt} IS NULL
      AND ${leads.createdAt} <= DATE_SUB(NOW(), INTERVAL ${FIRST_RESPONSE_SLA_MINUTES} MINUTE)
      AND NOT EXISTS (
        SELECT 1
        FROM lead_activities AS outreach_activity
        WHERE outreach_activity.leadId = leads.id
          AND outreach_activity.type = 'contact_attempt'
      )
    THEN 1
    ELSE 0
  END`;
}

type LeadRow = typeof leads.$inferSelect;

export function deriveLeadReadiness(lead: LeadRow) {
  const blockers: string[] = [];
  const hasAssignee = Boolean(lead.agentId || lead.assignedTo);
  const hasContact = Boolean(lead.lastContactedAt);
  const qualificationScore = Number(lead.qualificationScore || 0);
  const qualificationStatus = String(lead.qualificationStatus || 'pending');

  if (!hasAssignee) blockers.push('Lead must be assigned before offer work.');
  if (!hasContact) blockers.push('A two-way client contact must be recorded before offer work.');
  if (qualificationScore < 60 && qualificationStatus !== 'qualified') {
    blockers.push('Qualification must be recorded before offer work.');
  }

  return {
    canMoveToOffer: blockers.length === 0,
    blockers,
    source: 'server-derived' as const,
  };
}

export function mapStatusToFunnelStage(
  status: LeadTransitionStatus,
  fallback: string | null | undefined,
) {
  if (status === 'qualified') return 'qualification';
  if (status === 'viewing_scheduled') return 'viewing';
  if (status === 'offer_sent') return 'offer';
  if (status === 'converted' || status === 'closed') {
    return fallback || 'conversion';
  }
  if (status === 'lost') return fallback || 'conversion';
  return fallback || 'discovery';
}

/**
 * Enforce the canonical transition map, the lost-reason rule and the
 * offer-readiness gate for every surface that moves a lead.
 */
export function validateLeadTransition(
  lead: LeadRow,
  targetStatus: LeadTransitionStatus,
  options: { lostReason?: string | null; qualificationConfirmed?: boolean } = {},
): void {
  const currentStatus = (lead.status || 'new') as LeadTransitionStatus;
  if (currentStatus === targetStatus) return;

  const allowed = LEAD_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(targetStatus)) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `Cannot move lead from ${currentStatus} to ${targetStatus}.`,
    });
  }

  if (targetStatus === 'lost' && !String(options.lostReason || '').trim()) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'A lost reason is required before closing a lead as lost.',
    });
  }

  if (targetStatus === 'offer_sent') {
    const readiness = deriveLeadReadiness(lead);
    const unresolvedBlockers = options.qualificationConfirmed
      ? readiness.blockers.filter(
          blocker => blocker !== 'Qualification must be recorded before offer work.',
        )
      : readiness.blockers;
    if (unresolvedBlockers.length > 0) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: unresolvedBlockers.join(' '),
      });
    }
  }
}

/**
 * Timestamp block shared by every lead-status mutation: first recorded human
 * outreach, last two-way contact, conversion and lost reason. Moving to Viewing
 * records an actual two-way interaction because the stage represents a booked
 * appointment, not an attempted message.
 */
export function leadStatusTimestamps(
  lead: LeadRow,
  targetStatus: LeadTransitionStatus,
  now: string,
  input: { lostReason?: string | null } = {},
) {
  const confirmsConversation =
    targetStatus === 'contacted' ||
    targetStatus === 'qualified' ||
    targetStatus === 'viewing_scheduled';
  const firstRespondedAt =
    confirmsConversation && !lead.firstRespondedAt ? now : lead.firstRespondedAt;

  return {
    lastContactedAt: confirmsConversation ? now : lead.lastContactedAt,
    firstRespondedAt,
    convertedAt: targetStatus === 'converted' || targetStatus === 'closed' ? now : lead.convertedAt,
    lostReason: targetStatus === 'lost' ? input.lostReason || lead.lostReason : lead.lostReason,
    funnelStage: mapStatusToFunnelStage(targetStatus, lead.funnelStage) as any,
  };
}
