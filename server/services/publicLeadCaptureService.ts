import { isProfileIntent, type ProfileIntent } from '../../shared/agentProfileIntent';
import { loadProfileIntents, profileIntentNote } from './agentProfileIntent';
import { TRPCError } from '@trpc/server';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { getDb } from '../db';
import { slLeadContexts, slMessages, users } from '../../drizzle/schema';
import { listCurrentActiveAgencyMembershipsByAgentId } from './agencyMembershipService';
import {
  agencies,
  agents,
  billableAccounts,
  cataloguePublishers,
  commercialLeadContexts,
  developerOrganisations,
  developerOrganisationMemberships,
  developmentSupersessions,
  developments,
  leads,
  leadActivities,
  listings,
  notifications,
  plans,
  properties,
  subscriptions,
  unitTypes,
} from '../../drizzle/schema';
import { cataloguePublisherService } from './cataloguePublisherService';
import { recordAgentOsEventForAgentId } from './agentOsEventService';
import { getOrCreateProspectIdentity, recordProspectLeadAction } from './prospectJourneyService';
import {
  createLeadDeliveryInTransaction,
  getLeadDeliverySnapshot,
  publicStatusForDelivery,
  toMySqlDateTime,
  type LeadDeliveryRecipientType,
  type LeadDeliveryStatus,
} from './leadDeliveryService';
import {
  resolvePublicBrandOnlyCustody,
  resolvePublicDevelopmentCustody,
  resolvePublicAgentProfileCustody,
  resolvePublicAgencyCustody,
  type PublicBrandOwnershipCandidate,
  type PublicDevelopmentOwnershipCandidates,
  type PublicLeadCustody,
  type PublicLeadCustodyResolution,
  type PublicLeadRecipientType,
  type PublicSupplyOrigin,
} from './publicLeadCustodyService';
import { evaluatePublicDevelopmentEligibility } from './publicDevelopmentEligibility';
import { getDevelopmentPlaceGeography } from './developmentPlaceAssignmentService';
import { getDeveloperPublicationAccess } from './developerPublicationAccess';
import { EmailService } from '../_core/emailService';
import { loadEntitledAgencyIds } from './agencyPublicEligibilityService';
import { isPaidMvpLaunchAccessSubscriptionEntitled } from './planAccessService';
import { isCommercialActivationAvailable } from './commercialActivationPolicy';
import { resolvePublicPropertyEligibility } from './publicPropertyEligibilityService';
import { resolveSharedLivingLeadCustody } from './sharedLivingEnquiryService';
import { PUBLIC_LEAD_INPUT_LIMITS } from './publicLeadInputContract';
import { COMMERCIAL_CANONICAL_ASSIGNMENT_BLOCKER } from '../../shared/commercial-domain';
import { LAND_CANONICAL_ASSIGNMENT_BLOCKER } from '../../shared/land-domain';
import { isLandVerticalAvailable } from '../../shared/landLaunchPolicy';
import '../_core/landRuntime';
import { SHARED_LIVING_CANONICAL_ASSIGNMENT_BLOCKER } from '../../shared/sharedLivingDomain';
import { safeErrorSummary } from '../_core/safeError';

type LeadType = 'inquiry' | 'viewing_request' | 'offer' | 'callback';
type LeadInsert = typeof leads.$inferInsert;

interface AffordabilityData {
  monthlyIncome?: number;
  monthlyExpenses?: number;
  monthlyDebts?: number;
  availableDeposit?: number;
  maxAffordable?: number;
  calculatedAt?: string;
}

export interface PublicLeadCaptureInput {
  /** Set only by an authenticated server boundary; never a public client field. */
  authenticatedUserId?: number;
  listingId?: number;
  commercialAvailabilityId?: number;
  /** Shared Living context: enquire against a published place/space pair. */
  slPlaceId?: number;
  slSpaceId?: number;
  propertyId?: number;
  developmentId?: number;
  cataloguePublisherId?: number;
  transactionType?: 'for_sale' | 'for_rent';
  agencyId?: number;
  agentId?: number;
  profileIntent?: ProfileIntent;
  unitId?: string;
  unitName?: string;
  unitPriceFrom?: number;
  unitBedrooms?: number;
  unitBathrooms?: number;
  name: string;
  email: string;
  phone?: string;
  message?: string;
  leadType?: LeadType;
  source?: string;
  sourceSurface?: string;
  leadSource?: string;
  referrerUrl?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  affordabilityData?: AffordabilityData;
  captureRequestId?: string;
  consent?: {
    accepted: true;
    version: string;
    source?: string;
  };
}

export interface ResolvedLeadOwnership {
  listingId?: number;
  propertyId?: number;
  developmentId?: number;
  cataloguePublisherId?: number;
  agencyId?: number;
  agentId?: number;
  developerId?: number;
  supplyOrigin: PublicSupplyOrigin;
  leadCustody: PublicLeadCustody;
  recipientType: LeadDeliveryRecipientType;
  recipientId: number | null;
  leadDeliveryMethod: 'crm_export' | 'manual';
  brandLeadStatus?: 'captured' | 'delivered_unsubscribed' | 'delivered_subscriber';
  reason?: string | null;
  commercialContext?: {
    commercialAssetId: number;
    commercialSpaceId: number;
    commercialAvailabilityId: number;
  };
  sharedLivingContext?: {
    placeId: number;
    spaceId: number | null;
    recipientUserId: number;
    spaceLabelSnapshot: string;
    spaceTypeSnapshot: string;
  };
}

export interface PublicLeadCaptureResult {
  success: true;
  leadId: number;
  route: 'brand' | 'direct';
  delivered: boolean;
  deliveryStatus: LeadDeliveryStatus;
  deliveryMethod: 'crm_export' | 'manual';
  deliveryId?: number;
  deliveryAttemptId?: string;
  duplicate?: boolean;
  supplyOrigin: PublicSupplyOrigin;
  leadCustody: PublicLeadCustody;
  recipientType: PublicLeadRecipientType | 'brand';
  recipientId: number | null;
  brandLeadStatus?: 'captured' | 'delivered_unsubscribed' | 'delivered_subscriber';
  message?: string;
}

function positiveId(value: unknown): number | undefined {
  const normalized = Number(value || 0);
  return Number.isSafeInteger(normalized) && normalized > 0 ? normalized : undefined;
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function normalizePhone(value: unknown): string {
  return String(value || '').replace(/[^0-9+]/g, '');
}

function normalizeName(value: unknown): string {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function normalizeMaterialText(value: unknown): string {
  return String(value || '')
    .replace(/\r\n/g, '\n')
    .trim();
}

function normalizeOptionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const normalized = Number(value);
  return Number.isFinite(normalized) ? normalized : null;
}

function normalizeJsonValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    try {
      return normalizeJsonValue(JSON.parse(value));
    } catch {
      return value;
    }
  }
  if (Array.isArray(value)) return value.map(normalizeJsonValue);
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, normalizeJsonValue(entry)]),
    );
  }
  return value;
}

function jsonValuesMatch(left: unknown, right: unknown): boolean {
  return JSON.stringify(normalizeJsonValue(left)) === JSON.stringify(normalizeJsonValue(right));
}

function normalizeLeadSource(value?: string | null): string {
  const normalized = (value || '').trim().toLowerCase();

  if (!normalized) return 'web';

  if (normalized === 'website' || normalized === 'site' || normalized === 'direct') {
    return 'web';
  }

  if (
    normalized === 'property_listify' ||
    normalized === 'property' ||
    normalized === 'property-page'
  ) {
    return 'property_detail';
  }

  if (
    normalized === 'agent' ||
    normalized === 'agent-page' ||
    normalized === 'agent_detail' ||
    normalized === 'agent-detail' ||
    normalized === 'agent_profile' ||
    normalized === 'agent_profile_enquiry'
  ) {
    return 'agent_profile';
  }

  if (
    normalized === 'agency' ||
    normalized === 'agency-page' ||
    normalized === 'agency_detail' ||
    normalized === 'agency-detail' ||
    normalized === 'agency_profile' ||
    normalized === 'agency_profile_enquiry'
  ) {
    return 'agency_profile';
  }

  if (normalized === 'development' || normalized === 'development-page') {
    return 'development_detail';
  }

  if (normalized === 'referrer') {
    return 'referral';
  }

  return normalized;
}

function coerceLeadType(input?: string): LeadType {
  if (input === 'viewing_request') return 'viewing_request';
  if (input === 'offer') return 'offer';
  if (input === 'callback') return 'callback';
  return 'inquiry';
}

function isDuplicateKeyError(error: unknown): boolean {
  const code = String((error as { code?: unknown })?.code || '');
  const message = String((error as { message?: unknown })?.message || '').toLowerCase();
  return code === 'ER_DUP_ENTRY' || code === '1062' || message.includes('duplicate entry');
}

