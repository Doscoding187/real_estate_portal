import { and, asc, desc, eq, gt, inArray, lt, or, sql } from 'drizzle-orm';
import type { MySql2Database } from 'drizzle-orm/mysql2';
import type * as canonicalSchema from '../../drizzle/schema';

import {
  agencyAgentMemberships,
  agencies,
  agents,
  billableAccounts,
  listings,
  plans,
  properties,
  subscriptions,
} from '../../drizzle/schema';
import {
  loadCanonicalPlaceSearchProjection,
  canonicalPlaceSearchMembers,
} from './canonicalPlaceSearchService';
import { canonicalPlaceUrlByPlaceId } from './canonicalPlaceUrlService';
import { slugify } from '../_core/utils/slug';
import { isPaidMvpLaunchAccessSubscriptionEntitled } from './planAccessService';
import { isPublicAgencyEligible, loadEntitledAgencyIds } from './agencyPublicEligibilityService';
import { isCommercialActivationAvailable } from './commercialActivationPolicy';
import {
  loadEnquiryEligibleAgentIds,
  resolvePublicPropertyEligibilities,
} from './publicPropertyEligibilityService';
import { calculateAgentProfileCompletion } from './agentEntitlementService';
import { toPublicPropertyDetailDto } from './publicPropertyDto';
import {
  isCurrentActiveAgencyMembership,
  listCurrentActiveAgencyMembershipsByAgentId,
} from './agencyMembershipService';
import {
  parseAgentCoverageAreas,
  parseCanonicalAgentCoveragePlaceId,
  type AgentCoverageArea,
} from '../../shared/agentCoverageArea';

/**
 * Anonymous public projections for Agent discovery and the Agent web presence.
 *
 * Persistence rows are private by default. Every public read selects an
 * explicit allowlist so internal and governance columns (userId, approval
 * actors, lifecycle state, completion metrics, administrative timestamps)
 * can never cross the anonymous boundary even as the agents table evolves.
 */

export const APPROVED_AGENT = eq(agents.status, 'approved');

export function buildAgentPublicSlug(agent: {
  id: number;
  slug?: string | null;
  displayName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}) {
  if (agent.slug) return agent.slug;
  const label = agent.displayName || `${agent.firstName || ''} ${agent.lastName || ''}`.trim();
  const base = slugify(label) || 'agent';
  return `${base}-${agent.id}`;
}

export function extractTrailingId(slug: string) {
  const match = slug.match(/-(\d+)$/);
  return match ? Number(match[1]) : null;
}

function normalizeFlag(value: unknown) {
  return Number(value || 0) === 1 ? 1 : 0;
}

/** Explicit allowlist for the /agents discovery card. */
const AGENT_DISCOVERY_CARD_COLUMNS = {
  id: agents.id,
  firstName: agents.firstName,
  lastName: agents.lastName,
  displayName: agents.displayName,
  slug: agents.slug,
  bio: agents.bio,
  profileImage: agents.profileImage,
  phone: agents.phone,
  email: agents.email,
  role: agents.role,
  focus: agents.focus,
  specialization: agents.specialization,
  propertyTypes: agents.propertyTypes,
  yearsExperience: agents.yearsExperience,
  areasServed: agents.areasServed,
  languages: agents.languages,
  isVerified: agents.isVerified,
};

export type AgentDiscoveryCardDto = {
  id: number;
  firstName: string;
  lastName: string;
  displayName: string | null;
  slug: string;
  bio: string | null;
  profileImage: string | null;
  phone: string | null;
  email: string | null;
  role: 'agent' | 'principal_agent' | 'broker' | null;
  focus: 'sales' | 'rentals' | 'both' | null;
  specialization: string | null;
  propertyTypes: string | null;
  yearsExperience: number | null;
  areasServed: AgentCoverageArea[];
  languages: string | null;
  isVerified: number;
};

type DiscoveryRecord = Omit<AgentDiscoveryCardDto, 'slug' | 'isVerified' | 'areasServed'> & {
  slug: string | null;
  isVerified: number;
  areasServed: string | null;
};

export function toAgentDiscoveryCard(record: DiscoveryRecord): AgentDiscoveryCardDto {
  const { areasServed, ...card } = record;
  return {
    ...card,
    areasServed: parseAgentCoverageAreas(areasServed),
    isVerified: normalizeFlag(record.isVerified),
    slug: buildAgentPublicSlug(record),
  };
}

