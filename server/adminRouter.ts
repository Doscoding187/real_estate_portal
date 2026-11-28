import { z } from 'zod';
import { router, superAdminProcedure, agencyAdminProcedure } from './_core/trpc';
import { TRPCError } from '@trpc/server';
import {
  getDb,
  getPlatformAnalytics,
  getListingStats,
  approveListing,
  archiveListing,
  rejectListing,
  getPlatformSetting,
  setPlatformSetting,
  getAllPlatformSettings,
  countPendingAgents,
  countPendingListings,
  countPendingDevelopments,
  getEcosystemStats,
} from './db';
import {
  users,
  agencies,
  agencyJoinRequests,
  auditLogs,
  unitTypes,
  properties,
  platformSettings,
  commissions,
  plans,
  notifications,
  listings,
  listingMedia,
  agents,
  analyticsEvents,
  showings,
  developments,
  developmentPhases,
  developmentPlaceAssignments,
  place,
  placeName,
  cataloguePublishers,
  developerOrganisations,
  developmentApprovalQueue,
  billingPayments,
  leads,
} from '../drizzle/schema';
import { eq, desc, asc, and, or, like, sql, type SQL, gte, lte, inArray } from 'drizzle-orm';
import { logAudit, AuditActions } from './_core/auditLog';
import { nowAsDbTimestamp } from './utils/dbTypeUtils';
import { developmentService } from './services/developmentService';
import { buildUserListConditions, toSafeAdminUser } from './services/adminUserView';
import {
  loadAdminInbox,
  loadAuditLogs,
  loadRecentAdminActivity,
  loadWeeklyGrowth,
} from './services/adminInboxService';
import {
  listDevelopmentPlaceGeography,
  recordReviewedDevelopmentPlaceAssignment,
  withdrawReviewedDevelopmentPlaceAssignment,
} from './services/developmentPlaceAssignmentService';
import { resolvePropertiesForListings } from './services/inventoryLinkResolver';
import { getDiscoveryOpsReport } from './services/discoveryOpsReportService';
import { excludeLandFromGenericListingWorkflow } from './services/landLaunchContainmentService';
import { isLandVerticalAvailable } from '../shared/landLaunchPolicy';
import './_core/landRuntime';
import './_core/commercialRuntime';
import { isCommercialVerticalAvailable } from '../shared/commercialLaunchPolicy';
import { reconcileUnknownTransactionalEmail, transactionalEmailBacklog } from './services/transactionalEmailDeliveryService';
import { getCommercialActivationOperatorStatus } from './services/commercialActivationPolicy';
import { updateUserRoleWithAudit } from './services/superAdminRoleAuthority';

/**
 * Admin router - Super admin and agency admin endpoints
 */