function getPublicTargetCount(input: PublicLeadCaptureInput): number {
  const ordinaryTargetCount = [
    input.listingId,
    input.propertyId,
    input.developmentId,
    input.cataloguePublisherId,
    input.agentId,
    input.agencyId,
  ].filter(value => positiveId(value) !== undefined).length;
  return ordinaryTargetCount + (positiveId(input.slPlaceId) || positiveId(input.slSpaceId) ? 1 : 0);
}

/**
 * Shared Living has its own place/space lead authority. It cannot be blended
 * with a residential, commercial, development, brand, or client-supplied
 * recipient target and then silently choose one of them.
 */
function assertCanonicalLeadTarget(input: PublicLeadCaptureInput): void {
  const hasSharedLivingTarget =
    positiveId(input.slPlaceId) !== undefined || positiveId(input.slSpaceId) !== undefined;
  if (hasSharedLivingTarget) {
    if (positiveId(input.slPlaceId) === undefined || positiveId(input.slSpaceId) === undefined) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message:
          'A Shared Living enquiry must identify both its residence and accommodation space.',
      });
    }
    if (
      [
        input.listingId,
        input.propertyId,
        input.developmentId,
        input.cataloguePublisherId,
        input.agentId,
        input.agencyId,
      ].some(value => positiveId(value) !== undefined)
    ) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'A Shared Living enquiry cannot target another Property Listify lead destination.',
      });
    }
    return;
  }

  const directAgencyId = positiveId(input.agencyId);
  if (directAgencyId) {
    // Property, listing, development and brand flows retain their existing
    // canonical ownership and ignore client-selected recipient ids. Only a
    // standalone agency target enters the agency-only route.
    const hasCanonicalContentTarget = [
      input.listingId,
      input.propertyId,
      input.developmentId,
      input.cataloguePublisherId,
    ].some(value => positiveId(value) !== undefined);
    if (!hasCanonicalContentTarget) {
      if (
        positiveId(input.agentId) !== undefined ||
        positiveId(input.commercialAvailabilityId) !== undefined
      ) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'An agency enquiry must target only the agency.',
        });
      }
      return;
    }
  }

  if (positiveId(input.listingId)) {
    // Land enquiries are accepted only while the Land vertical is available; the
    // listing itself is checked for approved, live, deliverable status in resolveLeadOwnership.
    if (!positiveId(input.commercialAvailabilityId) && isLandVerticalAvailable()) return;
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: positiveId(input.commercialAvailabilityId)
        ? COMMERCIAL_CANONICAL_ASSIGNMENT_BLOCKER
        : LAND_CANONICAL_ASSIGNMENT_BLOCKER,
    });
  }
}

function assertPublicCaptureInput(input: PublicLeadCaptureInput) {
  assertCanonicalLeadTarget(input);
  if (
    input.profileIntent !== undefined &&
    (!isProfileIntent(input.profileIntent) || !positiveId(input.agentId) ||
      getPublicTargetCount(input) !== 1 || input.commercialAvailabilityId !== undefined)
  ) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Choose a valid agent profile enquiry purpose.' });
  }
  const captureRequestId = input.captureRequestId?.trim() || '';
  if (
    captureRequestId.length < PUBLIC_LEAD_INPUT_LIMITS.captureRequestIdMin ||
    (input.captureRequestId?.length || 0) > PUBLIC_LEAD_INPUT_LIMITS.captureRequestId
  ) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'A stable enquiry request ID is required.',
    });
  }

  const consentVersion = input.consent?.version?.trim() || '';
  if (
    !input.consent?.accepted ||
    !consentVersion ||
    (input.consent?.version?.length || 0) > PUBLIC_LEAD_INPUT_LIMITS.consentVersion
  ) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Consent is required before submitting an enquiry.',
    });
  }

  if (
    input.consent.source &&
    input.consent.source.length > PUBLIC_LEAD_INPUT_LIMITS.consentSource
  ) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'The consent source is too long.' });
  }

  if (!input.name?.trim() || input.name.length > PUBLIC_LEAD_INPUT_LIMITS.name) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'A valid prospect name is required.' });
  }

  if (
    !input.email?.trim() ||
    input.email.length > PUBLIC_LEAD_INPUT_LIMITS.email ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())
  ) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'A valid prospect email is required.' });
  }

  if (input.phone && input.phone.length > PUBLIC_LEAD_INPUT_LIMITS.phone) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'The prospect phone number is too long.' });
  }

  if (input.message && input.message.length > PUBLIC_LEAD_INPUT_LIMITS.message) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'The enquiry message is too long.' });
  }

  for (const [label, value] of [
    ['lead source', input.source],
    ['lead source', input.leadSource],
    ['source surface', input.sourceSurface],
  ] as const) {
    if (value && value.length > PUBLIC_LEAD_INPUT_LIMITS.source) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: `The ${label} is too long.` });
    }
  }

  if (input.referrerUrl && input.referrerUrl.length > PUBLIC_LEAD_INPUT_LIMITS.referrerUrl) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'The referrer URL is too long.' });
  }

  for (const value of [input.utmSource, input.utmMedium, input.utmCampaign]) {
    if (value && value.length > PUBLIC_LEAD_INPUT_LIMITS.utm) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'The campaign attribution is too long.',
      });
    }
  }

  if (input.unitId && input.unitId.length > PUBLIC_LEAD_INPUT_LIMITS.unitId) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'The unit identifier is too long.' });
  }

  if (input.unitName && input.unitName.length > PUBLIC_LEAD_INPUT_LIMITS.unitName) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'The unit name is too long.' });
  }

  if (
    input.affordabilityData?.calculatedAt &&
    input.affordabilityData.calculatedAt.length > PUBLIC_LEAD_INPUT_LIMITS.calculatedAt
  ) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'The affordability calculation timestamp is too long.',
    });
  }

  if (getPublicTargetCount(input) === 0) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message:
        'A public listing, property, development, brand, agent or agency target is required.',
    });
  }

  if (input.unitId && !positiveId(input.developmentId)) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Unit context must belong to a development enquiry.',
    });
  }
}

async function selectBrand(database: any, brandId: number) {
  const [brand] = await database
    .select({
      id: cataloguePublishers.id,
      authorityKind: cataloguePublishers.authorityKind,
      developerOrganisationId: cataloguePublishers.developerOrganisationId,
      isVisible: cataloguePublishers.isVisible,
      sourceAttribution: cataloguePublishers.sourceAttribution,
    })
    .from(cataloguePublishers)
    .where(eq(cataloguePublishers.id, brandId))
    .limit(1);
  return brand
    ? {
        ...brand,
        isSubscriber: brand.authorityKind === 'developer_first_party' ? 1 : 0,
      }
    : null;
}

async function loadDeveloperCandidates(database: any, ids: number[]) {
  const normalizedIds = Array.from(new Set(ids.filter(id => id > 0)));
  if (normalizedIds.length === 0) return new Map<number, any>();

  const organisationRows = await database
    .select({ id: developerOrganisations.id, status: developerOrganisations.status })
    .from(developerOrganisations)
    .where(inArray(developerOrganisations.id, normalizedIds));

  return new Map<number, any>(
    organisationRows.map((organisation: any) => [
      Number(organisation.id),
      {
        id: Number(organisation.id),
        organisationId: Number(organisation.id),
        userId: null,
        status: organisation.status || null,
      },
    ]),
  );
}

function mapCustodyResolution(
  input: {
    propertyId?: number;
    developmentId?: number;
    cataloguePublisherId?: number;
  },
  custody: PublicLeadCustodyResolution,
): ResolvedLeadOwnership {
  return {
    propertyId: input.propertyId,
    developmentId: input.developmentId,
    cataloguePublisherId: input.cataloguePublisherId,
    agencyId: custody.agencyId || undefined,
    agentId: custody.agentId || undefined,
    developerId: custody.developerId || undefined,
    supplyOrigin: custody.supplyOrigin,
    leadCustody: custody.leadCustody,
    recipientType: custody.recipientType,
    recipientId: custody.recipientId,
    leadDeliveryMethod: custody.leadDeliveryMethod,
    brandLeadStatus: custody.brandLeadStatus || undefined,
    reason: custody.reason,
  };
}