/**
 * Internal agent-id → user-id resolution for enquiry-eligibility checks.
 * Kept out of the anonymous discovery/presence projections above.
 */
async function loadAgentUserIdsById(
  db: any,
  agentIds: readonly number[],
): Promise<Map<number, number | null>> {
  const result = new Map<number, number | null>();
  if (agentIds.length === 0) return result;
  const rows = await db
    .select({ id: agents.id, userId: agents.userId })
    .from(agents)
    .where(inArray(agents.id, [...agentIds]));
  for (const row of rows) {
    result.set(Number(row.id), row.userId == null ? null : Number(row.userId));
  }
  return result;
}

export async function listApprovedAgentsForDiscovery(db: any): Promise<AgentDiscoveryCardDto[]> {
  const records: DiscoveryRecord[] = await db
    .select(AGENT_DISCOVERY_CARD_COLUMNS)
    .from(agents)
    .where(APPROVED_AGENT)
    .orderBy(desc(agents.isFeatured), desc(agents.updatedAt));

  // The directory must not present agents as contactable when a public
  // enquiry to them would be refused. Keep only agents meeting the canonical
  // directory-completeness rule (score ≥80 with photo and service areas, the
  // same rule behind `canAppearInDirectory`) whose enquiry custody is
  // currently active (paid entitlement personally or via agency membership).
  const completeRecords = records.filter(record => {
    const completion = calculateAgentProfileCompletion(
      record as unknown as Parameters<typeof calculateAgentProfileCompletion>[0],
    );
    return completion.score >= 80 && completion.hasPhoto && completion.hasAreas;
  });
  if (completeRecords.length === 0) return [];

  const userIdByAgentId = await loadAgentUserIdsById(
    db,
    completeRecords.map(record => Number(record.id)),
  );
  const enquiryEligibleIds = await loadEnquiryEligibleAgentIds(
    db,
    completeRecords.map(record => ({
      agentId: Number(record.id),
      userId: userIdByAgentId.get(Number(record.id)) ?? null,
    })),
  );

  return completeRecords
    .filter(record => enquiryEligibleIds.has(Number(record.id)))
    .map(toAgentDiscoveryCard);
}

/** Explicit allowlist for the /agents/:slug web presence. */
const AGENT_WEB_PRESENCE_COLUMNS = {
  ...AGENT_DISCOVERY_CARD_COLUMNS,
  whatsapp: agents.whatsapp,
  socialLinks: agents.socialLinks,
  licenseNumber: agents.licenseNumber,
};

type WebPresenceRecord = {
  id: number;
  firstName: string;
  lastName: string;
  displayName: string | null;
  slug: string | null;
  bio: string | null;
  profileImage: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  role: 'agent' | 'principal_agent' | 'broker' | null;
  focus: 'sales' | 'rentals' | 'both' | null;
  specialization: string | null;
  propertyTypes: string | null;
  socialLinks: string | null;
  licenseNumber: string | null;
  yearsExperience: number | null;
  areasServed: string | null;
  languages: string | null;
  isVerified: number;
};

/** Public, navigable agency identity for an eligible current affiliation. */
export type AgentWebPresenceAgency = { name: string; slug: string };

export type AgentWebPresenceDto = Omit<WebPresenceRecord, 'slug' | 'isVerified' | 'areasServed'> & {
  slug: string;
  isVerified: number;
  areasServed: AgentCoverageArea[];
  agency: AgentWebPresenceAgency | null;
  /** Whether a public profile enquiry to this agent would currently be accepted. */
  acceptingEnquiries: boolean;
};

export function toAgentWebPresence(record: WebPresenceRecord): AgentWebPresenceDto {
  const { areasServed, ...profile } = record;
  return {
    ...profile,
    areasServed: parseAgentCoverageAreas(areasServed),
    isVerified: normalizeFlag(record.isVerified),
    slug: buildAgentPublicSlug(record),
    agency: null,
    acceptingEnquiries: false,
  };
}

