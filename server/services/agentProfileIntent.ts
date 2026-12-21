import { and, eq, inArray, isNull } from 'drizzle-orm';
import { leadActivities, leads } from '../../drizzle/schema';
import {
  PROFILE_INTENTS,
  PROFILE_INTENT_LABELS,
  type ProfileIntent,
} from '../../shared/agentProfileIntent';
import type { getDb } from '../db';

type Database = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Target = Pick<
  typeof leads.$inferSelect,
  'id' | 'agentId' | 'propertyId' | 'listingId' | 'developmentId' | 'cataloguePublisherId'
>;

function intentMetadata(intent: ProfileIntent) {
  return JSON.stringify({ kind: 'agent_profile_intent', intent });
}

export function profileIntentNote(leadId: number, intent: ProfileIntent) {
  return {
    leadId,
    userId: null,
    type: 'note' as const,
    description: 'Enquiry purpose selected by visitor: ' + PROFILE_INTENT_LABELS[intent],
    metadata: intentMetadata(intent),
  };
}

// Only read system notes for the caller's already scoped direct profile leads.
// Never classify by an agent's notes, mutable copy or the visitor's other enquiries.
export async function loadProfileIntents(database: Database, targets: Target[]) {
  const ids = targets
    .filter(
      row =>
        row.agentId &&
        !row.propertyId &&
        !row.listingId &&
        !row.developmentId &&
        !row.cataloguePublisherId,
    )
    .map(row => row.id);
  const intents = new Map<number, ProfileIntent>();
  if (!ids.length) return intents;
  const rows = await database
    .select({ leadId: leadActivities.leadId, metadata: leadActivities.metadata })
    .from(leadActivities)
    .where(
      and(
        inArray(leadActivities.leadId, ids),
        eq(leadActivities.type, 'note'),
        isNull(leadActivities.userId),
        inArray(leadActivities.metadata, PROFILE_INTENTS.map(intentMetadata)),
      ),
    )
    .orderBy(leadActivities.id);
  for (const row of rows) {
    const intent = PROFILE_INTENTS.find(value => intentMetadata(value) === row.metadata);
    if (intent && !intents.has(row.leadId)) intents.set(row.leadId, intent);
  }
  return intents;
}
