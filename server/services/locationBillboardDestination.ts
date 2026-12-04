import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { agencyAgentMemberships, agents, developments, properties } from '../../drizzle/schema';
import { publicDevelopmentEligibilityConditions } from './publicDevelopmentEligibility';
import { buildDevelopmentRootPath } from './developmentRouteAuthority';

/**
 * Internal billboard destinations. A campaign stores only an entity reference
 * (type + id). The public path is resolved HERE at delivery time from the
 * entity, and resolves to null the moment the entity is no longer published,
 * so a stale or unpublished page can never be linked.
 */
export type BillboardDestinationEntityType =
  | 'development'
  | 'listing'
  | 'agency_profile'
  | 'agent_profile';

export type BillboardDestinationOwner = {
  kind: 'agency' | 'agent' | 'developer';
  ownerId: number;
};

export type BillboardDestinationOption = {
  entityType: BillboardDestinationEntityType;
  entityId: number;
  label: string;
  /** Same-origin relative path built by the server. */
  path: string;
};

const LISTING_PUBLIC_STATUSES = ['available', 'published'] as const;
const OPTION_LIMIT = 100;

const listingPath = (id: number) => `/property/${id}`;
const agentProfilePath = (slug: string) => `/agents/${encodeURIComponent(slug)}`;

/** The entity's public path and label, or null when it is not (or no longer) published. */
export async function resolveDestinationPath(
  db: any,
  entityType: BillboardDestinationEntityType,
  entityId: number,
): Promise<{ path: string; label: string } | null> {
  if (!Number.isSafeInteger(entityId) || entityId <= 0) return null;
  if (entityType === 'development') {
    const [row] = await db
      .select({ id: developments.id, name: developments.name, slug: developments.slug })
      .from(developments)
      .where(and(eq(developments.id, entityId), publicDevelopmentEligibilityConditions()))
      .limit(1);
    return row
      ? {
          path: buildDevelopmentRootPath({ id: Number(row.id), slug: row.slug }),
          label: String(row.name),
        }
      : null;
  }
  if (entityType === 'listing') {
    const [row] = await db
      .select({ id: properties.id, title: properties.title })
      .from(properties)
      .where(
        and(eq(properties.id, entityId), inArray(properties.status, [...LISTING_PUBLIC_STATUSES])),
      )
      .limit(1);
    return row ? { path: listingPath(Number(row.id)), label: String(row.title) } : null;
  }
  if (entityType === 'agent_profile') {
    const [row] = await db
      .select({
        slug: agents.slug,
        status: agents.status,
        displayName: agents.displayName,
        firstName: agents.firstName,
        lastName: agents.lastName,
      })
      .from(agents)
      .where(eq(agents.id, entityId))
      .limit(1);
    if (!row || row.status !== 'approved' || !row.slug) return null;
    return {
      path: agentProfilePath(String(row.slug)),
      label: row.displayName || `${row.firstName} ${row.lastName}`.trim(),
    };
  }
  // No public agency profile page exists yet: never linkable.
  return null;
}

/** Published pages this owner may link a billboard to. */
export async function listDestinationOptions(
  db: any,
  owner: BillboardDestinationOwner,
): Promise<BillboardDestinationOption[]> {
  const options: BillboardDestinationOption[] = [];

  if (owner.kind === 'developer') {
    const rows = await db
      .select({ id: developments.id, name: developments.name, slug: developments.slug })
      .from(developments)
      .where(
        and(
          publicDevelopmentEligibilityConditions(),
          sql`${developments.cataloguePublisherId} IN (SELECT id FROM catalogue_publishers WHERE developer_organisation_id = ${owner.ownerId})`,
        ),
      )
      .orderBy(asc(developments.name))
      .limit(OPTION_LIMIT);
    for (const row of rows) {
      options.push({
        entityType: 'development',
        entityId: Number(row.id),
        label: String(row.name),
        path: buildDevelopmentRootPath({ id: Number(row.id), slug: row.slug }),
      });
    }
    return options;
  }

  if (owner.kind === 'agent') {
    const [agent] = await db
      .select({
        id: agents.id,
        slug: agents.slug,
        status: agents.status,
        displayName: agents.displayName,
        firstName: agents.firstName,
        lastName: agents.lastName,
      })
      .from(agents)
      .where(eq(agents.id, owner.ownerId))
      .limit(1);
    if (agent?.slug && agent.status === 'approved') {
      options.push({
        entityType: 'agent_profile',
        entityId: Number(agent.id),
        label: `My agent profile (${agent.displayName || `${agent.firstName} ${agent.lastName}`.trim()})`,
        path: agentProfilePath(String(agent.slug)),
      });
    }
    const listings = await db
      .select({ id: properties.id, title: properties.title })
      .from(properties)
      .where(
        and(
          eq(properties.agentId, owner.ownerId),
          inArray(properties.status, [...LISTING_PUBLIC_STATUSES]),
        ),
      )
      .orderBy(asc(properties.title))
      .limit(OPTION_LIMIT);
    for (const row of listings) {
      options.push({
        entityType: 'listing',
        entityId: Number(row.id),
        label: String(row.title),
        path: listingPath(Number(row.id)),
      });
    }
    return options;
  }

  // Agency: published listings of its currently active agents (no public agency page yet).
  const listings = await db
    .select({ id: properties.id, title: properties.title })
    .from(properties)
    .innerJoin(agencyAgentMemberships, eq(agencyAgentMemberships.agentId, properties.agentId))
    .where(
      and(
        eq(agencyAgentMemberships.agencyId, owner.ownerId),
        eq(agencyAgentMemberships.status, 'active'),
        sql`(${agencyAgentMemberships.effectiveTo} IS NULL OR ${agencyAgentMemberships.effectiveTo} > NOW())`,
        inArray(properties.status, [...LISTING_PUBLIC_STATUSES]),
      ),
    )
    .orderBy(asc(properties.title))
    .limit(OPTION_LIMIT);
  for (const row of listings) {
    options.push({
      entityType: 'listing',
      entityId: Number(row.id),
      label: String(row.title),
      path: listingPath(Number(row.id)),
    });
  }
  return options;
}

/** True when this owner may link to that exact entity (and it is currently published). */
export async function ownerMayLinkDestination(
  db: any,
  owner: BillboardDestinationOwner,
  entityType: BillboardDestinationEntityType,
  entityId: number,
): Promise<boolean> {
  const options = await listDestinationOptions(db, owner);
  return options.some(option => option.entityType === entityType && option.entityId === entityId);
}