async function findApprovedAgentWebPresenceRow(db: any, slug: string) {
  const [exactMatch] = await db
    .select(AGENT_WEB_PRESENCE_COLUMNS)
    .from(agents)
    .where(and(eq(agents.slug, slug), APPROVED_AGENT))
    .limit(1);

  if (exactMatch) return exactMatch as WebPresenceRecord;

  const fallbackId = extractTrailingId(slug);
  if (!fallbackId) return null;

  const [fallbackRecord] = await db
    .select(AGENT_WEB_PRESENCE_COLUMNS)
    .from(agents)
    .where(and(eq(agents.id, fallbackId), APPROVED_AGENT))
    .limit(1);

  if (!fallbackRecord) return null;

  const candidate = toAgentWebPresence(fallbackRecord as WebPresenceRecord);
  if (candidate.slug !== slug) return null;

  return fallbackRecord as WebPresenceRecord;
}

export async function findApprovedAgentWebPresenceBySlug(
  db: any,
  slug: string,
): Promise<AgentWebPresenceDto | null> {
  const row = await findApprovedAgentWebPresenceRow(db, slug);
  if (!row) return null;

  const profile = toAgentWebPresence(row);
  const affiliation = await resolveCurrentAgencyAffiliation(db, Number(row.id));
  if (affiliation) {
    const entitledAgencyIds = await loadEntitledAgencyIds(db, [affiliation.id]);
    profile.agency = isPublicAgencyEligible(affiliation, entitledAgencyIds.has(affiliation.id))
      ? { name: affiliation.name, slug: affiliation.slug }
      : null;
  }
  const userIdByAgentId = await loadAgentUserIdsById(db, [Number(row.id)]);
  const eligibleIds = await loadEnquiryEligibleAgentIds(db, [
    { agentId: Number(row.id), userId: userIdByAgentId.get(Number(row.id)) ?? null },
  ]);
  profile.acceptingEnquiries = eligibleIds.has(Number(row.id));
  return profile;
}

export async function findApprovedAgentIdBySlug(db: any, slug: string): Promise<number | null> {
  const row = await findApprovedAgentWebPresenceRow(db, slug);
  return row ? Number(row.id) : null;
}

interface AgencyMembershipRow {
  id: number;
  status: 'invited' | 'active' | 'suspended' | 'left';
  effectiveFrom: string | Date | null;
  effectiveTo: string | Date | null;
  agencyId: number;
  agencyName: string;
  agencySlug: string | null;
  agencyIsVerified: number | null;
}

export type CurrentAgencyAffiliation = {
  id: number;
  name: string;
  slug: string;
  isVerified: number;
};

/**
 * Current canonical agency affiliation for an agent. Fails closed: zero
 * current memberships and multiple simultaneous current agencies both yield
 * no affiliation; agents.agencyId never establishes a public affiliation.
 * Public profile eligibility (verification, minimum profile, paid term) is
 * decided by the shared public agency eligibility authority at read time.
 */
export async function resolveCurrentAgencyAffiliation(
  db: any,
  agentId: number,
): Promise<CurrentAgencyAffiliation | null> {
  const memberships: AgencyMembershipRow[] = await db
    .select({
      id: agencyAgentMemberships.id,
      status: agencyAgentMemberships.status,
      effectiveFrom: agencyAgentMemberships.effectiveFrom,
      effectiveTo: agencyAgentMemberships.effectiveTo,
      agencyId: agencies.id,
      agencyName: agencies.name,
      agencySlug: agencies.slug,
      agencyIsVerified: agencies.isVerified,
    })
    .from(agencyAgentMemberships)
    .innerJoin(agencies, eq(agencyAgentMemberships.agencyId, agencies.id))
    .where(eq(agencyAgentMemberships.agentId, agentId));

  const evaluatedAt = new Date();
  const currentByAgencyId = new Map<number, CurrentAgencyAffiliation>();
  for (const membership of memberships) {
    if (!isCurrentActiveAgencyMembership(membership, evaluatedAt)) continue;
    const agencyId = Number(membership.agencyId || 0);
    const name = String(membership.agencyName || '').trim();
    if (!Number.isSafeInteger(agencyId) || agencyId <= 0 || !name) continue;
    currentByAgencyId.set(agencyId, {
      id: agencyId,
      name,
      slug: String(membership.agencySlug || '').trim(),
      isVerified: Number(membership.agencyIsVerified || 0),
    });
  }
  if (currentByAgencyId.size !== 1) return null;
  return currentByAgencyId.values().next().value as CurrentAgencyAffiliation;
}