async function isRecipientCommerciallyDeliverable(
  agentId: number | null | undefined,
  agencyId: number | null | undefined,
): Promise<{ eligible: boolean; reason: string }> {
  const database = await getDb();
  if (!database) return { eligible: false, reason: 'Enquiry delivery is temporarily unavailable.' };

  const commercialAgencyId = positiveId(agencyId);

  if (agentId) {
    const [agent] = await database
      .select({
        status: agents.status,
        userId: agents.userId,
      })
      .from(agents)
      .where(eq(agents.id, agentId))
      .limit(1);
    if (!agent || agent.status !== 'approved') {
      return {
        eligible: false,
        reason: 'The assigned listing agent is not an approved recipient.',
      };
    }

    const individualSubscriptions = agent.userId
      ? await database
          .select({ subscription: subscriptions, plan: plans })
          .from(subscriptions)
          .innerJoin(plans, eq(subscriptions.planId, plans.id))
          .where(
            and(
              eq(subscriptions.ownerType, 'agent'),
              eq(subscriptions.ownerId, Number(agent.userId)),
              sql`EXISTS (
                SELECT 1 FROM ${billableAccounts} account
                WHERE account.id = ${subscriptions.billableAccountId}
                  AND account.account_kind = 'agent'
                  AND account.user_id = ${agent.userId}
              )`,
            ),
          )
      : [];

    let agencyEntitled = false;
    if (commercialAgencyId) {
      // A Commercial Listing carries durable supplier custody, but new public
      // opportunities still require the assigned person to hold a current
      // canonical membership in that same commercial owner. Never derive
      // this relationship from the mutable Agent profile affiliation.
      const membership = (
        await listCurrentActiveAgencyMembershipsByAgentId(database, [Number(agentId)])
      ).get(Number(agentId));
      if (!membership || Number(membership.agencyId) !== commercialAgencyId) {
        return {
          eligible: false,
          reason:
            'The assigned listing agent no longer holds a current membership in the owning agency.',
        };
      }

      const agencySubscriptions = await database
        .select({ subscription: subscriptions, plan: plans })
        .from(subscriptions)
        .innerJoin(plans, eq(subscriptions.planId, plans.id))
        .where(
          and(
            eq(subscriptions.ownerType, 'agency'),
            eq(subscriptions.ownerId, commercialAgencyId),
            sql`EXISTS (
              SELECT 1 FROM ${billableAccounts} account
              WHERE account.id = ${subscriptions.billableAccountId}
                AND account.account_kind = 'agency'
                AND account.agency_id = ${subscriptions.ownerId}
            )`,
          ),
        );
      agencyEntitled =
        isCommercialActivationAvailable(process.env, 'agency_launch_access') &&
        agencySubscriptions.some(subscription =>
          isPaidMvpLaunchAccessSubscriptionEntitled(
            subscription.subscription,
            subscription.plan,
            'agency',
          ),
        );
    }

    const individuallyEntitled =
      isCommercialActivationAvailable(process.env, 'agent_launch_access') &&
      individualSubscriptions.some(subscription =>
        isPaidMvpLaunchAccessSubscriptionEntitled(
          subscription.subscription,
          subscription.plan,
          'agent',
        ),
      );
    // If the inventory names an agency commercial owner, current membership
    // and that agency's term are the only authority. An individual term must
    // not keep a member receiving new enquiries after agency expiry.
    if (!(commercialAgencyId ? agencyEntitled : individuallyEntitled)) {
      return {
        eligible: false,
        reason: 'The assigned listing agent is not an eligible active recipient.',
      };
    }

    return { eligible: true, reason: '' };
  }

  if (commercialAgencyId) {
    const [agency] = await database
      .select({ isVerified: agencies.isVerified })
      .from(agencies)
      .where(eq(agencies.id, commercialAgencyId))
      .limit(1);
    if (!agency || Number(agency.isVerified || 0) !== 1) {
      return {
        eligible: false,
        reason: 'The owning agency is not an active verified organization.',
      };
    }

    const agencySubscriptions = await database
      .select({ subscription: subscriptions, plan: plans })
      .from(subscriptions)
      .innerJoin(plans, eq(subscriptions.planId, plans.id))
      .where(
        and(
          eq(subscriptions.ownerType, 'agency'),
          eq(subscriptions.ownerId, commercialAgencyId),
          sql`EXISTS (
            SELECT 1 FROM ${billableAccounts} account
            WHERE account.id = ${subscriptions.billableAccountId}
              AND account.account_kind = 'agency'
              AND account.agency_id = ${subscriptions.ownerId}
          )`,
        ),
      );
    if (
      !isCommercialActivationAvailable(process.env, 'agency_launch_access') ||
      !agencySubscriptions.some(subscription =>
        isPaidMvpLaunchAccessSubscriptionEntitled(
          subscription.subscription,
          subscription.plan,
          'agency',
        ),
      )
    ) {
      return {
        eligible: false,
        reason: 'The owning agency is not commercially eligible to receive new enquiries.',
      };
    }
    return { eligible: true, reason: '' };
  }

  return { eligible: false, reason: 'The marketing authority has no deliverable recipient.' };
}

/** Persists the in-app notification in the capture transaction. */
async function persistAgentLeadNotification(
  database: any,
  input: {
    agentId: number;
    leadId: number;
    leadName: string;
    propertyId?: number | null;
    listingId?: number | null;
  },
): Promise<void> {
  const [agent] = await database
    .select({ userId: agents.userId })
    .from(agents)
    .where(eq(agents.id, input.agentId))
    .limit(1);
  if (!agent?.userId) return;

  let propertyTitle = 'your listing';
  if (input.propertyId) {
    const [property] = await database
      .select({ title: properties.title })
      .from(properties)
      .where(eq(properties.id, input.propertyId))
      .limit(1);
    if (property?.title) propertyTitle = property.title;
  } else if (input.listingId) {
    const [listing] = await database
      .select({ title: listings.title })
      .from(listings)
      .where(eq(listings.id, input.listingId))
      .limit(1);
    if (listing?.title) propertyTitle = listing.title;
  }

  await database.insert(notifications).values({
    userId: agent.userId,
    type: 'lead_assigned',
    title: `New enquiry from ${input.leadName}`,
    content: `${input.leadName} enquired about ${propertyTitle}. Respond while the interest is warm.`,
    data: JSON.stringify({
      leadId: input.leadId,
      propertyId: input.propertyId ?? null,
      listingId: input.listingId ?? null,
      actionUrl: '/agent/leads',
    }),
    isRead: 0,
  });
}

/**
 * Agency-only custody (no individual agent recipient) must still alert the
 * agency: persisted in the capture transaction for every agency admin of the
 * owning agency, mirroring the agent notification above. Without this the
 * enquiry was acknowledged as delivered while the agency only learned of it
 * by polling its dashboard.
 */
async function persistAgencyLeadNotification(
  database: any,
  input: {
    agencyId: number;
    leadId: number;
    leadName: string;
    propertyId?: number | null;
    listingId?: number | null;
  },
): Promise<void> {
  const admins = await database
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.agencyId, input.agencyId), eq(users.role, 'agency_admin')))
    .limit(100);

  let propertyTitle = 'your listing';
  if (input.propertyId) {
    const [property] = await database
      .select({ title: properties.title })
      .from(properties)
      .where(eq(properties.id, input.propertyId))
      .limit(1);
    if (property?.title) propertyTitle = property.title;
  } else if (input.listingId) {
    const [listing] = await database
      .select({ title: listings.title })
      .from(listings)
      .where(eq(listings.id, input.listingId))
      .limit(1);
    if (listing?.title) propertyTitle = listing.title;
  }

  for (const admin of admins) {
    await database.insert(notifications).values({
      userId: admin.id,
      type: 'lead_assigned',
      title: `New enquiry from ${input.leadName}`,
      content: `${input.leadName} enquired about ${propertyTitle}. Respond while the interest is warm.`,
      data: JSON.stringify({
        leadId: input.leadId,
        propertyId: input.propertyId ?? null,
        listingId: input.listingId ?? null,
        agencyId: input.agencyId,
        actionUrl: '/agency/leads',
      }),
      isRead: 0,
    });
  }
}

/** Best-effort email alert to the owning agency mailbox for agency-only custody. */
async function sendAgencyLeadEmail(
  database: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  input: {
    agencyId: number;
    leadName: string;
    leadEmail: string;
    message?: string | null;
    propertyId?: number | null;
  },
): Promise<void> {
  const [agency] = await database
    .select({ email: agencies.email, name: agencies.name })
    .from(agencies)
    .where(eq(agencies.id, input.agencyId))
    .limit(1);
  if (!agency?.email) return;
  let propertyTitle = 'your listing';
  if (input.propertyId) {
    const [property] = await database
      .select({ title: properties.title })
      .from(properties)
      .where(eq(properties.id, input.propertyId))
      .limit(1);
    if (property?.title) propertyTitle = property.title;
  }
  await EmailService.sendNewLeadNotificationEmail(
    agency.email,
    agency.name || 'there',
    input.leadName,
    input.leadEmail,
    propertyTitle,
    '',
    input.message || undefined,
  );
}

/** Sends the optional email alert after the durable in-app intent commits. */
async function sendAgentLeadEmail(
  database: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  input: {
    agentId: number;
    leadId: number;
    leadName: string;
    leadEmail: string;
    message?: string | null;
    propertyId?: number | null;
  },
): Promise<void> {
  const [agent] = await database
    .select({ email: agents.email, displayName: agents.displayName, firstName: agents.firstName })
    .from(agents)
    .where(eq(agents.id, input.agentId))
    .limit(1);
  if (!agent) return;
  let propertyTitle = 'your listing';
  if (input.propertyId) {
    const [property] = await database
      .select({ title: properties.title })
      .from(properties)
      .where(eq(properties.id, input.propertyId))
      .limit(1);
    if (property?.title) propertyTitle = property.title;
  }
  await EmailService.sendNewLeadNotificationEmail(
    agent.email || '',
    agent.displayName || agent.firstName || 'there',
    input.leadName,
    input.leadEmail,
    propertyTitle,
    '',
    input.message || undefined,
  );
}

