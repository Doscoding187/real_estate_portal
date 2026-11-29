import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getDeliverableCampaign: vi.fn(),
  listMyCampaigns: vi.fn(async () => []),
  getMyCampaign: vi.fn(),
  listAdvertisers: vi.fn(async () => []),
  quoteCampaign: vi.fn(async () => ({ id: 1, status: 'quoted' })),
  bookAdvertising: vi.fn(),
  getAdvertisingWorkspaceContext: vi.fn(),
  getBookablePlaces: vi.fn(),
  searchAdvertiserOwners: vi.fn(),
  submitAdvertisingCreative: vi.fn(),
  getMyCampaignReport: vi.fn(),
  getCampaignReport: vi.fn(),
  uploadBillboardImage: vi.fn(),
  checkBillboardUploadRateLimit: vi.fn(),
}));

vi.mock('../services/billboardUploadRateLimit', async importOriginal => ({
  ...(await importOriginal<typeof import('../services/billboardUploadRateLimit')>()),
  checkBillboardUploadRateLimit: mocks.checkBillboardUploadRateLimit,
}));
vi.mock('../services/locationBillboardMedia', async importOriginal => ({
  ...(await importOriginal<typeof import('../services/locationBillboardMedia')>()),
  uploadBillboardImage: mocks.uploadBillboardImage,
}));

vi.mock('../services/locationBillboardService', async importOriginal => {
  const original = await importOriginal<typeof import('../services/locationBillboardService')>();
  return {
    ...original,
    getDeliverableCampaign: mocks.getDeliverableCampaign,
    listMyCampaigns: mocks.listMyCampaigns,
    getMyCampaign: mocks.getMyCampaign,
    listAdvertisers: mocks.listAdvertisers,
    quoteCampaign: mocks.quoteCampaign,
    bookAdvertising: mocks.bookAdvertising,
    getAdvertisingWorkspaceContext: mocks.getAdvertisingWorkspaceContext,
    getBookablePlaces: mocks.getBookablePlaces,
    searchAdvertiserOwners: mocks.searchAdvertiserOwners,
    submitAdvertisingCreative: mocks.submitAdvertisingCreative,
    getMyCampaignReport: mocks.getMyCampaignReport,
    getCampaignReport: mocks.getCampaignReport,
  };
});

import { appRouter } from '../routers';

const PLACE = 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa';
const callerFor = (user: { id: number; role: string } | null) =>
  appRouter.createCaller({
    req: { headers: {} },
    res: {},
    user: user ? { email: 'u@example.test', name: 'u', ...user } : null,
  } as any);

beforeEach(() => vi.clearAllMocks());

