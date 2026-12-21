import { randomUUID } from 'node:crypto';

import { afterEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';

import { agents, analyticsEvents, auditLogs, notifications, users } from '../../drizzle/schema';
import { appRouter } from '../routers';
import { countPendingAgents, getDb } from '../db';
import { loadAdminInbox } from '../services/adminInboxService';
import { agentOnboardingService } from '../services/agentOnboardingService';

const describeDatabase = process.env.DATABASE_URL ? describe : describe.skip;

describeDatabase('Agent profile reconsideration', () => {
  const created = {
    reviewerId: 0,
    agentUserId: 0,
    agentId: 0,
  };

  afterEach(async () => {
    const db = await getDb();
    if (!db) return;

    if (created.reviewerId && created.agentId) {
      await db
        .delete(auditLogs)
        .where(
          and(
            eq(auditLogs.userId, created.reviewerId),
            eq(auditLogs.targetType, 'agent'),
            eq(auditLogs.targetId, created.agentId),
          ),
        );
    }
    if (created.agentUserId) {
      await db.delete(analyticsEvents).where(eq(analyticsEvents.userId, created.agentUserId));
      await db.delete(notifications).where(eq(notifications.userId, created.agentUserId));
    }
    if (created.agentId) await db.delete(agents).where(eq(agents.id, created.agentId));
    if (created.agentUserId) await db.delete(users).where(eq(users.id, created.agentUserId));
    if (created.reviewerId) await db.delete(users).where(eq(users.id, created.reviewerId));

    Object.assign(created, { reviewerId: 0, agentUserId: 0, agentId: 0 });
  });

  it('reconsiders a corrected rejected profile through the privileged authority with an audit trail', async () => {
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const suffix = randomUUID();

    const [reviewerResult] = await db.insert(users).values({
      email: `profile-reviewer-${suffix}@invalid.example`,
      name: 'Profile Reviewer',
      role: 'super_admin',
      emailVerified: 1,
    } as any);
    created.reviewerId = Number(reviewerResult.insertId);

    const [agentUserResult] = await db.insert(users).values({
      email: `corrected-agent-${suffix}@invalid.example`,
      name: 'Corrected Agent',
      role: 'agent',
      emailVerified: 1,
    } as any);
    created.agentUserId = Number(agentUserResult.insertId);

    const [agentResult] = await db.insert(agents).values({
      userId: created.agentUserId,
      firstName: 'Corrected',
      lastName: 'Agent',
      displayName: 'Corrected Agent',
      email: `corrected-agent-${suffix}@invalid.example`,
      slug: `corrected-agent-${suffix}`,
      bio: 'Corrected professional profile details for reviewer reconsideration.',
      status: 'pending',
      profileCompletionScore: 100,
      isFeatured: 0,
      isVerified: 0,
    } as any);
    created.agentId = Number(agentResult.insertId);

    const reviewer = appRouter.createCaller({
      req: { headers: {} },
      res: {},
      user: { id: created.reviewerId, role: 'super_admin' },
    } as any);

    const applicant = appRouter.createCaller({
      req: { headers: {} },
      res: {},
      user: { id: created.agentUserId, role: 'agent', emailVerified: 1 },
    } as any);
    const target = { agentId: created.agentId };
    const submit = () => applicant.agent.publishProfile({ submitForReview: true });
    const baseline = await countPendingAgents();
    const checkQueue = async (included: boolean) => {
      const queue = await reviewer.admin.getPendingAgents({ status: 'pending' });
      expect(queue.some(row => row.id === created.agentId)).toBe(included);
      const expected = baseline + Number(included);
      expect(queue).toHaveLength(expected);
      expect(await countPendingAgents()).toBe(expected);
      expect((await loadAdminInbox()).totals.agent).toBe(expected);
    };
    const marker = async () => {
      const [row] = await db
        .select({ submitted: agents.submittedForReviewAt })
        .from(agents)
        .where(eq(agents.id, created.agentId));
      return row.submitted;
    };
    const refused = { code: 'PRECONDITION_FAILED' };
    await checkQueue(false);
    await expect(submit()).rejects.toMatchObject(refused);
    await expect(reviewer.admin.approveAgent(target)).rejects.toMatchObject(refused);
    await db
      .update(agents)
      .set({
        focus: 'both',
        phone: '+27820000000',
        profileImage: '/test-profile.jpg',
        areasServed: JSON.stringify([
          {
            canonicalPlaceId: 'pl-place-01-21f154cd5d0954c29ec7525f',
            label: 'Johannesburg, Gauteng',
          },
        ]),
      })
      .where(eq(agents.id, created.agentId));
    await expect(applicant.agent.publishProfile({})).rejects.toMatchObject(refused);
    await expect(reviewer.admin.approveAgent(target)).rejects.toMatchObject(refused);
    await checkQueue(false);
    await expect(submit()).resolves.toMatchObject({ isPublic: false, status: 'pending' });
    const first = await marker();
    expect(first).toBeTruthy();
    await submit();
    expect(await marker()).toBe(first);
    await checkQueue(true);
    const edit = { displayName: 'Corrected Agent', phone: '+27820000000' };
    await applicant.agent.updateMyProfileOnboarding(edit);
    expect(await marker()).toBe(first);
    await applicant.agent.updateMyProfileOnboarding({ ...edit, bio: 'New property experience.' });
    expect(await marker()).toBeNull();
    await checkQueue(false);
    await expect(reviewer.admin.approveAgent(target)).rejects.toMatchObject(refused);
    await submit();
    await db.update(users).set({ emailVerified: 0 }).where(eq(users.id, created.agentUserId));
    await checkQueue(false);
    await expect(reviewer.admin.approveAgent(target)).rejects.toMatchObject(refused);
    await db.update(users).set({ emailVerified: 1 }).where(eq(users.id, created.agentUserId));
    await reviewer.admin.rejectAgent({ ...target, reason: 'Please correct the biography.' });
    expect(await marker()).toBeNull();
    await checkQueue(false);
    await expect(reviewer.admin.approveAgent(target)).rejects.toMatchObject(refused);
    const correction = await applicant.agent.updateMyProfileOnboarding({
      displayName: 'Corrected Agent',
      phone: '+27820000000',
      bio: 'Updated local profile details.',
    });
    expect(correction.reviewState).toBe('corrections');
    await checkQueue(false);
    await submit();
    await checkQueue(true);

    await expect(reviewer.admin.approveAgent({ agentId: created.agentId })).resolves.toEqual({
      success: true,
    });

    await checkQueue(false);
    const status = await agentOnboardingService.getOnboardingStatus(created.agentUserId);
    expect(status.reviewState).toBe('approved');
    expect(status.launchAccess.paid).toBe(false);
    await expect(reviewer.admin.approveAgent(target)).rejects.toMatchObject(refused);
    const [reconsidered] = await db
      .select({
        status: agents.status,
        rejectionReason: agents.rejectionReason,
        approvedBy: agents.approvedBy,
        approvedAt: agents.approvedAt,
        isVerified: agents.isVerified,
      })
      .from(agents)
      .where(eq(agents.id, created.agentId))
      .limit(1);
    expect(reconsidered).toMatchObject({
      status: 'approved',
      rejectionReason: null,
      approvedBy: created.reviewerId,
      isVerified: 0,
    });
    expect(reconsidered.approvedAt).not.toBeNull();

    const [audit] = await db
      .select({ action: auditLogs.action, metadata: auditLogs.metadata })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.userId, created.reviewerId),
          eq(auditLogs.targetType, 'agent'),
          eq(auditLogs.targetId, created.agentId),
          eq(auditLogs.action, 'approve_join_request'),
        ),
      )
      .limit(1);
    expect(audit?.action).toBe('approve_join_request');
    expect(JSON.parse(audit?.metadata || '{}')).toMatchObject({ previousStatus: 'pending' });
  });

  it('does not treat profile approval as suspended-account restoration', async () => {
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const suffix = randomUUID();

    const [reviewerResult] = await db.insert(users).values({
      email: `suspension-reviewer-${suffix}@invalid.example`,
      name: 'Suspension Reviewer',
      role: 'super_admin',
      emailVerified: 1,
    } as any);
    created.reviewerId = Number(reviewerResult.insertId);

    const [agentUserResult] = await db.insert(users).values({
      email: `suspended-agent-${suffix}@invalid.example`,
      name: 'Suspended Agent',
      role: 'agent',
      emailVerified: 1,
    } as any);
    created.agentUserId = Number(agentUserResult.insertId);

    const [agentResult] = await db.insert(agents).values({
      userId: created.agentUserId,
      firstName: 'Suspended',
      lastName: 'Agent',
      displayName: 'Suspended Agent',
      email: `suspended-agent-${suffix}@invalid.example`,
      slug: `suspended-agent-${suffix}`,
      status: 'suspended',
      isFeatured: 0,
      isVerified: 0,
    } as any);
    created.agentId = Number(agentResult.insertId);

    const reviewer = appRouter.createCaller({
      req: { headers: {} },
      res: {},
      user: { id: created.reviewerId, role: 'super_admin' },
    } as any);

    await expect(reviewer.admin.approveAgent({ agentId: created.agentId })).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message: expect.stringContaining('Suspended agent accounts'),
    });

    const [suspended] = await db
      .select({ status: agents.status, isVerified: agents.isVerified })
      .from(agents)
      .where(eq(agents.id, created.agentId))
      .limit(1);
    expect(suspended).toMatchObject({ status: 'suspended', isVerified: 0 });
  });
});
