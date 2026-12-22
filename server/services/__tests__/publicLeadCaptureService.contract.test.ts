import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TRPCError } from '@trpc/server';

const {
  mockGetDb,
  mockRecordAgentOsEventForAgentId,
  mockRecordProspectLeadAction,
  mockGetOrCreateProspectIdentity,
  mockIncrementLeadCountAsync,
  mockResolvePublicPropertyEligibility,
  mockCreateLeadDeliveryInTransaction,
  mockGetLeadDeliverySnapshot,
  mockGetDevelopmentPlaceGeography,
  mockResolvePublicLandLeadCustody,
} = vi.hoisted(() => ({
  mockGetDb: vi.fn(),
  mockRecordAgentOsEventForAgentId: vi.fn(),
  mockRecordProspectLeadAction: vi.fn(),
  mockGetOrCreateProspectIdentity: vi.fn(),
  mockIncrementLeadCountAsync: vi.fn(),
  mockResolvePublicPropertyEligibility: vi.fn(),
  mockCreateLeadDeliveryInTransaction: vi.fn(),
  mockGetLeadDeliverySnapshot: vi.fn(),
  mockGetDevelopmentPlaceGeography: vi.fn(),
  mockResolvePublicLandLeadCustody: vi.fn(),
}));

vi.mock('../landPublicService', () => ({
  resolvePublicLandLeadCustody: mockResolvePublicLandLeadCustody,
}));

vi.mock('../../db', () => ({
  getDb: mockGetDb,
  db: {},
}));

vi.mock('../agentOsEventService', () => ({
  recordAgentOsEventForAgentId: mockRecordAgentOsEventForAgentId,
}));

vi.mock('../prospectJourneyService', () => ({
  getOrCreateProspectIdentity: mockGetOrCreateProspectIdentity,
  recordProspectLeadAction: mockRecordProspectLeadAction,
}));

vi.mock('../cataloguePublisherService', () => ({
  cataloguePublisherService: {
    incrementLeadCountAsync: mockIncrementLeadCountAsync,
  },
}));

vi.mock('../publicPropertyEligibilityService', () => ({
  resolvePublicPropertyEligibility: mockResolvePublicPropertyEligibility,
}));

vi.mock('../developmentPlaceAssignmentService', () => ({
  getDevelopmentPlaceGeography: mockGetDevelopmentPlaceGeography,
}));

vi.mock('../leadDeliveryService', () => ({
  createLeadDeliveryInTransaction: mockCreateLeadDeliveryInTransaction,
  getLeadDeliverySnapshot: mockGetLeadDeliverySnapshot,
  publicStatusForDelivery: (delivery: { state: string; leadCustody: string }) =>
    delivery.state === 'completed' || delivery.state === 'accepted'
      ? 'delivered'
      : delivery.state === 'retryable_failed'
        ? 'failed'
        : delivery.state === 'unknown' ||
            delivery.state === 'exhausted' ||
            delivery.leadCustody === 'platform_managed' ||
            delivery.leadCustody === 'attention_required'
          ? 'attention_required'
          : 'pending',
  toMySqlDateTime: (value: Date | string = new Date()) =>
    value instanceof Date ? value.toISOString().replace('T', ' ').replace('Z', '') : String(value),
}));

import { capturePublicLead } from '../publicLeadCaptureService';
import { setLandRuntimeOverride } from '../../../shared/landLaunchPolicy';

type FakeDatabaseOptions = {
  selectResults?: unknown[];
  insertId?: number;
  deliverySnapshots?: unknown[];
  defaultDeliverySnapshot?: unknown;
};

function makeFakeDatabase(options: FakeDatabaseOptions = {}) {
  const selectResults = [...(options.selectResults || [])];
  const state = { deliveryRows: [] as unknown[] };
  const insertValues = vi.fn().mockResolvedValue([{ insertId: options.insertId || 456 }]);
  const updateWhere = vi.fn().mockResolvedValue(undefined);
  const updateSet = vi.fn().mockReturnValue({ where: updateWhere });

  const makeQuery = () => {
    let consumed = false;
    const consume = () => {
      if (consumed) return [];
      consumed = true;
      return selectResults.shift() || [];
    };
    const query: any = {
      from: vi.fn(() => query),
      where: vi.fn(() => query),
      limit: vi.fn(async () => consume()),
      leftJoin: vi.fn(() => query),
      innerJoin: vi.fn(() => query),
      orderBy: vi.fn(() => query),
      offset: vi.fn(() => query),
      then: (resolve: (value: unknown) => unknown, reject?: (error: unknown) => unknown) =>
        Promise.resolve(consume()).then(resolve, reject),
    };
    return query;
  };

  const transaction = vi.fn(async (callback: (tx: any) => Promise<unknown>) => {
    const tx = {
      __database: fakeDatabase,
      execute: vi.fn().mockResolvedValue([]),
      insert: vi.fn(() => ({ values: insertValues })),
      select: vi.fn(() => {
        const query: any = {
          from: vi.fn(() => query),
          where: vi.fn(() => query),
          limit: vi.fn(async () => selectResults.shift() || []),
        };
        return query;
      }),
      update: vi.fn(() => ({
        set: vi.fn(() => ({ where: vi.fn().mockResolvedValue(undefined) })),
      })),
    };
    return callback(tx);
  });

  const fakeDatabase = {
    select: vi.fn(() => makeQuery()),
    insert: vi.fn(() => ({ values: insertValues })),
    update: vi.fn(() => ({ set: updateSet })),
    transaction,
    insertValues,
    state,
    deliverySnapshots: [...(options.deliverySnapshots || [])],
    defaultDeliverySnapshot: options.defaultDeliverySnapshot,
  };
  return fakeDatabase;
}

let nextDeliveryId = 10_000;
let deliveryStates = new WeakMap<object, Map<number, any>>();

