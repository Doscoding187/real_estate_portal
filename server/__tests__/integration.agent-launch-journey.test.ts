import {
  CANONICAL_PLACE_FIXTURE_ID,
  canonicalPlaceFixtureLocation,
} from './helpers/canonicalPlaceFixture';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';

import {
  agents,
  billableAccounts,
  leads,
  listingAnalytics,
  listingApprovalQueue,
  listingMedia,
  listings,
  planEntitlements,
  plans,
  properties,
  showings,
  subscriptions,
  users,
} from '../../drizzle/schema';
import { approveListing, createListing, getDb, submitListingForReview } from '../db';
import { EmailService } from '../_core/emailService';
import { appRouter } from '../routers';
import { assertListingPublicationEntitled } from '../services/listingPublicationEntitlementService';
import { capturePublicLead } from '../services/publicLeadCaptureService';
import { findAgentsServingPlace } from '../services/agentPublicProfileService';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), override: false });

const hasDb = Boolean(process.env.DATABASE_URL);
const describeWithDb: typeof describe = hasDb
  ? describe
  : (((name: string, fn: Parameters<typeof describe>[1]) =>
      describe.skip(`${name} (requires DATABASE_URL)`, fn)) as typeof describe);

const created = {
  userId: 0,
  agentId: 0,
  listingId: 0,
  propertyId: 0,
  leadId: 0,
  showingId: 0,
  planId: 0,
  planEntitlementId: 0,
  subscriptionId: 0,
};

function insertId(result: any) {
  return Number(result?.insertId || result?.[0]?.insertId || 0);
}

function toMySqlTimestamp(value: Date) {
  return value.toISOString().slice(0, 19).replace('T', ' ');
}

afterEach(async () => {
  vi.restoreAllMocks();
  if (!hasDb) return;
  const db = await getDb();
  if (!db) return;

  if (created.showingId) await db.delete(showings).where(eq(showings.id, created.showingId));
  if (created.leadId) await db.delete(leads).where(eq(leads.id, created.leadId));
  if (created.propertyId) await db.delete(properties).where(eq(properties.id, created.propertyId));
  if (created.listingId) {
    await db.delete(listingMedia).where(eq(listingMedia.listingId, created.listingId));
    await db
      .delete(listingApprovalQueue)
      .where(eq(listingApprovalQueue.listingId, created.listingId));
    await db.delete(listingAnalytics).where(eq(listingAnalytics.listingId, created.listingId));
    await db.delete(listings).where(eq(listings.id, created.listingId));
  }
  if (created.subscriptionId) {
    await db.delete(subscriptions).where(eq(subscriptions.id, created.subscriptionId));
  }
  if (created.planEntitlementId) {
    await db.delete(planEntitlements).where(eq(planEntitlements.id, created.planEntitlementId));
  }
  if (created.agentId) await db.delete(agents).where(eq(agents.id, created.agentId));
  if (created.userId) await db.delete(users).where(eq(users.id, created.userId));
  if (created.planId) await db.delete(plans).where(eq(plans.id, created.planId));

  Object.assign(created, {
    userId: 0,
    agentId: 0,
    listingId: 0,
    propertyId: 0,
    leadId: 0,
    showingId: 0,
    planId: 0,
    planEntitlementId: 0,
    subscriptionId: 0,
  });
});

