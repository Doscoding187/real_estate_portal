import { afterEach, describe, expect, it, vi } from 'vitest';
import { deriveAgentJourneyAccessState } from '../../../shared/agentJourney';
import {
  agentReviewState,
  lockAgentReview,
  pendingAgentReviews,
  submissionChanges,
} from '../agentProfileReview';

import { getAgentEntitlementsForUserId } from '../agentEntitlementService';

const { database, projection } = vi.hoisted(() => ({ database: vi.fn(), projection: vi.fn() }));
vi.mock('../../db', () => ({ getDb: database }));
vi.mock('../agencyMembershipService', () => ({
  resolveCurrentAgencyMembershipForAgent: async () => null,
}));
vi.mock('../planAccessService', async importOriginal => ({
  ...(await importOriginal<typeof import('../planAccessService')>()),
  getPlanAccessProjectionForUserId: projection,
}));

afterEach(() => vi.unstubAllEnvs());

type Agent = NonNullable<Parameters<typeof agentReviewState>[0]>;
const user = { id: 7, role: 'agent', emailVerified: 1 } as const;
const profile = {
  id: 8,
  userId: 7,
  displayName: 'Test Agent',
  phone: '+27820000000',
  profileImage: '/photo.jpg',
  focus: 'both',
  bio: 'Local specialist',
  areasServed: JSON.stringify([
    { canonicalPlaceId: 'pl-place-01-21f154cd5d0954c29ec7525f', label: 'Johannesburg, Gauteng' },
  ]),
  status: 'pending',
  profileCompletionScore: 100,
  submittedForReviewAt: null,
} as Agent;
const submitted = { ...profile, submittedForReviewAt: '2026-12-20 01:00:00' };
function reader(...profiles: Agent[]) {
  const rows = profiles.map(agent => ({ agent, user }));
  const query = {
    select: () => query,
    from: () => query,
    innerJoin: () => query,
    where: () => query,
    limit: () => query,
    for: vi.fn().mockResolvedValue(rows),
    orderBy: () => rows,
  };
  return query as unknown as Parameters<typeof lockAgentReview>[0];
}

