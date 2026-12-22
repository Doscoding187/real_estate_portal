import { agentReviewState } from './agentProfileReview';
import { and, eq, ne } from 'drizzle-orm';
import { agents, users } from '../../drizzle/schema';
import { createAgentProfile, getDb } from '../db';
import {
  calculateAgentProfileCompletion,
  getAgentEntitlementsForUserId,
} from './agentEntitlementService';
import { getCommercialCatalog } from './commercialCatalogService';
import { getPlanAccessProjectionForUserId, type PlanAccessProjection } from './planAccessService';
import { nowAsDbTimestamp } from '../utils/dbTypeUtils';
import {
  deriveAgentJourneyAccessState,
  deriveAgentLaunchAccess,
  normalizeAgentSubscriptionStatus,
} from '../../shared/agentJourney';
import { getPendingLaunchAccessOrder } from './launchAccessOrderService';
import { resolveCurrentAgencyMembershipForAgent } from './agencyMembershipService';
import {
  parseAgentCoverageAreas,
  serializeAgentCoverageAreas,
} from '../../shared/agentCoverageArea';
import { resolveSubmittedAgentCoverageAreas } from './agentCoverageAreaService';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

function splitCsv(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
}

function parseJsonRecord(value: string | null | undefined): Record<string, string> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return Object.fromEntries(
        Object.entries(parsed as Record<string, unknown>).filter(
          ([, item]) => typeof item === 'string',
        ),
      ) as Record<string, string>;
    }
  } catch {
    // no-op
  }
  return {};
}

function buildOnboardingState(
  user: typeof users.$inferSelect,
  agent: typeof agents.$inferSelect | null,
  planAccess: PlanAccessProjection,
) {
  const completion = calculateAgentProfileCompletion(agent);
  const packageSelected = Boolean(planAccess.subscription && planAccess.currentPlan);
  const subscriptionStatus = normalizeAgentSubscriptionStatus(planAccess.subscription?.status);

  // Professional identity progression is deliberately independent of the
  // commercial term: agents build and submit their profile before paying,
  // while paid capability stays gated by the entitlement authority.
  let onboardingStep = Math.max(Number(user.onboardingStep || 0), 1);
  if (completion.score >= 25) onboardingStep = Math.max(onboardingStep, 2);
  if (completion.score >= 50) onboardingStep = Math.max(onboardingStep, 3);
  if (completion.score >= 80 && completion.hasPhoto && completion.hasAreas) {
    onboardingStep = Math.max(onboardingStep, 4);
  }

  const onboardingComplete = onboardingStep >= 4 || user.onboardingComplete === 1;
  const approvalStatus = agent?.status ?? 'pending';
  const reviewState = agentReviewState(agent, user, completion);
  const journeyAccess = deriveAgentJourneyAccessState({
    onboardingComplete,
    onboardingStep,
    coreContactReady: completion.hasPhone,
    emailVerified: Number(user.emailVerified || 0) === 1,
    approvalStatus,
    reviewState,
    subscriptionStatus,
    agencyMember: planAccess.ownerSource === 'agency_membership',
  });

  return {
    packageSelected,
    approvalStatus,
    reviewState,
    onboardingStep,
    onboardingComplete,
    profileCompletionScore: completion.score,
    profileCompletionFlags: completion.flags,
    dashboardUnlocked: onboardingStep >= 3,
    ...journeyAccess,
    subscriptionStatus,
  };
}