describe('locationBillboard.admin authorization', () => {
  it.each(['visitor', 'agent', 'agency_admin'])('rejects %s', async role => {
    const caller = callerFor({ id: 5, role }).locationBillboard.admin;
    await expect(caller.listAdvertisers()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      caller.quote({ campaignId: 1, amountCents: 100, holdExpiresAt: '2026-12-01T00:00:00Z' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(caller.schedule({ campaignId: 1 })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      caller.uploadImage({ mimeType: 'image/png', sizeBytes: 1, contentBase64: 'AA==' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mocks.listAdvertisers).not.toHaveBeenCalled();
    expect(mocks.quoteCampaign).not.toHaveBeenCalled();
  });

  it('rejects an anonymous caller', async () => {
    await expect(callerFor(null).locationBillboard.admin.listAdvertisers()).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });

  it('lets a super admin through and passes the session user as the actor', async () => {
    await callerFor({ id: 1, role: 'super_admin' }).locationBillboard.admin.quote({
      campaignId: 1,
      amountCents: 100,
      holdExpiresAt: '2026-12-01T00:00:00Z',
    });
    expect(mocks.quoteCampaign).toHaveBeenCalledWith(
      expect.objectContaining({ actor: expect.objectContaining({ id: 1, role: 'super_admin' }) }),
    );
  });

  it('refuses a quote expiry without a timezone offset', async () => {
    await expect(
      callerFor({ id: 1, role: 'super_admin' }).locationBillboard.admin.quote({
        campaignId: 1,
        amountCents: 100,
        holdExpiresAt: '2026-12-01T00:00:00',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('locationBillboard.admin.setCreative structured limits', () => {
  const call = (creative: Record<string, unknown>) =>
    callerFor({ id: 1, role: 'super_admin' }).locationBillboard.admin.setCreative({
      campaignId: 1,
      ctaUrl: 'https://example.com',
      creative: { type: 'structured', headline: 'H', body: 'B', ctaLabel: 'Go', ...creative },
    } as never);

  it.each([
    ['headline over 70', { headline: 'h'.repeat(71) }],
    ['body over 160', { body: 'b'.repeat(161) }],
    ['label over 30', { ctaLabel: 'c'.repeat(31) }],
    ['empty body', { body: '  ' }],
  ])('rejects %s', async (_label, patch) => {
    await expect(call(patch)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('locationBillboard.mine', () => {
  it('requires a signed-in user', async () => {
    await expect(callerFor(null).locationBillboard.mine.listCampaigns()).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });

  it('scopes to the session user, never to caller-supplied input', async () => {
    mocks.getMyCampaign.mockResolvedValueOnce({ id: 10 });
    await callerFor({ id: 7, role: 'agent' }).locationBillboard.mine.getCampaign({
      campaignId: 10,
    });
    expect(mocks.getMyCampaign).toHaveBeenCalledWith({
      user: expect.objectContaining({ id: 7, role: 'agent' }),
      campaignId: 10,
    });
    await expect(
      callerFor({ id: 7, role: 'agent' }).locationBillboard.mine.getCampaign({
        campaignId: 10,
        userId: 8,
      } as any),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('locationBillboard.workspace hardening', () => {
  const agentUser = { id: 5, role: 'agent' };

  it('getAdvert reads the click report through the owner-scoped function', async () => {
    mocks.getMyCampaign.mockResolvedValueOnce({ id: 9 });
    mocks.getMyCampaignReport.mockResolvedValueOnce({ campaignId: 9, totalClicks: 3, byDay: [] });
    const out = await callerFor(agentUser).locationBillboard.workspace.getAdvert({ id: 9 });
    expect(out.report).toMatchObject({ totalClicks: 3 });
    expect(mocks.getMyCampaignReport).toHaveBeenCalledWith(
      expect.objectContaining({ campaignId: 9, user: expect.objectContaining({ id: 5 }) }),
    );
    expect(mocks.getCampaignReport).not.toHaveBeenCalled();
  });

  it('getAdvert for another owner’s campaign is refused before any report is read', async () => {
    mocks.getMyCampaign.mockRejectedValueOnce(
      Object.assign(new Error('Campaign not found.'), { code: 'NOT_FOUND' }),
    );
    await expect(
      callerFor(agentUser).locationBillboard.workspace.getAdvert({ id: 9 }),
    ).rejects.toBeTruthy();
    expect(mocks.getMyCampaignReport).not.toHaveBeenCalled();
  });

  it('uploadImage is rate limited per user (TOO_MANY_REQUESTS) and does not store the file', async () => {
    mocks.getAdvertisingWorkspaceContext.mockResolvedValue({
      contexts: [{ kind: 'agent', ownerId: 1 }],
    });
    mocks.checkBillboardUploadRateLimit.mockResolvedValueOnce(false);
    await expect(
      callerFor(agentUser).locationBillboard.workspace.uploadImage({
        mimeType: 'image/png',
        sizeBytes: 1,
        contentBase64: 'AA==',
        kind: 'desktop',
      }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
    expect(mocks.uploadBillboardImage).not.toHaveBeenCalled();
    expect(mocks.checkBillboardUploadRateLimit).toHaveBeenCalledWith(5);
    mocks.checkBillboardUploadRateLimit.mockResolvedValueOnce(true);
    mocks.uploadBillboardImage.mockResolvedValueOnce({ key: 'k' });
    await expect(
      callerFor(agentUser).locationBillboard.workspace.uploadImage({
        mimeType: 'image/png',
        sizeBytes: 1,
        contentBase64: 'AA==',
        kind: 'desktop',
      }),
    ).resolves.toEqual({ key: 'k' });
  });
});

describe('locationBillboard bookablePlaces and searchOwners', () => {
  it('bookablePlaces needs a signed-in user and passes the query through', async () => {
    mocks.getBookablePlaces.mockResolvedValue([]);
    await expect(
      callerFor(null).locationBillboard.workspace.bookablePlaces({ query: 'sand' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await callerFor({ id: 5, role: 'agent' }).locationBillboard.workspace.bookablePlaces({
      query: 'sand',
    });
    expect(mocks.getBookablePlaces).toHaveBeenCalledWith({ query: 'sand' });
  });

  it('searchOwners is super admin only and sends the session user as actor', async () => {
    mocks.searchAdvertiserOwners.mockResolvedValue([{ id: 3, name: 'Acme' }]);
    await expect(
      callerFor({ id: 5, role: 'agency_admin' }).locationBillboard.admin.searchOwners({
        kind: 'agency',
        query: 'ac',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mocks.searchAdvertiserOwners).not.toHaveBeenCalled();
    const out = await callerFor({
      id: 1,
      role: 'super_admin',
    }).locationBillboard.admin.searchOwners({ kind: 'agency', query: 'ac' });
    expect(out).toEqual([{ id: 3, name: 'Acme' }]);
    expect(mocks.searchAdvertiserOwners).toHaveBeenCalledWith(
      expect.objectContaining({ actor: expect.objectContaining({ id: 1 }), kind: 'agency' }),
    );
  });
});

describe('locationBillboard.workspace', () => {
  const agent = { id: 7, role: 'agent' };
  const owner = { kind: 'agency' as const, ownerId: 5 };

  it('requires a signed-in user on every procedure', async () => {
    const ws = callerFor(null).locationBillboard.workspace;
    await expect(ws.context()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(ws.catalogue()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(ws.availability({ canonicalPlaceId: PLACE })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    await expect(
      ws.book({ ownerContext: owner, canonicalPlaceId: PLACE, startsAt: '2026-12-15T00:00:00Z' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('book passes the session user, never a caller-supplied user, and validates input', async () => {
    mocks.bookAdvertising.mockResolvedValueOnce({ campaign: { id: 1 } });
    await callerFor(agent).locationBillboard.workspace.book({
      ownerContext: owner,
      canonicalPlaceId: PLACE,
      startsAt: '2026-12-15T00:00:00Z',
    });
    expect(mocks.bookAdvertising).toHaveBeenCalledWith(
      expect.objectContaining({
        user: expect.objectContaining({ id: 7 }),
        ownerContext: owner,
        canonicalPlaceId: PLACE,
      }),
    );
    await expect(
      callerFor(agent).locationBillboard.workspace.book({
        ownerContext: owner,
        canonicalPlaceId: 'sandton',
        startsAt: '2026-12-15T00:00:00Z',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      callerFor(agent).locationBillboard.workspace.book({
        ownerContext: owner,
        canonicalPlaceId: PLACE,
        startsAt: '2026-12-15T00:00:00Z',
        userId: 8,
      } as any),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('artwork upload requires an owner context', async () => {
    mocks.getAdvertisingWorkspaceContext.mockResolvedValueOnce({ contexts: [] });
    await expect(
      callerFor(agent).locationBillboard.workspace.uploadImage({
        mimeType: 'image/png',
        sizeBytes: 1,
        contentBase64: 'AA==',
        kind: 'desktop',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('upload needs a desktop or mobile kind (the size is checked server-side)', async () => {
    await expect(
      callerFor(agent).locationBillboard.workspace.uploadImage({
        mimeType: 'image/png',
        sizeBytes: 1,
        contentBase64: 'AA==',
        kind: 'any' as never,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('self-serve submitCreative accepts artwork only, with an entity reference or https link', async () => {
    const workspace = callerFor(agent).locationBillboard.workspace;
    await expect(
      workspace.submitCreative({
        campaignId: 1,
        creative: { type: 'structured', headline: 'h', body: 'b', ctaLabel: 'c' } as never,
        ctaUrl: 'https://example.org',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    // A free path is not an accepted destination.
    await expect(
      workspace.submitCreative({
        campaignId: 1,
        creative: { type: 'artwork', imageKey: 'k', altText: 'a' },
        destination: { kind: 'internal', path: '/anywhere' } as never,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    mocks.submitAdvertisingCreative.mockResolvedValueOnce({ id: 1, creativeStatus: 'submitted' });
    await workspace.submitCreative({
      campaignId: 1,
      creative: { type: 'artwork', imageKey: 'k', mobileImageKey: 'm', altText: 'a' },
      destination: { kind: 'internal', entityType: 'development', entityId: 4 },
    });
    expect(mocks.submitAdvertisingCreative).toHaveBeenCalledWith(
      expect.objectContaining({
        destination: { kind: 'internal', entityType: 'development', entityId: 4 },
      }),
    );
  });
});

describe('locationBillboard.mine.getCampaign without an advertiser', () => {
  it('is NOT_FOUND and returns no bank details', async () => {
    const { TRPCError } = await import('@trpc/server');
    mocks.getMyCampaign.mockRejectedValueOnce(
      new TRPCError({ code: 'NOT_FOUND', message: 'Campaign not found.' }),
    );
    const result = await callerFor({ id: 9, role: 'agent' })
      .locationBillboard.mine.getCampaign({ campaignId: 10 })
      .catch(error => error);
    expect(result).toMatchObject({ code: 'NOT_FOUND' });
    expect(result).not.toHaveProperty('bankDetails');
  });
});

describe('locationBillboard.mine.submitPaymentProof paymentDate', () => {
  const base = {
    invoiceId: 501,
    amount: 1000,
    file: {
      filename: 'p.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 4,
      contentBase64: 'JVBERg==',
    },
  };
  it.each(['not-a-date', '2999-01-01', '2999-01-01T00:00:00Z'])(
    'rejects %s as a payment date',
    async paymentDate => {
      await expect(
        callerFor({ id: 7, role: 'agent' }).locationBillboard.mine.submitPaymentProof({
          ...base,
          paymentDate,
        }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    },
  );
});

describe('locationBillboard.public.getForPlace', () => {
  it('rejects anything that is not a canonical place id', async () => {
    const caller = callerFor(null).locationBillboard.public;
    await expect(caller.getForPlace({ canonicalPlaceId: 'sandton' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(caller.getForPlace({ canonicalPlaceId: `${PLACE}; DROP` })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(mocks.getDeliverableCampaign).not.toHaveBeenCalled();
  });

  it('returns null when nothing is deliverable', async () => {
    mocks.getDeliverableCampaign.mockResolvedValueOnce(null);
    expect(
      await callerFor(null).locationBillboard.public.getForPlace({ canonicalPlaceId: PLACE }),
    ).toBeNull();
  });

  it('returns render fields and a click href, never the raw destination', async () => {
    mocks.getDeliverableCampaign.mockResolvedValueOnce({
      campaignId: 10,
      canonicalPlaceId: PLACE,
      advertiserName: 'Acme',
      disclosureLabel: 'Sponsored',
      creativeType: 'structured',
      headline: 'Hi',
      body: 'Body',
      ctaLabel: 'Go',
      altText: null,
      imageUrl: null,
      ctaUrl: 'https://secret-destination.example/path',
    });
    const result = await callerFor(null).locationBillboard.public.getForPlace({
      canonicalPlaceId: PLACE,
    });
    expect(result).toMatchObject({ id: 10, clickHref: '/api/billboard/click/10' });
    expect(JSON.stringify(result)).not.toContain('secret-destination');
    expect(result).not.toHaveProperty('ctaUrl');
  });
});
