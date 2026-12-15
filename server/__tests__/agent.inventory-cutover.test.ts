import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockGetDb,
  mockGetAgentInventorySchedulingOptions,
  mockResolvePropertyForListing,
  mockCommercialLeadContextCandidateIds,
  mockLoadCommercialLeadContext,
  mockResolveCurrentAgencyMembershipForAgent,
} = vi.hoisted(() => ({
  mockGetDb: vi.fn(),
  mockGetAgentInventorySchedulingOptions: vi.fn(),
  mockResolvePropertyForListing: vi.fn(),
  mockCommercialLeadContextCandidateIds: vi.fn(),
  mockLoadCommercialLeadContext: vi.fn(),
  mockResolveCurrentAgencyMembershipForAgent: vi.fn(),
}));

vi.mock('../db', () => ({
  getDb: mockGetDb,
}));

vi.mock('../services/inventoryLinkResolver', () => ({
  getAgentInventorySchedulingOptions: mockGetAgentInventorySchedulingOptions,
  resolvePropertiesForListings: vi.fn(),
  resolvePropertyForListing: mockResolvePropertyForListing,
}));

vi.mock('../services/agentOsEventService', () => ({
  recordAgentOsEvent: vi.fn(),
}));

vi.mock('../services/commercialLeadContextService', () => ({
  COMMERCIAL_LEAD_DEDICATED_WORKFLOW_MESSAGE:
    'Commercial enquiries stay linked to their verified marketing listing and require the dedicated Commercial workflow for viewings or offers.',
  commercialLeadContextCandidateIds: mockCommercialLeadContextCandidateIds,
  loadCommercialLeadContext: mockLoadCommercialLeadContext,
  loadCommercialLeadContexts: vi.fn(),
}));

vi.mock('../services/agencyMembershipService', () => ({
  resolveCurrentAgencyMembershipForAgent: mockResolveCurrentAgencyMembershipForAgent,
}));

vi.mock('../services/agentEntitlementService', () => ({
  getAgentEntitlementsForUserId: vi.fn(async () => ({
    hasCommercialAccess: true,
    canAccessExistingLeads: true,
    canReceiveLeads: true,
  })),
}));

import { agentRouter } from '../agentRouter';

function createAgentCaller() {
  return agentRouter.createCaller({
    user: {
      id: 1,
      role: 'agent',
      email: 'agent@test.com',
    } as any,
    req: {} as any,
    res: {} as any,
    requestId: 'agent-inventory-authority-test',
  } as any);
}

function createSelectSequence(results: unknown[]) {
  const queue = [...results];

  return vi.fn(() => ({
    from: vi.fn(() => ({
      where: vi.fn(() => ({
        limit: vi.fn(async () => queue.shift() ?? []),
      })),
    })),
  }));
}

// Keep the workspace read outside the booking transaction. Only the transaction
// handle may lock inventory and write appointments, stages and activities.
function bookingDb(
  select: ReturnType<typeof createSelectSequence>,
  insert: ReturnType<typeof vi.fn>,
  affectedRows = 1,
) {
  const update = vi.fn(() => ({
    set: vi.fn(() => ({ where: vi.fn(async () => [{ affectedRows }]) })),
  }));
  const lock = vi.fn(() => select().from().where().limit());
  const tx = {
    select: () => ({ from: () => ({ where: () => ({ limit: () => ({ for: lock }) }) }) }),
    update,
    insert,
  };
  return {
    select,
    transaction: vi.fn(async (run: (db: typeof tx) => Promise<unknown>) => run(tx)),
    lock,
    update,
  };
}

function createOrderedSelectSequence(results: unknown[]) {
  const queue = [...results];

  return vi.fn(() => {
    const limit = vi.fn(async () => queue.shift() ?? []);
    const orderBy = vi.fn(() => ({ limit }));
    const where = vi.fn(() => ({ limit, orderBy }));
    return { from: vi.fn(() => ({ where })) };
  });
}