/** The authenticated Shared Living inbox is a durable delivery channel; this is its alert. */
async function notifySharedLivingLister(
  database: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  input: { recipientUserId: number; leadId: number; placeId: number; spaceLabel: string },
): Promise<void> {
  await database.insert(notifications).values({
    userId: input.recipientUserId,
    type: 'lead_assigned',
    title: 'New Shared Living enquiry',
    content: `A new enquiry was received for ${input.spaceLabel}. Reply in your Shared Living inbox.`,
    data: JSON.stringify({
      leadId: input.leadId,
      placeId: input.placeId,
      actionUrl: '/shared-living/list',
    }),
    isRead: 0,
  });
}

async function resolveVerifiedAgentCustody(
  database: any,
  agentIdToResolve: number,
  notFoundMessage = 'Agent profile not available for enquiries.',
): Promise<PublicLeadCustodyResolution> {
  const [agent] = await database
    .select({
      id: agents.id,
      userId: agents.userId,
      agencyId: agents.agencyId,
      status: agents.status,
      isVerified: agents.isVerified,
    })
    .from(agents)
    .where(eq(agents.id, agentIdToResolve))
    .limit(1);

  // Do not allow a caller to use this endpoint as an agent-directory probe.
  if (!agent || agent.status !== 'approved') {
    throw new TRPCError({
      code: 'NOT_FOUND',
      message: notFoundMessage,
    });
  }

  // Canonical membership, rather than the mutable profile agency field,
  // determines whether this public professional is currently agency-backed.
  // It also supplies the only agency id permitted to affect public
  // commercial eligibility.
  const membership = (
    await listCurrentActiveAgencyMembershipsByAgentId(database, [Number(agent.id)])
  ).get(Number(agent.id));
  const canonicalAgencyId = membership ? Number(membership.agencyId) : null;

  const individualSubscriptions = agent.userId
    ? await database
        .select({ subscription: subscriptions, plan: plans })
        .from(subscriptions)
        .innerJoin(plans, eq(subscriptions.planId, plans.id))
        .where(
          and(
            eq(subscriptions.ownerType, 'agent'),
            eq(subscriptions.ownerId, Number(agent.userId)),
            sql`EXISTS (
              SELECT 1 FROM ${billableAccounts} account
              WHERE account.id = ${subscriptions.billableAccountId}
                AND account.account_kind = 'agent'
                AND account.user_id = ${agent.userId}
            )`,
          ),
        )
    : [];
  const agencySubscriptions = canonicalAgencyId
    ? await database
        .select({ subscription: subscriptions, plan: plans })
        .from(subscriptions)
        .innerJoin(plans, eq(subscriptions.planId, plans.id))
        .where(
          and(
            eq(subscriptions.ownerType, 'agency'),
            eq(subscriptions.ownerId, canonicalAgencyId),
            sql`EXISTS (
              SELECT 1 FROM ${billableAccounts} account
              WHERE account.id = ${subscriptions.billableAccountId}
                AND account.account_kind = 'agency'
                AND account.agency_id = ${subscriptions.ownerId}
            )`,
          ),
        )
    : [];
  const [agentUser] = agent.userId
    ? await database
        .select({ role: users.role })
        .from(users)
        .where(eq(users.id, agent.userId))
        .limit(1)
    : [];

  const custody = resolvePublicAgentProfileCustody({
    agent: {
      id: Number(agent.id),
      userId: agent.userId == null ? null : Number(agent.userId),
      agencyId: canonicalAgencyId,
      status: agent.status || null,
      hasActivePaidEntitlement:
        isCommercialActivationAvailable(process.env, 'agent_launch_access') &&
        individualSubscriptions.some(subscription =>
          isPaidMvpLaunchAccessSubscriptionEntitled(
            subscription.subscription,
            subscription.plan,
            'agent',
          ),
        ),
      hasActiveAgencyEntitlement:
        isCommercialActivationAvailable(process.env, 'agency_launch_access') &&
        agencySubscriptions.some(subscription =>
          isPaidMvpLaunchAccessSubscriptionEntitled(
            subscription.subscription,
            subscription.plan,
            'agency',
          ),
        ),
      // A non-null agency id above can only originate from `membership`,
      // so a profile's stale or forged association cannot satisfy this
      // boundary. Independent agents are not membership-scoped.
      hasCurrentMembership: true,
      userRole: agentUser?.role || null,
    },
  });

  // A public profile can remain viewable after a commercial term ends, but
  // it cannot accept a lead that we would not deliver to that agent.
  if (custody.leadCustody !== 'verified_customer_recipient') {
    throw new TRPCError({
      code: 'NOT_FOUND',
      message: notFoundMessage,
    });
  }

  return custody;
}