function toPublicAgentProfile(
  agent: typeof agents.$inferSelect | null,
  canonicalAgencyId: number | null = null,
) {
  if (!agent) return null;

  return {
    id: agent.id,
    displayName: agent.displayName || `${agent.firstName} ${agent.lastName}`.trim(),
    phone: agent.phone || '',
    whatsapp: agent.whatsapp || '',
    bio: agent.bio || '',
    profileImage: agent.profileImage || '',
    licenseNumber: agent.licenseNumber || '',
    yearsExperience: agent.yearsExperience || 0,
    focus: agent.focus || null,
    slug: agent.slug || '',
    agencyId: canonicalAgencyId,
    areasServed: parseAgentCoverageAreas(agent.areasServed),
    specializations: splitCsv(agent.specialization),
    propertyTypes: splitCsv(agent.propertyTypes),
    languages: splitCsv(agent.languages),
    socialLinks: parseJsonRecord(agent.socialLinks),
  };
}

export class AgentOnboardingService {
  async getOnboardingStatus(userId: number) {
    const db = await getDb();
    if (!db) throw new Error('Database not available');

    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new Error('User not found');
    if (user.role !== 'agent') throw new Error('Agent onboarding is only available to agents');

    const [agent] = await db.select().from(agents).where(eq(agents.userId, userId)).limit(1);
    const membership = agent
      ? await resolveCurrentAgencyMembershipForAgent(db, Number(agent.id))
      : null;
    const planAccess = (await getPlanAccessProjectionForUserId(userId)) || {
      ownerType: 'agent' as const,
      ownerId: userId,
      ownerSource: 'individual_agent' as const,
      currentPlan: null,
      subscription: null,
      entitlements: {},
      trialStatus: 'none' as const,
      trialEndsAt: null,
      trialDaysRemaining: null,
    };
    const onboardingState = buildOnboardingState(user, agent || null, planAccess);

    if (
      Number(user.onboardingStep || 0) !== onboardingState.onboardingStep ||
      Number(user.onboardingComplete || 0) !== (onboardingState.onboardingComplete ? 1 : 0)
    ) {
      await db
        .update(users)
        .set({
          onboardingStep: onboardingState.onboardingStep,
          onboardingComplete: onboardingState.onboardingComplete ? 1 : 0,
        })
        .where(eq(users.id, userId));
    }

    const entitlements = await getAgentEntitlementsForUserId(userId);
    // Paid state and the pending order come from the canonical subscription /
    // invoice records finance review writes, never from profile completion.
    const pendingOrder =
      planAccess.ownerSource === 'individual_agent'
        ? await getPendingLaunchAccessOrder('agent', userId)
        : null;
    const launchAccess = deriveAgentLaunchAccess({
      hasCommercialAccess: Boolean(entitlements?.hasCommercialAccess),
      subscriptionStatus: onboardingState.subscriptionStatus,
      pendingOrder,
    });

    return {
      role: user.role,
      packageSelected: onboardingState.packageSelected,
      approvalStatus: onboardingState.approvalStatus,
      reviewState: onboardingState.reviewState,
      rejectionReason: agent?.status === 'rejected' ? agent.rejectionReason : null,
      onboardingComplete: onboardingState.onboardingComplete,
      onboardingStep: onboardingState.onboardingStep,
      dashboardUnlocked: onboardingState.dashboardUnlocked,
      fullFeaturesUnlocked: onboardingState.fullFeaturesUnlocked,
      recommendedNextStep: onboardingState.recommendedNextStep,
      subscriptionTier: planAccess.currentPlan?.name || 'unassigned',
      subscriptionStatus: onboardingState.subscriptionStatus,
      launchAccess,
      trialStartedAt:
        planAccess.subscription && planAccess.trialStatus !== 'none'
          ? planAccess.subscription.createdAt
          : null,
      trialEndsAt: planAccess.trialEndsAt || null,
      commercial: {
        ownerType: planAccess.ownerType,
        ownerId: planAccess.ownerId,
        ownerSource: planAccess.ownerSource,
        plan: planAccess.currentPlan,
        subscription: planAccess.subscription,
      },
      profile: toPublicAgentProfile(
        agent || null,
        membership ? Number(membership.agencyId) || null : null,
      ),
      profileCompletionScore: onboardingState.profileCompletionScore,
      profileCompletionFlags: onboardingState.profileCompletionFlags,
      entitlements,
    };
  }