describe('agent canonical inventory authority', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCommercialLeadContextCandidateIds.mockImplementation((leadRows: any[]) =>
      leadRows
        .filter(lead => lead?.id && lead?.listingId && !lead?.propertyId)
        .map(lead => Number(lead.id)),
    );
    mockLoadCommercialLeadContext.mockResolvedValue(null);
    mockResolveCurrentAgencyMembershipForAgent.mockResolvedValue(null);
  });

  it('requests only canonical scheduling options', async () => {
    const select = createSelectSequence([[{ id: 7, status: 'approved' }]]);
    mockGetDb.mockResolvedValue({ select } as any);
    mockGetAgentInventorySchedulingOptions.mockResolvedValue([]);

    const caller = createAgentCaller();
    await caller.getShowingListingOptions();

    expect(mockGetAgentInventorySchedulingOptions).toHaveBeenCalledWith(expect.anything(), 1, 7);
  });

  it('blocks showing booking when no canonical property link exists', async () => {
    const select = createSelectSequence([
      [{ id: 7, status: 'approved' }],
      [
        {
          id: 55,
          ownerId: 1,
          agentId: 7,
          title: 'Unlinked Listing',
          address: '1 Main Road',
          city: 'Cape Town',
          province: 'Western Cape',
          status: 'published',
        },
      ],
    ]);
    const insert = vi.fn(() => ({
      values: vi.fn(async () => [{ insertId: 99 }]),
    }));

    mockGetDb.mockResolvedValue(bookingDb(select, insert));
    mockResolvePropertyForListing.mockResolvedValue({
      listingId: 55,
      propertyId: null,
      isResolved: false,
      matchReason: 'missing_source_listing_id',
    });

    const caller = createAgentCaller();

    await expect(
      caller.bookShowing({
        listingId: 55,
        scheduledAt: '2026-03-12 10:00:00',
        visitorName: 'Buyer Example',
      }),
    ).rejects.toThrow('not linked to canonical property inventory');

    expect(insert).not.toHaveBeenCalled();
  });

  it('persists the canonical property id when booking a showing', async () => {
    const select = createSelectSequence([
      [{ id: 7, status: 'approved' }],
      [
        {
          id: 55,
          ownerId: 1,
          agentId: 7,
          title: 'Canonical Listing',
          address: '1 Main Road',
          city: 'Cape Town',
          province: 'Western Cape',
          status: 'published',
        },
      ],
    ]);
    const insertValues = vi.fn(async () => [{ insertId: 99 }]);
    const insert = vi.fn(() => ({
      values: insertValues,
    }));

    mockGetDb.mockResolvedValue(bookingDb(select, insert));
    mockResolvePropertyForListing.mockResolvedValue({
      listingId: 55,
      propertyId: 5001,
      isResolved: true,
      matchReason: 'source_listing_id',
    });

    const caller = createAgentCaller();
    const result = await caller.bookShowing({
      listingId: 55,
      scheduledAt: '2026-03-12T10:00:00.000Z',
      visitorName: 'Buyer Example',
    });

    expect(result).toEqual({ success: true, showingId: 99 });
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        listingId: 55,
        propertyId: 5001,
        agentId: 7,
        visitorName: 'Buyer Example',
        scheduledAt: '2026-03-12 10:00:00',
        status: 'confirmed',
      }),
    );
  });

  it('does not let a Commercial lead be booked against unrelated generic inventory', async () => {
    const select = createSelectSequence([
      [{ id: 7, status: 'approved' }],
      [
        {
          id: 55,
          ownerId: 1,
          agentId: 7,
          title: 'Generic residential listing',
          address: '1 Main Road',
          city: 'Cape Town',
          province: 'Western Cape',
          propertyType: 'house',
          status: 'published',
        },
      ],
      [
        {
          id: 88,
          agentId: 7,
          listingId: 912,
          propertyId: null,
          name: 'Commercial tenant',
        },
      ],
    ]);
    const insert = vi.fn(() => ({ values: vi.fn() }));
    mockGetDb.mockResolvedValue(bookingDb(select, insert));
    mockResolvePropertyForListing.mockResolvedValue({
      listingId: 55,
      propertyId: 5001,
      isResolved: true,
      matchReason: 'source_listing_id',
    });
    mockLoadCommercialLeadContext.mockResolvedValue({
      listingId: 912,
      commercialAvailabilityId: 3001,
    });

    await expect(
      createAgentCaller().bookShowing({
        listingId: 55,
        leadId: 88,
        scheduledAt: '2026-03-12T10:00:00.000Z',
        visitorName: 'Commercial tenant',
      }),
    ).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message:
        'Commercial enquiries stay linked to their verified marketing listing and require the dedicated Commercial workflow for viewings or offers.',
    });

    expect(insert).not.toHaveBeenCalled();
  });

  describe('booking from an open conversation', () => {
    const request = {
      listingId: 55,
      leadId: 88,
      visitorName: 'Client',
      scheduledAt: '2026-12-16T10:00:00.000Z',
    };
    const general = { id: 88, status: 'contacted', agentId: 7, propertyId: null, listingId: null };

    function setup(
      lead: unknown,
      options: { duplicate?: boolean; affected?: number; status?: string } = {},
    ) {
      const select = createSelectSequence([
        [{ id: 7, status: 'approved' }],
        [{ id: 55, ownerId: 1, agentId: 7, status: options.status ?? 'published' }],
        lead ? [lead] : [],
        options.duplicate ? [{ id: 99 }] : [],
      ]);
      const values = vi
        .fn()
        .mockResolvedValueOnce([{ insertId: 99 }])
        .mockResolvedValue([{ insertId: 101 }]);
      const db = bookingDb(
        select,
        vi.fn(() => ({ values })),
        options.affected,
      );
      mockGetDb.mockResolvedValue(db);
      mockResolvePropertyForListing.mockResolvedValue({
        listingId: 55,
        propertyId: 5001,
        isResolved: true,
      });
      return { db, values };
    }

    it.each([general, { ...general, propertyId: 5001 }])(
      'books a general or matching property enquiry in one transaction',
      async lead => {
        const { db, values } = setup(lead);
        await expect(createAgentCaller().bookShowing(request)).resolves.toEqual({
          success: true,
          showingId: 99,
        });
        expect(db.transaction).toHaveBeenCalledOnce();
        expect(db.lock).toHaveBeenCalledTimes(3);
        expect(db.lock).toHaveBeenCalledWith('update');
        expect(db.update).toHaveBeenCalledOnce();
        expect(values).toHaveBeenNthCalledWith(
          1,
          expect.objectContaining({ propertyId: 5001, leadId: 88, agentId: 7, createdByUserId: 1 }),
        );
        expect(values).toHaveBeenNthCalledWith(
          2,
          expect.objectContaining({ leadId: 88, type: 'status_change' }),
        );
      },
    );

    it.each([
      [null, {}, 'NOT_FOUND'],
      [{ ...general, propertyId: 11 }, {}, 'BAD_REQUEST'],
      [{ ...general, listingId: 11 }, {}, 'BAD_REQUEST'],
      [{ ...general, status: 'lost' }, {}, 'BAD_REQUEST'],
      [general, { status: 'archived' }, 'PRECONDITION_FAILED'],
      [general, { duplicate: true }, 'CONFLICT'],
    ] as const)(
      'rejects inaccessible, mismatched, closed or duplicate bookings before writing %#',
      async (lead, options, code) => {
        const { db, values } = setup(lead, options);
        await expect(createAgentCaller().bookShowing(request)).rejects.toMatchObject({ code });
        expect(values).not.toHaveBeenCalled();
        expect(db.update).not.toHaveBeenCalled();
      },
    );

    it('aborts the transaction if custody is lost before the stage update', async () => {
      const { db, values } = setup(general, { affected: 0 });
      await expect(createAgentCaller().bookShowing(request)).rejects.toMatchObject({
        code: 'CONFLICT',
      });
      await expect(db.transaction.mock.results[0].value).rejects.toMatchObject({
        code: 'CONFLICT',
      });
      expect(values).toHaveBeenCalledOnce();
    });

    it('propagates activity failures through the same transaction as the viewing', async () => {
      const { db, values } = setup(general);
      values.mockRejectedValueOnce(new Error('Activity unavailable'));
      await expect(createAgentCaller().bookShowing(request)).rejects.toThrow(
        'Activity unavailable',
      );
      await expect(db.transaction.mock.results[0].value).rejects.toThrow('Activity unavailable');
      expect(values).toHaveBeenCalledTimes(2);
    });
  });

  it('keeps Commercial property records out of generic agent inventory', async () => {
    const select = createOrderedSelectSequence([
      [{ id: 7, status: 'approved' }],
      [
        {
          id: 501,
          propertyType: 'house',
          title: 'Residential inventory record',
          enquiries: 0,
        },
        {
          id: 502,
          propertyType: 'commercial',
          title: 'Commercial inventory record',
          enquiries: 0,
        },
      ],
      [],
    ]);
    mockGetDb.mockResolvedValue({ select } as any);

    const caller = createAgentCaller();
    const result = await caller.getMyListings({ status: 'all', limit: 50 });

    expect(result.map(listing => listing.id)).toEqual([501]);
  });

  it('refuses a generic agent archive for a Commercial property record', async () => {
    const select = createSelectSequence([
      [{ id: 7, status: 'approved' }],
      [
        {
          id: 503,
          ownerId: 1,
          agentId: null,
          propertyType: 'commercial',
          sourceListingId: null,
        },
      ],
      [],
    ]);
    const update = vi.fn();
    mockGetDb.mockResolvedValue({ select, update } as any);

    const caller = createAgentCaller();
    await expect(caller.archiveProperty({ id: 503 })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Commercial leasing listings are managed through Commercial inventory.',
    });

    expect(update).not.toHaveBeenCalled();
  });
});