describeWithDb('independent agent launch journey (publish → receive)', () => {
  it.each(['sell', 'rent'] as const)('lets a paid solo agent publish, receive and follow up for %s', async action => {
    const rental = action === 'rent';
    const clientName = rental ? 'Journey Tenant' : 'Journey Buyer';
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    const suffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
    const [userResult] = await db.insert(users).values({
      email: `solo-agent-${suffix}@example.com`,
      name: 'Amina Journey',
      firstName: 'Amina',
      lastName: 'Journey',
      phone: '+27119990000',
      role: 'agent',
      emailVerified: 1,
    } as any);
    created.userId = insertId(userResult);
    expect(created.userId).toBeGreaterThan(0);
    await db
      .insert(billableAccounts)
      .values({ accountKind: 'agent', userId: created.userId })
      .onDuplicateKeyUpdate({ set: { accountKind: 'agent' } });

    const [agentResult] = await db.insert(agents).values({
      userId: created.userId,
      firstName: 'Amina',
      lastName: 'Journey',
      displayName: 'Amina Journey',
      email: `solo-agent-${suffix}@example.com`,
      phone: '+27119990000',
      whatsapp: '+27119990000',
      role: 'agent',
      // Deliberately unbadged: commercial entitlement alone must carry eligibility.
      isVerified: 0,
      isFeatured: 0,
      status: 'approved',
      approvedBy: created.userId,
      approvedAt: new Date(),
      areasServed: JSON.stringify([
        {
          canonicalPlaceId: CANONICAL_PLACE_FIXTURE_ID,
          label: 'Sandton, Johannesburg, Gauteng',
        },
      ]),
      slug: `amina-journey-${suffix}`.replace(/[^a-z0-9-]/g, '-'),
      bio: 'Launch journey fixture agent.',
      profileImage: 'https://cdn.example.com/journey-agent.jpg',
      focus: rental ? 'rentals' : 'both',
      propertyTypes: 'house, apartment',
      profileCompletionScore: 85,
    } as any);
    created.agentId = insertId(agentResult);

    const [planResult] = await db.insert(plans).values({
      name: 'agent_launch_access',
      displayName: 'Agent Launch Journey Test Plan',
      description: 'Canonical agent publication fixture.',
      segment: 'agent',
      price: 49_900,
      priceMonthly: 0,
      currency: 'ZAR',
      interval: 'month',
      trialDays: 0,
      features: JSON.stringify(['Agent listing management']),
      limits: JSON.stringify({ max_active_listings: 50 }),
      isActive: 1,
      isPopular: 0,
      sortOrder: 999,
      metadata: JSON.stringify({
        commercial_product_key: 'agent_launch_access',
        commercial_term_kind: 'paid_launch_access',
        commercial_term_duration_days: 90,
        commercial_requires_verified_payment: true,
        commercial_auto_renews: false,
      }),
    } as any);
    created.planId = insertId(planResult);

    const [entitlementResult] = await db.insert(planEntitlements).values({
      planId: created.planId,
      featureKey: 'max_active_listings',
      valueJson: 50,
    } as any);
    created.planEntitlementId = insertId(entitlementResult);

    const now = new Date();
    const [subscriptionResult] = await db.insert(subscriptions).values({
      ownerType: 'agent',
      ownerId: created.userId,
      billableAccountId: (
        await db
          .select({ id: billableAccounts.id })
          .from(billableAccounts)
          .where(eq(billableAccounts.userId, created.userId))
          .limit(1)
      )[0]?.id,
      planId: created.planId,
      status: 'active',
      currentPeriodStart: toMySqlTimestamp(now),
      currentPeriodEnd: toMySqlTimestamp(new Date(now.getTime() + 86_400_000)),
      cancelAtPeriodEnd: 0,
    } as any);
    created.subscriptionId = insertId(subscriptionResult);

    created.listingId = await createListing({
      userId: created.userId,
      action,
      propertyType: 'house',
      title: `Solo agent journey home ${suffix}`,
      description: 'A complete solo-agent listing used to verify launch journey truth.',
      pricing: rental ? { monthlyRent: 18500, deposit: 18500 } : { askingPrice: 1_850_000 },
      propertyDetails: {
        bedrooms: 3, bathrooms: 2, houseAreaM2: 160,
        ...(rental ? { rentalTerms: {
          version: 1, availability: { status: 'available_now' },
          lease: { status: 'fixed_term', minimumMonths: 12 },
          utilities: 'not_included', furnishing: 'unfurnished',
        } } : {}),
      },
      slug: `solo-agent-journey-home-${suffix}`.replace(/[^a-z0-9-]/g, '-'),
      media: [],
      location: await canonicalPlaceFixtureLocation('9 Solo Journey Street'),
    });

    const [draft] = await db
      .select({
        agentId: listings.agentId,
        agencyId: listings.agencyId,
        canonicalPlaceId: listings.canonicalPlaceId,
      })
      .from(listings)
      .where(eq(listings.id, created.listingId))
      .limit(1);
    expect(draft).toMatchObject({
      agentId: created.agentId,
      agencyId: null,
      canonicalPlaceId: CANONICAL_PLACE_FIXTURE_ID,
    });

    await expect(
      assertListingPublicationEntitled(db as never, {
        listingId: created.listingId,
        operation: 'submit',
        at: new Date(),
      }),
    ).resolves.toMatchObject({ kind: 'independent_agent', userId: created.userId });

    await submitListingForReview(created.listingId);
    await approveListing(created.listingId, created.userId, 'Agent launch journey acceptance');

    const [projection] = await db
      .select({
        id: properties.id,
        agentId: properties.agentId,
        canonicalPlaceId: properties.canonicalPlaceId,
      })
      .from(properties)
      .where(eq(properties.sourceListingId, created.listingId))
      .limit(1);
    created.propertyId = Number(projection?.id || 0);
    expect(created.propertyId).toBeGreaterThan(0);
    expect(projection).toMatchObject({
      agentId: created.agentId,
      canonicalPlaceId: CANONICAL_PLACE_FIXTURE_ID,
    });

    const serving = await findAgentsServingPlace(db as never, CANONICAL_PLACE_FIXTURE_ID);
    expect(serving.map(entry => entry.id)).toContain(created.agentId);

    vi.spyOn(EmailService, 'sendNewLeadNotificationEmail').mockResolvedValue(true);
    const visitor = appRouter.createCaller({
      req: { headers: {}, ip: '192.0.2.42' },
      res: {},
      user: null,
      requestId: `property-enquiry-${suffix}`,
    } as any);
    const lead = await visitor.leads.create({
      propertyId: created.propertyId,
      name: clientName,
      email: `buyer-${suffix}@example.com`,
      phone: '+27112223344',
      leadSource: 'property_detail',
      sourceSurface: 'property_detail_contact_modal',
      captureRequestId: `agent-launch-journey-${suffix}`,
      consent: {
        accepted: true,
        version: '2026-08-02',
        source: 'agent-launch-journey-test',
      },
    });
    created.leadId = lead.leadId;
    expect(created.leadId).toBeGreaterThan(0);

    const [storedLead] = await db
      .select({
        agentId: leads.agentId,
        agencyId: leads.agencyId,
        deliveryStatus: leads.deliveryStatus,
      })
      .from(leads)
      .where(eq(leads.id, created.leadId))
      .limit(1);
    expect(storedLead).toMatchObject({
      agentId: created.agentId,
      agencyId: null,
    });
    expect(['delivered', 'pending']).toContain(storedLead.deliveryStatus);

    // Continuity loop: the enquiry must raise agent awareness immediately.
    const [notification] = await db
      .execute(
        (await import('drizzle-orm')).sql`
        select n.type, n.title
        from notifications n
        where n.userId = ${created.userId}
          and n.type = 'lead_assigned'
        order by n.id desc limit 1`,
      )
      .then((r: any) => (Array.isArray(r) ? r[0] : (r?.rows ?? [])[0]));
    expect(notification?.type).toBe('lead_assigned');

    // Recreate the authenticated caller between actions. The next page must
    // be able to recover the conversation without the previous page's cache.
    const openWorkspace = () =>
      appRouter.createCaller({
        req: { headers: {} },
        res: {},
        user: { id: created.userId, role: 'agent' },
      } as any).agent;
    const filters = { propertyId: created.propertyId };
    const inbox = await openWorkspace().getLeadsPipeline({ filters });
    expect(inbox.new).toMatchObject([
      {
        id: created.leadId,
        source: 'property_detail',
        property: {
          id: created.propertyId, listingType: rental ? 'rent' : 'sale',
          price: rental ? 18500 : 1850000,
        },
        consent: { version: '2026-08-02' },
      },
    ]);

    const nextFollowUp = new Date(Date.now() + 3600000).toISOString();
    const note = rental ? 'Confirm move-in date and rental budget.' : 'Confirm the viewing time with the buyer.';
    await openWorkspace().setLeadFollowUp({ leadId: created.leadId, nextFollowUp, note });
    const reloaded = await openWorkspace().getLeadsPipeline({ filters });
    expect(reloaded.new).toMatchObject([
      {
        id: created.leadId,
        nextAction: note,
        nextFollowUp: toMySqlTimestamp(new Date(nextFollowUp)),
      },
    ]);
    await openWorkspace().completeLeadFollowUp({
      leadId: created.leadId,
      expectedNextFollowUp: nextFollowUp,
      note: 'Client confirmed tomorrow.',
    });
    const scheduledAt = new Date(Date.now() + 86400000).toISOString();
    const booking = await openWorkspace().bookShowing({
      listingId: created.listingId,
      leadId: created.leadId,
      scheduledAt,
      visitorName: clientName,
    });
    created.showingId = booking.showingId;
    expect(await openWorkspace().getMyShowings({ status: 'all' })).toMatchObject([
      {
        id: created.showingId,
        leadId: created.leadId,
        listingId: created.listingId,
        propertyId: created.propertyId,
        agentId: created.agentId,
        status: 'scheduled',
      },
    ]);
    const afterBooking = await openWorkspace().getLeadsPipeline({ filters });
    expect(afterBooking.viewing).toMatchObject([{ id: created.leadId, nextFollowUp: null }]);
    expect(afterBooking.new).toHaveLength(0);

    // Expiry removes new paid capability without erasing the legitimate
    // enquiry or changing its canonical agent custody.
    await db
      .update(subscriptions)
      .set({ currentPeriodEnd: toMySqlTimestamp(new Date(Date.now() - 60_000)) })
      .where(eq(subscriptions.id, created.subscriptionId));

    expect(
      (await findAgentsServingPlace(db as never, CANONICAL_PLACE_FIXTURE_ID)).map(
        entry => entry.id,
      ),
    ).not.toContain(created.agentId);
    await expect(
      assertListingPublicationEntitled(db as never, {
        listingId: created.listingId,
        operation: 'republish',
        at: new Date(),
      }),
    ).rejects.toMatchObject({ reason: 'subscription_period_ended' });
    await expect(
      capturePublicLead({
        propertyId: created.propertyId,
        name: 'Second Journey Buyer',
        email: `second-buyer-${suffix}@example.com`,
        phone: '+27112223345',
        leadSource: 'property_detail',
        sourceSurface: 'property_detail_contact_modal',
        captureRequestId: `agent-launch-journey-expired-${suffix}`,
        consent: {
          accepted: true,
          version: '2026-08-02',
          source: 'agent-launch-journey-test',
        },
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const [historicalLead] = await db
      .select({ agentId: leads.agentId, agencyId: leads.agencyId })
      .from(leads)
      .where(eq(leads.id, created.leadId))
      .limit(1);
    expect(historicalLead).toMatchObject({ agentId: created.agentId, agencyId: null });
    const agentCaller = appRouter.createCaller({
      req: { headers: {} },
      res: {},
      user: { id: created.userId, role: 'agent' },
    } as any);
    // D2: once Launch Access lapses the agent no longer sees leads (the data and
    // its custody are kept, as asserted above, and reappear on renewal).
    const hiddenLeads = await agentCaller.agent.getMyLeads({ status: 'all', limit: 100 });
    expect(hiddenLeads).toEqual([]);
    await expect(
      agentCaller.agent.getLeadActivities({ leadId: created.leadId }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', message: 'Leads unlock with Launch Access.' });
  }, 60_000);
});