export async function resolveLeadOwnership(
  input: PublicLeadCaptureInput,
): Promise<ResolvedLeadOwnership> {
  assertCanonicalLeadTarget(input);
  const database = await getDb();
  if (!database) throw new Error('Database not available');

  const slPlaceId = positiveId(input.slPlaceId);
  if (slPlaceId) {
    const resolution = await resolveSharedLivingLeadCustody({
      slPlaceId,
      slSpaceId: positiveId(input.slSpaceId),
    });
    if (!resolution) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Shared Living listing is not available for public enquiries.',
      });
    }
    return {
      supplyOrigin: 'shared_living',
      leadCustody: 'platform_managed',
      recipientType: 'manual',
      // The canonical `leads` model has no owner-user foreign key. The
      // durable Shared Living lead context plus this recipient identity is
      // the owner-scoped inbox delivery boundary.
      recipientId: resolution.recipientUserId,
      leadDeliveryMethod: 'manual',
      reason: null,
      sharedLivingContext: {
        placeId: resolution.placeId,
        spaceId: resolution.spaceId,
        recipientUserId: resolution.recipientUserId,
        spaceLabelSnapshot: resolution.spaceLabelSnapshot,
        spaceTypeSnapshot: resolution.spaceTypeSnapshot,
      },
    } as ResolvedLeadOwnership;
  }

  const propertyId = positiveId(input.propertyId);
  const listingId = positiveId(input.listingId);
  const commercialAvailabilityId = positiveId(input.commercialAvailabilityId);
  const requestedDevelopmentId = positiveId(input.developmentId);
  const requestedBrandId = positiveId(input.cataloguePublisherId);
  const directAgentId = positiveId(input.agentId);
  if (commercialAvailabilityId && !listingId) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Commercial enquiries require the matching marketing listing.',
    });
  }
  if (listingId && propertyId)
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Choose one canonical enquiry source.' });

  // A profile enquiry is an explicit person-to-person request, not a property
  // enquiry with a client-selected recipient.  Property/listing flows below
  // intentionally derive their recipient server-side and continue to ignore
  // client agent IDs for compatibility with existing public forms.
  if (directAgentId && !listingId && !propertyId && !requestedDevelopmentId && !requestedBrandId) {
    if (positiveId(input.agencyId)) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'A direct agent profile enquiry cannot select an agency recipient.',
      });
    }

    const custody = await resolveVerifiedAgentCustody(database, directAgentId);
    return mapCustodyResolution({}, custody);
  }

  const directAgencyId = positiveId(input.agencyId);
  if (directAgencyId && !listingId && !propertyId && !requestedDevelopmentId && !requestedBrandId) {
    const [agency] = await database
      .select({
        id: agencies.id,
        isVerified: agencies.isVerified,
        slug: agencies.slug,
        name: agencies.name,
      })
      .from(agencies)
      .where(eq(agencies.id, directAgencyId))
      .limit(1);
    if (!agency) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Agency not available for public enquiries.',
      });
    }
    const entitledIds = await loadEntitledAgencyIds(database, [directAgencyId]);
    const custody = resolvePublicAgencyCustody({
      id: Number(agency.id),
      isVerified: Number(agency.isVerified || 0),
      name: agency.name,
      slug: agency.slug,
      hasActivePaidEntitlement: entitledIds.has(directAgencyId),
    });
    if (custody.leadCustody !== 'verified_customer_recipient') {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Agency not available for public enquiries.',
      });
    }
    return mapCustodyResolution({}, custody);
  }

  if (listingId) {
    // Land: custody is derived server-side from the approved, live Land listing; the client never names a recipient.
    const { resolvePublicLandLeadCustody } = await import('./landPublicService');
    const landCustody = await resolvePublicLandLeadCustody(listingId);
    if (!landCustody?.agentId) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'This land listing is not available for enquiries.',
      });
    }
    const custody = await resolveVerifiedAgentCustody(
      database,
      Number(landCustody.agentId),
      'This land listing is not available for enquiries.',
    );
    return { ...mapCustodyResolution({}, custody), listingId };
  }

  const targetKind: 'property' | 'development' | 'brand' = propertyId
    ? 'property'
    : requestedDevelopmentId
      ? 'development'
      : 'brand';

  let property: any = null;
  if (propertyId) {
    const publicProperty = await resolvePublicPropertyEligibility(propertyId);
    if (!publicProperty) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Property not available for public enquiries.',
      });
    }
    property = publicProperty.property;

    if (requestedDevelopmentId && Number(property.developmentId || 0) !== requestedDevelopmentId) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'The property and development enquiry targets do not match.',
      });
    }

    const persistedBrandId = positiveId(property.cataloguePublisherId);
    if (requestedBrandId && requestedBrandId !== persistedBrandId) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'The brand attribution does not match the public target.',
      });
    }

    return mapCustodyResolution(
      {
        propertyId,
        cataloguePublisherId: persistedBrandId,
      },
      publicProperty.custody,
    );
  }

  const developmentId = property?.developmentId
    ? Number(property.developmentId)
    : requestedDevelopmentId;
  let development: any = null;
  if (developmentId) {
    [development] = await database
      .select({
        id: developments.id,
        cataloguePublisherId: developments.cataloguePublisherId,
        isPublished: developments.isPublished,
        approvalStatus: developments.approvalStatus,
        transactionType: developments.transactionType,
        developmentType: developments.developmentType,
        activeUnitTypeCount: sql<number>`(
          SELECT COUNT(*)
          FROM ${unitTypes}
          WHERE ${unitTypes.developmentId} = ${sql.raw('developments.id')}
            AND ${unitTypes.isActive} = 1
        )`,
        activeOperatorCount: sql<number>`(
          SELECT COUNT(*)
          FROM ${developerOrganisationMemberships}
          WHERE ${developerOrganisationMemberships.organisationId} = (
            SELECT ${cataloguePublishers.developerOrganisationId}
            FROM ${cataloguePublishers}
            WHERE ${cataloguePublishers.id} = ${developments.cataloguePublisherId}
            LIMIT 1
          )
            AND ${developerOrganisationMemberships.status} = 'active'
        )`,
        activeSupersessionSource: sql<number>`EXISTS (
          SELECT 1
          FROM ${developmentSupersessions}
          WHERE ${developmentSupersessions.sourceDevelopmentId} = ${sql.raw('developments.id')}
            AND ${developmentSupersessions.status} = 'active'
        )`,
      })
      .from(developments)
      .where(eq(developments.id, developmentId))
      .limit(1);
  }

  if (
    input.transactionType &&
    development?.transactionType &&
    input.transactionType !== development.transactionType
  ) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'The transaction context does not match the public development.',
    });
  }

  if (targetKind === 'development' && input.unitId) {
    const [unit] = await database
      .select({
        id: unitTypes.id,
        developmentId: unitTypes.developmentId,
        isActive: unitTypes.isActive,
      })
      .from(unitTypes)
      .where(eq(unitTypes.id, input.unitId))
      .limit(1);

    if (!unit || Number(unit.developmentId) !== developmentId || Number(unit.isActive || 0) !== 1) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Unit does not belong to this public development.',
      });
    }
  }

  const persistedBrandId =
    positiveId(property?.cataloguePublisherId) ?? positiveId(development?.cataloguePublisherId);
  if (targetKind !== 'brand' && requestedBrandId && requestedBrandId !== persistedBrandId) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'The brand attribution does not match the public target.',
    });
  }

  const canonicalBrandId =
    persistedBrandId || (targetKind === 'brand' ? requestedBrandId : undefined);
  const brand = canonicalBrandId ? await selectBrand(database, canonicalBrandId) : null;
  const brandReferenceInvalid = Boolean(canonicalBrandId && !brand);

  if (targetKind === 'brand' && (!brand || Number(brand.isVisible || 0) !== 1)) {
    throw new TRPCError({
      code: 'NOT_FOUND',
      message: 'Developer brand not available for public enquiries.',
    });
  }

  if (targetKind === 'development') {
    const assignedGeography = positiveId(development?.id)
      ? await getDevelopmentPlaceGeography(positiveId(development?.id)!)
      : null;
    const developerIds = [positiveId(brand?.developerOrganisationId)].filter(
      (id): id is number => id !== undefined,
    );
    const developerMap = await loadDeveloperCandidates(database, developerIds);
    const developerId = positiveId(brand?.developerOrganisationId);
    const commercialAccess =
      brand?.authorityKind === 'developer_first_party' && developerId
        ? (await getDeveloperPublicationAccess(developerId, { db: database })).eligible
        : true;
    const eligibility = evaluatePublicDevelopmentEligibility({
      development: {
        id: Number(development?.id || 0),
        cataloguePublisherId: positiveId(development?.cataloguePublisherId) ?? null,
        developmentType: development?.developmentType || null,
        transactionType: development?.transactionType || null,
        isPublished: development?.isPublished,
        approvalStatus: development?.approvalStatus || null,
      },
      publisher: brand,
      canonicalPlaceId: assignedGeography?.canonicalPlaceId ?? null,
      organisation: developerId ? developerMap.get(developerId) : null,
      unitTypes: [],
      activeUnitTypeCount: Number(development?.activeUnitTypeCount || 0),
      activeOperatorCount: Number(development?.activeOperatorCount || 0),
      activeSupersessionSource: Number(development?.activeSupersessionSource || 0) === 1,
      commercialAccess,
    } as any);
    if (!eligibility.eligible) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Development not available for public enquiries.',
      });
    }
    const custody = resolvePublicDevelopmentCustody({
      cataloguePublisherId: development?.cataloguePublisherId,
      developerOrganisationId: brand?.developerOrganisationId,
      developer: developerId ? developerMap.get(developerId) : null,
      brand,
      brandReferenceInvalid,
      hasActiveCommercialEntitlement: commercialAccess,
    });

    if (custody.leadCustody === 'attention_required') {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Development not available for public enquiries.',
      });
    }

    return mapCustodyResolution(
      {
        developmentId: developmentId || undefined,
        cataloguePublisherId: brand?.id,
      },
      custody,
    );
  }

  if (targetKind === 'brand') {
    const developerId = positiveId(brand?.developerOrganisationId);
    const developerMap = await loadDeveloperCandidates(database, developerId ? [developerId] : []);
    const commercialAccess =
      brand?.authorityKind === 'developer_first_party' && developerId
        ? (await getDeveloperPublicationAccess(developerId, { db: database })).eligible
        : true;
    const custody = resolvePublicBrandOnlyCustody({
      cataloguePublisherId: canonicalBrandId!,
      brand: brand as PublicBrandOwnershipCandidate,
      developer: developerId ? developerMap.get(developerId) : null,
      hasActiveCommercialEntitlement: commercialAccess,
    });

    if (custody.leadCustody === 'attention_required') {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Developer brand not available for public enquiries.',
      });
    }

    return mapCustodyResolution({ cataloguePublisherId: brand?.id }, custody);
  }

  throw new TRPCError({ code: 'BAD_REQUEST', message: 'A public target is required.' });
}

async function findLeadByCaptureRequestId(database: any, captureRequestId?: string) {
  if (!captureRequestId) return null;
  const [existing] = await database
    .select()
    .from(leads)
    .where(eq(leads.captureRequestId, captureRequestId))
    .limit(1);
  return existing || null;
}

async function existingLeadMatchesTransaction(
  database: any,
  existing: typeof leads.$inferSelect,
  transactionType?: 'for_sale' | 'for_rent',
): Promise<boolean> {
  if (!transactionType || !existing.developmentId) return true;

  const [development] = await database
    .select({ transactionType: developments.transactionType })
    .from(developments)
    .where(eq(developments.id, Number(existing.developmentId)))
    .limit(1);

  return !development?.transactionType || development.transactionType === transactionType;
}

