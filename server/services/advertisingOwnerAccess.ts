import { eq } from 'drizzle-orm';
import { agencies, agents } from '../../drizzle/schema';
import { resolveCurrentAgencyMembershipForAgent } from './agencyMembershipService';
import { resolveDeveloperActorForUser } from './developerActorResolution';

/**
 * Who may advertise on behalf of which owner. This mirrors the Launch Access
 * owner rules (billingFoundationService.resolveLaunchBillingOwner): an agency
 * admin acts for their agency; an agent acts for themselves unless they hold a
 * current agency membership (then the agency acts); a developer user acts for
 * their one active developer organisation.
 */
export type AdvertisingOwnerKind = 'agency' | 'agent' | 'developer';

export type AdvertisingOwnerContext = {
  kind: AdvertisingOwnerKind;
  /** agencies.id, agents.id or developer_organisations.id. */
  ownerId: number;
  /** The agent's user id (the billing key for an agent); null otherwise. */
  userId: number | null;
  label: string;
  /** Active/verified/approved owner: bookings are auto-approved. */
  eligible: boolean;
};

export type AdvertisingUser = {
  id: number;
  role?: string | null;
  agencyId?: number | null;
};

export async function resolveAdvertisingContexts(
  db: any,
  user: AdvertisingUser,
): Promise<AdvertisingOwnerContext[]> {
  const contexts: AdvertisingOwnerContext[] = [];

  if (user.role === 'agency_admin' && user.agencyId) {
    const [agency] = await db
      .select({ id: agencies.id, name: agencies.name, isVerified: agencies.isVerified })
      .from(agencies)
      .where(eq(agencies.id, Number(user.agencyId)))
      .limit(1);
    if (agency) {
      contexts.push({
        kind: 'agency',
        ownerId: Number(agency.id),
        userId: null,
        label: agency.name,
        eligible: Number(agency.isVerified) === 1,
      });
    }
  }

  if (user.role === 'agent') {
    const [agent] = await db
      .select({
        id: agents.id,
        firstName: agents.firstName,
        lastName: agents.lastName,
        displayName: agents.displayName,
        status: agents.status,
      })
      .from(agents)
      .where(eq(agents.userId, user.id))
      .limit(1);
    if (agent) {
      const membership = await resolveCurrentAgencyMembershipForAgent(db, Number(agent.id));
      // An affiliated agent operates under the agency; no individual context.
      if (!membership) {
        contexts.push({
          kind: 'agent',
          ownerId: Number(agent.id),
          userId: user.id,
          label: agent.displayName || `${agent.firstName} ${agent.lastName}`.trim(),
          eligible: agent.status === 'approved',
        });
      }
    }
  }

  if (user.role === 'property_developer') {
    const actor = await resolveDeveloperActorForUser(db, user.id);
    if (actor) {
      contexts.push({
        kind: 'developer',
        ownerId: Number(actor.organisationId),
        userId: null,
        label: actor.organisation.name,
        eligible: actor.organisation.status === 'approved',
      });
    }
  }

  return contexts;
}

export function advertiserMatchesContext(
  advertiser: {
    ownerKind: string;
    agencyId: number | null;
    agentId: number | null;
    developerOrganisationId: number | null;
  },
  context: Pick<AdvertisingOwnerContext, 'kind' | 'ownerId'>,
): boolean {
  if (advertiser.ownerKind !== context.kind) return false;
  if (context.kind === 'agency') return Number(advertiser.agencyId) === context.ownerId;
  if (context.kind === 'agent') return Number(advertiser.agentId) === context.ownerId;
  return Number(advertiser.developerOrganisationId) === context.ownerId;
}

/** Owner-membership authorisation for an existing advertiser. */
export async function userCanActForAdvertiser(
  db: any,
  user: AdvertisingUser,
  advertiser: {
    ownerKind: string;
    agencyId: number | null;
    agentId: number | null;
    developerOrganisationId: number | null;
  },
): Promise<boolean> {
  const contexts = await resolveAdvertisingContexts(db, user);
  return contexts.some(context => advertiserMatchesContext(advertiser, context));
}
