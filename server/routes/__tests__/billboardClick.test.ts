import express from 'express';
import type { AddressInfo } from 'node:net';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getDeliverableCampaignById: vi.fn(),
  recordBillboardClick: vi.fn(async () => undefined),
}));

vi.mock('../../services/locationBillboardService', () => ({
  getDeliverableCampaignById: mocks.getDeliverableCampaignById,
  recordBillboardClick: mocks.recordBillboardClick,
}));

import { buildVisitorHash, createBillboardClickRouter } from '../billboardClick';

async function withServer<T>(limit: number, fn: (base: string) => Promise<T>): Promise<T> {
  const app = express();
  app.use(createBillboardClickRouter({ limitPerMinute: limit }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    return await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

const get = (url: string) => fetch(url, { redirect: 'manual' });
const deliverable = (ctaUrl = 'https://example.co.za/offer') => ({
  deliverable: { campaignId: 10, ctaUrl },
  canonicalPlaceId: 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa',
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('GET /api/billboard/click/:campaignId', () => {
  it('records a deduplicated click and 302s to the stored destination only', async () => {
    mocks.getDeliverableCampaignById.mockResolvedValue(deliverable());
    await withServer(30, async base => {
      const response = await get(
        `${base}/api/billboard/click/10?to=https://evil.example&url=//evil.example`,
      );
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe('https://example.co.za/offer');
    });
    expect(mocks.recordBillboardClick).toHaveBeenCalledTimes(1);
    const call = (mocks.recordBillboardClick.mock.calls as unknown as Array<[any]>)[0][0];
    expect(call.campaignId).toBe(10);
    expect(call.visitorHash).toMatch(/^[0-9a-f]{64}$/);
    expect(call.dayBucket).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('302s an internal destination to the server-built same-origin path', async () => {
    mocks.getDeliverableCampaignById.mockResolvedValue({
      deliverable: {
        campaignId: 10,
        ctaUrl: '/development/sandton-towers',
        destinationKind: 'internal',
      },
      canonicalPlaceId: 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa',
    });
    await withServer(30, async base => {
      const response = await get(`${base}/api/billboard/click/10?to=https://evil.example`);
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe('/development/sandton-towers');
    });
    expect(mocks.recordBillboardClick).toHaveBeenCalledTimes(1);
  });

  it.each(['//evil.example/x', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)'])(
    'refuses an internal destination that is not a same-origin path (%s)',
    async target => {
      mocks.getDeliverableCampaignById.mockResolvedValue({
        deliverable: { campaignId: 10, ctaUrl: target, destinationKind: 'internal' },
        canonicalPlaceId: 'pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa',
      });
      await withServer(30, async base => {
        const response = await get(`${base}/api/billboard/click/10`);
        expect(response.status).toBe(404);
        expect(response.headers.get('location')).toBeNull();
      });
    },
  );

  it('404s and records nothing when the campaign is no longer deliverable', async () => {
    mocks.getDeliverableCampaignById.mockResolvedValue({
      deliverable: null,
      canonicalPlaceId: null,
    });
    await withServer(30, async base => {
      const response = await get(`${base}/api/billboard/click/10`);
      expect(response.status).toBe(404);
      expect(response.headers.get('location')).toBeNull();
    });
    expect(mocks.recordBillboardClick).not.toHaveBeenCalled();
  });

  it('404s on a non-numeric id without querying', async () => {
    await withServer(30, async base => {
      expect((await get(`${base}/api/billboard/click/abc`)).status).toBe(404);
      expect((await get(`${base}/api/billboard/click/1;DROP`)).status).toBe(404);
    });
    expect(mocks.getDeliverableCampaignById).not.toHaveBeenCalled();
  });

  it('still redirects when click counting fails', async () => {
    mocks.getDeliverableCampaignById.mockResolvedValue(deliverable());
    mocks.recordBillboardClick.mockRejectedValueOnce(new Error('db down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await withServer(30, async base => {
      expect((await get(`${base}/api/billboard/click/10`)).status).toBe(302);
    });
  });

  it('rate-limits per IP', async () => {
    mocks.getDeliverableCampaignById.mockResolvedValue(deliverable());
    await withServer(2, async base => {
      expect((await get(`${base}/api/billboard/click/10`)).status).toBe(302);
      expect((await get(`${base}/api/billboard/click/10`)).status).toBe(302);
      expect((await get(`${base}/api/billboard/click/10`)).status).toBe(429);
    });
  });
});

describe('visitor hash', () => {
  const base = { salt: 's', ip: '203.0.113.5', userAgent: 'UA', day: '2026-12-01' };
  it('is a stable sha256 hex that changes with every input and never contains the raw IP', () => {
    const hash = buildVisitorHash(base);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(buildVisitorHash(base));
    expect(hash).not.toContain('203.0.113.5');
    for (const change of [
      { salt: 't' },
      { ip: '203.0.113.6' },
      { userAgent: 'U2' },
      { day: '2026-12-02' },
    ]) {
      expect(buildVisitorHash({ ...base, ...change })).not.toBe(hash);
    }
  });
});