describe('professional profile review', () => {
  it.each([
    { phone: ' ' },
    { displayName: ' ' },
    { profileImage: null },
    { areasServed: '["Sandton"]' },
    { bio: null, focus: null },
  ])(
    'rejects incomplete persisted data despite a cached score and submission %j',
    async invalid => {
      const agent = { ...submitted, ...invalid };
      const state = agentReviewState(agent, user);
      expect(state).toBe('incomplete');
      expect(() => submissionChanges(state, true)).toThrow();
      await expect(lockAgentReview(reader(agent), { agentId: agent.id })).rejects.toMatchObject({
        code: 'PRECONDITION_FAILED',
      });
    },
  );
  it('requires the matching verified agent identity', () => {
    expect(agentReviewState(profile, { ...user, id: 99 })).toBe('incomplete');
    expect(agentReviewState(profile, { ...user, emailVerified: 0 })).toBe('incomplete');
    expect(agentReviewState(profile, { ...user, role: 'super_admin' })).toBe('incomplete');
  });
  it('requires explicit submission even on a complete historical pending profile', async () => {
    const { state } = await lockAgentReview(reader(profile), { userId: user.id });
    expect(state).toBe('ready');
    expect(() => submissionChanges(state, false)).toThrow();
    await expect(lockAgentReview(reader(profile), { agentId: profile.id })).rejects.toThrow(
      /submitted/,
    );
    const change = submissionChanges(state, true);
    expect(change?.submittedForReviewAt).toBeTruthy();
    const retry = await lockAgentReview(reader({ ...profile, ...change }), { agentId: profile.id });
    expect(retry.state).toBe('submitted');
    expect(submissionChanges(retry.state, true)).toBeNull();
    expect(retry.agent.submittedForReviewAt).toBe(change?.submittedForReviewAt);
  });
  it('excludes stale and unsubmitted profiles from the shared queue', async () => {
    const rows = await pendingAgentReviews(
      reader(profile, { ...submitted, profileImage: null }, submitted),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].submittedForReviewAt).toEqual(submitted.submittedForReviewAt);
  });
  it('permits reconsideration only through resubmission', async () => {
    const rejected = { ...profile, status: 'rejected' as const, rejectionReason: 'Update photo' };
    await expect(lockAgentReview(reader(rejected), { agentId: profile.id })).rejects.toThrow(
      /submitted/,
    );
    const state = agentReviewState(rejected, user);
    expect(state).toBe('corrections');
    expect(() => submissionChanges(state, false)).toThrow();
    expect(submissionChanges(state, true)).toMatchObject({
      status: 'pending',
      rejectionReason: null,
      submittedForReviewAt: expect.anything(),
    });
  });
  it('keeps historical approvals and refuses suspended accounts', async () => {
    const approved = { ...profile, status: 'approved' as const };
    expect(agentReviewState(approved, user)).toBe('approved');
    expect(submissionChanges(agentReviewState(approved, user), true)).toBeNull();
    await expect(lockAgentReview(reader(approved), { agentId: profile.id })).rejects.toThrow();
    await expect(
      lockAgentReview(reader({ ...submitted, status: 'suspended' }), { userId: user.id }),
    ).rejects.toThrow(/Suspended/);
  });
  it.each([
    ['pending', 'active', true, false],
    ['approved', 'active', true, true],
    ['approved', 'expired', false, false],
    ['approved', 'cancelled', false, false],
    ['approved', 'suspended', false, false],
  ] as const)(
    'projects %s profile with %s term during a new-sales pause',
    async (status, term, paid, live) => {
      vi.stubEnv('PAID_MVP_SALES_PAUSED', 'true');
      const agent = { ...profile, propertyTypes: 'House', status, profileCompletionFlags: '[]' };
      const query = {
        select: () => query,
        from: () => query,
        where: () => query,
        limit: vi.fn().mockResolvedValueOnce([user]).mockResolvedValueOnce([agent]),
      };
      database.mockResolvedValue(query);
      projection.mockResolvedValue({
        ownerType: 'agent',
        trialStatus: 'none',
        entitlements: { max_active_listings: 10 },
        subscription: { status: term, currentPeriodEnd: new Date(Date.now() + 86400000) },
        currentPlan: {
          segment: 'agent',
          isActive: 1,
          metadata: {
            commercial_product_key: 'agent_launch_access',
            commercial_term_kind: 'paid_launch_access',
            commercial_term_duration_days: 90,
            commercial_requires_verified_payment: true,
            commercial_auto_renews: false,
          },
        },
      });
      expect(await getAgentEntitlementsForUserId(user.id)).toMatchObject({
        hasCommercialAccess: paid,
        canPublishListings: live,
        canReceiveLeads: live,
        canAppearInDirectory: status === 'approved',
      });
    },
  );

  it.each(['active', 'unassigned'] as const)(
    'keeps %s commercial status independent of review',
    subscriptionStatus => {
      const base = {
        onboardingStep: 4,
        onboardingComplete: true,
        coreContactReady: true,
        emailVerified: true,
        subscriptionStatus,
        approvalStatus: 'pending' as const,
      };
      expect(deriveAgentJourneyAccessState({ ...base, reviewState: 'ready' })).toEqual({
        fullFeaturesUnlocked: false,
        recommendedNextStep: 'publish_profile',
      });
      expect(deriveAgentJourneyAccessState({ ...base, reviewState: 'submitted' })).toEqual({
        fullFeaturesUnlocked: false,
        recommendedNextStep: 'await_profile_approval',
      });
      expect(
        deriveAgentJourneyAccessState({ ...base, approvalStatus: 'approved' }).fullFeaturesUnlocked,
      ).toBe(subscriptionStatus === 'active');
    },
  );
});