export interface CanonicalAgentArea {
  canonicalPlaceId: string;
  name: string;
  type: 'suburb' | 'city' | 'province' | null;
  url: string | null;
  /** Canonical Place Authority hierarchy context, included only on request. */
  scope?: 'province' | 'metro_city' | 'locality' | null;
  provincePlaceId?: string | null;
  provinceName?: string | null;
  cityPlaceId?: string | null;
  cityName?: string | null;
}

export interface ResolveCanonicalAgentAreasOptions {
  /**
   * Include canonical hierarchy context for callers that need province,
   * city/town and suburb refinement without a parallel geography authority.
   */
  includeContext?: boolean;
}

function labelParts(...parts: Array<string | null | undefined>): string {
  return parts
    .map(part => String(part || '').trim())
    .filter(Boolean)
    .join(', ');
}

function unresolvedCanonicalAgentArea(area: AgentCoverageArea): CanonicalAgentArea {
  return {
    canonicalPlaceId: area.canonicalPlaceId,
    // This label was generated by the server when the exact location was
    // written. Retaining it is safe, but an unavailable canonical record must
    // never produce a guessed public-search route.
    name: area.label,
    type: null,
    url: null,
  };
}

/**
 * Resolves agent coverage claims through the admitted Place Authority. Stored
 * labels and historical numeric location handles never define the public area.
 */
export async function resolveCanonicalAgentAreas(
  db: any,
  areasServed?: string | null | readonly AgentCoverageArea[],
  options: ResolveCanonicalAgentAreasOptions = {},
): Promise<CanonicalAgentArea[]> {
  const entries = Array.isArray(areasServed) ? areasServed : parseAgentCoverageAreas(areasServed);
  if (entries.length === 0) return [];

  const placeIds = entries.flatMap(area => {
    const parsed = parseCanonicalAgentCoveragePlaceId(area.canonicalPlaceId);
    return parsed ? [parsed.canonicalPlaceId] : [];
  });
  if (!placeIds.length) return [];

  const projection = await loadCanonicalPlaceSearchProjection(db, { placeIds });
  return entries.map(area => {
    const parsed = parseCanonicalAgentCoveragePlaceId(area.canonicalPlaceId);
    const execution = parsed ? projection.executions.get(parsed.canonicalPlaceId) : undefined;
    const label = parsed ? projection.labels.get(parsed.canonicalPlaceId) : undefined;
    if (!parsed || !execution || !label) return unresolvedCanonicalAgentArea(area);

    const type =
      execution.scope === 'locality'
        ? 'suburb'
        : execution.scope === 'metro_city'
          ? 'city'
          : 'province';
    const name =
      execution.scope === 'locality'
        ? labelParts(label.label, label.city, label.province)
        : execution.scope === 'metro_city'
          ? labelParts(label.label, label.province)
          : labelParts(label.label);
    const base: CanonicalAgentArea = {
      canonicalPlaceId: parsed.canonicalPlaceId,
      name,
      type,
      url: canonicalPlaceUrlByPlaceId(parsed.canonicalPlaceId)?.path ?? null,
    };
    if (!options.includeContext) return base;
    return {
      ...base,
      scope: execution.scope,
      provincePlaceId: execution.provincePlaceId ?? null,
      provinceName: label.province || null,
      cityPlaceId:
        execution.scope === 'metro_city'
          ? parsed.canonicalPlaceId
          : (execution.cityPlaceId ?? null),
      cityName: label.city || null,
    };
  });
}

export type AgentAreaRecommendationDto = {
  id: number;
  slug: string;
  firstName: string;
  lastName: string;
  profileImage: string | null;
  agencyName: string | null;
  agencySlug: string | null;
  agencyLogoUrl: string | null;
  isVerified: boolean;
};

type AgentAreaRecommendationRow = {
  id: number;
  userId: number | null;
  slug: string | null;
  firstName: string | null;
  lastName: string | null;
  profileImage: string | null;
  isVerified: number;
  areasServed: string | null;
};