async function isEquivalentReplay(
  database: any,
  existing: typeof leads.$inferSelect,
  input: PublicLeadCaptureInput,
  source: string,
  leadSource: string,
): Promise<boolean> {
  const existingListingId = positiveId(existing.listingId);
  const inputListingId = positiveId(input.listingId);
  const existingPropertyId = positiveId(existing.propertyId);
  const existingAgentId = positiveId(existing.agentId);
  const existingDevelopmentId = positiveId(existing.developmentId);
  const inputPropertyId = positiveId(input.propertyId);
  const inputDevelopmentId = positiveId(input.developmentId);
  const inputAgentId = positiveId(input.agentId);
  const existingBrandId = positiveId(existing.cataloguePublisherId);
  const inputBrandId = positiveId(input.cataloguePublisherId);
  const existingAgencyId = positiveId(existing.agencyId);
  const inputAgencyId = positiveId(input.agencyId);
  const inputSharedLivingPlaceId = positiveId(input.slPlaceId);
  const inputSharedLivingSpaceId = positiveId(input.slSpaceId) ?? null;

  const sharedLivingTargetMatches = inputSharedLivingPlaceId
    ? await (async () => {
        const [context] = await database
          .select({ placeId: slLeadContexts.placeId, spaceId: slLeadContexts.spaceId })
          .from(slLeadContexts)
          .where(eq(slLeadContexts.leadId, existing.id))
          .limit(1);
        return Boolean(
          context &&
          Number(context.placeId) === inputSharedLivingPlaceId &&
          (context.spaceId == null ? null : Number(context.spaceId)) === inputSharedLivingSpaceId &&
          !existingListingId &&
          !existingPropertyId &&
          !existingDevelopmentId &&
          !existingBrandId,
        );
      })()
    : false;

  // A property may canonically derive development and brand attribution, and
  // a development may derive brand attribution. Those server-owned fields are
  // not part of the submitted identity when the caller omitted them. When the
  // caller did submit an attribution, it must still match exactly.
  const targetMatches = inputSharedLivingPlaceId
    ? sharedLivingTargetMatches
    : inputListingId
      ? existingListingId === inputListingId &&
        !existingPropertyId &&
        !existingDevelopmentId &&
        !existingBrandId
      : inputPropertyId
        ? !existingListingId &&
          existingPropertyId === inputPropertyId &&
          (!inputDevelopmentId || existingDevelopmentId === inputDevelopmentId) &&
          (!inputBrandId || existingBrandId === inputBrandId)
        : inputDevelopmentId
          ? !existingListingId &&
            !existingPropertyId &&
            existingDevelopmentId === inputDevelopmentId &&
            (!inputBrandId || existingBrandId === inputBrandId)
          : inputBrandId
            ? !existingListingId &&
              !existingPropertyId &&
              !existingDevelopmentId &&
              existingBrandId === inputBrandId
            : inputAgentId
              ? !existingListingId &&
                !existingPropertyId &&
                !existingDevelopmentId &&
                !existingBrandId &&
                existingAgentId === inputAgentId
              : inputAgencyId
                ? !existingListingId &&
                  !existingPropertyId &&
                  !existingDevelopmentId &&
                  !existingBrandId &&
                  !existingAgentId &&
                  existingAgencyId === inputAgencyId
                : false;

  const contextMatches =
    normalizeName(existing.name) === normalizeName(input.name) &&
    normalizePhone(existing.phone) === normalizePhone(input.phone) &&
    normalizeEmail(existing.email) === normalizeEmail(input.email) &&
    normalizeMaterialText(existing.message) === normalizeMaterialText(input.message) &&
    coerceLeadType(existing.leadType || undefined) === coerceLeadType(input.leadType) &&
    normalizeMaterialText(existing.unitId) === normalizeMaterialText(input.unitId) &&
    normalizeMaterialText(existing.unitName) === normalizeMaterialText(input.unitName) &&
    normalizeOptionalNumber(existing.unitPriceFrom) ===
      normalizeOptionalNumber(input.unitPriceFrom) &&
    normalizeOptionalNumber(existing.unitBedrooms) ===
      normalizeOptionalNumber(input.unitBedrooms) &&
    normalizeOptionalNumber(existing.unitBathrooms) ===
      normalizeOptionalNumber(input.unitBathrooms) &&
    normalizeMaterialText(existing.referrerUrl) === normalizeMaterialText(input.referrerUrl) &&
    normalizeMaterialText(existing.utmSource) === normalizeMaterialText(input.utmSource) &&
    normalizeMaterialText(existing.utmMedium) === normalizeMaterialText(input.utmMedium) &&
    normalizeMaterialText(existing.utmCampaign) === normalizeMaterialText(input.utmCampaign) &&
    normalizeMaterialText(existing.consentVersion) ===
      normalizeMaterialText(input.consent?.version) &&
    normalizeMaterialText(existing.consentSource) ===
      normalizeMaterialText(input.consent?.source) &&
    jsonValuesMatch(existing.affordabilityData, input.affordabilityData);

  if (!targetMatches || !contextMatches || String(existing.source || '') !== source ||
      String(existing.leadSource || '') !== leadSource) return false;
  if (inputAgentId && getPublicTargetCount(input) === 1) {
    const intents = await loadProfileIntents(database, [existing]);
    return intents.get(existing.id) === input.profileIntent;
  }
  return true;
}

type CommercialReplayContext = {
  listingId: number;
  commercialAvailabilityId: number;
};

/**
 * A capture request ID is immutable across retries, including the canonical
 * Commercial Availability it targeted.  The generic lead row only stores the
 * Listing ID, so consult the dedicated context before accepting a replay. A
 * Commercial request that omits or changes its Availability must not be
 * silently treated as an ordinary Listing enquiry.
 */
async function resolveCommercialReplayContext(
  database: any,
  existing: typeof leads.$inferSelect,
  input: PublicLeadCaptureInput,
): Promise<CommercialReplayContext | null> {
  if (positiveId(existing.listingId) == null && positiveId(input.commercialAvailabilityId) == null)
    return null;

  const [context] = await database
    .select({
      listingId: commercialLeadContexts.listingId,
      commercialAvailabilityId: commercialLeadContexts.commercialAvailabilityId,
    })
    .from(commercialLeadContexts)
    .where(eq(commercialLeadContexts.leadId, Number(existing.id)))
    .limit(1);

  const contextListingId = positiveId(context?.listingId);
  const contextAvailabilityId = positiveId(context?.commercialAvailabilityId);
  if (contextListingId == null || contextAvailabilityId == null) {
    // A non-Commercial Listing enquiry predates the dedicated context table
    // and may still be replayed through its own journey.  An incoming
    // Commercial Availability, however, is an assertion that this capture
    // request was Commercial from the outset.  Never let it graft a newly
    // resolved Availability onto an existing Listing-only lead.
    if (positiveId(input.commercialAvailabilityId) != null) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'This request ID belongs to a different enquiry context.',
      });
    }
    return null;
  }

  const inputListingId = positiveId(input.listingId);
  const inputAvailabilityId = positiveId(input.commercialAvailabilityId);
  if (inputListingId !== contextListingId || inputAvailabilityId !== contextAvailabilityId) {
    throw new TRPCError({
      code: 'CONFLICT',
      message: 'This request ID belongs to a different enquiry context.',
    });
  }

  return { listingId: contextListingId, commercialAvailabilityId: contextAvailabilityId };
}

async function resultForExistingLead(
  database: any,
  existing: typeof leads.$inferSelect,
): Promise<PublicLeadCaptureResult> {
  const snapshot = await getLeadDeliverySnapshot({ leadId: Number(existing.id), database });
  const delivery = snapshot.current;
  const latestAttempt = snapshot.attempts[snapshot.attempts.length - 1] || null;
  if (!delivery) {
    throw new TRPCError({
      code: 'SERVICE_UNAVAILABLE',
      message: 'The enquiry is stored, but its custody acknowledgement is still being finalized.',
    });
  }

  const deliveryStatus = publicStatusForDelivery(delivery);
  const supplyOrigin = delivery.supplyOrigin as PublicSupplyOrigin;
  const leadCustody = delivery.leadCustody as PublicLeadCustody;
  const recipientType = delivery.recipientType as PublicLeadCaptureResult['recipientType'];
  const brandLeadStatus =
    existing.brandLeadStatus === 'captured' ||
    existing.brandLeadStatus === 'delivered_unsubscribed' ||
    existing.brandLeadStatus === 'delivered_subscriber'
      ? existing.brandLeadStatus
      : undefined;

  return {
    success: true,
    leadId: existing.id,
    route:
      recipientType === 'brand' ||
      recipientType === 'developer' ||
      (recipientType === 'manual' && Boolean(existing.cataloguePublisherId))
        ? 'brand'
        : 'direct',
    delivered: deliveryStatus === 'delivered',
    deliveryStatus,
    deliveryMethod: delivery.channel === 'crm_export' ? 'crm_export' : 'manual',
    deliveryId: delivery.id,
    deliveryAttemptId: latestAttempt?.id,
    duplicate: true,
    supplyOrigin,
    leadCustody,
    recipientType,
    recipientId: delivery.recipientId,
    brandLeadStatus,
    message:
      deliveryStatus === 'delivered'
        ? 'This enquiry has already been received by the responsible team.'
        : leadCustody === 'platform_managed'
          ? 'This enquiry has already been received by Property Listify operations.'
          : 'This enquiry has already been received and is being processed.',
  };
}

function initialDeliveryStatus(resolved: ResolvedLeadOwnership): LeadDeliveryStatus {
  if (resolved.leadCustody === 'verified_customer_recipient') return 'delivered';
  // A Shared Living context is atomically written beneath the canonical lead
  // and can only be read from the owning lister's authenticated inbox.
  if (resolved.sharedLivingContext?.recipientUserId) return 'delivered';
  return 'attention_required';
}