function syntheticDeliverySnapshot(leadId: number) {
  const deliveryId = nextDeliveryId++;
  const delivery = {
    id: deliveryId,
    leadId,
    purpose: 'primary_custody',
    routingRevision: 1,
    channel: 'crm_export',
    recipientType: 'agent',
    recipientId: 33,
    recipientUserId: null,
    recipientAgentId: 33,
    recipientAgencyId: null,
    recipientDeveloperOrganisationId: null,
    recipientPublisherId: null,
    destinationName: null,
    destinationAddress: null,
    destinationSnapshot: null,
    supplyOrigin: 'customer_managed',
    leadCustody: 'verified_customer_recipient',
    state: 'completed',
    idempotencyKey: `test:lead:${leadId}`,
    dueAt: '2026-08-02 00:00:00.000000',
    maxAttempts: 3,
    completedAt: '2026-08-02 00:00:00.000000',
    supersededAt: null,
    createdAt: '2026-08-02 00:00:00.000000',
    updatedAt: '2026-08-02 00:00:00.000000',
  };
  return {
    current: delivery,
    attempts: [
      {
        id: `attempt-${deliveryId}`,
        deliveryId,
        deliveryKey: delivery.idempotencyKey,
        recipientType: 'agent',
        recipientId: 33,
        channel: 'crm_export',
        status: 'delivered',
        attemptCount: 1,
        maxAttempts: 3,
        attemptedAt: delivery.createdAt,
        deliveredAt: delivery.completedAt,
        createdAt: delivery.createdAt,
        updatedAt: delivery.updatedAt,
        supplyOrigin: 'customer_managed',
        leadCustody: 'verified_customer_recipient',
        state: 'completed',
      },
    ],
  };
}

const consent = { accepted: true as const, version: '2026-08-02', source: 'contract-test' };

function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Jane Doe',
    email: 'jane@example.com',
    phone: '+27820000000',
    message: 'Please send details.',
    source: 'development_detail',
    sourceSurface: 'development_detail',
    leadSource: 'development_detail_contact',
    captureRequestId: 'capture-request-001',
    consent,
    ...overrides,
  };
}

function existingLead(overrides: Record<string, unknown> = {}) {
  return {
    id: 812,
    propertyId: 501,
    developmentId: null,
    cataloguePublisherId: null,
    agentId: 33,
    agencyId: null,
    name: 'Jane Doe',
    email: 'jane@example.com',
    phone: '+27820000000',
    message: 'Please send details.',
    leadType: 'inquiry',
    unitId: null,
    unitName: null,
    unitPriceFrom: null,
    unitBedrooms: null,
    unitBathrooms: null,
    source: 'property_detail',
    leadSource: 'property_detail',
    referrerUrl: null,
    utmSource: null,
    utmMedium: null,
    utmCampaign: null,
    affordabilityData: null,
    consentVersion: consent.version,
    consentSource: consent.source,
    leadDeliveryMethod: 'crm_export',
    deliveryStatus: 'delivered',
    brandLeadStatus: null,
    ...overrides,
  } as any;
}

function launchPlan(ownerType: 'agent' | 'agency' | 'developer') {
  return {
    name: `${ownerType}_launch_access`,
    displayName: `${ownerType} Launch Access`,
    segment: ownerType,
    isActive: 1,
    metadata: {
      commercial_term_kind: 'paid_launch_access',
      commercial_product_key: `${ownerType}_launch_access`,
      commercial_term_duration_days: 90,
      commercial_requires_verified_payment: true,
      commercial_auto_renews: false,
    },
  };
}

function entitledLaunchSubscription(
  ownerType: 'agent' | 'agency' | 'developer',
  currentPeriodEnd = '2099-01-01 00:00:00',
) {
  return {
    subscription: { status: 'active', currentPeriodEnd },
    plan: launchPlan(ownerType),
  };
}