export const adminRouter = router({
  getCommercialActivationStatus: superAdminProcedure.query(() =>
    getCommercialActivationOperatorStatus(),
  ),
  getTransactionalEmailBacklog: superAdminProcedure.query(async () => transactionalEmailBacklog()),
  reconcileUnknownTransactionalEmail: superAdminProcedure
    .input(z.object({ deliveryId: z.number().int().positive(),
      outcome: z.enum(['accepted', 'permanent_failed']),
      providerReference: z.string().max(255).optional(), note: z.string().trim().min(1).max(500) }))
    .mutation(async ({ input, ctx }) => reconcileUnknownTransactionalEmail({
      ...input, actorUserId: ctx.user.id,
    })),
  getDiscoveryOpsReport: superAdminProcedure.query(async () => {
    return getDiscoveryOpsReport();
  }),

  getAgentInventoryBoundaryReport: superAdminProcedure.query(async () => {
    const db = await getDb();
    if (!db) throw new Error('Database not available');

    const candidateListings = await db
      .select({
        id: listings.id,
        ownerId: listings.ownerId,
        agentId: listings.agentId,
        title: listings.title,
        address: listings.address,
        city: listings.city,
        province: listings.province,
        status: listings.status,
        updatedAt: listings.updatedAt,
      })
      .from(listings)
      .where(
        and(
          inArray(listings.status, ['approved', 'published']),
          excludeLandFromGenericListingWorkflow(),
        ),
      )
      .orderBy(desc(listings.updatedAt));

    const resolvedMap = await resolvePropertiesForListings(db, candidateListings);
    const unresolvedListingIds = candidateListings
      .filter(listing => (resolvedMap.get(listing.id)?.propertyId ?? null) == null)
      .map(listing => listing.id);

    const showingCountsRaw =
      unresolvedListingIds.length > 0
        ? await db
            .select({
              listingId: showings.listingId,
              total: sql<number>`count(*)`,
            })
            .from(showings)
            .where(inArray(showings.listingId, unresolvedListingIds))
            .groupBy(showings.listingId)
        : [];

    const showingCounts = new Map(
      showingCountsRaw.map(row => [Number(row.listingId), Number(row.total || 0)]),
    );

    const totals = candidateListings.reduce(
      (acc, listing) => {
        const resolved = resolvedMap.get(listing.id);
        if (resolved?.propertyId != null) {
          acc.resolvedListings += 1;
        } else {
          acc.unresolvedListings += 1;
          acc.unresolvedShowings += showingCounts.get(listing.id) ?? 0;
        }
        return acc;
      },
      {
        totalListings: candidateListings.length,
        resolvedListings: 0,
        unresolvedListings: 0,
        unresolvedShowings: 0,
      },
    );

    const sampleUnresolved = candidateListings
      .filter(listing => (resolvedMap.get(listing.id)?.propertyId ?? null) == null)
      .slice(0, 20)
      .map(listing => ({
        listingId: listing.id,
        title: listing.title,
        address: listing.address,
        city: listing.city,
        status: listing.status,
        updatedAt: listing.updatedAt,
        activeShowings: showingCounts.get(listing.id) ?? 0,
      }));

    const resolutionRate =
      totals.totalListings > 0 ? totals.resolvedListings / totals.totalListings : 0;

    return {
      summary: {
        ...totals,
        resolutionRate,
      },
      metrics: [
        {
          key: 'resolved_listing_inventory',
          label: 'Listings Resolved To Properties',
          count: totals.resolvedListings,
          total: totals.totalListings,
          rate: resolutionRate,
        },
        {
          key: 'unresolved_listing_inventory',
          label: 'Listings Missing Canonical Property Links',
          count: totals.unresolvedListings,
          total: totals.totalListings,
          rate: totals.totalListings > 0 ? totals.unresolvedListings / totals.totalListings : 0,
        },
        {
          key: 'showings_on_unresolved_inventory',
          label: 'Showings On Unlinked Listings',
          count: totals.unresolvedShowings,
        },
      ],
      unresolvedListings: sampleUnresolved,
    };
  }),

  getAgentOsReadinessReport: superAdminProcedure
    .input(
      z
        .object({
          weeklyWindowDays: z.number().min(1).max(30).default(7),
        })
        .optional(),
    )
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      const weeklyWindowDays = input?.weeklyWindowDays ?? 7;
      const weeklyCutoff = new Date(
        Date.now() - weeklyWindowDays * 24 * 60 * 60 * 1000,
      ).toISOString();

      const thresholds = {
        profilePublishedRate: 0.6,
        firstListingLiveRate: 0.45,
        firstLeadReceivedRate: 0.3,
        firstCrmActionRate: 0.25,
        firstShowingBookedRate: 0.15,
        weeklyActiveCoreRate: 0.2,
        weeklyActiveQualifiedRate: 0.1,
      } as const;

      const [{ totalAgents }] = await db
        .select({
          totalAgents: sql<number>`count(*)`,
        })
        .from(agents);

      const totalAgentCount = Number(totalAgents || 0);

      const milestoneCountsRaw = await db
        .select({
          eventType: analyticsEvents.eventType,
          userCount: sql<number>`count(distinct ${analyticsEvents.userId})`,
        })
        .from(analyticsEvents)
        .where(
          and(
            sql`${analyticsEvents.userId} is not null`,
            sql`${analyticsEvents.eventType} in (
              'agent_profile_published',
              'agent_listing_live',
              'agent_lead_received',
              'agent_crm_action_logged',
              'agent_showing_booked',
              'agent_showing_completed'
            )`,
          ),
        )
        .groupBy(analyticsEvents.eventType);

      const milestoneCounts = Object.fromEntries(
        milestoneCountsRaw.map(row => [row.eventType, Number(row.userCount || 0)]),
      ) as Record<string, number>;

      const weeklyEvents = await db
        .select({
          userId: analyticsEvents.userId,
          eventType: analyticsEvents.eventType,
        })
        .from(analyticsEvents)
        .where(
          and(
            sql`${analyticsEvents.userId} is not null`,
            gte(analyticsEvents.createdAt, weeklyCutoff),
            sql`${analyticsEvents.eventType} in (
              'agent_listing_created',
              'agent_listing_live',
              'agent_lead_received',
              'agent_lead_stage_updated',
              'agent_crm_action_logged',
              'agent_showing_booked',
              'agent_showing_updated',
              'agent_showing_completed'
            )`,
          ),
        );

      const byUser = new Map<number, Set<string>>();
      for (const event of weeklyEvents) {
        const userId = Number(event.userId || 0);
        if (!userId) continue;
        const set = byUser.get(userId) ?? new Set<string>();
        set.add(event.eventType);
        byUser.set(userId, set);
      }

      let weeklyActiveCore = 0;
      let weeklyActiveQualified = 0;
      for (const eventTypes of byUser.values()) {
        const hasCore =
          eventTypes.has('agent_listing_created') ||
          eventTypes.has('agent_listing_live') ||
          eventTypes.has('agent_lead_received') ||
          eventTypes.has('agent_crm_action_logged') ||
          eventTypes.has('agent_showing_booked') ||
          eventTypes.has('agent_showing_updated') ||
          eventTypes.has('agent_showing_completed');
        const hasQualifiedCrm =
          eventTypes.has('agent_lead_received') ||
          eventTypes.has('agent_lead_stage_updated') ||
          eventTypes.has('agent_crm_action_logged');
        const hasQualifiedScheduling =
          eventTypes.has('agent_showing_booked') ||
          eventTypes.has('agent_showing_updated') ||
          eventTypes.has('agent_showing_completed');

        if (hasCore) weeklyActiveCore += 1;
        if (hasQualifiedCrm && hasQualifiedScheduling) weeklyActiveQualified += 1;
      }

      const metrics = [
        {
          key: 'profilePublishedRate',
          label: 'Profile Published',
          count: milestoneCounts.agent_profile_published || 0,
          rate:
            totalAgentCount > 0
              ? (milestoneCounts.agent_profile_published || 0) / totalAgentCount
              : 0,
          threshold: thresholds.profilePublishedRate,
        },
        {
          key: 'firstListingLiveRate',
          label: 'First Listing Live',
          count: milestoneCounts.agent_listing_live || 0,
          rate:
            totalAgentCount > 0 ? (milestoneCounts.agent_listing_live || 0) / totalAgentCount : 0,
          threshold: thresholds.firstListingLiveRate,
        },
        {
          key: 'firstLeadReceivedRate',
          label: 'First Lead Received',
          count: milestoneCounts.agent_lead_received || 0,
          rate:
            totalAgentCount > 0
              ? (milestoneCounts.agent_lead_received || 0) / totalAgentCount
              : 0,
          threshold: thresholds.firstLeadReceivedRate,
        },
        {
          key: 'firstCrmActionRate',
          label: 'First CRM Action',
          count: milestoneCounts.agent_crm_action_logged || 0,
          rate:
            totalAgentCount > 0
              ? (milestoneCounts.agent_crm_action_logged || 0) / totalAgentCount
              : 0,
          threshold: thresholds.firstCrmActionRate,
        },
        {
          key: 'firstShowingBookedRate',
          label: 'First Showing Booked',
          count:
            (milestoneCounts.agent_showing_booked || 0) ||
            (milestoneCounts.agent_showing_completed || 0),
          rate:
            totalAgentCount > 0
              ? ((milestoneCounts.agent_showing_booked || 0) ||
                  (milestoneCounts.agent_showing_completed || 0)) /
                totalAgentCount
              : 0,
          threshold: thresholds.firstShowingBookedRate,
        },
        {
          key: 'weeklyActiveCoreRate',
          label: `Weekly Active Core (${weeklyWindowDays}d)`,
          count: weeklyActiveCore,
          rate: totalAgentCount > 0 ? weeklyActiveCore / totalAgentCount : 0,
          threshold: thresholds.weeklyActiveCoreRate,
        },
        {
          key: 'weeklyActiveQualifiedRate',
          label: `Weekly Active Qualified (${weeklyWindowDays}d)`,
          count: weeklyActiveQualified,
          rate: totalAgentCount > 0 ? weeklyActiveQualified / totalAgentCount : 0,
          threshold: thresholds.weeklyActiveQualifiedRate,
        },
      ].map(metric => ({
        ...metric,
        passed: metric.rate >= metric.threshold,
      }));

      const passedMetrics = metrics.filter(metric => metric.passed).length;

      return {
        cohort: {
          totalAgents: totalAgentCount,
          weeklyWindowDays,
        },
        thresholds,
        metrics,
        readiness: {
          passedMetrics,
          totalMetrics: metrics.length,
          readyForPhase2: passedMetrics === metrics.length && totalAgentCount > 0,
        },
      };
    }),

  getListingSubmissionFailures: superAdminProcedure
    .input(
      z
        .object({
          sinceDays: z.number().min(1).max(90).default(14),
          limit: z.number().min(1).max(200).default(50),
        })
        .optional(),
    )
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      const sinceDays = input?.sinceDays ?? 14;
      const limit = input?.limit ?? 50;
      const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000).toISOString();

      const rows = await db
        .select({
          id: analyticsEvents.id,
          createdAt: analyticsEvents.createdAt,
          userId: analyticsEvents.userId,
          eventData: analyticsEvents.eventData,
          userEmail: users.email,
          firstName: users.firstName,
          lastName: users.lastName,
        })
        .from(analyticsEvents)
        .leftJoin(users, eq(analyticsEvents.userId, users.id))
        .where(
          and(
            eq(analyticsEvents.eventType, 'agent_listing_submit_failed'),
            gte(analyticsEvents.createdAt, since),
          ),
        )
        .orderBy(desc(analyticsEvents.createdAt))
        .limit(limit);

      const failures = rows.map(row => {
        const payload =
          row.eventData && typeof row.eventData === 'object'
            ? (row.eventData as Record<string, unknown>)
            : {};
        return {
          id: row.id,
          createdAt: row.createdAt,
          userId: row.userId,
          email: row.userEmail || null,
          name: [row.firstName, row.lastName].filter(Boolean).join(' ').trim() || null,
          listingId: Number(payload.listingId || 0) || null,
          reasonCode: String(payload.reasonCode || '').trim() || 'unknown',
          message: String(payload.message || '').trim() || 'Submission failed',
          details: payload,
        };
      });

      const reasonCounts = failures.reduce(
        (acc, item) => {
          acc[item.reasonCode] = (acc[item.reasonCode] || 0) + 1;
          return acc;
        },
        {} as Record<string, number>,
      );

      return {
        sinceDays,
        total: failures.length,
        reasonCounts,
        failures,
      };
    }),

  /**
   * Super Admin: Get action items (pending counts)
   * Designed for fast polling on the dashboard
   */
  getAdminActionItems: superAdminProcedure.query(
    async (): Promise<{
      pendingAgentApprovals: number;
      pendingListingApprovals: number;
      pendingDevelopmentApprovals: number;
      pendingLandApprovals: number;
      pendingCommercialApprovals: number;
      flaggedItems: number;
    }> => {
      const [agents, listings, developments, land, commercial] = await Promise.all([
        countPendingAgents(),
        countPendingListings(),
        countPendingDevelopments(),
        // Land stays invisible (count 0, no query) while the Land gate is off.
        isLandVerticalAvailable()
          ? import('./services/landWorkflowService').then(m => m.countLandAwaitingReviewer())
          : Promise.resolve(0),
        // Commercial likewise (count 0, no query) while its gate is off.
        isCommercialVerticalAvailable()
          ? import('./services/commercialSupplyService').then(m => m.countCommercialAwaitingReview())
          : Promise.resolve(0),
      ]);

      return {
        pendingAgentApprovals: agents,
        pendingListingApprovals: listings,
        pendingDevelopmentApprovals: developments,
        pendingLandApprovals: land,
        pendingCommercialApprovals: commercial,
        flaggedItems: 0, // Placeholder
      };
    },
  ),

  /**
   * Super Admin: launch dashboard figures (read-only, real data only).
   * Money comes from billing payments (minor units), never the commissions table.
   */
  getLaunchDashboardStats: superAdminProcedure.query(
    async (): Promise<{
      eftAwaitingReview: number;
      approvedThisMonthCount: number;
      approvedThisMonthRand: number;
      newLeads30d: number;
    }> => {
      const dbConn = await getDb();
      if (!dbConn) {
        throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'Database not available' });
      }
      const now = new Date();
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const [awaiting] = await dbConn
        .select({ count: sql<number>`COUNT(*)` })
        .from(billingPayments)
        .where(inArray(billingPayments.state, ['submitted', 'under_review']));
      const [approved] = await dbConn
        .select({
          count: sql<number>`COUNT(*)`,
          total: sql<number>`COALESCE(SUM(${billingPayments.amount}), 0)`,
        })
        .from(billingPayments)
        .where(
          and(
            eq(billingPayments.state, 'verified'),
            eq(billingPayments.currency, 'ZAR'),
            gte(billingPayments.reviewedAt, monthStart.toISOString().slice(0, 19).replace('T', ' ')),
          ),
        );
      const [newLeads] = await dbConn
        .select({ count: sql<number>`COUNT(*)` })
        .from(leads)
        .where(gte(leads.createdAt, thirtyDaysAgo.toISOString().slice(0, 19).replace('T', ' ')));
      return {
        eftAwaitingReview: Number(awaiting?.count || 0),
        approvedThisMonthCount: Number(approved?.count || 0),
        approvedThisMonthRand: Number(approved?.total || 0) / 100,
        newLeads30d: Number(newLeads?.count || 0),
      };
    },
  ),

  /** Super Admin: "Needs you today" inbox, merged real pending work (read-only). */
  getDailyInbox: superAdminProcedure.query(async () => loadAdminInbox()),

  /** Super Admin: most recent audit log entries (read-only). */
  getRecentAdminActivity: superAdminProcedure.query(async () => loadRecentAdminActivity(8)),

  /** Super Admin: every action name the audit log can record, for the filter (read-only). */
  getAuditActionOptions: superAdminProcedure.query(() =>
    Object.values(AuditActions).sort((a, b) => a.localeCompare(b)),
  ),

  /** Super Admin: audit trail, newest first, cursor-paged (read-only). */
  getAuditLogs: superAdminProcedure
    .input(
      z.object({
        limit: z.number().int().min(1).max(100).default(50),
        action: z.string().min(1).max(100).optional(),
        beforeId: z.number().int().positive().optional(),
      }),
    )
    .query(async ({ input }) => loadAuditLogs(input)),

  /** Super Admin: weekly sign-ups, verified payments and enquiries, last 8 weeks (read-only). */
  getWeeklyGrowth: superAdminProcedure.query(async () => loadWeeklyGrowth()),

  /**
   * Super Admin: Get Ecosystem Overview Stats
   */
  getEcosystemStats: superAdminProcedure.query(
    async (): Promise<Awaited<ReturnType<typeof getEcosystemStats>>> => {
      return getEcosystemStats();
    },
  ),

  /**
   * Super Admin: List all users with pagination and filters
   */
  listUsers: superAdminProcedure
    .input(
      z.object({
        page: z.number().int().min(1).default(1),
        limit: z.number().int().min(1).max(100).default(50),
        role: z
          .enum([
            'visitor',
            'agent',
            'agency_admin',
            'property_developer',
            'service_provider',
            'super_admin',
          ])
          .optional(),
        agencyId: z.number().optional(),
        search: z.string().optional(),
      }),
    )
    .query(
      async ({
        ctx,
        input,
      }): Promise<{
        users: any[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }> => {
        const db = await getDb();
        if (!db) throw new Error('Database not available');

        // Log audit
        await logAudit({
          userId: ctx.user.id,
          action: AuditActions.VIEW_ALL_USERS,
          metadata: { filters: input },
          req: ctx.req,
        });

        const offset = (input.page - 1) * input.limit;

        // Build where conditions. (A listings-only Land filter used to sit here by mistake;
        // it referenced the listings table inside a users query and could not be valid SQL.)
        const conditions = buildUserListConditions(input);

        const where = conditions.length > 0 ? and(...conditions) : undefined;

        const [usersList, totalResult] = await Promise.all([
          db
            .select()
            .from(users)
            .where(where)
            .limit(input.limit)
            .offset(offset)
            .orderBy(desc(users.createdAt)),
          db
            .select({ count: sql<number>`count(*)` })
            .from(users)
            .where(where),
        ]);

        const total = Number(totalResult[0]?.count || 0);

        return {
          // Explicit allow-list: tokens, hashes and session data never leave the server.
          users: usersList.map(toSafeAdminUser),
          pagination: {
            page: input.page,
            limit: input.limit,
            total,
            totalPages: Math.ceil(total / input.limit),
          },
        };
      },
    ),

  /**
   * Super Admin: List all agencies
   */
  listAgencies: superAdminProcedure
    .input(
      z.object({
        page: z.number().default(1),
        limit: z.number().default(50),
        search: z.string().optional(),
      }).strict(),
    )
    .query(
      async ({
        ctx,
        input,
      }): Promise<{
        agencies: any[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }> => {
        const db = await getDb();
        if (!db) throw new Error('Database not available');

        await logAudit({
          userId: ctx.user.id,
          action: AuditActions.VIEW_ALL_AGENCIES,
          metadata: { filters: input },
          req: ctx.req,
        });

        const offset = (input.page - 1) * input.limit;

        const search = input.search?.trim();
        const where = search ? like(agencies.name, `%${search}%`) : undefined;

        const [agenciesList, totalResult] = await Promise.all([
          db
            .select()
            .from(agencies)
            .where(where)
            .limit(input.limit)
            .offset(offset)
            .orderBy(desc(agencies.createdAt)),
          db
            .select({ count: sql<number>`count(*)` })
            .from(agencies)
            .where(where),
        ]);

        const total = Number(totalResult[0]?.count || 0);

        return {
          agencies: agenciesList,
          pagination: {
            page: input.page,
            limit: input.limit,
            total,
            totalPages: Math.ceil(total / input.limit),
          },
        };
      },
    ),

  /**
   * Super Admin: Update user role
   */
  updateUserRole: superAdminProcedure
    .input(
      z.object({
        userId: z.number(),
        role: z.enum(['visitor', 'agent', 'agency_admin', 'super_admin']),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      await updateUserRoleWithAudit({
        database: db,
        actorUserId: ctx.user.id,
        targetUserId: input.userId,
        role: input.role,
        requestId: ctx.requestId,
      });

      return { success: true };
    }),

  /**
   * Super Admin: Get audit logs
   */
  /*
  // Super Admin: Get audit logs
  getAuditLogs: superAdminProcedure
    .input(
      z.object({
        page: z.number().default(1),
        limit: z.number().default(50),
        userId: z.number().optional(),
        action: z.string().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
       // ... Implementation commented out due to missing schema
       throw new Error("Feature temporarily unavailable");
    }),
  */

  /**
   * Agency Admin: List subaccounts (agents in their agency)
   */
  listSubaccounts: agencyAdminProcedure.query(async ({ ctx }): Promise<any[]> => {
    const db = await getDb();
    if (!db) throw new Error('Database not available');

    // Super admin can view all, agency admin only their agency
    const agencyId = ctx.user.role === 'super_admin' ? undefined : ctx.user.agencyId;

    if (ctx.user.role === 'agency_admin' && !agencyId) {
      throw new Error('Agency admin must be associated with an agency');
    }

    const subaccounts = await db
      .select()
      .from(users)
      .where(and(eq(users.isSubaccount, 1), agencyId ? eq(users.agencyId, agencyId) : undefined))
      .orderBy(desc(users.createdAt));

    return subaccounts.map(toSafeAdminUser);
  }),

  /**
   * Agency Admin: List join requests for their agency
   */
  listJoinRequests: agencyAdminProcedure
    .input(
      z.object({
        status: z.enum(['pending', 'approved', 'rejected']).optional(),
      }),
    )
    .query(async ({ ctx, input }): Promise<any[]> => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      const agencyId = ctx.user.role === 'super_admin' ? undefined : ctx.user.agencyId;

      if (ctx.user.role === 'agency_admin' && !agencyId) {
        throw new Error('Agency admin must be associated with an agency');
      }

      const conditions: SQL[] = [];
      if (agencyId) conditions.push(eq(agencyJoinRequests.agencyId, agencyId));
      if (input.status) conditions.push(eq(agencyJoinRequests.status, input.status));

      const where = conditions.length > 0 ? and(...conditions) : undefined;

      const requests = await db
        .select()
        .from(agencyJoinRequests)
        .where(where)
        .orderBy(desc(agencyJoinRequests.createdAt));

      return requests;
    }),

  /**
   * Agency Admin: Approve/reject join request
   */
  reviewJoinRequest: agencyAdminProcedure
    .input(
      z.object({
        requestId: z.number(),
        status: z.enum(['approved', 'rejected']),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      // Get the request
      const [request] = await db
        .select()
        .from(agencyJoinRequests)
        .where(eq(agencyJoinRequests.id, input.requestId))
        .limit(1);

      if (!request) {
        throw new Error('Join request not found');
      }

      // Verify agency ownership (unless super_admin)
      if (ctx.user.role === 'agency_admin' && request.agencyId !== ctx.user.agencyId) {
        throw new Error('Unauthorized: Can only review requests for your own agency');
      }

      // Update request status
      await db
        .update(agencyJoinRequests)
        .set({
          status: input.status,
          reviewedBy: ctx.user.id,
          reviewedAt: nowAsDbTimestamp(),
        })
        .where(eq(agencyJoinRequests.id, input.requestId));

      // If approved, link user to agency as subaccount
      if (input.status === 'approved') {
        await db
          .update(users)
          .set({
            agencyId: request.agencyId,
            isSubaccount: 1,
          })
          .where(eq(users.id, request.userId));
      }

      await logAudit({
        userId: ctx.user.id,
        action:
          input.status === 'approved'
            ? AuditActions.APPROVE_JOIN_REQUEST
            : AuditActions.REJECT_JOIN_REQUEST,
        targetType: 'join_request',
        targetId: input.requestId,
        metadata: { userId: request.userId, agencyId: request.agencyId },
        req: ctx.req,
      });

      return { success: true };
    }),

  /**
   * Super Admin: Get platform analytics
   */
  getAnalytics: superAdminProcedure.query(async (): Promise<any> => {
    try {
      return await getPlatformAnalytics();
    } catch (error) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: 'Platform analytics are unavailable',
        cause: error,
      });
    }
  }),

  /**
   * Super Admin: Get listing statistics
   */
  getListingStats: superAdminProcedure.query(async (): Promise<any> => {
    try {
      return await getListingStats();
    } catch (error) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: 'Listing statistics are unavailable',
        cause: error,
      });
    }
  }),

  /**
   * Super Admin: List properties for oversight (Super Admin only)
   */
  listProperties: superAdminProcedure
    .input(
      z.object({
        page: z.number().default(1),
        limit: z.number().default(50),
        status: z
          .enum([
            'draft',
            'pending_review',
            'approved',
            'published',
            'rejected',
            'archived',
            'sold',
            'rented',
          ])
          .optional(),
        agencyId: z.number().optional(),
        search: z.string().optional(),
      }).strict(),
    )
    .query(
      async ({
        ctx,
        input,
      }): Promise<{
        properties: any[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }> => {
        const db = await getDb();
        if (!db) throw new Error('Database not available');

        await logAudit({
          userId: ctx.user.id,
          action: AuditActions.VIEW_ALL_PROPERTIES,
          metadata: { filters: input },
          req: ctx.req,
        });

        const offset = (input.page - 1) * input.limit;

        // Build where conditions
        const conditions: SQL[] = [];
        if (input.status) conditions.push(eq(listings.status, input.status));
        if (input.agencyId) {
          conditions.push(eq(listings.agencyId, input.agencyId));
        }
        if (input.search) {
          conditions.push(
            or(
              like(listings.title, `%${input.search}%`),
              like(listings.address, `%${input.search}%`),
              like(listings.slug, `%${input.search}%`),
            )!,
          );
        }

        const where = conditions.length > 0 ? and(...conditions) : undefined;

        // Determine sort order
        let orderByClause = [desc(listings.createdAt)];

        // Phase 5: Smart Admin Queues
        // If viewing pending items, sort by Lowest Readiness (Edge cases) and High Value
        if (input.status === 'pending_review' || input.status === 'approved') {
          // Applying smart sort to approved too? Maybe just pending.
          // Wait, listing status enum usage in where clause:
          // 'pending_review' is the status for submitted listings.
        }

        if (input.status === 'pending_review') {
          orderByClause = [
            asc(listings.readinessScore), // Lowest readiness first (Review edge cases)
            desc(listings.askingPrice), // High value items
            desc(listings.createdAt), // Oldest first if tie
          ];
        }

        const [listingsList, totalResult] = await Promise.all([
          db
            .select({
              id: listings.id,
              title: listings.title,
              askingPrice: listings.askingPrice,
              monthlyRent: listings.monthlyRent,
              status: listings.status,
              approvalStatus: listings.approvalStatus,
              city: listings.city,
              createdAt: listings.createdAt,
              propertyDetails: listings.propertyDetails,
              action: listings.action,

              // Agent Info
              agent: {
                id: agents.id,
                firstName: agents.firstName,
                lastName: agents.lastName,
                profileImage: agents.profileImage,
                isVerified: agents.isVerified,
              },

              // Owner Info (fallback)
              owner: {
                id: users.id,
                firstName: users.firstName,
                lastName: users.lastName,
                email: users.email,
              },

              // Media
              thumbnail: listingMedia.thumbnailUrl,
              mediaType: listingMedia.mediaType,

              // Scores (Phase 2/3)
              readinessScore: listings.readinessScore,
              qualityScore: listings.qualityScore,
            })
            .from(listings)
            .leftJoin(agents, eq(listings.agentId, agents.id))
            .leftJoin(users, eq(listings.ownerId, users.id))
            .leftJoin(listingMedia, eq(listings.mainMediaId, listingMedia.id))
            .where(where)
            .limit(input.limit)
            .offset(offset)
            .orderBy(...orderByClause),
          db
            .select({ count: sql<number>`count(*)` })
            .from(listings)
            .where(where),
        ]);

        const total = Number(totalResult[0]?.count || 0);

        return {
          properties: listingsList.map(l => ({
            ...l,
            // Normalize price for display
            price: l.action === 'rent' ? Number(l.monthlyRent) : Number(l.askingPrice),
            // Calculate Vibe Score (Mock for now, can be enhanced)
            vibeScore: Math.floor(Math.random() * 30) + 70, // Random 70-100 for demo
          })),
          pagination: {
            page: input.page,
            limit: input.limit,
            total,
            totalPages: Math.ceil(total / input.limit),
          },
        };
      },
    ),

  /**
   * Super Admin: Get Property Listing Stats (Health Monitor)
   */
  getPropertiesStats: superAdminProcedure.query(async ({ ctx }): Promise<any> => {
    const db = await getDb();
    if (!db) throw new Error('Database not available');

    const [stats] = await db
      .select({
        totalInventoryValue: sql<string>`sum(${listings.askingPrice})`,
        newListingsToday: sql<number>`count(case when ${listings.createdAt} >= DATE_SUB(NOW(), INTERVAL 24 HOUR) then 1 end)`,
        pendingApprovals: sql<number>`count(case when ${listings.approvalStatus} = 'pending' then 1 end)`,
        // Quality Metrics
        averageQuality: sql<number>`avg(${listings.qualityScore})`,
        featuredCount: sql<number>`count(case when ${listings.qualityScore} >= 90 then 1 end)`,
        optimizedCount: sql<number>`count(case when ${listings.qualityScore} >= 75 AND ${listings.qualityScore} < 90 then 1 end)`,
      })
      .from(listings)
      .where(eq(listings.status, 'published')); // Only count published for inventory value? Or all?
    // Let's count all active listings for inventory value

    // Actually, let's do a separate query for pending approvals to be safe on where clause
    const [pendingResult] = await db
      .select({ count: sql<number>`count(*)` })
      .from(listings)
      .where(eq(listings.approvalStatus, 'pending'));

    return {
      totalInventoryValue: Number(stats?.totalInventoryValue || 0),
      newListingsToday: Number(stats?.newListingsToday || 0),
      pendingApprovals: Number(pendingResult?.count || 0),
      // Quality Stats (Phase 6) - Using raw SQL to be safe if Drizzle types lag
      qualityMetrics: {
        averageScore: Number(stats?.averageQuality || 0),
        featuredCount: Number(stats?.featuredCount || 0),
        optimizedCount: Number(stats?.optimizedCount || 0),
      },
    };
  }),

  /**
   * Super Admin: Get Development Approval Analytics (Fast-Track Monitoring)
   */
  getDevelopmentAnalytics: superAdminProcedure.query(async ({ ctx }): Promise<any> => {
    const db = await getDb();
    if (!db) throw new Error('Database not available');

    // 1. Pending Developments
    const [pendingRes] = await db
      .select({ count: sql<number>`count(*)` })
      .from(developments)
      .where(eq(developments.approvalStatus, 'pending'));

    // 2. Queue Analytics (Approvals & Rejections)
    // Using raw SQL for efficient aggregation of time differences and conditional counts
    const [queueStats] = await db.execute(sql`
        SELECT
            COUNT(*) as total_processed,
            SUM(CASE WHEN status = 'approved' AND review_notes LIKE 'Auto-approved%' THEN 1 ELSE 0 END) as auto_approved,
            SUM(CASE WHEN status = 'approved' AND (review_notes IS NULL OR review_notes NOT LIKE 'Auto-approved%') THEN 1 ELSE 0 END) as manual_approved,
            SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected,
            AVG(CASE 
                WHEN status = 'approved' AND (review_notes IS NULL OR review_notes NOT LIKE 'Auto-approved%') 
                THEN TIMESTAMPDIFF(SECOND, submitted_at, reviewed_at) 
                ELSE NULL 
            END) as avg_manual_seconds
        FROM development_approval_queue
        WHERE status IN ('approved', 'rejected')
    `);

    const stats = (queueStats as any)[0] || {};
    const totalProcessed = Number(stats.total_processed || 0);
    const autoApproved = Number(stats.auto_approved || 0);
    const manualApproved = Number(stats.manual_approved || 0);

    // Ratios
    const approvalRate = totalProcessed > 0 ? (autoApproved + manualApproved) / totalProcessed : 0;
    const autoApprovalRate =
      autoApproved + manualApproved > 0 ? autoApproved / (autoApproved + manualApproved) : 0;

    return {
      pendingCount: Number(pendingRes?.count || 0),
      totalProcessed,
      autoApprovedCount: autoApproved,
      manualApprovedCount: manualApproved,
      rejectedCount: Number(stats.rejected || 0),
      avgManualApprovalSeconds: Number(stats.avg_manual_seconds || 0),
      autoApprovalRate,
    };
  }),

  /**
   * Super Admin: Moderate property listing (approve/reject)
   */
  moderateProperty: superAdminProcedure
    .input(
      z.object({
        propertyId: z.number(),
        action: z.enum(['approve', 'reject', 'archive']),
        reason: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      const [property] = await db
        .select({ sourceListingId: properties.sourceListingId })
        .from(properties)
        .where(eq(properties.id, input.propertyId))
        .limit(1);

      if (!property) throw new Error('Property not found');

      if (property.sourceListingId != null) {
        const listingId = Number(property.sourceListingId);
        if (input.action === 'approve') {
          await approveListing(listingId, ctx.user.id, input.reason);
        } else if (input.action === 'reject') {
          await rejectListing(
            listingId,
            ctx.user.id,
            input.reason || 'Property moderation rejected',
          );
        } else {
          await archiveListing(listingId);
        }

        await logAudit({
          userId: ctx.user.id,
          action:
            input.action === 'approve' ? AuditActions.APPROVE_PROPERTY : AuditActions.REJECT_PROPERTY,
          targetType: 'listing',
          targetId: listingId,
          metadata: {
            propertyId: input.propertyId,
            reason: input.reason,
            lifecycleAction: input.action,
          },
          req: ctx.req,
        });

        return { success: true };
      }

      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message:
          'Unlinked property records are retired. Approve or reject the canonical source Listing instead.',
      });
    }),

  /**
   * Super Admin: Update subscription plan
   */
  /*
  updateSubscription: superAdminProcedure.mutation(async () => { throw new Error("Unavailable"); }),
  */

  /**
   * Super Admin: Get comprehensive revenue analytics
   */
  /*
  getRevenueAnalytics: superAdminProcedure.query(async () => { throw new Error("Unavailable"); }),
  getCommissionBreakdown: superAdminProcedure.query(async () => { throw new Error("Unavailable"); }),
  getSubscriptionRevenue: superAdminProcedure.query(async () => { throw new Error("Unavailable"); }),
  getRevenueByPeriod: superAdminProcedure.query(async () => { throw new Error("Unavailable"); }),
  getRevenueByCategory: superAdminProcedure.query(async () => { throw new Error("Unavailable"); }),
  getLTVAnalytics: superAdminProcedure.query(async () => { throw new Error("Unavailable"); }),
  getRevenueForecast: superAdminProcedure.query(async () => { throw new Error("Unavailable"); }),
  getFailedPayments: superAdminProcedure.query(async () => { throw new Error("Unavailable"); }),
  */

  /**
   * Super Admin: Get General Platform Analytics
   */
  getGeneralAnalytics: superAdminProcedure.query(async (): Promise<any> => {
    const db = await getDb();
    if (!db) throw new Error('Database not available');

    const results = await Promise.all([
      db.select({ count: sql<number>`count(*)` }).from(users),
      db.select({ count: sql<number>`count(*)` }).from(agencies),
      db.select({ count: sql<number>`count(*)` }).from(listings),
      db
        .select({ count: sql<number>`count(*)` })
        .from(listings)
        .where(eq(listings.status, 'published')),
      db
        .select({ count: sql<number>`count(*)` })
        .from(users)
        .where(eq(users.role, 'agent')),
      db.select().from(users).orderBy(desc(users.createdAt)).limit(5),
      db.select().from(listings).orderBy(desc(listings.createdAt)).limit(5),
    ]);

    const [
      totalUsers,
      totalAgencies,
      totalListings,
      activeListings,
      totalAgents,
      recentUsers,
      recentListings,
    ] = results as [
      { count: number }[],
      { count: number }[],
      { count: number }[],
      { count: number }[],
      { count: number }[],
      any[],
      any[],
    ];

    return {
      counts: {
        users: Number(totalUsers[0]?.count || 0),
        agencies: Number(totalAgencies[0]?.count || 0),
        listings: Number(totalListings[0]?.count || 0),
        activeListings: Number(activeListings[0]?.count || 0),
        agents: Number(totalAgents[0]?.count || 0),
      },
      recentActivity: {
        users: recentUsers.map(toSafeAdminUser),
        listings: recentListings,
      },
    };
  }),

  /**
   * Super Admin: Get agents by status for approval
   */
  getPendingAgents: superAdminProcedure
    .input(
      z.object({
        status: z.enum(['pending', 'approved', 'rejected', 'suspended']).optional(),
      }),
    )
    .query(async ({ input }): Promise<any[]> => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      const where = input.status ? eq(agents.status, input.status) : undefined;

      const agentsList = await db
        .select({
          id: agents.id,
          userId: agents.userId,
          displayName: agents.displayName,
          phone: agents.phone,
          phoneNumber: agents.phone,
          email: agents.email,
          bio: agents.bio,
          licenseNumber: agents.licenseNumber,
          specializations: agents.specialization,
          status: agents.status,
          rejectionReason: agents.rejectionReason,
          createdAt: agents.createdAt,
          updatedAt: agents.updatedAt,
          approvedAt: agents.approvedAt,
        })
        .from(agents)
        .where(where)
        .orderBy(desc(agents.createdAt));

      return agentsList;
    }),

  /**
   * Super Admin: Approve agent application
   */
  approveAgent: superAdminProcedure
    .input(
      z.object({
        agentId: z.number(),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      const [agent] = await db
        .select({ userId: agents.userId, status: agents.status })
        .from(agents)
        .where(eq(agents.id, input.agentId))
        .limit(1);

      if (!agent) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Agent application not found',
        });
      }

      if (agent.status !== 'pending' && agent.status !== 'rejected') {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            agent.status === 'suspended'
              ? 'Suspended agent accounts must be restored through their dedicated review process'
              : 'Only pending or rejected agent profiles can be approved',
        });
      }

      await db
        .update(agents)
        .set({
          status: 'approved',
          rejectionReason: null,
          approvedBy: ctx.user.id,
          approvedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
          updatedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
        })
        .where(eq(agents.id, input.agentId));

      if (agent.userId) {
        await db.insert(notifications).values({
          userId: agent.userId,
          type: 'system_alert',
          title: 'Profile approved',
          content:
            'Your Property Listify agent profile has been approved. Your public presence is now eligible for discovery surfaces.',
          data: JSON.stringify({ agentId: input.agentId, approvalStatus: 'approved' }),
          isRead: 0,
        });
      }

      await logAudit({
        userId: ctx.user.id,
        action: AuditActions.APPROVE_JOIN_REQUEST,
        targetType: 'agent',
        targetId: input.agentId,
        metadata: { status: 'approved', previousStatus: agent.status },
        req: ctx.req,
      });

      return { success: true };
    }),

  /**
   * Super Admin: Reject agent application
   */
  rejectAgent: superAdminProcedure
    .input(
      z.object({
        agentId: z.number(),
        reason: z.string(),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      await db
        .update(agents)
        .set({
          status: 'rejected',
          rejectionReason: input.reason,
          updatedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
        })
        .where(eq(agents.id, input.agentId));

      const [rejectedAgent] = await db
        .select({ userId: agents.userId })
        .from(agents)
        .where(eq(agents.id, input.agentId))
        .limit(1);
      if (rejectedAgent?.userId) {
        await db.insert(notifications).values({
          userId: rejectedAgent.userId,
          type: 'system_alert',
          title: 'Profile needs attention',
          content: `Your Property Listify agent profile was not approved.${input.reason ? ` Reason: ${input.reason}` : ''}`,
          data: JSON.stringify({ agentId: input.agentId, approvalStatus: 'rejected' }),
          isRead: 0,
        });
      }

      await logAudit({
        userId: ctx.user.id,
        action: AuditActions.REJECT_JOIN_REQUEST,
        targetType: 'agent',
        targetId: input.agentId,
        metadata: { status: 'rejected', reason: input.reason },
        req: ctx.req,
      });

      return { success: true };
    }),

  /**
   * Admin: List pending developments
   */
  adminListPendingDevelopments: superAdminProcedure.query(async ({ ctx }): Promise<any[]> => {
    const db = await getDb();
    if (!db) throw new Error('Database not available');

    // Sort by submittedAt desc
    const pendingDevs = await db
      .select({
        development: developments,
        publisher: cataloguePublishers,
        organisation: developerOrganisations,
        queueEntry: developmentApprovalQueue,
      })
      .from(developmentApprovalQueue)
      .innerJoin(developments, eq(developmentApprovalQueue.developmentId, developments.id))
      .innerJoin(cataloguePublishers, eq(developments.cataloguePublisherId, cataloguePublishers.id))
      .leftJoin(
        developerOrganisations,
        eq(cataloguePublishers.developerOrganisationId, developerOrganisations.id),
      )
      .where(eq(developmentApprovalQueue.status, 'pending'))
      .orderBy(desc(developmentApprovalQueue.submittedAt));

    const geographyByDevelopmentId = await listDevelopmentPlaceGeography(
      pendingDevs.map(item => Number(item.development.id)),
    );

    return pendingDevs.map(item => {
      const {
        city,
        province,
        suburb,
        locationId,
        ...development
      } = item.development;
      void city;
      void province;
      void suburb;
      void locationId;
      return {
        ...development,
        locationLabels:
          geographyByDevelopmentId.get(Number(item.development.id))?.locationLabels ?? [],
        developerName: item.publisher.name,
        submittedAt: item.queueEntry.submittedAt,
        queueId: item.queueEntry.id,
      };
    });
  }),

  /**
   * Admin: Review-time unit inventory for a submitted development. A reviewer
   * must be able to inspect the sellable stock they are approving without a
   * public page (which unpublished developments cannot serve).
   */
  adminGetReviewUnitTypes: superAdminProcedure
    .input(z.object({ developmentId: z.number() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      const rows = await db
        .select({
          id: unitTypes.id,
          name: unitTypes.name,
          label: unitTypes.label,
          bedrooms: unitTypes.bedrooms,
          bathrooms: unitTypes.bathrooms,
          basePriceFrom: unitTypes.basePriceFrom,
          basePriceTo: unitTypes.basePriceTo,
          monthlyRentFrom: unitTypes.monthlyRentFrom,
          monthlyRentTo: unitTypes.monthlyRentTo,
          totalUnits: unitTypes.totalUnits,
          availableUnits: unitTypes.availableUnits,
          reservedUnits: unitTypes.reservedUnits,
          isActive: unitTypes.isActive,
          displayOrder: unitTypes.displayOrder,
          internalNotes: unitTypes.internalNotes,
        })
        .from(unitTypes)
        .where(eq(unitTypes.developmentId, input.developmentId))
        .orderBy(unitTypes.displayOrder, unitTypes.id);

      return rows;
    }),

  adminGetDevelopmentPlaceAssignmentContext: superAdminProcedure
    .input(z.object({ developmentId: z.number().int().positive() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      const [phases, assignments] = await Promise.all([
        db
          .select({
            id: developmentPhases.id,
            name: developmentPhases.name,
            phaseNumber: developmentPhases.phaseNumber,
          })
          .from(developmentPhases)
          .where(eq(developmentPhases.developmentId, input.developmentId))
          .orderBy(asc(developmentPhases.phaseNumber), asc(developmentPhases.id)),
        db
          .select({
            id: developmentPlaceAssignments.id,
            phaseId: developmentPlaceAssignments.phaseId,
            placeId: developmentPlaceAssignments.placeId,
            assignmentKind: developmentPlaceAssignments.assignmentKind,
            reviewState: developmentPlaceAssignments.reviewState,
            evidenceReference: developmentPlaceAssignments.evidenceReference,
            reviewNote: developmentPlaceAssignments.reviewNote,
            reviewedByUserId: developmentPlaceAssignments.reviewedByUserId,
            reviewedAt: developmentPlaceAssignments.reviewedAt,
            placeName: placeName.name,
            phaseName: developmentPhases.name,
          })
          .from(developmentPlaceAssignments)
          .innerJoin(place, eq(place.placeId, developmentPlaceAssignments.placeId))
          .leftJoin(
            placeName,
            and(
              eq(placeName.placeId, place.placeId),
              eq(placeName.nameRole, 'preferred_public'),
              eq(placeName.nameState, 'active'),
            ),
          )
          .leftJoin(
            developmentPhases,
            and(
              eq(developmentPhases.id, developmentPlaceAssignments.phaseId),
              eq(developmentPhases.developmentId, developmentPlaceAssignments.developmentId),
            ),
          )
          .where(eq(developmentPlaceAssignments.developmentId, input.developmentId))
          .orderBy(asc(developmentPlaceAssignments.id)),
      ]);

      return { phases, assignments };
    }),

  adminReviewDevelopmentPlaceAssignment: superAdminProcedure
    .input(
      z.object({
        developmentId: z.number().int().positive(),
        phaseId: z.number().int().positive().nullable(),
        placeId: z.string().trim().max(40),
        evidenceReference: z.string().trim().min(1).max(1000),
        reviewNote: z.string().trim().max(2000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await recordReviewedDevelopmentPlaceAssignment({
        ...input,
        assignmentKind: 'site',
        reviewerUserId: ctx.user.id,
      });

      await logAudit({
        userId: ctx.user.id,
        action: AuditActions.UPDATE_DEVELOPMENT,
        targetType: 'development',
        targetId: input.developmentId,
        metadata: {
          action: 'reviewed_site_place_assignment',
          phaseId: input.phaseId,
          placeId: input.placeId,
          evidenceReference: input.evidenceReference,
          reviewNote: input.reviewNote || null,
        },
        req: ctx.req,
      });

      return { success: true };
    }),

  adminWithdrawDevelopmentPlaceAssignment: superAdminProcedure
    .input(
      z.object({
        assignmentId: z.number().int().positive(),
        reviewNote: z.string().trim().min(1).max(2000),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { developmentId } = await withdrawReviewedDevelopmentPlaceAssignment({
        ...input,
        reviewerUserId: ctx.user.id,
      });

      await logAudit({
        userId: ctx.user.id,
        action: AuditActions.UPDATE_DEVELOPMENT,
        targetType: 'development',
        targetId: developmentId,
        metadata: {
          action: 'withdrew_site_place_assignment',
          assignmentId: input.assignmentId,
          reviewNote: input.reviewNote,
        },
        req: ctx.req,
      });

      return { success: true };
    }),

  /**
   * Admin: Approve development
   */
  adminApproveDevelopment: superAdminProcedure
    .input(
      z.object({
        developmentId: z.number(),
        complianceChecks: z.record(z.boolean()).optional(),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean; published: boolean }> => {
      const reviewed = await developmentService.approveDevelopment(
        input.developmentId,
        ctx.user.id,
        input.complianceChecks,
      );

      // Approval can land as approve-and-publish OR approved-private when the
      // developer's Launch Access is inactive. Callers must know which
      // outcome occurred instead of assuming publication.
      const published = Number(reviewed?.isPublished ?? 0) === 1;

      await logAudit({
        userId: ctx.user.id,
        action: AuditActions.UPDATE_DEVELOPMENT,
        targetType: 'development',
        targetId: input.developmentId,
        metadata: { action: 'approve', compliance: input.complianceChecks, published },
        req: ctx.req,
      });

      return { success: true, published };
    }),

  /**
   * Admin: Reject development
   */
  adminRejectDevelopment: superAdminProcedure
    .input(
      z.object({
        developmentId: z.number(),
        reason: z.string().trim().min(1, 'A rejection reason is required.'),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
      await developmentService.rejectDevelopment(input.developmentId, ctx.user.id, input.reason);

      await logAudit({
        userId: ctx.user.id,
        action: AuditActions.UPDATE_DEVELOPMENT,
        targetType: 'development',
        targetId: input.developmentId,
        metadata: { action: 'reject', reason: input.reason },
        req: ctx.req,
      });

      return { success: true };
    }),

  getDevelopmentAuditLogs: superAdminProcedure
    .input(
      z.object({
        developmentId: z.number(),
        limit: z.number().optional(),
        offset: z.number().optional(),
      }),
    )
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      const limit = Math.min(Math.max(input.limit ?? 25, 1), 100);
      const offset = Math.max(input.offset ?? 0, 0);

      const rows = await db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          metadata: auditLogs.metadata,
          createdAt: auditLogs.createdAt,
          userName: users.name,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.userId, users.id))
        .where(
          and(
            eq(auditLogs.targetType, 'development'),
            eq(auditLogs.targetId, input.developmentId),
          ),
        )
        .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
        .limit(limit)
        .offset(offset);

      return { logs: rows.map(row => ({ ...row, user: { name: row.userName } })), total: rows.length };
    }),

  /**
   * Admin: Request changes (Soft Rejection)
   */
  adminRequestChanges: superAdminProcedure
    .input(
      z.object({
        developmentId: z.number(),
        feedback: z.string().trim().min(1, 'Feedback is required.'),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ success: boolean }> => {
      await developmentService.requestChanges(input.developmentId, ctx.user.id, input.feedback);

      await logAudit({
        userId: ctx.user.id,
        action: AuditActions.UPDATE_DEVELOPMENT,
        targetType: 'development',
        targetId: input.developmentId,
        metadata: { action: 'request_changes', feedback: input.feedback },
        req: ctx.req,
      });

      return { success: true };
    }),

  /**
   * Admin: Get Audit Logs for a Development
   */
  /*
  getDevelopmentAuditLogs: superAdminProcedure.query(async () => { throw new Error("Unavailable"); }),
  */

  /**
   * =====================================================
   * COMPATIBILITY STUBS (API CONTRACT STABILIZATION)
   * These exist to satisfy frontend expectations.
   * Real implementations will replace these later.
   * =====================================================
   */

  getPlatformSettings: superAdminProcedure.query(async () => {
    const settings = await getAllPlatformSettings();
    return settings.map(setting => ({
      id: setting.id,
      key: setting.settingKey,
      value: setting.settingValue,
      description: setting.description,
      category: setting.category,
      isPublic: setting.isPublic,
      updatedBy: setting.updatedBy,
      createdAt: setting.createdAt,
      updatedAt: setting.updatedAt,
    }));
  }),

  updatePlatformSetting: superAdminProcedure
    .input(
      z.object({
        key: z.string().min(1),
        value: z.any(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await setPlatformSetting(input.key, input.value, ctx.user.id);
      return { success: true };
    }),

  getRevenueAnalytics: superAdminProcedure.query(async () => {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: 'Revenue analytics is unavailable until a canonical billing analytics authority is approved.',
    });
  }),

  /**
   * Frontend expects `getSystemStats`
   * Map it to existing ecosystem stats for now
   */
  getSystemStats: superAdminProcedure.query(async () => {
    return await getEcosystemStats();
  }),
});