function deliveryKeyForOwnership(resolved: ResolvedLeadOwnership): string {
  if (resolved.sharedLivingContext?.recipientUserId) {
    return `shared-living:agent:${resolved.sharedLivingContext.recipientUserId}:place:${resolved.sharedLivingContext.placeId}`;
  }
  if (resolved.recipientType === 'agent' && resolved.agentId)
    return `direct:agent:${resolved.agentId}`;
  if (resolved.recipientType === 'agency' && resolved.agencyId)
    return `direct:agency:${resolved.agencyId}`;
  if (resolved.recipientType === 'developer' && resolved.developerId) {
    return `direct:developer:${resolved.developerId}`;
  }
  if (resolved.cataloguePublisherId) return `platform:publisher:${resolved.cataloguePublisherId}`;
  if (resolved.propertyId) return `platform:property:${resolved.propertyId}`;
  if (resolved.developmentId) return `platform:development:${resolved.developmentId}`;
  return 'platform:manual';
}

function deliveryInputForResolved(
  leadId: number,
  resolved: ResolvedLeadOwnership,
  status: LeadDeliveryStatus,
) {
  return {
    leadId,
    idempotencyKey: `lead:${leadId}:primary:${deliveryKeyForOwnership(resolved)}`,
    channel: resolved.leadDeliveryMethod,
    recipientType: (resolved.recipientType === 'brand' ? 'manual' : resolved.recipientType) as
      | 'agent'
      | 'agency'
      | 'developer'
      | 'manual',
    recipientUserId: resolved.sharedLivingContext?.recipientUserId ?? null,
    recipientAgentId: resolved.recipientType === 'agent' ? (resolved.agentId ?? null) : null,
    recipientAgencyId: resolved.recipientType === 'agency' ? (resolved.agencyId ?? null) : null,
    recipientDeveloperOrganisationId:
      resolved.recipientType === 'developer' ? (resolved.developerId ?? null) : null,
    // A Publisher is a typed destination snapshot for developer and
    // platform-managed custody. It is never an untyped recipient ID.
    recipientPublisherId: resolved.cataloguePublisherId ?? null,
    destinationSnapshot: {
      recipientType: resolved.recipientType,
      recipientId: resolved.recipientId,
      cataloguePublisherId: resolved.cataloguePublisherId ?? null,
      routeReason: resolved.reason ?? null,
    },
    supplyOrigin: resolved.supplyOrigin,
    leadCustody: resolved.leadCustody,
    initialStatus: status,
    error: resolved.reason,
  };
}

function messageForResolution(resolved: ResolvedLeadOwnership): string {
  if (resolved.sharedLivingContext?.recipientUserId) {
    return 'Your enquiry has been recorded in the responsible lister’s secure Shared Living inbox.';
  }
  if (resolved.leadCustody === 'verified_customer_recipient') {
    return 'Your enquiry has been recorded and sent to the responsible team.';
  }
  if (resolved.leadCustody === 'platform_managed') {
    return 'Your enquiry has been recorded. Property Listify will review the request.';
  }
  // `attention_required` is returned only after the lead has been durably
  // captured. Throwing here would make a successful write look lost to the
  // customer and invite a duplicate retry. Acknowledge the custody state
  // without promising direct advertiser delivery.
  return 'Your enquiry has been recorded. Property Listify will review it because a verified advertiser handoff is not currently available.';
}

async function recoverExistingLead(
  database: any,
  existing: typeof leads.$inferSelect,
  input: PublicLeadCaptureInput,
  source: string,
  leadSource: string,
): Promise<PublicLeadCaptureResult> {
  const existingCommercialContext = await resolveCommercialReplayContext(database, existing, input);
  if (!(await isEquivalentReplay(database, existing, input, source, leadSource))) {
    throw new TRPCError({
      code: 'CONFLICT',
      message: 'This request ID belongs to a different enquiry context.',
    });
  }

  let durableLead = existing;
  if (positiveId(input.slPlaceId)) {
    const [context] = await database
      .select({ placeId: slLeadContexts.placeId, spaceId: slLeadContexts.spaceId })
      .from(slLeadContexts)
      .where(eq(slLeadContexts.leadId, existing.id))
      .limit(1);
    if (
      !context ||
      Number(context.placeId) !== positiveId(input.slPlaceId) ||
      Number(context.spaceId) !== positiveId(input.slSpaceId)
    ) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'This request ID belongs to a different Shared Living space.',
      });
    }
  }
  if (positiveId(input.commercialAvailabilityId)) {
    const resolvedCommercial = await resolveLeadOwnership(input);
    if (!resolvedCommercial.commercialContext)
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Commercial space is not available for public enquiries.',
      });
    if (!existingCommercialContext)
      await database.insert(commercialLeadContexts).values({
        leadId: existing.id,
        listingId: resolvedCommercial.listingId!,
        commercialAssetId: resolvedCommercial.commercialContext.commercialAssetId,
        commercialSpaceId: resolvedCommercial.commercialContext.commercialSpaceId,
        commercialAvailabilityId: resolvedCommercial.commercialContext.commercialAvailabilityId,
      });
  }
  const existingDelivery = await getLeadDeliverySnapshot({ leadId: Number(existing.id), database });
  if (!existingDelivery.current) {
    if (positiveId(input.slPlaceId)) {
      throw new TRPCError({
        code: 'SERVICE_UNAVAILABLE',
        message: 'This enquiry is already recorded and its delivery is being reconciled.',
      });
    }
    const replayResolved = await resolveLeadOwnership(input);
    const replayStatus = initialDeliveryStatus(replayResolved);
    await database.transaction(async (tx: any) => {
      await tx.execute(sql`SELECT id FROM leads WHERE id = ${Number(existing.id)} FOR UPDATE`);
      await createLeadDeliveryInTransaction(
        tx,
        deliveryInputForResolved(Number(existing.id), replayResolved, replayStatus),
      );
    });
    durableLead = (await findLeadByCaptureRequestId(database, input.captureRequestId)) || existing;
  }

  return resultForExistingLead(database, durableLead);
}

export const OWN_LISTING_ENQUIRY_MESSAGE =
  'This is your own listing, so you cannot send yourself an enquiry. Use a different account to try the buyer journey.';

/** A signed-in agent, or a member of the listing's agency, cannot enquire on their own listing. */
async function assertNotOwnListingEnquiry(
  database: any,
  authenticatedUserId: number | undefined,
  resolved: ResolvedLeadOwnership,
): Promise<void> {
  const userId = positiveId(authenticatedUserId);
  const listingAgentId = positiveId(resolved.agentId);
  const listingAgencyId = positiveId(resolved.agencyId);
  if (!userId || (!listingAgentId && !listingAgencyId)) return;

  const rows = ((await database
    .select({ id: agents.id, userId: agents.userId, agencyId: agents.agencyId })
    .from(agents)
    .where(eq(agents.userId, userId))
    .limit(5)) || []) as Array<{ id: number; userId: number | null; agencyId: number | null }>;
  const ownAgents = rows.filter(row => Number(row.userId) === userId);
  let isOwn = ownAgents.some(
    row =>
      (listingAgentId && Number(row.id) === listingAgentId) ||
      (listingAgencyId && Number(row.agencyId) === listingAgencyId),
  );
  if (!isOwn && listingAgencyId && ownAgents.length) {
    // Canonical agency membership, not only the mutable agent profile affiliation.
    const memberships = await listCurrentActiveAgencyMembershipsByAgentId(
      database,
      ownAgents.map(row => Number(row.id)),
    );
    isOwn = [...memberships.values()].some(
      membership => Number(membership.agencyId) === listingAgencyId,
    );
  }
  if (!isOwn && listingAgencyId) {
    // Agency admins / owners of the listing's agency.
    const [account] = (await database
      .select({ role: users.role, agencyId: users.agencyId })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)) as Array<{ role: string | null; agencyId: number | null }>;
    isOwn = Boolean(
      account && account.role === 'agency_admin' && Number(account.agencyId) === listingAgencyId,
    );
  }
  if (isOwn) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: OWN_LISTING_ENQUIRY_MESSAGE });
  }
}