describe('publicLeadCaptureService contract', () => {
  it('rejects retired Land and Commercial targets before database access', async () => {
    const retiredTargets = [{ listingId: 701 }, { listingId: 703, commercialAvailabilityId: 801 }];
    for (const target of retiredTargets) {
      mockGetDb.mockClear();
      await expect(capturePublicLead(baseInput(target))).rejects.toMatchObject({
        code: 'PRECONDITION_FAILED',
      });
      expect(mockGetDb).not.toHaveBeenCalled();
    }
  });

  it('rejects incomplete or mixed Shared Living targets before database access', async () => {
    const invalidTargets = [
      { slPlaceId: 18 },
      { slSpaceId: 21 },
      { slPlaceId: 18, slSpaceId: 21, listingId: 701 },
    ];
    for (const target of invalidTargets) {
      mockGetDb.mockClear();
      await expect(capturePublicLead(baseInput(target))).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
      expect(mockGetDb).not.toHaveBeenCalled();
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    nextDeliveryId = 10_000;
    deliveryStates = new WeakMap();
    mockCreateLeadDeliveryInTransaction.mockImplementation(async (tx: any, input: any) => {
      const deliveryId = nextDeliveryId++;
      const state =
        input.initialStatus === 'delivered'
          ? 'completed'
          : input.initialStatus === 'failed'
            ? 'retryable_failed'
            : 'queued';
      const timestamp = '2026-08-02 00:00:00.000000';
      const delivery = {
        id: deliveryId,
        leadId: input.leadId,
        purpose: input.purpose || 'primary_custody',
        routingRevision: input.routingRevision || 1,
        channel: input.channel,
        recipientType: input.recipientType,
        recipientId:
          input.recipientType === 'agent'
            ? input.recipientAgentId
            : input.recipientType === 'agency'
              ? input.recipientAgencyId
              : input.recipientType === 'developer'
                ? input.recipientDeveloperOrganisationId
                : input.recipientUserId || null,
        recipientUserId: input.recipientUserId || null,
        recipientAgentId: input.recipientAgentId || null,
        recipientAgencyId: input.recipientAgencyId || null,
        recipientDeveloperOrganisationId: input.recipientDeveloperOrganisationId || null,
        recipientPublisherId: input.recipientPublisherId || null,
        destinationName: input.destinationName || null,
        destinationAddress: input.destinationAddress || null,
        destinationSnapshot: input.destinationSnapshot || null,
        supplyOrigin: input.supplyOrigin,
        leadCustody: input.leadCustody,
        state,
        idempotencyKey: input.idempotencyKey,
        dueAt: timestamp,
        maxAttempts: input.maxAttempts || 3,
        completedAt: state === 'completed' ? timestamp : null,
        supersededAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      const attempt =
        state === 'completed' || state === 'retryable_failed'
          ? {
              id: `attempt-${deliveryId}`,
              deliveryId,
              deliveryKey: delivery.idempotencyKey,
              recipientType: delivery.recipientType,
              recipientId: delivery.recipientId,
              channel: delivery.channel,
              status: state === 'completed' ? 'delivered' : 'failed',
              attemptCount: 1,
              maxAttempts: delivery.maxAttempts,
              attemptedAt: timestamp,
              deliveredAt: state === 'completed' ? timestamp : null,
              createdAt: timestamp,
              updatedAt: timestamp,
              supplyOrigin: delivery.supplyOrigin,
              leadCustody: delivery.leadCustody,
              state,
            }
          : null;
      const ownerDatabase = tx.__database;
      const entries = deliveryStates.get(ownerDatabase) || new Map<number, any>();
      entries.set(input.leadId, { current: delivery, attempts: attempt ? [attempt] : [] });
      deliveryStates.set(ownerDatabase, entries);
      ownerDatabase.state.deliveryRows.push(delivery);
      return { delivery, attempt, duplicate: false };
    });
    mockGetLeadDeliverySnapshot.mockImplementation(
      async ({ leadId, database: snapshotDatabase }: any) => {
        if (snapshotDatabase.deliverySnapshots?.length) {
          return snapshotDatabase.deliverySnapshots.shift();
        }
        if (snapshotDatabase.defaultDeliverySnapshot !== undefined) {
          return snapshotDatabase.defaultDeliverySnapshot;
        }
        const entries = deliveryStates.get(snapshotDatabase);
        return entries?.get(Number(leadId)) || syntheticDeliverySnapshot(Number(leadId));
      },
    );
    mockRecordAgentOsEventForAgentId.mockResolvedValue(undefined);
    mockGetOrCreateProspectIdentity.mockResolvedValue({
      id: 'prospect-identity-001',
      userId: 701,
      contactPreferences: {},
    });
    mockRecordProspectLeadAction.mockResolvedValue(undefined);
    mockIncrementLeadCountAsync.mockResolvedValue(undefined);
    mockResolvePublicPropertyEligibility.mockImplementation(async (propertyId: number) =>
      propertyId === 503 || propertyId === 504
        ? null
        : {
            publicAuthority: 'public_property_eligibility',
            property: {
              id: propertyId,
              developmentId: null,
              cataloguePublisherId: null,
            },
            custody: {
              supplyOrigin: 'customer_managed',
              leadCustody: 'verified_customer_recipient',
              recipientType: 'agent',
              recipientId: 33,
              agentId: 33,
              agencyId: null,
              developerId: null,
              leadDeliveryMethod: 'crm_export',
              brandLeadStatus: null,
              reason: null,
            },
          },
    );
    mockGetDevelopmentPlaceGeography.mockResolvedValue(null);
  });

  it('captures a public agent-profile enquiry directly into the selected agent CRM', async () => {
    const database = makeFakeDatabase({
      selectResults: [
        [],
        [{ id: 33, userId: 70, agencyId: null, status: 'approved', isVerified: 0 }],
        [],
        [entitledLaunchSubscription('agent')],
        [{ role: 'agent' }],
      ],
      insertId: 916,
    });
    mockGetDb.mockResolvedValue(database);

    await expect(
      capturePublicLead(
        baseInput({
          agentId: 33,
          source: 'agent_profile',
          sourceSurface: 'agent_profile_enquiry',
          leadSource: 'agent_profile',
        }),
      ),
    ).resolves.toMatchObject({
      success: true,
      leadId: 916,
      deliveryStatus: 'delivered',
      recipientType: 'agent',
      recipientId: 33,
    });

    expect(database.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        listingId: null,
        propertyId: null,
        developmentId: null,
        agentId: 33,
        source: 'agent_profile',
        leadSource: 'agent_profile',
      }),
    );
  });

  it.each(['buy', 'sell', 'rent', 'let'])('records %s independently of profile message and source', async profileIntent => {
    const database = makeFakeDatabase({
      selectResults: [
        [],
        [{ id: 33, userId: 70, agencyId: null, status: 'approved', isVerified: 0 }],
        [],
        [entitledLaunchSubscription('agent')],
        [{ role: 'agent' }],
      ],
    });
    mockGetDb.mockResolvedValue(database);
    await capturePublicLead(baseInput({
      agentId: 33, sourceSurface: 'agent_discovery', leadSource: 'agent_discovery', profileIntent,
    }));
    expect(database.insertValues).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 33, propertyId: null, source: 'agent_discovery', leadSource: 'agent_discovery',
      message: 'Please send details.',
    }));
    expect(database.insertValues).toHaveBeenCalledWith(expect.objectContaining({
      leadId: 456, type: 'note', userId: null,
      metadata: JSON.stringify({ kind: 'agent_profile_intent', intent: profileIntent }),
    }));
    expect(database.insert).not.toHaveBeenCalled();
  });

  it.each([{ propertyId: 501, profileIntent: 'sell' }, { profileIntent: 'unknown' }])(
    'rejects invalid or non-profile intent before capture', async extra => {
      await expect(capturePublicLead(baseInput({ agentId: 33, ...extra })))
        .rejects.toMatchObject({ code: 'BAD_REQUEST' });
    },
  );

  it.each([
    ['sell', 'sell', true],
    [undefined, undefined, true],
    ['let', 'rent', false],
    ['let', undefined, false],
    [undefined, 'buy', false],
  ] as const)('compares saved %s to replayed %s intent', async (saved, incoming, same) => {
    const source = 'agent_profile';
    const existing = existingLead({ source, leadSource: source, propertyId: null });
    const notes = saved ? [{
      leadId: existing.id, metadata: JSON.stringify({ kind: 'agent_profile_intent', intent: saved }),
    }] : [];
    const database = makeFakeDatabase({ selectResults: [[existing], notes] });
    mockGetDb.mockResolvedValue(database);
    const request = capturePublicLead(baseInput({
      agentId: 33, source, sourceSurface: source, leadSource: source, profileIntent: incoming,
    }));
    if (same) await expect(request).resolves.toMatchObject({ duplicate: true, leadId: existing.id });
    else await expect(request).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(database.insertValues).not.toHaveBeenCalled();
  });

  it('fails closed when an approved public profile is not commercially eligible to receive leads', async () => {
    const database = makeFakeDatabase({
      selectResults: [
        [],
        [{ id: 33, userId: 70, agencyId: null, status: 'approved', isVerified: 0 }],
        [],
        [],
        [{ role: 'agent' }],
      ],
    });
    mockGetDb.mockResolvedValue(database);

    await expect(
      capturePublicLead(
        baseInput({
          agentId: 33,
          source: 'agent_profile',
          sourceSurface: 'agent_profile_enquiry',
          leadSource: 'agent_profile',
        }),
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(database.insertValues).not.toHaveBeenCalled();
  });

  it('captures a direct profile enquiry for a current unbadged agency member through the agency entitlement', async () => {
    const database = makeFakeDatabase({
      selectResults: [
        [],
        [{ id: 33, userId: 70, agencyId: 44, status: 'approved', isVerified: 0 }],
        [{ agentId: 33, agencyId: 44, status: 'active', effectiveFrom: null, effectiveTo: null }],
        [],
        [entitledLaunchSubscription('agency')],
        [{ role: 'agent' }],
      ],
      insertId: 917,
    });
    mockGetDb.mockResolvedValue(database);

    await expect(
      capturePublicLead(
        baseInput({
          agentId: 33,
          source: 'agent_profile',
          sourceSurface: 'agent_profile_enquiry',
          leadSource: 'agent_profile',
        }),
      ),
    ).resolves.toMatchObject({
      success: true,
      leadId: 917,
      deliveryStatus: 'delivered',
      recipientType: 'agent',
      recipientId: 33,
    });
  });

  it('accepts a current individual term when an earlier subscription row has expired', async () => {
    const database = makeFakeDatabase({
      selectResults: [
        [],
        [{ id: 33, userId: 70, agencyId: null, status: 'approved', isVerified: 0 }],
        [],
        [
          entitledLaunchSubscription('agent', '2000-01-01 00:00:00'),
          entitledLaunchSubscription('agent'),
        ],
        [{ role: 'agent' }],
      ],
      insertId: 918,
    });
    mockGetDb.mockResolvedValue(database);

    await expect(capturePublicLead(baseInput({ agentId: 33 }))).resolves.toMatchObject({
      success: true,
      leadId: 918,
      recipientType: 'agent',
      recipientId: 33,
    });
  });

  it('persists a signed-in property enquiry and its prospect identity in one transaction', async () => {
    const database = makeFakeDatabase({ selectResults: [[]], insertId: 913 });
    mockGetDb.mockResolvedValue(database);

    await capturePublicLead(
      baseInput({
        propertyId: 505,
        source: 'property_detail',
        sourceSurface: 'property_detail_contact_modal',
        leadSource: 'property_detail',
        authenticatedUserId: 701,
      }),
    );

    expect(database.transaction).toHaveBeenCalledTimes(1);
    expect(mockGetOrCreateProspectIdentity).toHaveBeenCalledWith(expect.anything(), 701);
    expect(database.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        propertyId: 505,
        prospectIdentityId: 'prospect-identity-001',
      }),
    );
    expect(mockRecordProspectLeadAction).toHaveBeenCalledWith(
      expect.objectContaining({
        leadId: 913,
        prospectIdentityId: 'prospect-identity-001',
      }),
    );
  });

  describe('self-enquiry', () => {
    const custody = {
      supplyOrigin: 'customer_managed',
      leadCustody: 'verified_customer_recipient',
      recipientType: 'agent',
      recipientId: 33,
      agentId: 33,
      agencyId: 44,
      developerId: null,
      leadDeliveryMethod: 'crm_export',
      brandLeadStatus: null,
      reason: null,
    };
    const ownInput = () =>
      baseInput({ propertyId: 505, source: 'property_detail', authenticatedUserId: 701 });

    it('refuses an enquiry from the listing agent on their own listing', async () => {
      mockResolvePublicPropertyEligibility.mockResolvedValueOnce({
        publicAuthority: 'public_property_eligibility',
        property: { id: 505, developmentId: null, cataloguePublisherId: null },
        custody,
      });
      const database = makeFakeDatabase({
        selectResults: [[], [{ id: 33, userId: 701, agencyId: 44 }]],
      });
      mockGetDb.mockResolvedValue(database);

      await expect(capturePublicLead(ownInput())).rejects.toThrow(/your own listing/);
      expect(database.insertValues).not.toHaveBeenCalled();
    });

    it('refuses an enquiry from another member of the listing agency', async () => {
      mockResolvePublicPropertyEligibility.mockResolvedValueOnce({
        publicAuthority: 'public_property_eligibility',
        property: { id: 505, developmentId: null, cataloguePublisherId: null },
        custody,
      });
      const database = makeFakeDatabase({
        selectResults: [[], [{ id: 34, userId: 701, agencyId: 44 }]],
      });
      mockGetDb.mockResolvedValue(database);

      await expect(capturePublicLead(ownInput())).rejects.toThrow(/your own listing/);
      expect(database.insertValues).not.toHaveBeenCalled();
    });

    it('refuses an agent whose canonical active membership is the listing agency', async () => {
      mockResolvePublicPropertyEligibility.mockResolvedValueOnce({
        publicAuthority: 'public_property_eligibility',
        property: { id: 505, developmentId: null, cataloguePublisherId: null },
        custody,
      });
      const database = makeFakeDatabase({
        selectResults: [
          [],
          [{ id: 36, userId: 701, agencyId: null }],
          [{ agentId: 36, agencyId: 44, status: 'active', effectiveFrom: null, effectiveTo: null }],
        ],
      });
      mockGetDb.mockResolvedValue(database);

      await expect(capturePublicLead(ownInput())).rejects.toThrow(/your own listing/);
      expect(database.insertValues).not.toHaveBeenCalled();
    });

    it('refuses an admin of the listing agency who has no agent profile', async () => {
      mockResolvePublicPropertyEligibility.mockResolvedValueOnce({
        publicAuthority: 'public_property_eligibility',
        property: { id: 505, developmentId: null, cataloguePublisherId: null },
        custody,
      });
      const database = makeFakeDatabase({
        selectResults: [[], [], [{ role: 'agency_admin', agencyId: 44 }]],
      });
      mockGetDb.mockResolvedValue(database);

      await expect(capturePublicLead(ownInput())).rejects.toThrow(/your own listing/);
      expect(database.insertValues).not.toHaveBeenCalled();
    });

    it('lets a guest (no signed-in user) enquire without any ownership lookup', async () => {
      mockResolvePublicPropertyEligibility.mockResolvedValueOnce({
        publicAuthority: 'public_property_eligibility',
        property: { id: 505, developmentId: null, cataloguePublisherId: null },
        custody,
      });
      const database = makeFakeDatabase({ selectResults: [[]], insertId: 921 });
      mockGetDb.mockResolvedValue(database);

      await expect(
        capturePublicLead(baseInput({ propertyId: 505, source: 'property_detail' })),
      ).resolves.toBeDefined();
    });

    it('lets an agent at a different agency enquire', async () => {
      mockResolvePublicPropertyEligibility.mockResolvedValueOnce({
        publicAuthority: 'public_property_eligibility',
        property: { id: 505, developmentId: null, cataloguePublisherId: null },
        custody,
      });
      const database = makeFakeDatabase({
        selectResults: [[], [{ id: 35, userId: 701, agencyId: 99 }]],
        insertId: 920,
      });
      mockGetDb.mockResolvedValue(database);

      await expect(capturePublicLead(ownInput())).resolves.toBeDefined();
    });
  });

  it('fails closed when signed-in journey ownership cannot be persisted transactionally', async () => {
    const database = makeFakeDatabase({ selectResults: [[]] });
    delete (database as { transaction?: unknown }).transaction;
    mockGetDb.mockResolvedValue(database);

    await expect(
      capturePublicLead(baseInput({ propertyId: 505, authenticatedUserId: 701 })),
    ).rejects.toThrow('Atomic public lead persistence is unavailable.');
    expect(database.insertValues).not.toHaveBeenCalled();
    expect(mockRecordProspectLeadAction).not.toHaveBeenCalled();
  });

  it('blocks Development lead capture until reviewed Place assignments exist', async () => {
    const database = makeFakeDatabase({
      selectResults: [
        [],
        [
          {
            id: 77,
            cataloguePublisherId: null,
            isPublished: 1,
            approvalStatus: 'approved',
            transactionType: 'for_sale',
            developmentType: 'residential',
            activeUnitTypeCount: 1,
            activeOperatorCount: 0,
            activeSupersessionSource: 0,
          },
        ],
      ],
    });
    mockGetDb.mockResolvedValue(database);

    await expect(capturePublicLead(baseInput({ developmentId: 77 }))).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Development not available for public enquiries.',
    });
    expect(mockGetDevelopmentPlaceGeography).toHaveBeenCalledWith(77);
    expect(database.insertValues).not.toHaveBeenCalled();
  });

  it('uses canonical property agent ownership and ignores client recipient ids', async () => {
    const database = makeFakeDatabase({
      selectResults: [
        [],
        [
          {
            id: 501,
            status: 'available',
            developmentId: null,
            cataloguePublisherId: null,
            agentId: 33,
            // The bridge is deliberately present: public enquiry ownership
            // must still come from the approved property projection.
            sourceListingId: 9001,
            ownerId: 81,
          },
        ],
        [{ id: 33, userId: 70, agencyId: null, status: 'approved' }],
        [{ id: 70, role: 'agent' }],
        [],
      ],
    });
    mockGetDb.mockResolvedValue(database);

    const result = await capturePublicLead(
      baseInput({
        propertyId: 501,
        agentId: 999,
        agencyId: 999,
        source: 'property_detail',
        sourceSurface: 'property_detail_contact_modal',
        leadSource: 'property_detail',
      }),
    );

    expect(result).toMatchObject({
      deliveryStatus: 'delivered',
      supplyOrigin: 'customer_managed',
      recipientType: 'agent',
      recipientId: 33,
    });
    expect(database.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        propertyId: 501,
        agentId: 33,
        agencyId: null,
        cataloguePublisherId: null,
      }),
    );
  });

  it('routes an assigned agency agent with both canonical agent and agency attribution', async () => {
    mockResolvePublicPropertyEligibility.mockResolvedValueOnce({
      publicAuthority: 'public_property_eligibility',
      property: { id: 505, developmentId: null, cataloguePublisherId: null },
      custody: {
        supplyOrigin: 'customer_managed',
        leadCustody: 'verified_customer_recipient',
        recipientType: 'agent',
        recipientId: 33,
        agentId: 33,
        agencyId: 44,
        developerId: null,
        leadDeliveryMethod: 'crm_export',
        brandLeadStatus: null,
        reason: null,
      },
    });
    const database = makeFakeDatabase({
      selectResults: [
        [],
        [
          {
            id: 505,
            status: 'published',
            developmentId: null,
            cataloguePublisherId: null,
            agentId: 33,
            ownerId: 81,
          },
        ],
        [{ id: 33, userId: 70, agencyId: 44, status: 'approved' }],
        [{ id: 70, role: 'agent' }],
        [],
        [{ id: 44, isVerified: 1 }],
      ],
      insertId: 904,
    });
    mockGetDb.mockResolvedValue(database);

    const result = await capturePublicLead(
      baseInput({
        propertyId: 505,
        agentId: 999,
        agencyId: 999,
        source: 'property_detail',
        sourceSurface: 'property_detail_contact_modal',
        leadSource: 'property_detail',
      }),
    );

    expect(result).toMatchObject({
      success: true,
      leadId: 904,
      deliveryStatus: 'delivered',
      recipientType: 'agent',
      recipientId: 33,
    });
    expect(database.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        propertyId: 505,
        agentId: 33,
        agencyId: 44,
      }),
    );
  });

  it('routes an agency-owned property without an assigned agent to the verified agency', async () => {
    mockResolvePublicPropertyEligibility.mockResolvedValueOnce({
      publicAuthority: 'public_property_eligibility',
      property: { id: 502, developmentId: null, cataloguePublisherId: null },
      custody: {
        supplyOrigin: 'customer_managed',
        leadCustody: 'verified_customer_recipient',
        recipientType: 'agency',
        recipientId: 44,
        agentId: null,
        agencyId: 44,
        developerId: null,
        leadDeliveryMethod: 'crm_export',
        brandLeadStatus: null,
        reason: null,
      },
    });
    const database = makeFakeDatabase({
      selectResults: [
        [],
        [
          {
            id: 502,
            status: 'published',
            developmentId: null,
            cataloguePublisherId: null,
            agentId: null,
            ownerId: 81,
          },
        ],
        [{ id: 81, agencyId: 44, role: 'agency_admin' }],
        [{ id: 44, isVerified: 1 }],
      ],
      insertId: 902,
    });
    mockGetDb.mockResolvedValue(database);

    const result = await capturePublicLead(
      baseInput({
        propertyId: 502,
        agentId: 999,
        agencyId: 999,
        source: 'property_detail',
        sourceSurface: 'property_detail_contact_modal',
        leadSource: 'property_detail',
      }),
    );

    expect(result).toMatchObject({
      success: true,
      leadId: 902,
      deliveryStatus: 'delivered',
      supplyOrigin: 'customer_managed',
      leadCustody: 'verified_customer_recipient',
      recipientType: 'agency',
      recipientId: 44,
    });
    expect(database.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        propertyId: 502,
        agentId: null,
        agencyId: 44,
      }),
    );
  });

  it('notifies agency admins in-app when an agency-only enquiry is captured', async () => {
    mockResolvePublicPropertyEligibility.mockResolvedValueOnce({
      publicAuthority: 'public_property_eligibility',
      property: { id: 502, developmentId: null, cataloguePublisherId: null },
      custody: {
        supplyOrigin: 'customer_managed',
        leadCustody: 'verified_customer_recipient',
        recipientType: 'agency',
        recipientId: 44,
        agentId: null,
        agencyId: 44,
        developerId: null,
        leadDeliveryMethod: 'crm_export',
        brandLeadStatus: null,
        reason: null,
      },
    });
    const database = makeFakeDatabase({
      selectResults: [
        [],
        // Agency-admin resolution inside the capture transaction, then the
        // property-title lookup for the notification copy.
        [{ id: 77 }, { id: 78 }],
        [{ title: 'Agency House' }],
      ],
      insertId: 902,
    });
    mockGetDb.mockResolvedValue(database);

    const result = await capturePublicLead(
      baseInput({
        propertyId: 502,
        source: 'property_detail',
        sourceSurface: 'property_detail_contact_modal',
        leadSource: 'property_detail',
      }),
    );

    expect(result).toMatchObject({ success: true, leadId: 902, recipientType: 'agency' });
    expect(database.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 77,
        type: 'lead_assigned',
        data: expect.stringContaining('"agencyId":44'),
      }),
    );
    expect(database.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 78, type: 'lead_assigned' }),
    );
  });

  it('rejects a projection-only property without a canonical approved source listing', async () => {
    const database = makeFakeDatabase({
      selectResults: [
        [],
        [
          {
            id: 503,
            status: 'published',
            developmentId: null,
            cataloguePublisherId: null,
            agentId: null,
            ownerId: 82,
          },
        ],
        [{ id: 82, agencyId: null, role: 'visitor' }],
      ],
      insertId: 903,
    });
    mockGetDb.mockResolvedValue(database);

    await expect(capturePublicLead(baseInput({ propertyId: 503 }))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(database.insertValues).not.toHaveBeenCalled();
  });

  it('rejects a non-public property before creating a lead', async () => {
    const database = makeFakeDatabase({
      selectResults: [
        [],
        [
          {
            id: 504,
            status: 'pending',
            developmentId: null,
            cataloguePublisherId: null,
            agentId: null,
            ownerId: 82,
          },
        ],
      ],
    });
    mockGetDb.mockResolvedValue(database);

    await expect(capturePublicLead(baseInput({ propertyId: 504 }))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(database.insertValues).not.toHaveBeenCalled();
  });

  it('rejects brand attribution that does not match the persisted public property', async () => {
    const database = makeFakeDatabase({
      selectResults: [
        [],
        [
          {
            id: 501,
            status: 'available',
            developmentId: null,
            cataloguePublisherId: null,
            agentId: null,
            sourceListingId: null,
            ownerId: null,
          },
        ],
      ],
    });
    mockGetDb.mockResolvedValue(database);

    await expect(
      capturePublicLead(baseInput({ propertyId: 501, cataloguePublisherId: 999 })),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(database.insertValues).not.toHaveBeenCalled();
  });

  it('keeps a platform-curated property in custody rather than routing to public contact data', async () => {
    mockResolvePublicPropertyEligibility.mockResolvedValueOnce({
      publicAuthority: 'public_property_eligibility',
      property: { id: 501, developmentId: null, cataloguePublisherId: 13 },
      custody: {
        supplyOrigin: 'platform_curated',
        leadCustody: 'platform_managed',
        recipientType: 'manual',
        recipientId: null,
        agentId: null,
        agencyId: null,
        developerId: null,
        leadDeliveryMethod: 'manual',
        brandLeadStatus: 'captured',
        reason: 'Explicit Property Listify operations custody.',
      },
    });
    const database = makeFakeDatabase({
      selectResults: [
        [],
        [
          {
            id: 501,
            status: 'published',
            developmentId: null,
            cataloguePublisherId: 13,
            agentId: null,
            sourceListingId: 9001,
            ownerId: null,
          },
        ],
        [
          {
            id: 13,
            authorityKind: 'platform_reference',
            developerOrganisationId: null,
            isVisible: 1,
            isSubscriber: 0,
          },
        ],
      ],
    });
    mockGetDb.mockResolvedValue(database);

    const result = await capturePublicLead(baseInput({ propertyId: 501 }));

    expect(result).toMatchObject({
      deliveryStatus: 'attention_required',
      supplyOrigin: 'platform_curated',
      leadCustody: 'platform_managed',
      recipientType: 'manual',
      recipientId: null,
    });
    expect(database.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        propertyId: 501,
        cataloguePublisherId: 13,
        agentId: null,
        agencyId: null,
      }),
    );
  });

  it('accepts a property replay when canonical development and brand attribution were omitted', async () => {
    mockGetDb.mockResolvedValue(
      makeFakeDatabase({
        selectResults: [[existingLead({ developmentId: 77, cataloguePublisherId: 13 })]],
      }),
    );

    await expect(
      capturePublicLead(
        baseInput({
          propertyId: 501,
          source: 'property_detail',
          sourceSurface: 'property_detail',
          leadSource: 'property_detail',
        }),
      ),
    ).resolves.toMatchObject({ leadId: 812, duplicate: true, deliveryStatus: 'delivered' });
  });

  it('returns the durable lead for an identical retry after the first response is presumed lost', async () => {
    mockGetDb.mockResolvedValue(makeFakeDatabase({ selectResults: [[existingLead()]] }));

    await expect(
      capturePublicLead(
        baseInput({
          propertyId: 501,
          agentId: 999,
          source: 'property_detail',
          sourceSurface: 'property_detail',
          leadSource: 'property_detail',
        }),
      ),
    ).resolves.toMatchObject({ leadId: 812, duplicate: true, deliveryStatus: 'delivered' });
  });

  it('does not turn optional post-capture analytics failure into a lost enquiry', async () => {
    const database = makeFakeDatabase({
      selectResults: [
        [],
        [
          {
            id: 501,
            status: 'published',
            developmentId: null,
            cataloguePublisherId: null,
            agentId: 33,
            sourceListingId: 9001,
            ownerId: 81,
          },
        ],
        [{ id: 33, userId: 70, agencyId: null, status: 'approved' }],
        [{ id: 70, role: 'agent' }],
        [],
      ],
      insertId: 905,
    });
    mockGetDb.mockResolvedValue(database);
    mockRecordProspectLeadAction.mockRejectedValueOnce(new Error('analytics unavailable'));

    await expect(
      capturePublicLead(
        baseInput({
          propertyId: 501,
          source: 'property_detail',
          sourceSurface: 'property_detail',
          leadSource: 'property_detail',
        }),
      ),
    ).resolves.toMatchObject({ leadId: 905, deliveryStatus: 'delivered' });
    expect(database.state.deliveryRows).toHaveLength(1);
  });

  it('resumes a missing delivery attempt on an idempotent replay', async () => {
    const replayLead = existingLead({ deliveryStatus: 'delivered' });
    const finalizedReplayLead = existingLead();
    const database = makeFakeDatabase({
      selectResults: [[replayLead], [finalizedReplayLead]],
      deliverySnapshots: [{ current: null, attempts: [] }],
    });
    mockGetDb.mockResolvedValue(database);

    await expect(
      capturePublicLead(
        baseInput({
          propertyId: 501,
          source: 'property_detail',
          sourceSurface: 'property_detail',
          leadSource: 'property_detail',
        }),
      ),
    ).resolves.toMatchObject({ leadId: 812, duplicate: true });
    expect(database.state.deliveryRows).toHaveLength(1);
    expect(database.state.deliveryRows[0]).toMatchObject({
      recipientType: 'agent',
      recipientId: 33,
    });
  });

  it('rejects reuse of a capture identity for a different submitted target', async () => {
    const mismatchDb = makeFakeDatabase({ selectResults: [[existingLead()]] });
    mockGetDb.mockResolvedValue(mismatchDb);

    await expect(
      capturePublicLead(
        baseInput({
          propertyId: 502,
          source: 'property_detail',
          sourceSurface: 'property_detail',
          leadSource: 'property_detail',
        }),
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects reuse of a capture identity for a different material payload', async () => {
    mockGetDb.mockResolvedValue(makeFakeDatabase({ selectResults: [[existingLead()]] }));

    await expect(
      capturePublicLead(
        baseInput({
          propertyId: 501,
          message: 'Please arrange a private viewing instead.',
          source: 'property_detail',
          sourceSurface: 'property_detail',
          leadSource: 'property_detail',
        }),
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('fails closed before persistence when consent or request identity is absent', async () => {
    await expect(
      capturePublicLead({ name: 'Jane Doe', email: 'jane@example.com', propertyId: 501 }),
    ).rejects.toBeInstanceOf(TRPCError);
    expect(mockGetDb).not.toHaveBeenCalled();
  });

  it.each([
    ['name', { name: 'n'.repeat(201) }],
    ['email', { email: `${'e'.repeat(309)}@example.test` }],
    ['phone', { phone: '1'.repeat(51) }],
    ['message', { message: 'm'.repeat(5001) }],
    ['source', { source: 's'.repeat(101) }],
    ['lead source', { leadSource: 's'.repeat(101) }],
    ['source surface', { sourceSurface: 's'.repeat(101) }],
    ['referrer URL', { referrerUrl: 'r'.repeat(2049) }],
    ['UTM source', { utmSource: 'u'.repeat(101) }],
    ['UTM medium', { utmMedium: 'u'.repeat(101) }],
    ['UTM campaign', { utmCampaign: 'u'.repeat(101) }],
    ['capture identity', { captureRequestId: 'r'.repeat(129) }],
    ['consent version', { consent: { ...consent, version: 'v'.repeat(65) } }],
    ['consent source', { consent: { ...consent, source: 's'.repeat(101) } }],
    ['affordability timestamp', { affordabilityData: { calculatedAt: 't'.repeat(65) } }],
  ])('rejects an oversized %s before database access', async (_field, override) => {
    await expect(
      capturePublicLead(baseInput({ propertyId: 501, ...override })),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(mockGetDb).not.toHaveBeenCalled();
  });

  describe('standalone agency enquiry capture', () => {
    const agencyInput = (overrides: Record<string, unknown> = {}) =>
      baseInput({
        agencyId: 601,
        source: 'agency_profile',
        sourceSurface: 'agency_profile_enquiry',
        leadSource: 'agency_profile',
        ...overrides,
      });
    const agencyRow = {
      id: 601,
      isVerified: 1,
      slug: 'northline-realty',
      name: 'Northline Realty',
    };

    it('rejects another recipient mixed with a standalone agency target before database access', async () => {
      for (const mixed of [
        { agencyId: 601, agentId: 33 },
        { agencyId: 601, commercialAvailabilityId: 801 },
        { agencyId: 601, slPlaceId: 18, slSpaceId: 21 },
      ]) {
        mockGetDb.mockClear();
        await expect(capturePublicLead(baseInput(mixed))).rejects.toMatchObject({
          code: 'BAD_REQUEST',
        });
        expect(mockGetDb).not.toHaveBeenCalled();
      }
    });

    it('requires capture identity and consent for an agency enquiry', async () => {
      await expect(
        capturePublicLead(agencyInput({ captureRequestId: undefined })),
      ).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
      await expect(capturePublicLead(agencyInput({ consent: undefined }))).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
      expect(mockGetDb).not.toHaveBeenCalled();
    });

    it('refuses an unentitled verified agency before persisting the lead', async () => {
      const database = makeFakeDatabase({
        selectResults: [[], [agencyRow], []],
      });
      mockGetDb.mockResolvedValue(database);

      await expect(capturePublicLead(agencyInput())).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      expect(database.insertValues).not.toHaveBeenCalled();
      expect(database.transaction).not.toHaveBeenCalled();
    });

    it('refuses an unverified or incomplete agency even when a paid entitlement exists', async () => {
      for (const candidate of [
        { ...agencyRow, isVerified: 0 },
        { ...agencyRow, slug: '   ' },
        { ...agencyRow, name: ' ' },
      ]) {
        const database = makeFakeDatabase({
          selectResults: [
            [],
            [candidate],
            [
              {
                subscription: {
                  ...entitledLaunchSubscription('agency').subscription,
                  ownerId: 601,
                },
                plan: entitledLaunchSubscription('agency').plan,
              },
            ],
          ],
        });
        mockGetDb.mockResolvedValue(database);

        await expect(capturePublicLead(agencyInput())).rejects.toMatchObject({
          code: 'NOT_FOUND',
        });
        expect(database.insertValues).not.toHaveBeenCalled();
        expect(database.transaction).not.toHaveBeenCalled();
      }
    });

    it('routes a verified entitled agency enquiry directly to the agency CRM recipient', async () => {
      const database = makeFakeDatabase({
        selectResults: [
          [],
          [agencyRow],
          [
            {
              subscription: {
                ...entitledLaunchSubscription('agency').subscription,
                ownerId: 601,
              },
              plan: entitledLaunchSubscription('agency').plan,
            },
          ],
          [{ id: 901 }],
          [],
        ],
        insertId: 931,
      });
      mockGetDb.mockResolvedValue(database);

      await expect(capturePublicLead(agencyInput())).resolves.toMatchObject({
        success: true,
        leadId: 931,
        recipientType: 'agency',
        recipientId: 601,
        deliveryMethod: 'crm_export',
        deliveryStatus: 'delivered',
      });
      expect(database.insertValues).toHaveBeenCalledWith(
        expect.objectContaining({
          agencyId: 601,
          agentId: null,
          propertyId: null,
          listingId: null,
          developmentId: null,
          source: 'agency_profile',
        }),
      );
      expect(mockCreateLeadDeliveryInTransaction).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          recipientType: 'agency',
          recipientAgencyId: 601,
          recipientAgentId: null,
          channel: 'crm_export',
        }),
      );
    });

    it('persists an in-app notification for the owning agency administrators', async () => {
      const database = makeFakeDatabase({
        selectResults: [
          [],
          [agencyRow],
          [
            {
              subscription: {
                ...entitledLaunchSubscription('agency').subscription,
                ownerId: 601,
              },
              plan: entitledLaunchSubscription('agency').plan,
            },
          ],
          [{ id: 901 }],
          [],
        ],
        insertId: 932,
      });
      mockGetDb.mockResolvedValue(database);

      await capturePublicLead(agencyInput());

      const notificationInsert = database.insertValues.mock.calls.find(
        (call: any[]) => call[0]?.type === 'lead_assigned',
      );
      expect(notificationInsert?.[0]).toMatchObject({
        userId: 901,
        type: 'lead_assigned',
        title: 'New enquiry from Jane Doe',
      });
      expect(JSON.parse(notificationInsert?.[0]?.data || '{}')).toMatchObject({
        leadId: 932,
        agencyId: 601,
        actionUrl: '/agency/leads',
      });
    });

    it('keeps the agency lead after an optional agency email notification failure', async () => {
      const { EmailService } = await import('../../_core/emailService');
      const emailSpy = vi
        .spyOn(EmailService, 'sendNewLeadNotificationEmail')
        .mockRejectedValueOnce(new Error('SMTP unavailable'));
      const database = makeFakeDatabase({
        selectResults: [
          [],
          [agencyRow],
          [
            {
              subscription: {
                ...entitledLaunchSubscription('agency').subscription,
                ownerId: 601,
              },
              plan: entitledLaunchSubscription('agency').plan,
            },
          ],
          [{ id: 901 }],
          [{ email: 'agency@example.test', name: 'Northline Realty' }],
        ],
        insertId: 933,
      });
      mockGetDb.mockResolvedValue(database);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      await expect(capturePublicLead(agencyInput())).resolves.toMatchObject({
        success: true,
        leadId: 933,
        recipientType: 'agency',
        recipientId: 601,
        deliveryStatus: 'delivered',
      });
      expect(emailSpy).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith(
        '[capturePublicLead] Optional post-capture side effect failed',
        expect.objectContaining({ leadId: 933 }),
      );
      emailSpy.mockRestore();
      consoleError.mockRestore();
    });

    it('treats a matching agency replay as the same enquiry', async () => {
      const database = makeFakeDatabase({
        selectResults: [
          [
            existingLead({
              propertyId: null,
              agentId: null,
              agencyId: 601,
              source: 'agency_profile',
              leadSource: 'agency_profile',
            }),
          ],
        ],
      });
      mockGetDb.mockResolvedValue(database);

      await expect(capturePublicLead(agencyInput())).resolves.toMatchObject({
        success: true,
        duplicate: true,
        leadId: 812,
      });
      expect(database.insertValues).not.toHaveBeenCalled();
    });

    it('rejects a replay request that switches to a different agency', async () => {
      const database = makeFakeDatabase({
        selectResults: [
          [
            existingLead({
              propertyId: null,
              agentId: null,
              agencyId: 602,
              source: 'agency_profile',
              leadSource: 'agency_profile',
            }),
          ],
        ],
      });
      mockGetDb.mockResolvedValue(database);

      await expect(capturePublicLead(agencyInput())).rejects.toMatchObject({
        code: 'CONFLICT',
      });
      expect(database.insertValues).not.toHaveBeenCalled();
    });
  });
});

describe('Land enquiry capture', () => {
  const landInput = () =>
    baseInput({
      listingId: 4,
      leadType: 'inquiry',
      source: 'plots_and_land',
      sourceSurface: 'land_detail',
      leadSource: 'plots_and_land',
    });
  const agentRows = () => [
    [],
    [{ id: 33, userId: 70, agencyId: null, status: 'approved', isVerified: 0 }],
    [],
    [entitledLaunchSubscription('agent')],
    [{ role: 'agent' }],
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    nextDeliveryId = 10_000;
    mockCreateLeadDeliveryInTransaction.mockImplementation(async (_tx: any, input: any) => ({
      delivery: { id: nextDeliveryId++ },
      attempt: null,
      input,
    }));
  });
  afterEach(() => setLandRuntimeOverride(() => false));

  it('is refused while Land is off, before any database access', async () => {
    setLandRuntimeOverride(() => false);
    await expect(capturePublicLead(landInput())).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
    });
    expect(mockGetDb).not.toHaveBeenCalled();
    expect(mockResolvePublicLandLeadCustody).not.toHaveBeenCalled();
  });

  it('creates an agent CRM lead for approved, live land when Land is on', async () => {
    setLandRuntimeOverride(() => true);
    mockResolvePublicLandLeadCustody.mockResolvedValue({
      listingId: 4,
      agentId: 33,
      agencyId: null,
    });
    const database = makeFakeDatabase({ selectResults: agentRows(), insertId: 920 });
    mockGetDb.mockResolvedValue(database);

    await expect(capturePublicLead(landInput())).resolves.toMatchObject({
      success: true,
      leadId: 920,
      recipientType: 'agent',
      recipientId: 33,
    });
    expect(database.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        listingId: 4,
        propertyId: null,
        agentId: 33,
        consentVersion: consent.version,
      }),
    );
  });

  it('refuses land that is not approved and live', async () => {
    setLandRuntimeOverride(() => true);
    mockResolvePublicLandLeadCustody.mockResolvedValue(null);
    const database = makeFakeDatabase({ selectResults: [[]] });
    mockGetDb.mockResolvedValue(database);

    await expect(capturePublicLead(landInput())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(database.insertValues).not.toHaveBeenCalled();
  });

  it('still requires consent and rejects a client-selected property alongside the land listing', async () => {
    setLandRuntimeOverride(() => true);
    await expect(capturePublicLead({ ...landInput(), consent: undefined })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    mockResolvePublicLandLeadCustody.mockResolvedValue({
      listingId: 4,
      agentId: 33,
      agencyId: null,
    });
    mockGetDb.mockResolvedValue(makeFakeDatabase({ selectResults: [[]] }));
    await expect(capturePublicLead({ ...landInput(), propertyId: 9 })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });
});