type AgentAreaRecommendationAgency = {
  id: number;
  name: string;
  slug: string;
  logo: string | null;
  isVerified: number;
};

async function loadPersonallyEntitledAgentUserIds(
  db: any,
  userIds: number[],
): Promise<Set<number>> {
  if (
    userIds.length === 0 ||
    !isCommercialActivationAvailable(process.env, 'agent_launch_access')
  ) {
    return new Set();
  }
  const rows = await db
    .select({ subscription: subscriptions, plan: plans })
    .from(subscriptions)
    .innerJoin(plans, eq(subscriptions.planId, plans.id))
    .where(
      and(
        eq(subscriptions.ownerType, 'agent'),
        inArray(subscriptions.ownerId, userIds),
        sql`EXISTS (
            SELECT 1
            FROM ${billableAccounts} account
            WHERE account.id = ${subscriptions.billableAccountId}
              AND account.account_kind = 'agent'
              AND account.user_id = ${subscriptions.ownerId}
          )`,
      ),
    );
  const now = new Date();
  const entitled = new Set<number>();
  for (const row of rows) {
    if (!isPaidMvpLaunchAccessSubscriptionEntitled(row.subscription, row.plan, 'agent', now)) {
      continue;
    }
    entitled.add(Number(row.subscription.ownerId));
  }
  return entitled;
}

/**
 * Approved agents whose declared canonical coverage identity exactly matches
 * the requested canonical location and who remain commercially receivable:
 * an active personal agent entitlement, or a current canonical membership in
 * a verified agency.
 *
 * Mirrors the lead-custody eligibility truth. Matching uses the typed stored
 * identity only; no label, partial-text, inferred-location, or historical
 * profile-affiliation fallback exists.
 */
export async function findAgentsServingPlace(
  db: any,
  canonicalPlaceId: string,
): Promise<AgentAreaRecommendationDto[]> {
  const parsedPlace = parseCanonicalAgentCoveragePlaceId(canonicalPlaceId);
  if (!parsedPlace) return [];
  const placeId = parsedPlace.canonicalPlaceId;
  const placeProjection = await loadCanonicalPlaceSearchProjection(db, {
    placeIds: [placeId],
  });
  if (!placeProjection.executions.has(placeId) || !placeProjection.labels.has(placeId)) {
    return [];
  }
  const candidates: AgentAreaRecommendationRow[] = await db
    .select({
      id: agents.id,
      userId: agents.userId,
      slug: agents.slug,
      firstName: agents.firstName,
      lastName: agents.lastName,
      profileImage: agents.profileImage,
      isVerified: agents.isVerified,
      areasServed: agents.areasServed,
    })
    .from(agents)
    .where(
      and(
        APPROVED_AGENT,
        // `areasServed` remains a text column, so protect JSON_CONTAINS from
        // historic non-JSON rows. There is no label or partial-text fallback.
        sql`CASE WHEN JSON_VALID(${agents.areasServed}) = 1
          THEN JSON_CONTAINS(${agents.areasServed}, JSON_OBJECT('canonicalPlaceId', ${placeId}))
          ELSE 0 END = 1`,
      ),
    )
    .orderBy(desc(agents.isFeatured), desc(agents.updatedAt))
    .limit(200);

  // Repeat the exact structured check in application code so the public
  // recipient boundary remains fail-closed even if the provider changes JSON
  // coercion behavior.
  const exactClaimAgents = candidates.filter(agent =>
    parseAgentCoverageAreas(agent.areasServed).some(area => area.canonicalPlaceId === placeId),
  );

  const personallyEntitled = await loadPersonallyEntitledAgentUserIds(
    db,
    exactClaimAgents.map(agent => Number(agent.userId)).filter(userId => userId > 0),
  );

  // An agent's profile affiliation is historical/audit projection only. Public
  // recommendation eligibility and branding must follow exactly one current
  // canonical membership, otherwise a suspended former member can remain
  // publicly represented as an agency practitioner.
  const currentMembershipsByAgentId = await listCurrentActiveAgencyMembershipsByAgentId(
    db,
    exactClaimAgents.map(agent => Number(agent.id)),
  );
  const currentAgencyIds = [
    ...new Set(
      [...currentMembershipsByAgentId.values()]
        .map(membership => Number(membership.agencyId))
        .filter(agencyId => Number.isSafeInteger(agencyId) && agencyId > 0),
    ),
  ];
  const currentAgencies: AgentAreaRecommendationAgency[] =
    currentAgencyIds.length === 0
      ? []
      : await db
          .select({
            id: agencies.id,
            name: agencies.name,
            slug: agencies.slug,
            logo: agencies.logo,
            isVerified: agencies.isVerified,
          })
          .from(agencies)
          .where(inArray(agencies.id, currentAgencyIds));
  const agencyById = new Map(currentAgencies.map(agency => [Number(agency.id), agency]));
  const entitledAgencyIds = await loadEntitledAgencyIds(db, currentAgencyIds);

  return exactClaimAgents
    .map(agent => {
      const membership = currentMembershipsByAgentId.get(Number(agent.id));
      const agency = membership ? agencyById.get(Number(membership.agencyId)) : null;
      const hasVerifiedCurrentAgency = isPublicAgencyEligible(
        {
          isVerified: agency?.isVerified,
          name: agency?.name,
          slug: agency?.slug,
        },
        entitledAgencyIds.has(Number(membership?.agencyId || 0)),
      );
      const hasPersonalEntitlement = personallyEntitled.has(Number(agent.userId));
      // A current membership makes the Agency the commercial owner; an
      // individual term cannot silently keep the member discoverable after
      // that Agency term expires.
      const commerciallyEligible = membership ? hasVerifiedCurrentAgency : hasPersonalEntitlement;
      if (!commerciallyEligible) return null;

      return {
        id: Number(agent.id),
        slug: buildAgentPublicSlug({ id: Number(agent.id), slug: agent.slug }),
        firstName: agent.firstName || '',
        lastName: agent.lastName || '',
        profileImage: agent.profileImage ?? null,
        agencyName: hasVerifiedCurrentAgency ? (agency?.name ?? null) : null,
        agencySlug: hasVerifiedCurrentAgency ? (agency?.slug ?? null) : null,
        agencyLogoUrl: hasVerifiedCurrentAgency ? (agency?.logo ?? null) : null,
        isVerified: Number(agent.isVerified || 0) === 1,
      } satisfies AgentAreaRecommendationDto;
    })
    .filter((agent): agent is AgentAreaRecommendationDto => agent !== null)
    .slice(0, 8);
}

