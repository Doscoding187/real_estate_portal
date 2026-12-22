import type { AgentReviewState } from '../../shared/agentJourney';
import { TRPCError } from '@trpc/server';
import { and, eq, isNotNull, asc } from 'drizzle-orm';
import type { MySql2Database } from 'drizzle-orm/mysql2';
import { agents, users } from '../../drizzle/schema';
import { calculateAgentProfileCompletion } from './agentEntitlementService';
import { nowAsDbTimestamp } from '../utils/dbTypeUtils';

type Agent = typeof agents.$inferSelect;
type Identity = Pick<typeof users.$inferSelect, 'id' | 'role' | 'emailVerified'>;
type Reader = Pick<MySql2Database, 'select'>;

const identity = { id: users.id, role: users.role, emailVerified: users.emailVerified };

// Never infer a submission from the onboarding cursor, cached score, slug or payment.
export function agentReviewState(
  agent: Agent | null,
  user: Identity,
  completion = calculateAgentProfileCompletion(agent),
): AgentReviewState {
  if (agent?.status === 'approved' || agent?.status === 'suspended') return agent.status;
  const eligible =
    agent &&
    agent.userId === user.id &&
    user.role === 'agent' &&
    user.emailVerified === 1 &&
    (agent.displayName?.trim().length ?? 0) >= 2 &&
    (agent.phone?.trim().length ?? 0) >= 7 &&
    completion.hasPhone &&
    completion.score >= 80 &&
    completion.hasPhoto &&
    completion.hasAreas;
  if (!eligible) return 'incomplete';
  if (agent.status === 'rejected') return 'corrections';
  return agent.submittedForReviewAt ? 'submitted' : 'ready';
}

// Filter the submitted subset with the same completion function as the command.
// Apply inbox limits only after eligibility, so hidden rows cannot displace valid ones.
export async function pendingAgentReviews(db: Reader) {
  const rows = await db
    .select({ agent: agents, user: identity, email: users.email })
    .from(agents)
    .innerJoin(users, eq(users.id, agents.userId))
    .where(and(eq(agents.status, 'pending'), isNotNull(agents.submittedForReviewAt)))
    .orderBy(asc(agents.submittedForReviewAt), asc(agents.id));
  return rows
    .filter(({ agent, user }) => agentReviewState(agent, user) === 'submitted')
    .map(({ agent, email }) => ({
      id: agent.id,
      userId: agent.userId,
      displayName: agent.displayName,
      phone: agent.phone,
      phoneNumber: agent.phone,
      email,
      bio: agent.bio,
      licenseNumber: agent.licenseNumber,
      specializations: agent.specialization,
      status: agent.status,
      rejectionReason: agent.rejectionReason,
      submittedForReviewAt: agent.submittedForReviewAt,
      createdAt: agent.createdAt,
      updatedAt: agent.updatedAt,
      approvedAt: agent.approvedAt,
    }));
}

// The caller holds the transaction through the status update and notification.
export async function lockAgentReview(
  tx: Reader,
  target: { agentId: number } | { userId: number },
) {
  const [row] = await tx
    .select({ agent: agents, user: identity })
    .from(agents)
    .innerJoin(users, eq(users.id, agents.userId))
    .where('agentId' in target ? eq(agents.id, target.agentId) : eq(agents.userId, target.userId))
    .limit(1)
    .for('update');
  if (!row) throw new TRPCError({ code: 'NOT_FOUND', message: 'Agent application not found' });
  const state = agentReviewState(row.agent, row.user);
  if (state === 'suspended') {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: 'Suspended agent accounts must be restored through their dedicated review process',
    });
  }
  if ('agentId' in target && state !== 'submitted') {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: 'Only submitted, eligible agent profiles can be reviewed.',
    });
  }
  return { agent: row.agent, state };
}

export function submissionChanges(state: ReturnType<typeof agentReviewState>, confirmed: boolean) {
  if (state === 'approved' || state === 'submitted') return null;
  if (!confirmed || (state !== 'ready' && state !== 'corrections')) {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message:
        'Verify your email, complete your professional details and explicitly submit your profile for review.',
    });
  }
  return {
    status: 'pending' as const,
    submittedForReviewAt: nowAsDbTimestamp(),
    rejectionReason: null,
  };
}
