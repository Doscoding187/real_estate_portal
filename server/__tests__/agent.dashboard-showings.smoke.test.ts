import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';

import { leadsRouter } from '../leadsRouter';
import { EmailService } from '../_core/emailService';
import { agentRouter } from '../agentRouter';
import { getDb } from '../db-connection';
import { leads, listings, properties, showings } from '../../drizzle/schema';
import { grantAgentLaunchAccess, removeAgentLaunchAccess } from '../test-utils/paidAgentFixture';

const describeWithDb = process.env.DATABASE_URL
  ? describe
  : (((name: string, fn: () => void) =>
      describe.skip(`${name} (requires DATABASE_URL test DB)`, fn)) as typeof describe);

describeWithDb('agent dashboard showings smoke', () => {
  const createdSubscriptionIds: number[] = [];
  let createdUserId: number | null = null;
  let createdAgentId: number | null = null;
  let createdOtherUserId: number | null = null;
  let createdOtherAgentId: number | null = null;
  let createdBuyerUserId: number | null = null;
  let createdPropertyId: number | null = null;
  let createdListingId: number | null = null;
  let createdLeadId: number | null = null;
  let createdShowingId: number | null = null;
  let createdCommissionId: number | null = null;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    vi.spyOn(EmailService, 'sendNewLeadNotificationEmail').mockResolvedValue(true);
  });

  function toDbTimestamp(value: Date): string {
    return value.toISOString().slice(0, 19).replace('T', ' ');
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    const db = await getDb();
    if (!db) return;

    if (createdCommissionId) {
      await db.execute(sql`DELETE FROM commissions WHERE id = ${createdCommissionId}`);
      createdCommissionId = null;
    }

    if (createdShowingId) {
      await db.delete(showings).where(eq(showings.id, createdShowingId));
      createdShowingId = null;
    }

    if (createdLeadId) {
      await db.execute(sql`DELETE FROM leads WHERE id = ${createdLeadId}`);
      createdLeadId = null;
    }

    if (createdListingId) {
      await db.delete(listings).where(eq(listings.id, createdListingId));
      createdListingId = null;
    }

    if (createdPropertyId) {
      await db.execute(sql`DELETE FROM properties WHERE id = ${createdPropertyId}`);
      createdPropertyId = null;
    }

    if (createdAgentId) {
      await db.execute(sql`DELETE FROM agents WHERE id = ${createdAgentId}`);
      createdAgentId = null;
    }

    if (createdOtherAgentId) {
      await db.execute(sql`DELETE FROM agents WHERE id = ${createdOtherAgentId}`);
      createdOtherAgentId = null;
    }

    for (const subscriptionId of createdSubscriptionIds.splice(0)) {
      await removeAgentLaunchAccess(db, subscriptionId);
    }

    if (createdBuyerUserId) {
      await db.execute(sql`DELETE FROM users WHERE id = ${createdBuyerUserId}`);
      createdBuyerUserId = null;
    }

    if (createdUserId) {
      await db.execute(sql`DELETE FROM users WHERE id = ${createdUserId}`);
      createdUserId = null;
    }

    if (createdOtherUserId) {
      await db.execute(sql`DELETE FROM users WHERE id = ${createdOtherUserId}`);
      createdOtherUserId = null;
    }
  }, 30_000);

  async function createPaidAgents(
    db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
    suffix: number,
    email: string,
  ) {
    const [userInsert] = await db!.execute(sql`
      INSERT INTO users (email, name, role, emailVerified)
      VALUES (${email}, ${`Smoke Agent ${suffix}`}, ${'agent'}, ${1})
    `);
    createdUserId = Number((userInsert as any).insertId);
    // Both agents hold current Launch Access, so the other agent still proves custody isolation (NOT_FOUND).
    createdSubscriptionIds.push(await grantAgentLaunchAccess(db, createdUserId));

    const [agentInsert] = await db!.execute(sql`
      INSERT INTO agents (
        userId,
        firstName,
        lastName,
        displayName,
        email,
        phone,
        whatsapp,
        isVerified,
        isFeatured,
        status
      ) VALUES (
        ${createdUserId},
        ${'Smoke'},
        ${'Agent'},
        ${`Smoke Agent ${suffix}`},
        ${email},
        ${'+27110001111'},
        ${'+27110001111'},
        ${1},
        ${0},
        ${'approved'}
      )
    `);
    createdAgentId = Number((agentInsert as any).insertId);

    const otherEmail = `agent-dashboard-other-${suffix}@example.com`;
    const [otherUserInsert] = await db!.execute(sql`
      INSERT INTO users (email, name, role, emailVerified)
      VALUES (${otherEmail}, ${`Other Smoke Agent ${suffix}`}, ${'agent'}, ${1})
    `);
    createdOtherUserId = Number((otherUserInsert as any).insertId);
    createdSubscriptionIds.push(await grantAgentLaunchAccess(db, createdOtherUserId));

    const [otherAgentInsert] = await db!.execute(sql`
      INSERT INTO agents (
        userId,
        firstName,
        lastName,
        displayName,
        email,
        phone,
        whatsapp,
        isVerified,
        isFeatured,
        status
      ) VALUES (
        ${createdOtherUserId},
        ${'Other'},
        ${'Agent'},
        ${`Other Smoke Agent ${suffix}`},
        ${otherEmail},
        ${'+27110002222'},
        ${'+27110002222'},
        ${1},
        ${0},
        ${'approved'}
      )
    `);
    createdOtherAgentId = Number((otherAgentInsert as any).insertId);

    return otherEmail;
  }

  it.each(['buy', 'sell', 'rent', 'let'] as const)(
    'retains %s on a fresh CRM read after a call with no listings and two paid agents',
    async profileIntent => {
      const db = await getDb();
      const suffix = Date.now();
      const email = `agent-purpose-${suffix}@example.com`;
      const otherEmail = await createPaidAgents(db!, suffix, email);
      const ip = '192.0.2.' + ({ buy: 42, sell: 43, rent: 44, let: 45 } as const)[profileIntent];
      const visitor = leadsRouter.createCaller({
        req: { headers: {}, ip },
        res: {},
        user: null,
        requestId: String(suffix),
      } as any);
      const enquiry = {
        agentId: createdAgentId!,
        profileIntent,
        name: 'Profile visitor',
        email: `visitor-${suffix}@example.com`,
        phone: '+27 82 123 4567',
        message: 'Please call after lunch.',
        source: 'agent_profile',
        sourceSurface: 'agent_discovery',
        leadSource: 'agent_discovery',
        captureRequestId: `agent-profile-intent-${suffix}`,
        consent: {
          accepted: true as const,
          version: 'launch-privacy-1',
          source: 'agent_profile_enquiry_dialog',
        },
      };
      const captured = await visitor.create(enquiry);
      createdLeadId = captured.leadId;
      expect((await visitor.create(enquiry)).leadId).toBe(createdLeadId);
      await expect(visitor.create({ ...enquiry, profileIntent: undefined })).rejects.toMatchObject({
        code: 'CONFLICT',
      });
      const caller = (id: number, email: string) =>
        agentRouter.createCaller({
          user: { id, role: 'agent', email },
          req: { headers: {} },
          res: {},
          requestId: String(suffix),
        } as any);
      const other = caller(createdOtherUserId!, otherEmail);
      const call = {
        leadId: captured.leadId,
        channel: 'call' as const,
        outcome: 'reached' as const,
        summary: 'Discussed requirements',
        nextAction: 'Call back after lunch',
        nextFollowUp: new Date(Date.now() + 3600000).toISOString(),
      };
      expect((await other.getLeadsPipeline({})).new).toEqual([]);
      await expect(other.recordLeadContactAttempt(call)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await caller(createdUserId!, email).recordLeadContactAttempt(call);
      const reopened = caller(createdUserId!, email);
      expect((await reopened.getLeadsPipeline({})).new).toMatchObject([
        {
          id: createdLeadId,
          profileIntent,
          property: null,
          message: enquiry.message,
          source: 'agent_discovery',
          nextAction: call.nextAction,
        },
      ]);
      expect(await reopened.getMyFollowUps({ limit: 10 })).toMatchObject([
        {
          id: createdLeadId,
          profileIntent,
          property: null,
          nextFollowUp: toDbTimestamp(new Date(call.nextFollowUp)),
        },
      ]);
    },
    30_000,
  );

  it('routes a general enquiry to its agent and books one viewing after follow-up', async () => {
    const db = await getDb();
    expect(db).toBeTruthy();

    const suffix = Date.now();
    const email = `agent-dashboard-smoke-${suffix}@example.com`;
    const buyerEmail = `agent-dashboard-buyer-${suffix}@example.com`;
    const buyerName = `Smoke Buyer ${suffix}`;
    // This is a "today" dashboard fixture, not a future-showing fixture.
    // Keeping it at local noon avoids crossing the next-day boundary when CI
    // happens to start this test shortly before midnight.
    const scheduledAt = new Date();
    scheduledAt.setHours(12, 0, 0, 0);
    const showingNotes = 'Smoke-test showing for migrated schema';

    const otherEmail = await createPaidAgents(db!, suffix, email);
    if (!createdAgentId || !createdUserId) throw new Error('Paid agent fixture missing');
    const [buyerUserInsert] = await db!.execute(sql`
      INSERT INTO users (email, name, role, emailVerified)
      VALUES (${buyerEmail}, ${buyerName}, ${'visitor'}, ${1})
    `);
    createdBuyerUserId = Number((buyerUserInsert as any).insertId);

    const [propertyInsert] = await db!.execute(sql`
      INSERT INTO properties (
        title,
        description,
        propertyType,
        listingType,
        transactionType,
        price,
        bedrooms,
        bathrooms,
        area,
        address,
        city,
        province,
        latitude,
        longitude,
        status,
        featured,
        views,
        enquiries,
        agentId,
        ownerId
      ) VALUES (
        ${`Agent Dashboard Property ${suffix}`},
        ${'Dashboard smoke test property'},
        ${'house'},
        ${'sale'},
        ${'sale'},
        ${2250000},
        ${3},
        ${2},
        ${180},
        ${'123 Smoke Test Street'},
        ${'Johannesburg'},
        ${'Gauteng'},
        ${'-26.1076'},
        ${'28.0567'},
        ${'available'},
        ${0},
        ${0},
        ${0},
        ${createdAgentId},
        ${createdUserId}
      )
    `);
    createdPropertyId = Number((propertyInsert as any).insertId);

    const [listingInsert] = await db!.insert(listings).values({
      ownerId: createdUserId,
      agentId: createdAgentId,
      action: 'sell',
      propertyType: 'house',
      title: `Agent Dashboard Listing ${suffix}`,
      description: 'Canonical offer smoke-test listing',
      askingPrice: '2250000.00',
      address: '123 Smoke Test Street',
      latitude: '-26.1076000',
      longitude: '28.0567000',
      city: 'Johannesburg',
      province: 'Gauteng',
      status: 'published',
      approvalStatus: 'approved',
      slug: `agent-dashboard-listing-${suffix}`,
    });
    createdListingId = Number(listingInsert.insertId);

    await db!
      .update(properties)
      .set({ sourceListingId: createdListingId })
      .where(eq(properties.id, createdPropertyId));

    // A general enquiry starts on the agent profile with no property selected.
    // Only the subsequent viewing carries the property chosen by the agent.
    const visitor = leadsRouter.createCaller({
      req: { headers: {}, ip: '192.0.2.41' },
      res: {},
      user: null,
      requestId: `profile-smoke-${suffix}`,
    } as any);
    const enquiry = {
      agentId: createdAgentId,
      name: buyerName,
      email: buyerEmail,
      phone: '+27 82 123 4567',
      message: 'Please help me find a home.',
      source: 'agent_profile',
      leadSource: 'agent_profile',
      sourceSurface: 'agent_profile_enquiry',
      captureRequestId: `agent-dashboard-profile-${suffix}`,
      consent: {
        accepted: true as const,
        version: 'launch-privacy-1',
        source: 'agent_profile_enquiry',
      },
    };
    const captured = await visitor.create(enquiry);
    createdLeadId = captured.leadId;
    expect(captured).toMatchObject({
      recipientType: 'agent',
      recipientId: createdAgentId,
      delivered: true,
    });
    expect((await visitor.create(enquiry)).leadId).toBe(createdLeadId);

    const [commissionInsert] = await db!.execute(sql`
      INSERT INTO commissions (
        agentId,
        propertyId,
        leadId,
        amount,
        status
      ) VALUES (
        ${createdAgentId},
        ${createdPropertyId},
        ${createdLeadId},
        ${45000},
        ${'pending'}
      )
    `);
    createdCommissionId = Number((commissionInsert as any).insertId);

    const caller = agentRouter.createCaller({
      user: {
        id: createdUserId,
        role: 'agent',
        email,
      },
      req: { headers: {} },
      res: {},
      requestId: `agent-dashboard-smoke-${suffix}`,
    } as any);
    const otherCaller = agentRouter.createCaller({
      user: {
        id: createdOtherUserId,
        role: 'agent',
        email: otherEmail,
      },
      req: { headers: {} },
      res: {},
      requestId: `agent-dashboard-other-${suffix}`,
    } as any);

    const inbox = await caller.getLeadsPipeline({ filters: {} });
    expect(inbox.new).toMatchObject([
      { id: createdLeadId, source: 'agent_profile', property: null },
    ]);
    expect((await otherCaller.getLeadsPipeline({ filters: {} })).new).toEqual([]);
    await expect(otherCaller.getLeadActivities({ leadId: createdLeadId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    const followUpAt = new Date(Date.now() + 60 * 60 * 1000);
    const scheduledFollowUp = await caller.setLeadFollowUp({
      leadId: createdLeadId,
      nextFollowUp: followUpAt.toISOString(),
      note: 'Call the buyer to confirm a viewing time.',
    });

    expect(scheduledFollowUp).toEqual({
      success: true,
      nextFollowUp: toDbTimestamp(followUpAt),
    });

    const followUps = await caller.getMyFollowUps({ limit: 10 });
    expect(followUps).toEqual([
      expect.objectContaining({
        id: createdLeadId,
        name: buyerName,
        status: 'new',
        nextFollowUp: toDbTimestamp(followUpAt),
        property: null,
      }),
    ]);

    const [scheduledLead] = await db!
      .select({ nextFollowUp: leads.nextFollowUp, nextAction: leads.nextAction })
      .from(leads)
      .where(eq(leads.id, createdLeadId))
      .limit(1);
    expect(scheduledLead?.nextFollowUp).toBe(toDbTimestamp(followUpAt));
    expect(scheduledLead?.nextAction).toBe('Call the buyer to confirm a viewing time.');

    expect(await otherCaller.getMyFollowUps({ limit: 10 })).toEqual([]);
    await expect(
      otherCaller.setLeadFollowUp({
        leadId: createdLeadId,
        nextFollowUp: followUpAt.toISOString(),
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      otherCaller.completeLeadFollowUp({
        leadId: createdLeadId,
        expectedNextFollowUp: followUpAt.toISOString(),
        note: 'Attempted call; no answer. Try again tomorrow.',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await db!.update(leads).set({ status: 'converted' }).where(eq(leads.id, createdLeadId));
    expect(await caller.getMyFollowUps({ limit: 10 })).toEqual([]);
    await expect(
      caller.setLeadFollowUp({
        leadId: createdLeadId,
        nextFollowUp: followUpAt.toISOString(),
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      caller.completeLeadFollowUp({
        leadId: createdLeadId,
        expectedNextFollowUp: followUpAt.toISOString(),
        note: 'Attempted call; no answer. Try again tomorrow.',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await db!.update(leads).set({ status: 'new' }).where(eq(leads.id, createdLeadId));

    const booking = {
      listingId: createdListingId,
      leadId: createdLeadId,
      visitorName: buyerName,
      scheduledAt: scheduledAt.toISOString(),
      notes: showingNotes,
    };
    const attempts = await Promise.allSettled([
      caller.bookShowing(booking),
      caller.bookShowing(booking),
    ]);
    for (const attempt of attempts) {
      if (attempt.status === 'fulfilled') createdShowingId = attempt.value.showingId;
    }
    expect(attempts.filter(attempt => attempt.status === 'fulfilled')).toHaveLength(1);
    expect(attempts).toContainEqual(
      expect.objectContaining({
        status: 'rejected',
        reason: expect.objectContaining({ code: 'CONFLICT' }),
      }),
    );
    const moved = await caller.getLeadsPipeline({ filters: {} });
    expect(moved.viewing).toMatchObject([
      { id: createdLeadId, property: null, source: 'agent_profile' },
    ]);
    expect(await otherCaller.getMyShowings({ status: 'all' })).toEqual([]);

    const showingsResult = await caller.getMyShowings({
      startDate: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
      endDate: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      status: 'all',
    });

    expect(showingsResult).toHaveLength(1);
    expect(showingsResult[0]).toEqual(
      expect.objectContaining({
        id: createdShowingId,
        listingId: createdListingId,
        propertyId: createdPropertyId,
        leadId: createdLeadId,
        agentId: createdAgentId,
        status: 'scheduled',
        notes: showingNotes,
      }),
    );

    const stats = await caller.getDashboardStats();
    expect(stats).toEqual({
      activeListings: 1,
      newLeadsThisWeek: 1,
      showingsToday: 1,
      commissionsPending: 45000,
    });

    if (!createdShowingId) throw new Error('The confirmed viewing has no ID');
    const updateResult = await caller.updateShowingStatus({
      showingId: createdShowingId,
      status: 'completed',
    });
    expect(updateResult).toEqual({ success: true });

    const [updatedShowing] = await db!
      .select({ status: showings.status })
      .from(showings)
      .where(eq(showings.id, createdShowingId))
      .limit(1);

    expect(updatedShowing?.status).toBe('completed');

    await caller.recordLeadContactAttempt({
      leadId: createdLeadId,
      channel: 'call',
      outcome: 'reached',
      summary: 'Buyer confirmed the viewing by phone.',
      nextAction: 'Prepare for the scheduled viewing.',
    });

    const completedFollowUp = await caller.completeLeadFollowUp({
      leadId: createdLeadId,
      expectedNextFollowUp: followUpAt.toISOString(),
      note: 'Buyer called; viewing confirmed.',
    });
    expect(completedFollowUp).toEqual({ success: true });

    expect(await caller.getMyFollowUps({ limit: 10 })).toEqual([]);

    const [completedLead] = await db!
      .select({
        nextFollowUp: leads.nextFollowUp,
        lastContactedAt: leads.lastContactedAt,
      })
      .from(leads)
      .where(eq(leads.id, createdLeadId))
      .limit(1);
    expect(completedLead).toEqual(
      expect.objectContaining({
        nextFollowUp: null,
        lastContactedAt: expect.any(String),
      }),
    );

    await expect(
      caller.completeLeadFollowUp({
        leadId: createdLeadId,
        expectedNextFollowUp: followUpAt.toISOString(),
        note: 'Stale completion',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const activities = await caller.getLeadActivities({ leadId: createdLeadId });
    expect(
      activities.filter(activity => activity.description?.startsWith('Showing booked for')),
    ).toHaveLength(1);
    expect(
      activities.filter(activity => activity.description?.startsWith('Follow-up completed.')),
    ).toHaveLength(1);
    expect(activities.map(activity => activity.description)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Follow-up scheduled for'),
        expect.stringContaining('Call the buyer to confirm a viewing time.'),
        expect.stringContaining('Follow-up completed.'),
        expect.stringContaining('Buyer called; viewing confirmed.'),
      ]),
    );
  }, 30_000);
});