/**
 * Canonical public inventory attributed to an approved agent.
 *
 * Candidate properties come only from the existing property/listing agent
 * attribution columns; every candidate must then pass the canonical public
 * property eligibility authority before serialization through the sole
 * public property DTO boundary. Draft, rejected, archived or otherwise
 * non-public inventory can therefore never surface here.
 */
export async function listPublicInventoryForAgent(
  db: any,
  agentId: number,
  limit = 24,
): Promise<Array<ReturnType<typeof toPublicPropertyDetailDto>['property']>> {
  const directCandidates: Array<{ id: number }> = await db
    .select({ id: properties.id })
    .from(properties)
    .where(eq(properties.agentId, agentId))
    .orderBy(desc(properties.createdAt))
    .limit(60);

  const listingBackedCandidates: Array<{ id: number }> = await db
    .select({ id: properties.id })
    .from(properties)
    .innerJoin(listings, eq(properties.sourceListingId, listings.id))
    .where(eq(listings.agentId, agentId))
    .orderBy(desc(properties.createdAt))
    .limit(60);

  // Attribution can discover one property through both paths; insertion-ordered
  // deduplication keeps each public property exactly once with deterministic
  // ordering (newest-first within each attribution path, direct path first).
  const candidateIds = Array.from(
    new Set([...directCandidates, ...listingBackedCandidates].map(row => Number(row.id))),
  );
  if (candidateIds.length === 0) return [];

  const resolutions = await resolvePublicPropertyEligibilities(candidateIds);

  const cards: ReturnType<typeof toPublicPropertyDetailDto>['property'][] = [];
  for (const propertyId of candidateIds) {
    if (cards.length >= limit) break;
    const resolution = resolutions.get(propertyId);
    if (!resolution) continue;
    cards.push(toPublicPropertyDetailDto(resolution).property);
  }
  return cards;
}

export interface AgentPublicInventoryPageOptions {
  limit: number;
  cursor?: number;
  listingType?: 'sale' | 'rent';
  canonicalPlaceId?: string;
  sort: 'newest' | 'oldest';
}