  async selectPackage(userId: number, planId: number) {
    const db = await getDb();
    if (!db) throw new Error('Database not available');

    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new Error('User not found');
    if (user.role !== 'agent') throw new Error('Package selection is only available to agents');

    const catalog = await getCommercialCatalog('agent');
    const selectedProduct = catalog.products.find(product => product.source.planId === planId);
    if (!selectedProduct) {
      throw new Error('Selected agent product is not available');
    }
    if (selectedProduct.term.kind === 'free_trial') {
      throw new Error(
        'Free agent trials are retired. Request Agent Launch Access and complete manual-EFT verification.',
      );
    }
    throw new Error(
      'Agent Launch Access requires a manual-EFT invoice and verified payment before activation.',
    );
  }

  async saveProfile(
    userId: number,
    input: {
      displayName?: string;
      phone?: string;
      whatsapp?: string;
      bio?: string;
      profileImage?: string;
      profilePhoto?: string;
      licenseNumber?: string;
      yearsExperience?: number;
      focus?: 'sales' | 'rentals' | 'both';
      areasServed?: string[];
      specializations?: string[];
      propertyTypes?: string[];
      languages?: string[];
      socialLinks?: Record<string, string>;
      slug?: string;
      onboardingStep?: number;
    },
  ) {
    const db = await getDb();
    if (!db) throw new Error('Database not available');

    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new Error('User not found');
    if (user.role !== 'agent') throw new Error('Agent onboarding is only available to agents');

    // Validate coverage before creating or updating a profile. This keeps an
    // invalid display label from leaving a partially created agent record.
    const coverageAreas =
      input.areasServed === undefined
        ? undefined
        : await resolveSubmittedAgentCoverageAreas(input.areasServed);

    let [agent] = await db.select().from(agents).where(eq(agents.userId, userId)).limit(1);

    if (!agent) {
      const fallbackDisplayName =
        input.displayName?.trim() || user.name || user.email?.split('@')[0] || 'Agent';
      const fallbackPhone = input.phone?.trim() || input.whatsapp?.trim() || '';
      if (!fallbackPhone) {
        throw new Error('Phone number is required to create an agent profile');
      }

      await createAgentProfile({
        userId,
        displayName: fallbackDisplayName,
        phone: fallbackPhone,
        bio: input.bio,
        profilePhoto: input.profilePhoto || input.profileImage,
        licenseNumber: input.licenseNumber,
        specializations: input.specializations,
      });

      [agent] = await db.select().from(agents).where(eq(agents.userId, userId)).limit(1);
    }

    if (!agent) throw new Error('Agent profile not found');

    let normalizedSlug: string | undefined;
    if (typeof input.slug === 'string') {
      normalizedSlug = slugify(input.slug);
      if (normalizedSlug.length < 3) {
        throw new Error('Profile slug must be at least 3 URL-safe characters');
      }

      const [slugConflict] = await db
        .select({ id: agents.id })
        .from(agents)
        .where(and(eq(agents.slug, normalizedSlug), ne(agents.id, agent.id)))
        .limit(1);

      if (slugConflict) {
        throw new Error('This profile URL is already taken');
      }
    }

    const profileImage = input.profileImage ?? input.profilePhoto;
    const updates: Record<string, unknown> = {
      updatedAt: nowAsDbTimestamp(),
    };

    if (input.displayName !== undefined) {
      const displayName = input.displayName.trim();
      updates.displayName = displayName;
      const [firstNameRaw, ...rest] = displayName.split(/\s+/).filter(Boolean);
      updates.firstName = firstNameRaw || displayName;
      updates.lastName = rest.join(' ') || '-';
    }
    if (input.phone !== undefined) updates.phone = input.phone;
    if (input.whatsapp !== undefined) updates.whatsapp = input.whatsapp;
    if (input.bio !== undefined) updates.bio = input.bio;
    if (profileImage !== undefined) updates.profileImage = profileImage;
    if (input.licenseNumber !== undefined) updates.licenseNumber = input.licenseNumber;
    if (input.yearsExperience !== undefined) updates.yearsExperience = input.yearsExperience;
    if (input.focus !== undefined) updates.focus = input.focus;
    if (coverageAreas !== undefined) {
      updates.areasServed = serializeAgentCoverageAreas(coverageAreas);
    }
    if (input.specializations !== undefined) {
      updates.specialization = input.specializations.join(', ');
    }
    if (input.propertyTypes !== undefined) updates.propertyTypes = input.propertyTypes.join(', ');
    if (input.languages !== undefined) updates.languages = input.languages.join(', ');
    if (input.socialLinks !== undefined) updates.socialLinks = JSON.stringify(input.socialLinks);
    if (normalizedSlug !== undefined) updates.slug = normalizedSlug;

    // A changed pending profile needs explicit resubmission. A retry of the
    // same save must not withdraw it or move it to the back of the queue.
    await db.transaction(async (tx: typeof db) => {
      const [current] = await tx.select().from(agents)
        .where(and(eq(agents.id, agent.id), eq(agents.userId, userId))).limit(1).for('update');
      if (!current) throw new Error('Agent profile not found');
      if (current.status === 'suspended') throw new Error('Suspended profiles cannot be edited.');
      if (current.status === 'pending' && current.submittedForReviewAt &&
          Object.entries(updates).some(([key, value]) => key !== 'updatedAt' && current[key] !== value)) {
        updates.submittedForReviewAt = null;
      }
      await tx.update(agents).set(updates).where(eq(agents.id, agent.id));
    });

    const [updatedAgent] = await db.select().from(agents).where(eq(agents.id, agent.id)).limit(1);
    const membership = updatedAgent
      ? await resolveCurrentAgencyMembershipForAgent(db, Number(updatedAgent.id))
      : null;
    const planAccess = (await getPlanAccessProjectionForUserId(userId)) || {
      ownerType: 'agent' as const,
      ownerId: userId,
      ownerSource: 'individual_agent' as const,
      currentPlan: null,
      subscription: null,
      entitlements: {},
      trialStatus: 'none' as const,
      trialEndsAt: null,
      trialDaysRemaining: null,
    };
    const onboardingState = buildOnboardingState(
      {
        ...user,
        onboardingStep: Math.max(
          Number(user.onboardingStep || 0),
          Number(input.onboardingStep || 0),
        ),
      } as typeof users.$inferSelect,
      updatedAgent || null,
      planAccess,
    );

    await db
      .update(agents)
      .set({
        profileCompletionScore: onboardingState.profileCompletionScore,
        profileCompletionFlags: JSON.stringify(onboardingState.profileCompletionFlags),
        updatedAt: nowAsDbTimestamp(),
      })
      .where(eq(agents.id, agent.id));

    await db
      .update(users)
      .set({
        onboardingStep: onboardingState.onboardingStep,
        onboardingComplete: onboardingState.onboardingComplete ? 1 : 0,
      })
      .where(eq(users.id, userId));

    const entitlements = await getAgentEntitlementsForUserId(userId);

    return {
      success: true,
      reviewState: onboardingState.reviewState,
      onboardingComplete: onboardingState.onboardingComplete,
      onboardingStep: onboardingState.onboardingStep,
      dashboardUnlocked: onboardingState.dashboardUnlocked,
      fullFeaturesUnlocked: onboardingState.fullFeaturesUnlocked,
      profile: toPublicAgentProfile(
        updatedAgent || null,
        membership ? Number(membership.agencyId) || null : null,
      ),
      profileCompletionScore: onboardingState.profileCompletionScore,
      profileCompletionFlags: onboardingState.profileCompletionFlags,
      entitlements,
    };
  }
}

export const agentOnboardingService = new AgentOnboardingService();
