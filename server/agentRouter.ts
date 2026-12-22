import { lockAgentReview, submissionChanges } from './services/agentProfileReview';
import { loadProfileIntents } from './services/agentProfileIntent';
import type { ProfileIntent } from '../shared/agentProfileIntent';
import { router } from './_core/trpc';
import { agentProcedure, publicProcedure } from './_core/trpc';
import { z } from 'zod';
import { archiveListing, getDb } from './db';
import { recordAgentOsEventForAgentId } from './services/agentOsEventService';
import {
  properties,
  listings,
  leads,
  showings,
  commissions,
  leadActivities,
  agents,
  propertyImages,
  users,
  notifications,
  analyticsEvents,
  landListingLinks,
} from '../drizzle/schema';
import {
  asc,
  eq,
  and,
  desc,
  gte,
  lte,
  sql,
  count,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
} from 'drizzle-orm';
import { TRPCError } from '@trpc/server';
import type { SQL } from 'drizzle-orm';
import { EmailService } from './_core/emailService';
import { resolveMediaDeliveryUrl } from './_core/mediaStorage';
import { nowAsDbTimestamp, toDbTimestampRequired } from './utils/dbTypeUtils';
import { requireUser } from './_core/requireUser';
import {
  buildAgentPublicSlug,
  findApprovedAgentIdBySlug,
  findApprovedAgentWebPresenceBySlug,
  listApprovedAgentsForDiscovery,
  listPublicInventoryForAgent,
  pagePublicInventoryForAgent,
  listPublicInventoryLocationsForAgent,
  resolveCanonicalAgentAreas,
} from './services/agentPublicProfileService';
import { recordAgentOsEvent } from './services/agentOsEventService';
import { listPublicVideosForAgent } from './services/agentPublicVideoService';
import {
  isTwoWayContactOutcome,
  leadStatusTimestamps,
  validateLeadTransition,
} from './services/leadTransitionService';
import {
  describeAgentOfferReadiness as describeOfferReadiness,
  getAgentLeadOfferReadiness as getAgentOfferReadiness,
  requireAgentLeadOfferReadiness as requireOfferReadiness,
} from './services/agentLeadOfferReadinessService';
import type { AgentOfferReadinessSummary } from './services/agentLeadOfferReadinessService';
import { logAudit } from './_core/auditLog';
import { getAgentEntitlementsForUserId } from './services/agentEntitlementService';
import {
  hasAgentLeadAccess,
  requireAgentLeadAccess,
  requireAgentLeadListAccess,
} from './services/agentLeadAccessGate';
import { loadAgentPresenceSummary } from './services/agentPresenceSummaryService';
import { agentOnboardingService } from './services/agentOnboardingService';
import { AgentCoverageAreaValidationError } from './services/agentCoverageAreaService';
import {
  AGENT_COVERAGE_AREA_MAX,
  CANONICAL_AGENT_COVERAGE_PLACE_ID_PATTERN,
  parseAgentCoverageAreas,
} from '../shared/agentCoverageArea';
import {
  COMMERCIAL_INVENTORY_MANAGEMENT_MESSAGE,
  isCommercialMarketingPropertyType,
} from '../shared/commercial-domain';
import {
  COMMERCIAL_LEAD_DEDICATED_WORKFLOW_MESSAGE,
  commercialLeadContextCandidateIds,
  loadCommercialLeadContext,
  loadCommercialLeadContexts,
} from './services/commercialLeadContextService';
import type { CommercialLeadOperationalContext } from './services/commercialLeadContextService';
import {
  serializeAgentLeadOfferReadiness,
  type AgentLeadOfferReadiness,
} from '../shared/agentLeadOfferReadiness';

import {
  getAgentInventorySchedulingOptions,
  resolvePropertiesForListings,
  resolvePropertyForListing,
} from './services/inventoryLinkResolver';
import {
  getLeadDeliverySnapshotsForLeadIds,
  publicStatusForDelivery,
} from './services/leadDeliveryService';
import { excludeLandFromGenericPublicProjection } from './services/landLaunchContainmentService';
import { resolveCurrentAgencyMembershipForAgent } from './services/agencyMembershipService';
type AgentShowingStatus = 'scheduled' | 'completed' | 'cancelled' | 'no_show';

type CanonicalAgentShowingStorageStatus = 'confirmed' | 'completed' | 'cancelled' | 'no_show';

export const __agentOfferReadinessTestHooks = {
  getAgentOfferReadiness,
};

function mapAgentShowingStatusToCanonical(
  status: AgentShowingStatus,
): CanonicalAgentShowingStorageStatus {
  return status === 'scheduled' ? 'confirmed' : status;
}

function mapCanonicalShowingStatusToAgent(status: unknown): AgentShowingStatus {
  switch (status) {
    case 'completed':
      return 'completed';
    case 'cancelled':
      return 'cancelled';
    case 'no_show':
      return 'no_show';
    default:
      return 'scheduled';
  }
}

// Pipeline stages for Kanban board
const PIPELINE_STAGES = ['new', 'contacted', 'viewing', 'offer', 'won', 'closed', 'lost'] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

// Notification types
const NOTIFICATION_TYPES = [
  'lead_assigned',
  'offer_received',
  'showing_scheduled',
  'system_alert',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
/** Notification types that carry lead or showing detail; hidden while locked. */
const LEAD_NOTIFICATION_TYPES = ['lead_assigned', 'showing_scheduled', 'offer_received'] as const;
const LIVE_AGENT_LISTING_STATUSES = ['available', 'published'] as const;
const TERMINAL_FOLLOW_UP_STATUSES = ['converted', 'closed', 'lost'] as const;

type AgentLeadWorkspace = {
  agent: typeof agents.$inferSelect;
  currentAgencyId: number | null;
};

type AgentWorkspaceProfile = {
  agent: typeof agents.$inferSelect | null;
  currentAgencyId: number | null;
};

type AgentLeadDatabase = NonNullable<Awaited<ReturnType<typeof getDb>>>;

/**
 * Resolve the agent profile and its current agency authority. A retained
 * profile affiliation is historical context only; any agency workspace must
 * resolve a current canonical membership before it can expose or mutate work.
 * A missing profile remains valid for the small number of onboarding paths
 * that operate on user-owned preparation data alone.
 */
async function resolveAgentWorkspaceProfile(
  db: AgentLeadDatabase,
  userId: number,
  membershipErrorMessage = 'A current agency membership is required to access this agency workspace.',
): Promise<AgentWorkspaceProfile> {
  const [agent] = await db.select().from(agents).where(eq(agents.userId, userId)).limit(1);

  if (!agent) return { agent: null, currentAgencyId: null };

  const membership = await resolveCurrentAgencyMembershipForAgent(db, Number(agent.id));
  if (agent.agencyId && !membership) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: membershipErrorMessage,
    });
  }

  return {
    agent,
    currentAgencyId: membership ? Number(membership.agencyId) : null,
  };
}

/**
 * Lead custody additionally requires an approved agent profile. Commercial
 * access determines whether new marketplace opportunities can arrive; it does
 * not determine whether the agent can work leads already routed to them.
 */
async function requireAgentLeadWorkspace(
  db: AgentLeadDatabase,
  userId: number,
): Promise<AgentLeadWorkspace> {
  const workspace = await resolveAgentWorkspaceProfile(
    db,
    userId,
    'A current agency membership is required to access agency lead custody.',
  );
  if (!workspace.agent || workspace.agent.status !== 'approved') {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Agent profile not found' });
  }

  return { agent: workspace.agent, currentAgencyId: workspace.currentAgencyId };
}

function buildAgentLeadCustodyConditions(workspace: AgentLeadWorkspace): SQL[] {
  const conditions: SQL[] = [eq(leads.agentId, workspace.agent.id)];
  if (workspace.currentAgencyId) {
    // A member can retain independently-originated custody, but may only see
    // agency custody for their single current canonical affiliation.
    conditions.push(or(isNull(leads.agencyId), eq(leads.agencyId, workspace.currentAgencyId))!);
  } else {
    conditions.push(isNull(leads.agencyId));
  }
  return conditions;
}

async function requireAgentCustodiedLead(
  db: AgentLeadDatabase,
  userId: number,
  leadId: number,
): Promise<{ workspace: AgentLeadWorkspace; lead: typeof leads.$inferSelect }> {
  const workspace = await requireAgentLeadWorkspace(db, userId);
  const [lead] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, leadId), ...buildAgentLeadCustodyConditions(workspace)))
    .limit(1);

  if (!lead) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Lead not found or unauthorized' });
  }

  return { workspace, lead };
}

// The activity holds the full note. The next-action field is VARCHAR(255).
function followUpSummary(note: string) {
  const characters = Array.from(note);
  return characters.length <= 255 ? note : characters.slice(0, 254).join('') + '…';
}

function rejectGenericCommercialPropertyWorkflow(propertyType: unknown): void {
  if (!isCommercialMarketingPropertyType(propertyType)) return;
  throw new TRPCError({
    code: 'BAD_REQUEST',
    message: COMMERCIAL_INVENTORY_MANAGEMENT_MESSAGE,
  });
}

function parseTextList(value?: string | null) {
  if (!value) return [];
  return value
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
}

function stringifyTextList(values?: string[]) {
  if (!values || values.length === 0) return null;
  return values
    .map(item => item.trim())
    .filter(Boolean)
    .join(', ');
}

function buildAgentInventoryConditions(userId: number, agentId: number | null, status?: string) {
  const conditions: SQL[] = [
    agentId
      ? or(eq(properties.agentId, agentId), eq(properties.ownerId, userId))!
      : eq(properties.ownerId, userId),
  ];

  if (status && status !== 'all') {
    if (status === 'active') {
      conditions.push(inArray(properties.status, [...LIVE_AGENT_LISTING_STATUSES]));
    } else {
      conditions.push(eq(properties.status, status as any));
    }
  }

  return conditions;
}

async function requireAgentPropertyMutationTarget(
  database: any,
  propertyId: number,
  userId: number,
) {
  const workspace = await resolveAgentWorkspaceProfile(database, userId);
  const [property] = await database
    .select()
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);

  if (!property) {
    throw new Error('Property not found');
  }

  const isOwner = property.ownerId === userId;
  const isAgent = Boolean(
    workspace.agent && property.agentId && Number(property.agentId) === Number(workspace.agent.id),
  );
  if (!isOwner && !isAgent) {
    throw new Error('Not authorized to mutate this property');
  }
  rejectGenericCommercialPropertyWorkflow(property.propertyType);

  const sourceListingId =
    property.sourceListingId == null ? null : Number(property.sourceListingId);
  if (sourceListingId == null) {
    return { property, sourceListingId: null as number | null };
  }

  const [sourceListing] = await database
    .select({
      id: listings.id,
      ownerId: listings.ownerId,
      agentId: listings.agentId,
      propertyType: listings.propertyType,
    })
    .from(listings)
    .where(eq(listings.id, sourceListingId))
    .limit(1);

  if (!sourceListing) {
    throw new Error('Listing-backed property is missing its source listing');
  }

  const [sourceAgent] = sourceListing.agentId
    ? await database
        .select({ id: agents.id })
        .from(agents)
        .where(and(eq(agents.id, sourceListing.agentId), eq(agents.userId, userId)))
        .limit(1)
    : [];

  if (sourceListing.ownerId !== userId && !sourceAgent) {
    throw new Error('Not authorized to mutate the source listing for this property');
  }
  rejectGenericCommercialPropertyWorkflow(sourceListing.propertyType);

  return { property, sourceListingId };
}