/** Keyset pages over one attributed inventory; public eligibility remains the final authority. */
export async function pagePublicInventoryForAgent(
  db: MySql2Database<typeof canonicalSchema>,
  agentId: number,
  options: AgentPublicInventoryPageOptions,
) {
  const limit = Math.max(1, Math.min(24, options.limit));
  let memberIds: string[] | undefined;
  if (options.canonicalPlaceId) {
    const projection = await loadCanonicalPlaceSearchProjection(db, {
      placeIds: [options.canonicalPlaceId],
      includeProvinceMembers: true,
    });
    const execution = projection.executions.get(options.canonicalPlaceId);
    if (!execution || !projection.labels.has(options.canonicalPlaceId))
      return { items: [], nextCursor: null };
    memberIds = canonicalPlaceSearchMembers(execution, projection);
    if (!memberIds.length) return { items: [], nextCursor: null };
  }
  const cards: ReturnType<typeof toPublicPropertyDetailDto>['property'][] = [];
  let cursor = options.cursor;
  let lastScanned = cursor;
  // Bound eligibility work per request. A continuation can legitimately have no public rows.
  for (let batch = 0; batch < 10; batch += 1) {
    const candidates: Array<{ id: number }> = await db
      .select({ id: properties.id })
      .from(properties)
      .leftJoin(listings, eq(properties.sourceListingId, listings.id))
      .where(
        and(
          or(eq(properties.agentId, agentId), eq(listings.agentId, agentId)),
          cursor
            ? options.sort === 'oldest'
              ? gt(properties.id, cursor)
              : lt(properties.id, cursor)
            : undefined,
          options.listingType ? eq(properties.listingType, options.listingType) : undefined,
          memberIds ? inArray(properties.canonicalPlaceId, memberIds) : undefined,
        ),
      )
      .orderBy(options.sort === 'oldest' ? asc(properties.id) : desc(properties.id))
      .limit(60);
    if (!candidates.length) return { items: cards, nextCursor: null };
    const ids = candidates.map(row => Number(row.id));
    const resolutions = await resolvePublicPropertyEligibilities(ids);
    for (const id of ids) {
      const resolution = resolutions.get(id);
      if (resolution) {
        // Look ahead by one eligible property without skipping it on the next page.
        if (cards.length === limit) return { items: cards, nextCursor: lastScanned ?? null };
        cards.push(toPublicPropertyDetailDto(resolution).property);
      }
      lastScanned = id;
    }
    if (ids.length < 60) return { items: cards, nextCursor: null };
    cursor = lastScanned;
  }
  return { items: cards, nextCursor: lastScanned ?? null };
}

/** Locations are derived from eligible public inventory, never inferred from profile labels. */
export async function listPublicInventoryLocationsForAgent(
  db: MySql2Database<typeof canonicalSchema>,
  agentId: number,
) {
  const placeIds = new Set<string>();
  let cursor: number | undefined;
  for (;;) {
    const candidates: Array<{ id: number }> = await db
      .select({ id: properties.id })
      .from(properties)
      .leftJoin(listings, eq(properties.sourceListingId, listings.id))
      .where(
        and(
          or(eq(properties.agentId, agentId), eq(listings.agentId, agentId)),
          cursor ? lt(properties.id, cursor) : undefined,
        ),
      )
      .orderBy(desc(properties.id))
      .limit(60);
    if (!candidates.length) break;
    const resolutions = await resolvePublicPropertyEligibilities(
      candidates.map(row => Number(row.id)),
    );
    for (const resolution of resolutions.values()) {
      if (resolution.property.canonicalPlaceId) placeIds.add(resolution.property.canonicalPlaceId);
    }
    if (candidates.length < 60) break;
    cursor = Number(candidates[candidates.length - 1].id);
  }
  if (!placeIds.size) return [];
  const projection = await loadCanonicalPlaceSearchProjection(db, { placeIds: [...placeIds] });
  return [...placeIds]
    .flatMap(placeId => {
      const label = projection.labels.get(placeId);
      return label && projection.executions.has(placeId)
        ? [{ canonicalPlaceId: placeId, label: label.label }]
        : [];
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}