export async function capturePublicLead(
  input: PublicLeadCaptureInput,
): Promise<PublicLeadCaptureResult> {
  assertPublicCaptureInput(input);

  const database = await getDb();
  if (!database) throw new Error('Database not available');

  const source = normalizeLeadSource(input.sourceSurface || input.source || input.leadSource);
  const leadSource = normalizeLeadSource(input.leadSource || input.source || input.sourceSurface);
  let existing = await findLeadByCaptureRequestId(database, input.captureRequestId);
  if (existing) {
    if (!(await existingLeadMatchesTransaction(database, existing, input.transactionType))) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'This request ID belongs to a different transaction context.',
      });
    }
    return recoverExistingLead(database, existing, input, source, leadSource);
  }

  const resolved = await resolveLeadOwnership(input);
  await assertNotOwnListingEnquiry(database, input.authenticatedUserId, resolved);
  const leadType = coerceLeadType(input.leadType);
  const deliveryStatus = initialDeliveryStatus(resolved);
  const route: PublicLeadCaptureResult['route'] =
    resolved.recipientType === 'developer' ||
    (resolved.recipientType === 'manual' && resolved.cataloguePublisherId)
      ? 'brand'
      : 'direct';
  let insertResult: any;
  let prospectIdentityId: string | null = null;
  let persistedDelivery: {
    delivery: { id: number };
    attempt: { id: string } | null;
  } | null = null;
  try {
    const persist = async (tx: any) => {
      // A signed-in visitor's private journey is a custody boundary. Establish
      // the verified identity before inserting the lead so a later optional
      // attribution or notification failure cannot orphan that journey.
      if (input.authenticatedUserId) {
        const identity = await getOrCreateProspectIdentity(tx, input.authenticatedUserId);
        prospectIdentityId = identity.id;
      }

      [insertResult] = await tx.insert(leads).values({
        listingId: resolved.listingId || null,
        propertyId: resolved.propertyId || null,
        developmentId: resolved.developmentId || null,
        cataloguePublisherId: resolved.cataloguePublisherId || null,
        agencyId: resolved.agencyId || null,
        agentId: resolved.agentId || null,
        unitId: input.unitId || null,
        unitName: input.unitName || null,
        unitPriceFrom: input.unitPriceFrom == null ? null : String(input.unitPriceFrom),
        unitBedrooms: input.unitBedrooms ?? null,
        unitBathrooms: input.unitBathrooms == null ? null : String(input.unitBathrooms),
        name: input.name.trim(),
        email: normalizeEmail(input.email),
        phone: input.phone?.trim() || null,
        message: input.message?.trim() || null,
        leadType,
        status: 'new',
        source,
        leadSource,
        referrerUrl: input.referrerUrl || null,
        utmSource: input.utmSource || null,
        utmMedium: input.utmMedium || null,
        utmCampaign: input.utmCampaign || null,
        affordabilityData: input.affordabilityData ? (input.affordabilityData as any) : null,
        funnelStage: input.affordabilityData ? 'affordability' : 'interest',
        qualificationStatus: 'pending',
        captureRequestId: input.captureRequestId,
        consentCapturedAt: toMySqlDateTime(),
        consentVersion: input.consent?.version,
        consentSource: input.consent?.source || null,
        brandLeadStatus: resolved.brandLeadStatus || null,
        leadDeliveryMethod: resolved.leadDeliveryMethod,
        prospectIdentityId,
      } satisfies LeadInsert);
      const leadId = Number(insertResult.insertId);
      if (input.profileIntent) {
        await tx.insert(leadActivities).values(profileIntentNote(leadId, input.profileIntent));
      }
      persistedDelivery = await createLeadDeliveryInTransaction(
        tx,
        deliveryInputForResolved(leadId, resolved, deliveryStatus),
      );
      if (resolved.commercialContext)
        await tx.insert(commercialLeadContexts).values({
          leadId: Number(insertResult.insertId),
          listingId: resolved.listingId!,
          commercialAssetId: resolved.commercialContext.commercialAssetId,
          commercialSpaceId: resolved.commercialContext.commercialSpaceId,
          commercialAvailabilityId: resolved.commercialContext.commercialAvailabilityId,
        });
      if (resolved.sharedLivingContext) {
        await tx.insert(slLeadContexts).values({
          leadId: Number(insertResult.insertId),
          placeId: resolved.sharedLivingContext.placeId,
          spaceId: resolved.sharedLivingContext.spaceId,
          spaceLabelSnapshot: resolved.sharedLivingContext.spaceLabelSnapshot,
          spaceTypeSnapshot: resolved.sharedLivingContext.spaceTypeSnapshot,
        });
        await tx.insert(slMessages).values({
          leadId: Number(insertResult.insertId),
          authorKind: 'consumer',
          body: input.message?.trim() || 'New Shared Living enquiry received.',
        });
      }
      if (resolved.agentId) {
        await persistAgentLeadNotification(tx, {
          agentId: resolved.agentId,
          leadId: Number(insertResult.insertId),
          leadName: input.name,
          propertyId: resolved.propertyId ?? null,
          listingId: resolved.listingId ?? null,
        });
      } else if (resolved.recipientType === 'agency' && resolved.agencyId) {
        await persistAgencyLeadNotification(tx, {
          agencyId: resolved.agencyId,
          leadId: Number(insertResult.insertId),
          leadName: input.name,
          propertyId: resolved.propertyId ?? null,
          listingId: resolved.listingId ?? null,
        });
      }
      if (resolved.sharedLivingContext?.recipientUserId) {
        await notifySharedLivingLister(tx, {
          recipientUserId: resolved.sharedLivingContext.recipientUserId,
          leadId: Number(insertResult.insertId),
          placeId: resolved.sharedLivingContext.placeId,
          spaceLabel: resolved.sharedLivingContext.spaceLabelSnapshot,
        });
      }
    };
    // A capture acknowledgement is valid only when the lead, consent,
    // context, and primary delivery obligation commit together.
    if (typeof (database as any).transaction !== 'function') {
      throw new Error('Atomic public lead persistence is unavailable.');
    }
    await (database as any).transaction(persist);
  } catch (error) {
    if (input.captureRequestId && isDuplicateKeyError(error)) {
      const duplicate = await findLeadByCaptureRequestId(database, input.captureRequestId);
      if (duplicate) {
        return recoverExistingLead(database, duplicate, input, source, leadSource);
      }
    }
    throw error;
  }

  const leadId = Number(insertResult.insertId);

  // These are useful counters/analytics, but they are not the custody
  // acknowledgement boundary. A failure here must not make a durably
  // captured enquiry look lost or force a duplicate retry.
  const optionalSideEffects = await Promise.allSettled([
    resolved.propertyId
      ? database
          .update(properties)
          .set({ enquiries: sql`${properties.enquiries} + 1` })
          .where(eq(properties.id, resolved.propertyId))
      : Promise.resolve(),
    recordAgentOsEventForAgentId({
      agentId: resolved.agentId,
      eventType: 'agent_lead_received',
      eventData: {
        leadId,
        propertyId: resolved.propertyId ?? null,
        developmentId: resolved.developmentId ?? null,
        leadSource,
        leadType,
        route,
        supplyOrigin: resolved.supplyOrigin,
        leadCustody: resolved.leadCustody,
      },
    }),
    recordProspectLeadAction({
      db: database,
      leadId,
      prospectIdentityId,
      source,
      propertyId: resolved.propertyId,
      developmentId: resolved.developmentId,
      referrerUrl: input.referrerUrl,
      utmSource: input.utmSource,
      utmMedium: input.utmMedium,
      utmCampaign: input.utmCampaign,
    }),
    resolved.agentId
      ? sendAgentLeadEmail(database, {
          agentId: resolved.agentId,
          leadId,
          leadName: input.name,
          leadEmail: input.email,
          message: input.message ?? null,
          propertyId: resolved.propertyId ?? null,
        })
      : resolved.recipientType === 'agency' && resolved.agencyId
        ? sendAgencyLeadEmail(database, {
            agencyId: resolved.agencyId,
            leadName: input.name,
            leadEmail: input.email,
            message: input.message ?? null,
            propertyId: resolved.propertyId ?? null,
          })
        : Promise.resolve(),
    Promise.resolve(),
  ]);
  optionalSideEffects.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.error('[capturePublicLead] Optional post-capture side effect failed', {
        leadId,
        sideEffect: index,
        error: result.reason,
      });
    }
  });

  if (resolved.cataloguePublisherId) {
    void cataloguePublisherService
      .incrementLeadCountAsync(resolved.cataloguePublisherId)
      .catch(error =>
        console.error(
          '[capturePublicLead] Failed to update brand lead metrics:',
          safeErrorSummary(error),
        ),
      );
  }

  const deliveryResult = persistedDelivery as {
    delivery: { id: number };
    attempt: { id: string } | null;
  } | null;

  return {
    success: true,
    leadId,
    route,
    delivered: deliveryStatus === 'delivered',
    deliveryStatus,
    deliveryMethod: resolved.leadDeliveryMethod,
    deliveryId: deliveryResult ? deliveryResult.delivery.id : undefined,
    deliveryAttemptId: deliveryResult?.attempt ? deliveryResult.attempt.id : undefined,
    supplyOrigin: resolved.supplyOrigin,
    leadCustody: resolved.leadCustody,
    recipientType: resolved.recipientType,
    recipientId: resolved.recipientId,
    brandLeadStatus: resolved.brandLeadStatus,
    message: messageForResolution(resolved),
  };
}