function parseSocialLinks(value?: string | null) {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function splitDisplayName(displayName: string) {
  const trimmed = displayName.trim();
  const [firstName, ...rest] = trimmed.split(/\s+/);
  return {
    firstName: firstName || trimmed,
    lastName: rest.join(' '),
  };
}

function toAgentOnboardingResponse(agentRecord: typeof agents.$inferSelect | null) {
  if (!agentRecord) return null;

  return {
    ...agentRecord,
    specializations: parseTextList(agentRecord.specialization),
    propertyTypes: parseTextList(agentRecord.propertyTypes),
    areasServed: parseAgentCoverageAreas(agentRecord.areasServed),
    languages: parseTextList(agentRecord.languages),
    socialLinks: parseSocialLinks(agentRecord.socialLinks),
  };
}

type RawAgentShowingRow = {
  id: number | string;
  listingId?: number | string | null;
  propertyId?: number | string | null;
  leadId?: number | string | null;
  agentId?: number | string | null;
  scheduledAt?: string | Date | null;
  visitorName?: string | null;
  status?: string | null;
  notes?: string | null;
  feedback?: string | null;
  createdAt?: string | Date | null;
  updatedAt?: string | Date | null;
};

type AgentShowingProperty = {
  id: number;
  listingId?: number | null;
  propertyId?: number | null;
  title: string;
  address?: string | null;
  city?: string | null;
};

type AgentShowingClient = {
  name: string;
  email?: string | null;
  phone?: string | null;
};

type AgentShowingRecord = {
  id: number;
  listingId: number | null;
  propertyId: number | null;
  leadId: number | null;
  agentId: number | null;
  scheduledAt: string | Date | null;
  status: AgentShowingStatus;
  notes: string | null;
  createdAt: string | Date | null;
  updatedAt: string | Date | null;
  property: AgentShowingProperty | null;
  client: AgentShowingClient | null;
};

function normalizeDbRows(result: any): Array<Record<string, unknown>> {
  if (Array.isArray(result)) {
    if (result.length > 0 && Array.isArray(result[0])) {
      return result[0] as Array<Record<string, unknown>>;
    }
    if (result.length > 0 && typeof result[0] === 'object') {
      return result as Array<Record<string, unknown>>;
    }
  }
  if (result && Array.isArray(result.rows)) {
    return result.rows as Array<Record<string, unknown>>;
  }
  return [];
}

function readCountValue(result: any): number {
  const row = normalizeDbRows(result)[0] || {};
  const value =
    row.count_value ??
    row.count ??
    row.COUNT ??
    row['COUNT(*)'] ??
    row['COUNT(1)'] ??
    Object.values(row)[0];
  const countValue = Number(value ?? 0);
  return Number.isFinite(countValue) ? countValue : 0;
}

function normalizeAgentShowingRow(row: RawAgentShowingRow): AgentShowingRecord {
  return {
    id: Number(row.id),
    listingId: row.listingId == null ? null : Number(row.listingId),
    propertyId: row.propertyId == null ? null : Number(row.propertyId),
    leadId: row.leadId == null ? null : Number(row.leadId),
    agentId: row.agentId == null ? null : Number(row.agentId),
    scheduledAt: row.scheduledAt ?? null,
    status: mapCanonicalShowingStatusToAgent(row.status),
    notes: row.notes ?? row.feedback ?? null,
    createdAt: row.createdAt ?? null,
    updatedAt: row.updatedAt ?? null,
    property: null,
    // Linked clients are resolved only through the current agent's CRM custody.
    client: row.leadId == null && row.visitorName ? { name: row.visitorName } : null,
  };
}

async function countAgentShowingsInRange(params: {
  db: any;
  agentId: number;
  startIso: string;
  endIso: string;
}) {
  const result = await params.db.execute(sql`
    SELECT COUNT(*) AS count_value
    FROM showings
    WHERE agentId = ${params.agentId}
      AND scheduledAt >= ${toDbTimestampRequired(new Date(params.startIso))}
      AND scheduledAt < ${toDbTimestampRequired(new Date(params.endIso))}
  `);

  return readCountValue(result);
}

async function listAgentShowings(params: {
  db: any;
  agentId: number;
  startDate?: string;
  endDate?: string;
  status?: 'all' | AgentShowingStatus;
}): Promise<AgentShowingRecord[]> {
  const startCondition = params.startDate
    ? sql` AND scheduledAt >= ${toDbTimestampRequired(new Date(params.startDate))}`
    : sql``;
  const endCondition = params.endDate
    ? sql` AND scheduledAt <= ${toDbTimestampRequired(new Date(params.endDate))}`
    : sql``;
  const statusValue =
    params.status && params.status !== 'all'
      ? mapAgentShowingStatusToCanonical(params.status)
      : null;
  const statusCondition = statusValue ? sql` AND status = ${statusValue}` : sql``;

  const result = await params.db.execute(sql`
    SELECT
      id,
      listingId,
      propertyId,
      leadId,
      agentId,
      visitorName,
      scheduledAt,
      status,
      notes,
      feedback,
      createdAt,
      updatedAt
    FROM showings
    WHERE agentId = ${params.agentId}
    ${startCondition}
    ${endCondition}
    ${statusCondition}
    ORDER BY scheduledAt
  `);

  return normalizeDbRows(result).map(row => normalizeAgentShowingRow(row as RawAgentShowingRow));
}

/**
 * Agent Router - Dashboard and CRM functionality for agents
 */
const EMPTY_PIPELINE = (): Record<PipelineStage, never[]> => ({
  new: [],
  contacted: [],
  viewing: [],
  offer: [],
  won: [],
  closed: [],
  lost: [],
});

/** Lead and showing mutations and detail reads: unpaid independent agents are refused server-side. List endpoints return empty instead. */
const agentLeadProcedure = agentProcedure.use(async ({ ctx, next }) => {
  await requireAgentLeadAccess(ctx);
  return next();
});

export const agentRouter = router({
  list: publicProcedure.query(async () => {
    const db = await getDb();

    return listApprovedAgentsForDiscovery(db);
  }),

  getPublicProfileBySlug: publicProcedure
    .input(z.object({ slug: z.string().min(3) }))
    .query(async ({ input }) => {
      const db = await getDb();

      const profile = await findApprovedAgentWebPresenceBySlug(db, input.slug);
      if (!profile) return null;

      const canonicalAreas = await resolveCanonicalAgentAreas(db, profile.areasServed);

      return {
        ...profile,
        canonicalAreas,
      };
    }),

  getPublicInventoryForAgent: publicProcedure
    .input(z.object({ slug: z.string().min(3) }))
    .query(async ({ input }) => {
      const db = await getDb();

      const agentId = await findApprovedAgentIdBySlug(db, input.slug);
      if (!agentId) return [];

      return listPublicInventoryForAgent(db, agentId);
    }),

  getPublicInventoryPageForAgent: publicProcedure
    .input(
      z
        .object({
          slug: z.string().min(3),
          limit: z.number().int().min(1).max(24).default(6),
          cursor: z.number().int().positive().optional(),
          listingType: z.enum(['sale', 'rent']).optional(),
          canonicalPlaceId: z
            .string()
            .regex(/^pl-place-01-[0-9a-f]{24}$/)
            .optional(),
          sort: z.enum(['newest', 'oldest']).default('newest'),
        })
        .strict(),
    )
    .query(async ({ input }) => {
      const db = await getDb();
      const agentId = await findApprovedAgentIdBySlug(db, input.slug);
      if (!agentId) return { items: [], nextCursor: null };
      return pagePublicInventoryForAgent(db, agentId, input);
    }),

  getPublicInventoryLocationsForAgent: publicProcedure
    .input(z.object({ slug: z.string().min(3) }).strict())
    .query(async ({ input }) => {
      const db = await getDb();
      const agentId = await findApprovedAgentIdBySlug(db, input.slug);
      return agentId ? listPublicInventoryLocationsForAgent(db, agentId) : [];
    }),

  getPublicVideosForAgent: publicProcedure
    .input(
      z
        .object({
          slug: z.string().min(3),
          limit: z.number().int().min(1).max(12).default(6),
          cursor: z.number().int().positive().optional(),
          // tRPC adds this field to forward infinite-query requests.
          direction: z.literal('forward').optional(),
        })
        .strict(),
    )
    .query(async ({ input }) => {
      const db = await getDb();
      const agentId = await findApprovedAgentIdBySlug(db, input.slug);
      return agentId
        ? listPublicVideosForAgent(db, agentId, input)
        : { items: [], nextCursor: null };
    }),

  getPublicProfileRouteById: publicProcedure
    .input(z.object({ agentId: z.number().int().positive() }))
    .query(async ({ input }) => {
      const db = await getDb();

      const [record] = await db
        .select({
          id: agents.id,
          slug: agents.slug,
          displayName: agents.displayName,
          firstName: agents.firstName,
          lastName: agents.lastName,
        })
        .from(agents)
        .where(and(eq(agents.id, input.agentId), eq(agents.status, 'approved')))
        .limit(1);

      if (!record) return null;

      return {
        slug: buildAgentPublicSlug(record),
      };
    }),

  /**
   * Get agent's dashboard KPIs
   */
  getDashboardStats: agentProcedure.query(
    async ({
      ctx,
    }): Promise<{
      activeListings: number;
      newLeadsThisWeek: number;
      showingsToday: number;
      commissionsPending: number;
    }> => {
      const db = await getDb();
      const userId = requireUser(ctx).id;
      const workspace = await resolveAgentWorkspaceProfile(db, userId);
      const agentRecord = workspace.agent?.status === 'approved' ? workspace.agent : null;
      const agentId = agentRecord?.id ?? null;
      // Lead-derived figures are zeroed while Launch Access is not current.
      const leadsUnlocked = await hasAgentLeadAccess(requireUser(ctx));
      const leadWorkspace =
        agentRecord && leadsUnlocked
          ? { agent: agentRecord, currentAgencyId: workspace.currentAgencyId }
          : null;

      const todayDate = new Date();
      todayDate.setHours(0, 0, 0, 0);
      const tomorrowDate = new Date(todayDate);
      tomorrowDate.setDate(tomorrowDate.getDate() + 1);

      const today = todayDate.toISOString();
      const tomorrow = tomorrowDate.toISOString();
      const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

      const [activeListingsResult] = await db
        .select({ count: count() })
        .from(properties)
        .where(and(...buildAgentInventoryConditions(userId, agentId, 'active')));

      let newLeadsResult: { count: number } | undefined;
      let pendingCommissionsResult: { total: number | null } | undefined;
      let showingsTodayCount = 0;

      if (leadWorkspace) {
        [newLeadsResult] = await db
          .select({ count: count() })
          .from(leads)
          .where(
            and(...buildAgentLeadCustodyConditions(leadWorkspace), gte(leads.createdAt, weekAgo)),
          );
      }

      if (agentId && leadsUnlocked) {
        showingsTodayCount = await countAgentShowingsInRange({
          db,
          agentId,
          startIso: today,
          endIso: tomorrow,
        });

        [pendingCommissionsResult] = await db
          .select({
            total: sql<number>`SUM(${commissions.amount})`,
          })
          .from(commissions)
          .where(and(eq(commissions.agentId, agentId), eq(commissions.status, 'pending')));
      }

      return {
        activeListings: activeListingsResult?.count || 0,
        newLeadsThisWeek: newLeadsResult?.count || 0,
        showingsToday: showingsTodayCount,
        commissionsPending: Number(pendingCommissionsResult?.total || 0),
      };
    },
  ),

  /**
   * Operational contact summary for the signed-in agent. Outreach attempts and
   * two-way connections are measured separately so an unanswered call does not
   * appear as a connected buyer.
   */
  getLeadResponseSummary: agentLeadProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    requireUser(ctx);

    const emptySummary = {
      windowDays: 30,
      totalLeads: 0,
      outreachAttemptedLeads: 0,
      awaitingFirstOutreach: 0,
      medianHoursToFirstOutreach: null as number | null,
      connectedLeads: 0,
      awaitingTwoWayConnection: 0,
      medianHoursToConnection: null as number | null,
    };

    const [agentRecord] = await db
      .select()
      .from(agents)
      .where(and(eq(agents.userId, requireUser(ctx).id), eq(agents.status, 'approved')))
      .limit(1);
    if (!agentRecord) return emptySummary;

    const membership = await resolveCurrentAgencyMembershipForAgent(db, Number(agentRecord.id));
    if (agentRecord.agencyId && !membership) return emptySummary;
    const leadWorkspace: AgentLeadWorkspace = {
      agent: agentRecord,
      currentAgencyId: membership ? Number(membership.agencyId) : null,
    };

    const sinceIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const rows = await db
      .select({
        id: leads.id,
        status: leads.status,
        createdAt: leads.createdAt,
        firstRespondedAt: leads.firstRespondedAt,
      })
      .from(leads)
      .where(
        and(...buildAgentLeadCustodyConditions(leadWorkspace), gte(leads.createdAt, sinceIso)),
      );

    const leadIds = rows.map(row => Number(row.id));
    const firstAttemptRows = leadIds.length
      ? await db
          .select({
            leadId: leadActivities.leadId,
            firstAttemptAt: sql<string>`MIN(${leadActivities.createdAt})`,
          })
          .from(leadActivities)
          .where(
            and(
              inArray(leadActivities.leadId, leadIds),
              eq(leadActivities.type, 'contact_attempt'),
            ),
          )
          .groupBy(leadActivities.leadId)
      : [];
    const firstAttemptByLead = new Map(
      firstAttemptRows.map(row => [Number(row.leadId), row.firstAttemptAt]),
    );
    const activeStatuses = new Set([
      'new',
      'contacted',
      'qualified',
      'viewing_scheduled',
      'offer_sent',
    ]);
    const outreachHours = rows
      .map(row => {
        const attemptAt = firstAttemptByLead.get(Number(row.id));
        // A manual move to a connected stage can predate structured activity
        // history. Keep that recorded connection as the fallback evidence.
        const firstOutreachAt = [attemptAt, row.firstRespondedAt]
          .filter(Boolean)
          .map(String)
          .sort((left, right) => new Date(left).getTime() - new Date(right).getTime())[0];
        return firstOutreachAt
          ? Math.max(
              0,
              (new Date(firstOutreachAt).getTime() - new Date(row.createdAt).getTime()) /
                (60 * 60 * 1000),
            )
          : null;
      })
      .filter((hours): hours is number => hours !== null)
      .sort((left, right) => left - right);

    const connectionHours = rows
      .filter(row => Boolean(row.firstRespondedAt))
      .map(row => {
        const created = new Date(row.createdAt).getTime();
        const responded = new Date(row.firstRespondedAt as string).getTime();
        return Math.max(0, (responded - created) / (60 * 60 * 1000));
      })
      .sort((left, right) => left - right);

    const median = (values: number[]) =>
      values.length > 0
        ? Math.round(values[Math.floor((values.length - 1) / 2)] * 10) / 10
        : null;

    return {
      windowDays: 30,
      totalLeads: rows.length,
      outreachAttemptedLeads: outreachHours.length,
      awaitingFirstOutreach: rows.filter(
        row =>
          activeStatuses.has(String(row.status)) &&
          !firstAttemptByLead.has(Number(row.id)) &&
          !row.firstRespondedAt,
      ).length,
      medianHoursToFirstOutreach: median(outreachHours),
      connectedLeads: connectionHours.length,
      awaitingTwoWayConnection: rows.filter(
        row => activeStatuses.has(String(row.status)) && !row.firstRespondedAt,
      ).length,
      medianHoursToConnection: median(connectionHours),
    };
  }),

  getActivationMilestones: agentProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    const userId = requireUser(ctx).id;
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const milestoneEvents = [
      'agent_profile_completed',
      'agent_profile_published',
      'agent_listing_created',
      'agent_listing_live',
      'agent_lead_received',
      'agent_lead_stage_updated',
      'agent_crm_action_logged',
      'agent_showing_booked',
      'agent_showing_updated',
      'agent_showing_completed',
      'agent_dashboard_viewed',
      'agent_analytics_viewed',
    ] as const;

    const events = await db
      .select({
        eventType: analyticsEvents.eventType,
        createdAt: analyticsEvents.createdAt,
      })
      .from(analyticsEvents)
      .where(
        and(
          eq(analyticsEvents.userId, userId),
          inArray(analyticsEvents.eventType, milestoneEvents),
        ),
      )
      .orderBy(desc(analyticsEvents.createdAt));

    const firstSeen: Record<string, string | null> = {};
    for (const event of milestoneEvents) {
      firstSeen[event] = null;
    }

    [...events].reverse().forEach(event => {
      if (event.eventType in firstSeen) {
        firstSeen[event.eventType] = event.createdAt;
      }
    });

    const weeklyEvents = events.filter(event => event.createdAt >= weekAgo);
    const weeklyEventTypes = new Set(weeklyEvents.map(event => event.eventType));

    return {
      milestones: firstSeen,
      weeklyActive: {
        core:
          weeklyEventTypes.has('agent_listing_created') ||
          weeklyEventTypes.has('agent_lead_received') ||
          weeklyEventTypes.has('agent_crm_action_logged') ||
          weeklyEventTypes.has('agent_showing_completed') ||
          weeklyEventTypes.has('agent_showing_updated'),
        crm:
          weeklyEventTypes.has('agent_lead_received') ||
          weeklyEventTypes.has('agent_lead_stage_updated') ||
          weeklyEventTypes.has('agent_crm_action_logged'),
        scheduling:
          weeklyEventTypes.has('agent_showing_booked') ||
          weeklyEventTypes.has('agent_showing_updated') ||
          weeklyEventTypes.has('agent_showing_completed'),
        qualified:
          (weeklyEventTypes.has('agent_lead_received') ||
            weeklyEventTypes.has('agent_lead_stage_updated') ||
            weeklyEventTypes.has('agent_crm_action_logged')) &&
          (weeklyEventTypes.has('agent_showing_booked') ||
            weeklyEventTypes.has('agent_showing_updated') ||
            weeklyEventTypes.has('agent_showing_completed')),
      },
    };
  }),

  getPresenceSummary: agentProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) {
      throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
    }
    const userId = requireUser(ctx).id;
    return loadAgentPresenceSummary(db, userId);
  }),

  recordSurfaceView: agentProcedure
    .input(z.object({ surface: z.enum(['dashboard', 'analytics']) }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }
      const [agent] = await db
        .select({ id: agents.id })
        .from(agents)
        .where(eq(agents.userId, requireUser(ctx).id))
        .limit(1);
      if (!agent?.id) return { recorded: false };

      await recordAgentOsEventForAgentId({
        agentId: agent.id,
        eventType:
          input.surface === 'dashboard' ? 'agent_dashboard_viewed' : 'agent_analytics_viewed',
      });
      return { recorded: true };
    }),

  /**
   * Get leads pipeline for Kanban board
   */
  getLeadsPipeline: agentProcedure
    .input(
      z.object({
        filters: z
          .object({
            propertyId: z.number().optional(),
            source: z.string().optional(),
            dateRange: z
              .object({
                start: z.string().optional(),
                end: z.string().optional(),
              })
              .optional(),
          })
          .optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      // Locked agents see an empty list (not an error); mutations and detail reads still refuse.
      if (!(await requireAgentLeadListAccess(requireUser(ctx)))) return EMPTY_PIPELINE();
      const db = await getDb();

      const workspace = await requireAgentLeadWorkspace(db, requireUser(ctx).id);

      // Build conditions from durable custody and canonical membership.
      const conditions: SQL[] = buildAgentLeadCustodyConditions(workspace);

      if (input.filters?.propertyId) {
        conditions.push(eq(leads.propertyId, input.filters.propertyId));
      }

      if (input.filters?.source) {
        conditions.push(
          or(eq(leads.source, input.filters.source), eq(leads.leadSource, input.filters.source))!,
        );
      }

      if (input.filters?.dateRange?.start) {
        conditions.push(
          gte(leads.createdAt, new Date(input.filters.dateRange.start).toISOString()),
        );
      }

      if (input.filters?.dateRange?.end) {
        conditions.push(lte(leads.createdAt, new Date(input.filters.dateRange.end).toISOString()));
      }

      // Get all leads for this agent
      const leadsList = await db
        .select({
          lead: leads,
          property: properties,
          landListing: {
            id: listings.id,
            slug: listings.slug,
            title: listings.title,
            city: listings.city,
            askingPrice: listings.askingPrice,
          },
          landLinkId: landListingLinks.id,
        })
        .from(leads)
        .leftJoin(properties, eq(leads.propertyId, properties.id))
        // Land enquiries carry the Land listing in the existing leads.listingId column.
        .leftJoin(listings, eq(leads.listingId, listings.id))
        .leftJoin(
          landListingLinks,
          and(eq(landListingLinks.listingId, listings.id), eq(landListingLinks.linkStatus, 'active')),
        )
        .where(and(...conditions))
        .orderBy(desc(leads.createdAt));

      // Commercial enquiries intentionally have no generic `properties`
      // projection. Rehydrate their immutable Asset → Space → Availability
      // handoff context from the dedicated authority for the CRM surface.
      const commercialContexts = await loadCommercialLeadContexts(
        db,
        commercialLeadContextCandidateIds(leadsList.map(({ lead }) => lead)),
      );
      const profileIntents = await loadProfileIntents(db, leadsList.map(({ lead }) => lead));
      const deliverySnapshots = await getLeadDeliverySnapshotsForLeadIds({
        database: db,
        leadIds: leadsList.map(({ lead }) => lead.id),
      });

      // Define Output Type
      interface LeadPipelineItem {
        profileIntent?: ProfileIntent;
        id: number;
        name: string;
        email: string;
        phone: string | null;
        message: string | null;
        status: string;
        source: string;
        consent: {
          capturedAt: string | null;
          version: string | null;
          source: string | null;
        };
        delivery: {
          status: string;
          attempts: unknown;
          lastAttemptAt: string | null;
          lastError: string | null;
        };
        notes: string | null;
        nextFollowUp: string | Date | null;
        nextAction: string | null;
        createdAt: string | Date;
        property: {
          id: number;
          title: string;
          city: string;
          price: number;
          listingType: typeof properties.$inferSelect.listingType;
        } | null;
        land: { listingId: number; title: string; city: string | null; price: number; href: string } | null;
        commercial: CommercialLeadOperationalContext | null;
      }

      // Group by pipeline stage
      const pipeline: Record<PipelineStage, LeadPipelineItem[]> = {
        new: [],
        contacted: [],
        viewing: [],
        offer: [],
        won: [],
        closed: [],
        lost: [],
      };

      leadsList.forEach(({ lead, property, landListing, landLinkId }) => {
        const deliverySnapshot = deliverySnapshots.get(lead.id);
        const currentDelivery = deliverySnapshot?.current || null;
        const latestAttempt =
          deliverySnapshot?.attempts[deliverySnapshot.attempts.length - 1] || null;
        // Map lead status to pipeline stage
        let stage: PipelineStage = 'new';
        switch (lead.status) {
          case 'new':
            stage = 'new';
            break;
          case 'contacted':
          case 'qualified':
            stage = 'contacted';
            break;
          case 'viewing_scheduled':
            stage = 'viewing';
            break;
          case 'offer_sent':
            stage = 'offer';
            break;
          case 'converted':
            stage = 'won';
            break;
          case 'closed':
            stage = 'closed';
            break;
          case 'lost':
            stage = 'lost';
            break;
          default:
            stage = 'new';
        }

        pipeline[stage].push({
          id: lead.id,
          name: lead.name,
          email: lead.email,
          phone: lead.phone,
          message: lead.message,
          status: lead.status,
          profileIntent: profileIntents.get(lead.id),
          source: lead.leadSource || lead.source || 'web',
          consent: {
            capturedAt: lead.consentCapturedAt || null,
            version: lead.consentVersion || null,
            source: lead.consentSource || null,
          },
          delivery: {
            status: currentDelivery
              ? publicStatusForDelivery(currentDelivery)
              : lead.deliveryStatus,
            attempts: deliverySnapshot?.attempts || [],
            lastAttemptAt: latestAttempt?.attemptedAt || lead.deliveryLastAttemptAt || null,
            lastError: latestAttempt?.lastError || lead.deliveryLastError || null,
          },
          notes: lead.notes,
          nextFollowUp: lead.nextFollowUp,
          nextAction: lead.nextAction,
          createdAt: lead.createdAt || new Date(),
          property: property
            ? {
                id: property.id,
                title: property.title,
                city: property.city,
                price: Number(property.price),
                listingType: property.listingType,
              }
            : null,
          land:
            !property && landLinkId && landListing?.id
              ? {
                  listingId: landListing.id,
                  title: landListing.title,
                  city: landListing.city ?? null,
                  price: Number(landListing.askingPrice ?? 0),
                  href: `/land/${landListing.slug}`,
                }
              : null,
          commercial: commercialContexts.get(lead.id) || null,
        });
      });

      return pipeline;
    }),

  /**
   * Move lead to different pipeline stage
   */
  moveLeadToStage: agentLeadProcedure
    .input(
      z.object({
        leadId: z.number(),
        targetStage: z.enum(['new', 'contacted', 'viewing', 'offer', 'won', 'closed', 'lost']),
        notes: z.string().optional(),
        lostReason: z.string().trim().max(1000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
      const db = await getDb();

      const { workspace, lead } = await requireAgentCustodiedLead(
        db,
        requireUser(ctx).id,
        input.leadId,
      );
      const agentRecord = workspace.agent;

      // Map pipeline stage to lead status
      let newStatus = 'new';
      switch (input.targetStage) {
        case 'new':
          newStatus = 'new';
          break;
        case 'contacted':
          newStatus = 'contacted';
          break;
        case 'viewing':
          newStatus = 'viewing_scheduled';
          break;
        case 'offer':
          newStatus = 'offer_sent';
          break;
        case 'won':
          newStatus = 'converted';
          break;
        case 'closed':
          newStatus = 'closed';
          break;
        case 'lost':
          newStatus = 'lost';
          break;
      }

      const needsOfferReadiness =
        newStatus !== lead.status &&
        (newStatus === 'offer_sent' || (newStatus === 'converted' && lead.status !== 'offer_sent'));
      const offerReadiness = needsOfferReadiness ? await requireOfferReadiness(db, lead) : null;

      validateLeadTransition(lead, newStatus as any, {
        lostReason: input.lostReason,
        qualificationConfirmed: Boolean(offerReadiness?.readiness.affordabilityConfirmed),
      });
      const now = nowAsDbTimestamp();

      await db
        .update(leads)
        .set({
          status: newStatus,
          updatedAt: now,
          ...leadStatusTimestamps(lead, newStatus as any, now, { lostReason: input.lostReason }),
        })
        .where(and(eq(leads.id, input.leadId), ...buildAgentLeadCustodyConditions(workspace)));

      await logAudit({
        userId: requireUser(ctx).id,
        action: 'agent.lead_stage_move',
        targetType: 'lead',
        targetId: input.leadId,
        metadata: {
          previousStatus: lead.status,
          nextStatus: newStatus,
          lostReason: input.lostReason,
          agentId: agentRecord.id,
        },
        req: ctx.req,
      });

      // Log activity
      await db.insert(leadActivities).values({
        leadId: input.leadId,
        userId: requireUser(ctx).id,
        type: 'status_change',
        description: input.notes || `Moved to ${input.targetStage} stage`,
      });

      // Create notification for lead assignment changes
      await db.insert(notifications).values({
        userId: requireUser(ctx).id,
        type: 'lead_assigned',
        title: 'Lead Status Updated',
        content: `Lead "${lead.name}" moved to ${input.targetStage} stage`,
        data: JSON.stringify({ leadId: input.leadId, newStage: input.targetStage }),
        isRead: 0,
      });

      await recordAgentOsEvent({
        userId: requireUser(ctx).id,
        eventType: 'agent_lead_stage_updated',
        eventData: {
          leadId: input.leadId,
          targetStage: input.targetStage,
          leadStatus: newStatus,
        },
        req: ctx.req,
        requestId: ctx.requestId,
      });

      return { success: true };
    }),

  /**
   * Get agent's listings with images
   * Get agent's listings
   */
  getMyListings: agentProcedure
    .input(
      z.object({
        status: z.string().optional(),
        limit: z.number().default(50),
      }),
    )
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      const user = requireUser(ctx);
      const workspace = await resolveAgentWorkspaceProfile(db, user.id);

      // Build conditions - use agentId if profile exists, otherwise use ownerId
      const conditions = buildAgentInventoryConditions(
        user.id,
        workspace.agent?.id ?? null,
        input.status,
      );
      conditions.push(excludeLandFromGenericPublicProjection());

      const listings = await db
        .select()
        .from(properties)
        .where(and(...conditions))
        .orderBy(desc(properties.createdAt))
        .limit(input.limit);

      // Fetch primary images
      const genericProperties = listings.filter(
        property => !isCommercialMarketingPropertyType(property.propertyType),
      );

      const listingsWithImages = await Promise.all(
        genericProperties.map(async property => {
          const images = await db
            .select()
            .from(propertyImages)
            .where(eq(propertyImages.propertyId, property.id))
            .orderBy(desc(propertyImages.isPrimary), asc(propertyImages.displayOrder))
            .limit(1);

          const primaryImage =
            images.length > 0 ? resolveMediaDeliveryUrl(images[0].imageUrl) : null;

          return {
            ...property,
            primaryImage,
            imageCount: 0, // TODO: Get actual count
            enquiries: property.enquiries || 0,
          };
        }),
      );

      return listingsWithImages;
    }),

  getShowingListingOptions: agentProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    const userId = requireUser(ctx).id;
    const workspace = await resolveAgentWorkspaceProfile(db, userId);

    return getAgentInventorySchedulingOptions(db, userId, workspace.agent?.id ?? null);
  }),

  /**
   * Archive property
   */
  archiveProperty: agentProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
      const db = await getDb();

      const { sourceListingId } = await requireAgentPropertyMutationTarget(
        db,
        input.id,
        requireUser(ctx).id,
      );

      if (sourceListingId != null) {
        await archiveListing(sourceListingId);
        return { success: true };
      }

      await db.update(properties).set({ status: 'archived' }).where(eq(properties.id, input.id));
      return { success: true };
    }),

  /**
   * Delete property
   */
  deleteProperty: agentProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
      const db = await getDb();

      const { sourceListingId } = await requireAgentPropertyMutationTarget(
        db,
        input.id,
        requireUser(ctx).id,
      );

      if (sourceListingId != null) {
        // A listing-backed property is a public projection. Preserve the
        // source listing and durable history by archiving through its owner.
        await archiveListing(sourceListingId);
        return { success: true };
      }

      await db.delete(properties).where(eq(properties.id, input.id));
      return { success: true };
    }),

  /**
   * Create agent profile
   */
  createProfile: agentProcedure
    .input(
      z.object({
        displayName: z.string().min(2).max(100),
        phone: z.string().min(10).max(20),
        bio: z.string().max(1000).optional(),
        profilePhoto: z.string().optional(),
        licenseNumber: z.string().optional(),
        specializations: z.array(z.string()).optional(),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean; agentId: number }> => {
      const db = await getDb();

      // Check if agent profile already exists
      const [existing] = await db
        .select()
        .from(agents)
        .where(eq(agents.userId, requireUser(ctx).id))
        .limit(1);

      if (existing) {
        throw new Error('Agent profile already exists');
      }

      // Create agent profile
      const agentId = await db.createAgentProfile({
        userId: requireUser(ctx).id,
        displayName: input.displayName,
        phone: input.phone,
        bio: input.bio,
        profilePhoto: input.profilePhoto,
        licenseNumber: input.licenseNumber,
        specializations: input.specializations,
      });

      await recordAgentOsEvent({
        userId: requireUser(ctx).id,
        eventType: 'agent_profile_completed',
        eventData: {
          agentId,
          displayName: input.displayName,
          hasBio: Boolean(input.bio),
          hasLicenseNumber: Boolean(input.licenseNumber),
        },
        req: ctx.req,
        requestId: ctx.requestId,
      });

      return { success: true, agentId };
    }),

  getMyProfileOnboarding: agentProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    const userId = requireUser(ctx).id;

    const [agentRecord] = await db.select().from(agents).where(eq(agents.userId, userId)).limit(1);

    // Only an agent owns an onboarding journey. Do not infer setup state
    // from missing data when the onboarding authority is unavailable.
    const status = requireUser(ctx).role === 'agent'
      ? await agentOnboardingService.getOnboardingStatus(userId)
      : null;

    return {
      agent: toAgentOnboardingResponse(agentRecord || null),
      reviewState: status?.reviewState,
      entitlements: status ? status.entitlements : await getAgentEntitlementsForUserId(userId),
      onboardingStep: status?.onboardingStep ?? null,
    };
  }),

  updateMyProfileOnboarding: agentProcedure
    .input(
      z.object({
        displayName: z.string().min(2).max(100),
        phone: z.string().min(7).max(20),
        whatsapp: z.string().max(50).optional(),
        profileImage: z.string().optional(),
        areasServed: z
          .array(z.string().trim().regex(CANONICAL_AGENT_COVERAGE_PLACE_ID_PATTERN))
          .max(AGENT_COVERAGE_AREA_MAX)
          .optional(),
        focus: z.enum(['sales', 'rentals', 'both']).optional(),
        specializations: z.array(z.string()).optional(),
        propertyTypes: z.array(z.string()).optional(),
        bio: z.string().max(1000).optional(),
        licenseNumber: z.string().max(100).optional(),
        yearsExperience: z.number().min(0).max(80).optional(),
        languages: z.array(z.string()).optional(),
        socialLinks: z
          .object({
            website: z.string().optional(),
            facebook: z.string().optional(),
            instagram: z.string().optional(),
            linkedin: z.string().optional(),
            twitter: z.string().optional(),
          })
          .optional(),
        slug: z.string().max(200).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const userId = requireUser(ctx).id;
      const db = await getDb();
      let result: Awaited<ReturnType<typeof agentOnboardingService.saveProfile>>;
      try {
        result = await agentOnboardingService.saveProfile(userId, input);
      } catch (error) {
        if (error instanceof AgentCoverageAreaValidationError) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: error.message });
        }
        throw error;
      }
      const agentId = result.profile?.id;
      const entitlements = result.entitlements;

      if (agentId && entitlements && entitlements.profileCompletionScore >= 70) {
        const [existingCompletionEvent] = await db
          .select({ id: analyticsEvents.id })
          .from(analyticsEvents)
          .where(
            and(
              eq(analyticsEvents.userId, userId),
              eq(analyticsEvents.eventType, 'agent_profile_completed'),
            ),
          )
          .limit(1);

        if (!existingCompletionEvent) {
          await recordAgentOsEvent({
            userId,
            eventType: 'agent_profile_completed',
            eventData: {
              agentId,
              profileCompletionScore: entitlements.profileCompletionScore,
              profileCompletionFlags: entitlements.profileCompletionFlags,
            },
            req: ctx.req,
            requestId: ctx.requestId,
          });
        }
      }

      return {
        success: result.success,
        agent: result.profile,
        reviewState: result.reviewState,
        entitlements: result.entitlements,
      };
    }),

  publishProfile: agentProcedure
    .input(
      z
        .object({
          forceSlugRefresh: z.boolean().optional(),
          submitForReview: z.literal(true).optional(),
        })
        .optional(),
    )
    .mutation(
      async ({
        ctx,
        input,
      }): Promise<{
        success: boolean;
        agentId: number;
        slug: string;
        isPublic: boolean;
        status: string;
        approvalState: 'live' | 'pending_approval';
      }> => {
        const db = await getDb();
        const userId = requireUser(ctx).id;

        const { agentRecord, nextSlug } = await db.transaction(async (tx: typeof db) => {
          const {agent: agentRecord, state} = await lockAgentReview(tx, {userId});
          const changes = submissionChanges(state, input?.submitForReview === true);
          if (state === 'submitted') return { agentRecord, nextSlug: agentRecord.slug };
          let nextSlug =
            input?.forceSlugRefresh || !agentRecord.slug
              ? buildAgentPublicSlug(agentRecord)
              : agentRecord.slug;

          if (!nextSlug) {
            nextSlug = `agent-${agentRecord.id}`;
          }

          let suffix = 1;
          while (true) {
            const [existingSlug] = await tx
              .select({ id: agents.id })
              .from(agents)
              .where(and(eq(agents.slug, nextSlug), sql`${agents.id} <> ${agentRecord.id}`))
              .limit(1);

            if (!existingSlug) break;

            suffix += 1;
            nextSlug = `${buildAgentPublicSlug(agentRecord)}-${suffix}`;
          }

          await tx
            .update(agents)
            .set({
              slug: nextSlug,
              ...changes,
              updatedAt: nowAsDbTimestamp(),
            })
            .where(eq(agents.id, agentRecord.id));

          return {agentRecord: {...agentRecord, ...changes}, nextSlug};
        });

        const isPublic = agentRecord.status === 'approved';

        if (isPublic) {
          const [existingPublishEvent] = await db
            .select({ id: analyticsEvents.id })
            .from(analyticsEvents)
            .where(
              and(
                eq(analyticsEvents.userId, userId),
                eq(analyticsEvents.eventType, 'agent_profile_published'),
              ),
            )
            .limit(1);

          if (!existingPublishEvent) {
            await recordAgentOsEvent({
              userId,
              eventType: 'agent_profile_published',
              eventData: {
                agentId: agentRecord.id,
                slug: nextSlug,
              },
              req: ctx.req,
              requestId: ctx.requestId,
            });
          }
        }

        return {
          success: true,
          agentId: agentRecord.id,
          slug: nextSlug,
          isPublic,
          status: agentRecord.status,
          approvalState: isPublic ? 'live' : 'pending_approval',
        };
      },
    ),

  /**
   * Get agent's leads with filtering
   */
  getMyLeads: agentProcedure
    .input(
      z.object({
        status: z
          .enum([
            'all',
            'new',
            'contacted',
            'qualified',
            'converted',
            'closed',
            'viewing_scheduled',
            'offer_sent',
            'lost',
          ])
          .optional(),
        limit: z.number().optional().default(100),
      }),
    )
    .query(async ({ ctx, input }) => {
      // Locked agents see an empty list (not an error); mutations and detail reads still refuse.
      if (!(await requireAgentLeadListAccess(requireUser(ctx)))) return [];
      const db = await getDb();
      const workspace = await requireAgentLeadWorkspace(db, requireUser(ctx).id);

      // Build query conditions from durable custody and canonical membership.
      const conditions: SQL[] = buildAgentLeadCustodyConditions(workspace);
      if (input.status && input.status !== 'all') {
        conditions.push(eq(leads.status, input.status as any));
      }

      // Fetch leads with associated property info
      const leadsList = await db
        .select({
          lead: leads,
          property: properties,
        })
        .from(leads)
        .leftJoin(properties, eq(leads.propertyId, properties.id))
        .where(and(...conditions))
        .orderBy(desc(leads.createdAt))
        .limit(input.limit);

      const commercialContexts = await loadCommercialLeadContexts(
        db,
        commercialLeadContextCandidateIds(leadsList.map(({ lead }) => lead)),
      );
      const profileIntents = await loadProfileIntents(db, leadsList.map(({ lead }) => lead));

      return leadsList.map(({ lead, property }) => ({
        ...lead,
        profileIntent: profileIntents.get(lead.id),
        property: property
          ? {
              id: property.id,
              title: property.title,
              city: property.city,
              price: Number(property.price),
              listingType: property.listingType,
            }
          : null,
        commercial: commercialContexts.get(lead.id) || null,
      }));
    }),

  /**
   * Returns the current agent's active follow-up queue. Follow-ups remain part
   * of the canonical lead record so agency managers and agents see the same
   * work instead of maintaining competing task lists.
   */
  getMyFollowUps: agentProcedure
    .input(
      z.object({
        limit: z.number().int().min(1).max(100).default(50),
      }),
    )
    .query(async ({ ctx, input }) => {
      // Locked agents see an empty list (not an error); mutations and detail reads still refuse.
      if (!(await requireAgentLeadListAccess(requireUser(ctx)))) return [];
      const db = await getDb();
      const user = requireUser(ctx);
      const workspace = await requireAgentLeadWorkspace(db, user.id);

      const followUps = await db
        .select({
          lead: leads,
          property: properties,
        })
        .from(leads)
        .leftJoin(properties, eq(leads.propertyId, properties.id))
        .where(
          and(
            ...buildAgentLeadCustodyConditions(workspace),
            isNotNull(leads.nextFollowUp),
            notInArray(leads.status, TERMINAL_FOLLOW_UP_STATUSES as any),
          ),
        )
        .orderBy(asc(leads.nextFollowUp))
        .limit(input.limit);

      // A Commercial enquiry has no authoritative generic property
      // projection. Keep the follow-up queue aligned with the main pipeline
      // by carrying its immutable Asset → Space → Availability context too.
      const commercialContexts = await loadCommercialLeadContexts(
        db,
        commercialLeadContextCandidateIds(followUps.map(({ lead }) => lead)),
      );
      const profileIntents = await loadProfileIntents(db, followUps.map(({ lead }) => lead));

      return followUps.map(({ lead, property }) => ({
        profileIntent: profileIntents.get(lead.id),
        id: lead.id,
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
        status: lead.status,
        source: lead.leadSource || lead.source || 'web',
        nextFollowUp: lead.nextFollowUp,
        property: property
          ? {
              id: property.id,
              title: property.title,
              city: property.city,
              price: Number(property.price),
              listingType: property.listingType,
            }
          : null,
        commercial: commercialContexts.get(lead.id) || null,
      }));
    }),

  /**
   * Schedule a follow-up on an assigned lead. This mirrors the agency lead
   * operation while retaining the agent's narrower ownership boundary.
   */
  setLeadFollowUp: agentLeadProcedure
    .input(
      z.object({
        leadId: z.number().int().positive(),
        nextFollowUp: z.string().min(1),
        note: z.string().trim().max(1000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean; nextFollowUp: string }> => {
      const db = await getDb();
      const user = requireUser(ctx);
      const { workspace, lead } = await requireAgentCustodiedLead(db, user.id, input.leadId);

      if (TERMINAL_FOLLOW_UP_STATUSES.includes(lead.status as any)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Follow-ups cannot be scheduled for terminal leads',
        });
      }

      const parsedDate = new Date(input.nextFollowUp);
      if (Number.isNaN(parsedDate.getTime())) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Follow-up date is invalid' });
      }

      const nextFollowUp = toDbTimestampRequired(parsedDate);
      const now = nowAsDbTimestamp();

      await db.transaction(async tx => {
        const result = await tx
          .update(leads)
          .set({
            nextFollowUp,
            nextAction: input.note
              ? followUpSummary(input.note)
              : (lead.nextFollowUp && lead.nextAction) || 'Follow up with client',
            updatedAt: now,
          })
          .where(
            and(
              eq(leads.id, lead.id),
              ...buildAgentLeadCustodyConditions(workspace),
              notInArray(leads.status, TERMINAL_FOLLOW_UP_STATUSES as any),
            ),
          );
        const affectedRows = Number(
          (result as any)?.affectedRows ?? (result as any)?.[0]?.affectedRows ?? 0,
        );
        if (affectedRows === 0) {
          throw new TRPCError({ code: 'NOT_FOUND', message: 'Lead is no longer available' });
        }

        await tx.insert(leadActivities).values({
          leadId: lead.id,
          userId: user.id,
          type: 'note',
          description: input.note
            ? `Follow-up scheduled for ${nextFollowUp}. ${input.note}`
            : `Follow-up scheduled for ${nextFollowUp}.`,
        });
      });

      await recordAgentOsEvent({
        userId: user.id,
        eventType: 'agent_crm_action_logged',
        eventData: {
          leadId: lead.id,
          activityType: 'follow_up_scheduled',
          nextFollowUp,
        },
        req: ctx.req,
        requestId: ctx.requestId,
      });

      return { success: true, nextFollowUp };
    }),

  /** Complete an assigned follow-up and retain the contact/audit trail. */
  completeLeadFollowUp: agentLeadProcedure
    .input(
      z.object({
        leadId: z.number().int().positive(),
        expectedNextFollowUp: z.string().datetime(),
        note: z.string().trim().min(1).max(1000),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
      const db = await getDb();
      const user = requireUser(ctx);
      const { workspace, lead } = await requireAgentCustodiedLead(db, user.id, input.leadId);

      if (TERMINAL_FOLLOW_UP_STATUSES.includes(lead.status as any)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Follow-ups cannot be completed for terminal leads',
        });
      }

      // Compare inside the write. A stale CRM tab must not clear a rescheduled
      // callback or append another completion to its history.
      const expected = toDbTimestampRequired(new Date(input.expectedNextFollowUp));
      const now = nowAsDbTimestamp();
      await db.transaction(async tx => {
        const result = await tx
          .update(leads)
          .set({
            nextFollowUp: null,
            nextAction: followUpSummary(input.note),
            updatedAt: now,
          })
          .where(
            and(
              eq(leads.id, lead.id),
              eq(leads.nextFollowUp, expected),
              ...buildAgentLeadCustodyConditions(workspace),
              notInArray(leads.status, TERMINAL_FOLLOW_UP_STATUSES as any),
            ),
          );
        const affectedRows = Number(
          (result as any)?.affectedRows ?? (result as any)?.[0]?.affectedRows ?? 0,
        );
        if (affectedRows === 0) {
          throw new TRPCError({
            code: 'CONFLICT',
            message: 'This follow-up has changed or is no longer available. Reopen the lead to check its latest details.',
          });
        }

        await tx.insert(leadActivities).values({
          leadId: lead.id,
          userId: user.id,
          type: 'note',
          description: `Follow-up completed. ${input.note}`,
          metadata: JSON.stringify({ kind: 'follow_up_completion', outcome: input.note }),
        });
      });

      await recordAgentOsEvent({
        userId: user.id,
        eventType: 'agent_crm_action_logged',
        eventData: {
          leadId: lead.id,
          activityType: 'follow_up_completed',
        },
        req: ctx.req,
        requestId: ctx.requestId,
      });

      return { success: true };
    }),

  /** Record an outreach attempt without changing the lead's sales stage. */
  recordLeadContactAttempt: agentLeadProcedure
    .input(
      z
        .object({
          leadId: z.number().int().positive(),
          channel: z.enum(['call', 'whatsapp', 'email', 'sms', 'other']),
          outcome: z.enum([
            'reached',
            'replied',
            'no_answer',
            'voicemail',
            'viewing_booked',
            'follow_up_required',
            'not_interested',
            'invalid_contact',
            'other',
          ]),
          summary: z.string().trim().min(1).max(2000),
          nextAction: z.string().trim().min(1).max(255),
          nextFollowUp: z.string().trim().min(1).optional().nullable(),
        })
        .superRefine((input, context) => {
          if (input.outcome === 'follow_up_required' && !input.nextFollowUp) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['nextFollowUp'],
              message: 'Schedule the required follow-up.',
            });
          }
        }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      const user = requireUser(ctx);
      const { workspace, lead } = await requireAgentCustodiedLead(db, user.id, input.leadId);
      const parsedFollowUp = input.nextFollowUp ? new Date(input.nextFollowUp) : null;
      if (parsedFollowUp && Number.isNaN(parsedFollowUp.getTime())) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Follow-up date is invalid.' });
      }

      const nextFollowUp = parsedFollowUp
        ? toDbTimestampRequired(parsedFollowUp)
        : input.nextFollowUp === null
          ? null
          : lead.nextFollowUp;
      const connected = isTwoWayContactOutcome(input.outcome);
      const recordedAt = nowAsDbTimestamp();

      await db.transaction(async tx => {
        await tx
          .update(leads)
          .set({
            // An unrelated contact log must not restore a completed callback.
            ...(input.nextFollowUp === undefined ? {} : { nextFollowUp }),
            nextAction: input.nextAction,
            ...(connected
              ? {
                  firstRespondedAt: lead.firstRespondedAt || recordedAt,
                  lastContactedAt: recordedAt,
                }
              : {}),
            updatedAt: recordedAt,
          })
          .where(and(eq(leads.id, lead.id), ...buildAgentLeadCustodyConditions(workspace)));

        await tx.insert(leadActivities).values({
          leadId: lead.id,
          userId: user.id,
          type: 'contact_attempt',
          description: input.summary,
          metadata: JSON.stringify({
            channel: input.channel,
            outcome: input.outcome,
            previousStatus: lead.status,
            status: lead.status,
            nextAction: input.nextAction,
            nextFollowUp,
          }),
        });
      });

      await logAudit({
        userId: user.id,
        action: 'agent.lead_contact_attempt_recorded',
        targetType: 'lead',
        targetId: lead.id,
        metadata: {
          agentId: workspace.agent.id,
          channel: input.channel,
          outcome: input.outcome,
          status: lead.status,
        },
        req: ctx.req,
      });

      await recordAgentOsEvent({
        userId: user.id,
        eventType: 'agent_crm_action_logged',
        eventData: { leadId: lead.id, activityType: 'contact_attempt', outcome: input.outcome },
        req: ctx.req,
        requestId: ctx.requestId,
      });

      return { success: true, status: lead.status, nextAction: input.nextAction };
    }),

  /**
   * Update lead status
   */
  updateLeadStatus: agentLeadProcedure
    .input(
      z.object({
        leadId: z.number(),
        status: z.enum([
          'new',
          'contacted',
          'qualified',
          'converted',
          'closed',
          'viewing_scheduled',
          'offer_sent',
          'lost',
        ]),
        notes: z.string().optional(),
        lostReason: z.string().trim().max(1000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
      const db = await getDb();
      const user = requireUser(ctx);
      const { workspace, lead } = await requireAgentCustodiedLead(db, user.id, input.leadId);
      const agentRecord = workspace.agent;

      const needsOfferReadiness =
        input.status !== lead.status &&
        (input.status === 'offer_sent' ||
          (input.status === 'converted' && lead.status !== 'offer_sent'));
      validateLeadTransition(lead, input.status, {
        lostReason: input.lostReason,
        qualificationConfirmed: needsOfferReadiness,
      });

      if (needsOfferReadiness) await requireOfferReadiness(db, lead);

      // Canonical transition rules, timestamps and lost-reason handling are
      // identical to the Agency surface so first-outreach measurement stays
      // consistent regardless of which app performed the update.
      const now = nowAsDbTimestamp();

      await db
        .update(leads)
        .set({
          status: input.status,
          updatedAt: now,
          ...leadStatusTimestamps(lead, input.status, now, { lostReason: input.lostReason }),
        })
        .where(and(eq(leads.id, input.leadId), ...buildAgentLeadCustodyConditions(workspace)));

      // Log activity
      await db.insert(leadActivities).values({
        leadId: input.leadId,
        userId: user.id,
        type: 'status_change',
        description:
          input.notes ||
          (input.status === 'lost'
            ? `Status changed to lost: ${input.lostReason}`
            : `Status changed to ${input.status}`),
      });

      await logAudit({
        userId: user.id,
        action: 'agent.lead_status_update',
        targetType: 'lead',
        targetId: input.leadId,
        metadata: {
          previousStatus: lead.status,
          nextStatus: input.status,
          agentId: agentRecord.id,
        },
        req: ctx.req,
      });

      await recordAgentOsEvent({
        userId: requireUser(ctx).id,
        eventType: 'agent_lead_stage_updated',
        eventData: {
          leadId: input.leadId,
          leadStatus: input.status,
          source: 'updateLeadStatus',
        },
        req: ctx.req,
        requestId: ctx.requestId,
      });

      return { success: true };
    }),

  /**
   * Return the durable offer checklist for a lead. The response combines the
   * latest agent-recorded checklist snapshot with the canonical lead
   * transition requirements, so the client never invents its own gate.
   */
  getLeadOfferReadiness: agentLeadProcedure
    .input(z.object({ leadId: z.number().int().positive() }))
    .query(async ({ ctx, input }): Promise<AgentOfferReadinessSummary> => {
      const db = await getDb();
      const { lead } = await requireAgentCustodiedLead(db, requireUser(ctx).id, input.leadId);

      return getAgentOfferReadiness(db, lead);
    }),

  /**
   * Persist an agent's offer checks as an immutable timeline snapshot. This
   * avoids a second schema authority while preserving who recorded the
   * readiness evidence and when it was changed.
   */
  setLeadOfferReadiness: agentLeadProcedure
    .input(
      z.object({
        leadId: z.number().int().positive(),
        readiness: z
          .object({
            viewingCompleted: z.boolean(),
            feedbackLogged: z.boolean(),
            affordabilityConfirmed: z.boolean(),
          })
          .strict(),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<AgentOfferReadinessSummary> => {
      const db = await getDb();
      const user = requireUser(ctx);
      const { workspace, lead } = await requireAgentCustodiedLead(db, user.id, input.leadId);
      const agentRecord = workspace.agent;

      if (['converted', 'closed', 'lost'].includes(String(lead.status))) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Offer readiness cannot be changed for a closed lead.',
        });
      }

      const readiness: AgentLeadOfferReadiness = {
        viewingCompleted: input.readiness.viewingCompleted,
        feedbackLogged: input.readiness.feedbackLogged,
        affordabilityConfirmed: input.readiness.affordabilityConfirmed,
      };
      const now = nowAsDbTimestamp();

      await db.transaction(async tx => {
        await tx.insert(leadActivities).values({
          leadId: lead.id,
          userId: user.id,
          type: 'note',
          description: describeOfferReadiness(readiness),
          metadata: JSON.stringify(serializeAgentLeadOfferReadiness(readiness)),
        });
        await tx
          .update(leads)
          .set({ updatedAt: now })
          .where(and(eq(leads.id, lead.id), ...buildAgentLeadCustodyConditions(workspace)));
      });

      await logAudit({
        userId: user.id,
        action: 'agent.lead_offer_readiness_updated',
        targetType: 'lead',
        targetId: lead.id,
        metadata: { agentId: agentRecord.id, readiness },
        req: ctx.req,
      });
      await recordAgentOsEvent({
        userId: user.id,
        eventType: 'agent_crm_action_logged',
        eventData: { leadId: lead.id, activityType: 'offer_readiness_updated', readiness },
        req: ctx.req,
        requestId: ctx.requestId,
      });

      return getAgentOfferReadiness(db, lead);
    }),

  /**
   * Add lead activity/note
   */
  addLeadActivity: agentLeadProcedure
    .input(
      z.object({
        leadId: z.number(),
        activityType: z.enum([
          'call',
          'email',
          'meeting',
          'note',
          'status_change',
          'viewing_scheduled',
          'offer_sent',
        ]),
        description: z.string(),
        metadata: z.string().max(10_000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
      const db = await getDb();
      const user = requireUser(ctx);
      const { workspace } = await requireAgentCustodiedLead(db, user.id, input.leadId);

      const activityType =
        input.activityType === 'viewing_scheduled' || input.activityType === 'offer_sent'
          ? 'status_change'
          : input.activityType;
      const now = nowAsDbTimestamp();

      // Unstructured call/email/meeting notes are activity records only. The
      // structured contact-attempt mutation records outcomes and response timing.
      await db.transaction(async tx => {
        await tx.insert(leadActivities).values({
          leadId: input.leadId,
          userId: user.id,
          type: activityType,
          description: input.description,
          metadata: input.metadata || null,
        });

        await tx
          .update(leads)
          .set({
            updatedAt: now,
          })
          .where(and(eq(leads.id, input.leadId), ...buildAgentLeadCustodyConditions(workspace)));
      });

      await recordAgentOsEvent({
        userId: user.id,
        eventType: 'agent_crm_action_logged',
        eventData: {
          leadId: input.leadId,
          activityType: input.activityType,
        },
        req: ctx.req,
        requestId: ctx.requestId,
      });

      return { success: true };
    }),

  /**
   * Get lead activities
   */
  getLeadActivities: agentLeadProcedure
    .input(
      z.object({
        leadId: z.number(),
      }),
    )
    .query(async ({ ctx, input }): Promise<(typeof leadActivities.$inferSelect)[]> => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }
      await requireAgentCustodiedLead(db, requireUser(ctx).id, input.leadId);

      const activities = await db
        .select()
        .from(leadActivities)
        .where(eq(leadActivities.leadId, input.leadId))
        .orderBy(desc(leadActivities.createdAt));

      return activities;
    }),

  /**
   * Get agent's showings/calendar
   */
  getMyShowings: agentProcedure
    .input(
      z.object({
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        status: z.enum(['all', 'scheduled', 'completed', 'cancelled', 'no_show']).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      // Locked agents see an empty list (not an error); mutations and detail reads still refuse.
      if (!(await requireAgentLeadListAccess(requireUser(ctx)))) return [];
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database not available' });
      }
      const workspace = await requireAgentLeadWorkspace(db, requireUser(ctx).id);

      return listAgentShowings({
        db,
        agentId: workspace.agent.id,
        startDate: input.startDate,
        endDate: input.endDate,
        status: input.status,
      });
    }),

  bookShowing: agentLeadProcedure
    .input(
      z.object({
        listingId: z.number().int().positive(),
        scheduledAt: z.string().min(10),
        durationMinutes: z.number().int().min(15).max(240).optional(),
        visitorName: z.string().trim().min(2).max(150),
        notes: z.string().max(2000).optional(),
        leadId: z.number().int().positive().optional(),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean; showingId: number }> => {
      const db = await getDb();
      const userId = requireUser(ctx).id;
      const workspace = await requireAgentLeadWorkspace(db, userId);
      const agentRecord = workspace.agent;

      // Browser clients submit ISO-8601 values. The canonical MySQL schema
      // stores timestamp strings, so normalize at the API boundary rather
      // than passing a `T`/`Z` value into a strict SQL timestamp column.
      const scheduledAtDate = new Date(input.scheduledAt);
      if (Number.isNaN(scheduledAtDate.getTime())) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Showing date is invalid' });
      }
      const scheduledAt = toDbTimestampRequired(scheduledAtDate);

      // Lock in listing → lead order. Concurrent requests for the same viewing
      // must observe the first commit before checking the calendar.
      const { showingId, propertyId } = await db.transaction(async tx => {
        const [listingRecord] = await tx
          .select({
            id: listings.id,
            ownerId: listings.ownerId,
            agentId: listings.agentId,
            title: listings.title,
            address: listings.address,
            city: listings.city,
            province: listings.province,
            propertyType: listings.propertyType,
            status: listings.status,
          })
          .from(listings)
          .where(eq(listings.id, input.listingId))
          .limit(1)
          .for('update');

        if (!listingRecord) {
          throw new Error('Listing not found');
        }

        rejectGenericCommercialPropertyWorkflow(listingRecord.propertyType);

        const isOwner = listingRecord.ownerId === userId;
        const isAssignedAgent = listingRecord.agentId === agentRecord.id;
        if (!isOwner && !isAssignedAgent) {
          throw new Error('Not authorized to book showings for this listing');
        }

        if (!['approved', 'published'].includes(listingRecord.status)) {
          throw new TRPCError({
            code: 'PRECONDITION_FAILED',
            message: 'This listing is no longer available for viewings.',
          });
        }

        const resolvedInventory = await resolvePropertyForListing(tx, {
          id: listingRecord.id,
          ownerId: listingRecord.ownerId,
          agentId: listingRecord.agentId ?? null,
          title: listingRecord.title,
          address: listingRecord.address,
          city: listingRecord.city,
          province: listingRecord.province,
          status: listingRecord.status,
        });

        const canonicalPropertyId = resolvedInventory.propertyId;
        if (canonicalPropertyId == null) {
          throw new TRPCError({
            code: 'PRECONDITION_FAILED',
            message:
              'This listing is not linked to canonical property inventory. Publish or repair its property projection before booking a showing.',
          });
        }

        let leadRecord: typeof leads.$inferSelect | null = null;
        if (input.leadId) {
          const [persistedLead] = await tx
            .select()
            .from(leads)
            .where(and(eq(leads.id, input.leadId), ...buildAgentLeadCustodyConditions(workspace)))
            .limit(1)
            .for('update');
          if (!persistedLead) {
            throw new TRPCError({ code: 'NOT_FOUND', message: 'Lead not found or unauthorized' });
          }
          if (TERMINAL_FOLLOW_UP_STATUSES.some(status => status === persistedLead.status)) {
            throw new TRPCError({
              code: 'BAD_REQUEST',
              message: 'Cannot book a viewing for a closed lead.',
            });
          }
          leadRecord = persistedLead;

          if (
            commercialLeadContextCandidateIds([persistedLead]).length > 0 &&
            (await loadCommercialLeadContext(tx, persistedLead.id))
          ) {
            throw new TRPCError({
              code: 'PRECONDITION_FAILED',
              message: COMMERCIAL_LEAD_DEDICATED_WORKFLOW_MESSAGE,
            });
          }

          if (
            (persistedLead.propertyId != null &&
              persistedLead.propertyId !== canonicalPropertyId) ||
            (persistedLead.listingId != null && persistedLead.listingId !== listingRecord.id)
          ) {
            throw new TRPCError({
              code: 'BAD_REQUEST',
              message: 'Selected listing does not match the lead inventory',
            });
          }
          const [existing] = await tx
            .select({ id: showings.id })
            .from(showings)
            .where(
              and(
                eq(showings.agentId, agentRecord.id),
                eq(showings.listingId, listingRecord.id),
                eq(showings.leadId, persistedLead.id),
                eq(showings.scheduledAt, scheduledAt),
                eq(showings.status, 'confirmed'),
              ),
            )
            .limit(1)
            .for('update');
          if (existing) {
            throw new TRPCError({
              code: 'CONFLICT',
              message: 'This viewing is already on your calendar.',
            });
          }
        }

        const [inserted] = await tx.insert(showings).values({
          listingId: listingRecord.id,
          propertyId: canonicalPropertyId,
          leadId: leadRecord?.id ?? null,
          agentId: agentRecord.id,
          createdByUserId: userId,
          visitorName: input.visitorName,
          scheduledAt,
          durationMinutes: input.durationMinutes ?? 30,
          status: 'confirmed',
          notes: input.notes || null,
          feedback: null,
        });
        if (!Number.isSafeInteger(inserted.insertId) || inserted.insertId <= 0) {
          throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Could not confirm the viewing.',
          });
        }

        if (leadRecord) {
          const persistedLead = leadRecord;
          const stageUpdatedAt = nowAsDbTimestamp();

          const [changed] = await tx
            .update(leads)
            .set({
              status: 'viewing_scheduled',
              updatedAt: stageUpdatedAt,
              ...leadStatusTimestamps(persistedLead, 'viewing_scheduled', stageUpdatedAt),
            })
            .where(
              and(eq(leads.id, persistedLead.id), ...buildAgentLeadCustodyConditions(workspace)),
            );

          if (changed.affectedRows !== 1) {
            throw new TRPCError({
              code: 'CONFLICT',
              message: 'This lead has changed. Reopen the conversation.',
            });
          }

          await tx.insert(leadActivities).values({
            leadId: persistedLead.id,
            userId,
            type: 'status_change',
            description: `Showing booked for ${new Date(input.scheduledAt).toLocaleString()}`,
          });
        }
        return { showingId: inserted.insertId, propertyId: canonicalPropertyId };
      });

      if (input.leadId) {
        await recordAgentOsEvent({
          userId,
          eventType: 'agent_crm_action_logged',
          eventData: {
            leadId: input.leadId,
            activityType: 'viewing_scheduled',
            showingId,
          },
          req: ctx.req,
          requestId: ctx.requestId,
        });
      }

      await recordAgentOsEvent({
        userId,
        eventType: 'agent_showing_booked',
        eventData: {
          showingId,
          listingId: input.listingId,
          propertyId,
          leadId: input.leadId ?? null,
        },
        req: ctx.req,
        requestId: ctx.requestId,
      });

      return { success: true, showingId };
    }),

  /**
   * Update showing status
   */
  updateShowingStatus: agentLeadProcedure
    .input(
      z.object({
        showingId: z.number(),
        status: z.enum(['scheduled', 'completed', 'cancelled', 'no_show']),
        notes: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
      const db = await getDb();
      const workspace = await requireAgentLeadWorkspace(db, requireUser(ctx).id);
      const agentRecord = workspace.agent;

      const nextStatus = mapAgentShowingStatusToCanonical(input.status);
      const result = await db.execute(sql`
          UPDATE showings
          SET status = ${nextStatus},
              updatedAt = ${nowAsDbTimestamp()},
              notes = ${input.notes ?? null}
          WHERE id = ${input.showingId}
            AND agentId = ${agentRecord.id}
        `);

      const affectedRows = Number(
        (result as any)?.affectedRows ?? (result as any)?.[0]?.affectedRows ?? 0,
      );
      if (affectedRows === 0) {
        throw new Error('Showing not found or unauthorized');
      }

      await recordAgentOsEvent({
        userId: requireUser(ctx).id,
        eventType:
          input.status === 'completed' ? 'agent_showing_completed' : 'agent_showing_updated',
        eventData: {
          showingId: input.showingId,
          status: input.status,
          hasNotes: Boolean(input.notes),
        },
        req: ctx.req,
        requestId: ctx.requestId,
      });

      return { success: true };
    }),

  /**
   * Get agent's commissions
   */
  getMyCommissions: agentProcedure
    .input(
      z.object({
        status: z.enum(['all', 'pending', 'approved', 'paid', 'cancelled']).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      // Locked agents see an empty list (not an error); mutations and detail reads still refuse.
      if (!(await requireAgentLeadListAccess(requireUser(ctx)))) return [];
      const db = await getDb();
      const workspace = await requireAgentLeadWorkspace(db, requireUser(ctx).id);
      const agentRecord = workspace.agent;

      // Build conditions
      const conditions: SQL[] = [eq(commissions.agentId, agentRecord.id)];
      if (input.status && input.status !== 'all') {
        conditions.push(eq(commissions.status, input.status as any));
      }

      // Fetch commissions with property info
      const commissionsList = await db
        .select({
          commission: commissions,
          property: properties,
          lead: leads,
        })
        .from(commissions)
        .leftJoin(properties, eq(commissions.propertyId, properties.id))
        .leftJoin(leads, eq(commissions.leadId, leads.id))
        .where(and(...conditions))
        .orderBy(desc(commissions.createdAt));

      return commissionsList.map(
        ({ commission, property, lead }: { commission: any; property: any; lead: any }) => ({
          ...commission,
          property: property
            ? {
                id: property.id,
                title: property.title,
              }
            : null,
          client: lead
            ? {
                name: lead.name,
              }
            : null,
        }),
      );
    }),

  /**
   * Get performance analytics
   */
  getPerformanceAnalytics: agentLeadProcedure
    .input(
      z.object({
        period: z.enum(['week', 'month', 'quarter', 'year']).optional().default('month'),
      }),
    )
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      const workspace = await requireAgentLeadWorkspace(db, requireUser(ctx).id);
      const agentRecord = workspace.agent;

      const now = new Date();
      const periodDays = {
        week: 7,
        month: 30,
        quarter: 90,
        year: 365,
      }[input.period];
      const startDate = new Date(now.getTime() - periodDays * 24 * 60 * 60 * 1000).toISOString();

      // Contacted leads: use recorded contact evidence, not lead capture, so
      // the metric means what its label says across every selected period.
      const [leadsContactedResult] = await db
        .select({ count: count() })
        .from(leads)
        .where(
          and(...buildAgentLeadCustodyConditions(workspace), gte(leads.lastContactedAt, startDate)),
        );

      // Properties sold/rented
      const [propertiesClosedResult] = await db
        .select({ count: count() })
        .from(properties)
        .where(
          and(
            eq(properties.agentId, agentRecord.id),
            sql`${properties.status} IN ('sold', 'rented')`,
            gte(properties.updatedAt, startDate),
          ),
        );

      // Cohort conversion: leads captured during this exact period that have
      // since reached a converted or closed state. Keeping numerator and
      // denominator on the same captured-lead cohort prevents misleading
      // rates when older enquiries close this month.
      const [totalLeadsResult] = await db
        .select({ count: count() })
        .from(leads)
        .where(and(...buildAgentLeadCustodyConditions(workspace), gte(leads.createdAt, startDate)));

      const [convertedLeadsResult] = await db
        .select({ count: count() })
        .from(leads)
        .where(
          and(
            ...buildAgentLeadCustodyConditions(workspace),
            inArray(leads.status, ['converted', 'closed'] as any),
            gte(leads.createdAt, startDate),
          ),
        );

      const totalLeads = totalLeadsResult?.count || 0;
      const convertedLeads = convertedLeadsResult?.count || 0;
      const conversionRate = totalLeads > 0 ? (convertedLeads / totalLeads) * 100 : 0;

      return {
        periodDays,
        leadsContacted: leadsContactedResult?.count || 0,
        propertiesClosed: propertiesClosedResult?.count || 0,
        conversionRate: Math.round(conversionRate * 10) / 10,
        totalLeads,
        convertedLeads,
      };
    }),

  /**
   * Get notifications for the current agent
   */
  getNotifications: agentProcedure
    .input(
      z.object({
        limit: z.number().optional().default(50),
        offset: z.number().optional().default(0),
        unreadOnly: z.boolean().optional().default(false),
      }),
    )
    .query(async ({ ctx, input }) => {
      const db = await getDb();

      const conditions = [eq(notifications.userId, requireUser(ctx).id)];

      // Lead PII (names, enquiries) lives in these notification types; hide
      // them while Launch Access is not current. Rows are kept, not deleted.
      if (!(await hasAgentLeadAccess(requireUser(ctx)))) {
        conditions.push(
          notInArray(notifications.type, [...LEAD_NOTIFICATION_TYPES]),
        );
      }

      if (input.unreadOnly) {
        conditions.push(eq(notifications.isRead, 0));
      }

      const notificationsList = await db
        .select()
        .from(notifications)
        .where(and(...conditions))
        .orderBy(desc(notifications.createdAt))
        .limit(input.limit)
        .offset(input.offset);

      return notificationsList;
    }),

  /**
   * Mark notification as read
   */
  markNotificationAsRead: agentProcedure
    .input(z.object({ notificationId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();

      await db
        .update(notifications)
        .set({ isRead: 1, readAt: new Date() })
        .where(
          and(
            eq(notifications.id, input.notificationId),
            eq(notifications.userId, requireUser(ctx).id),
          ),
        );

      return { success: true };
    }),

  /**
   * Mark all notifications as read
   */
  markAllNotificationsAsRead: agentProcedure.mutation(async ({ ctx }) => {
    const db = await getDb();

    await db
      .update(notifications)
      .set({ isRead: 1, readAt: new Date() })
      .where(eq(notifications.userId, requireUser(ctx).id));

    return { success: true };
  }),

  /**
   * Get unread notifications count
   */
  getUnreadNotificationCount: agentProcedure.query(async ({ ctx }) => {
    const db = await getDb();

    const conditions = [eq(notifications.userId, requireUser(ctx).id), eq(notifications.isRead, 0)];
    if (!(await hasAgentLeadAccess(requireUser(ctx)))) {
      conditions.push(notInArray(notifications.type, [...LEAD_NOTIFICATION_TYPES]));
    }
    const [result] = await db
      .select({ count: count() })
      .from(notifications)
      .where(and(...conditions));

    return { count: result?.count || 0 };
  }),

  /**
   * Export commissions to CSV
   */
  exportCommissionsCSV: agentLeadProcedure
    .input(
      z.object({
        status: z.enum(['all', 'pending', 'approved', 'paid', 'cancelled']).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      const workspace = await resolveAgentWorkspaceProfile(db, requireUser(ctx).id);
      const agentRecord = workspace.agent;
      if (!agentRecord) {
        throw new Error('Agent profile not found');
      }

      // Build conditions
      const conditions = [eq(commissions.agentId, agentRecord.id)];
      if (input.status && input.status !== 'all') {
        conditions.push(eq(commissions.status, input.status as any));
      }

      // Fetch commissions with property and lead info
      const commissionsList = await db
        .select({
          commission: commissions,
          property: properties,
          lead: leads,
        })
        .from(commissions)
        .leftJoin(properties, eq(commissions.propertyId, properties.id))
        .leftJoin(leads, eq(commissions.leadId, leads.id))
        .where(and(...conditions))
        .orderBy(desc(commissions.createdAt));

      // Generate CSV content
      const csvHeaders = [
        'Property',
        'Client',
        'Sale Price',
        'Commission %',
        'Amount',
        'Status',
        'Transaction Type',
        'Created Date',
        'Payout Date',
      ];

      const csvRows = commissionsList.map(({ commission, property, lead }) => [
        property?.title || 'N/A',
        lead?.name || 'N/A',
        commission.amount ? `R${(commission.amount / 100).toFixed(2)}` : 'N/A',
        commission.percentage ? `${(commission.percentage / 100).toFixed(2)}%` : 'N/A',
        commission.amount ? `R${(commission.amount / 100).toFixed(2)}` : 'N/A',
        commission.status,
        commission.transactionType,
        new Date(commission.createdAt).toLocaleDateString(),
        commission.payoutDate ? new Date(commission.payoutDate).toLocaleDateString() : 'N/A',
      ]);

      const csvContent = [csvHeaders, ...csvRows]
        .map(row => row.map(cell => `"${cell}"`).join(','))
        .join('\n');

      return {
        filename: `commissions-${input.status || 'all'}-${new Date().toISOString().split('T')[0]}.csv`,
        content: csvContent,
      };
    }),

  /**
   * Quick update property
   */
  quickUpdateProperty: agentProcedure
    .input(
      z.object({
        propertyId: z.number(),
        updates: z.object({
          price: z.number().optional(),
          status: z
            .enum(['available', 'sold', 'rented', 'pending', 'draft', 'published', 'archived'])
            .optional(),
          featured: z.boolean().optional(),
        }),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      const workspace = await resolveAgentWorkspaceProfile(db, requireUser(ctx).id);
      const agentRecord = workspace.agent;
      if (!agentRecord) {
        throw new Error('Agent profile not found');
      }

      // Verify property belongs to agent
      const [property] = await db
        .select()
        .from(properties)
        .where(and(eq(properties.id, input.propertyId), eq(properties.agentId, agentRecord.id)))
        .limit(1);

      if (!property) {
        throw new Error('Property not found or unauthorized');
      }

      rejectGenericCommercialPropertyWorkflow(property.propertyType);

      if (property.sourceListingId != null) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            'Listing-backed public properties are read-only. Update the source listing through the canonical listing workflow.',
        });
      }

      // Update property
      const updateData: any = { ...input.updates, updatedAt: nowAsDbTimestamp() };
      if (input.updates.featured !== undefined) {
        updateData.featured = input.updates.featured ? 1 : 0;
      }

      await db.update(properties).set(updateData).where(eq(properties.id, input.propertyId));

      return { success: true };
    }),
});
