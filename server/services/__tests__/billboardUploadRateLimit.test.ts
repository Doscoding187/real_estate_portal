import { describe, expect, it } from 'vitest';
import {
  BILLBOARD_UPLOAD_RATE_LIMIT,
  createBillboardUploadLimiter,
  createBillboardUploadStore,
} from '../billboardUploadRateLimit';

describe('billboard upload rate limit', () => {
  it('allows 20 uploads per user per hour, then refuses', async () => {
    expect(BILLBOARD_UPLOAD_RATE_LIMIT).toEqual({ windowMs: 3_600_000, max: 20 });
    const allow = createBillboardUploadLimiter(createBillboardUploadStore({} as never));
    for (let i = 0; i < 20; i += 1) expect(await allow(5)).toBe(true);
    expect(await allow(5)).toBe(false);
    // Another user has their own budget.
    expect(await allow(6)).toBe(true);
  });

  it('counts per window and resets when the window has passed', async () => {
    let now = 1_000_000;
    const entries = new Map<string, { count: number; resetAt: number }>();
    const store = {
      init() {},
      async increment(key: string) {
        const previous = entries.get(key);
        const entry =
          previous && previous.resetAt > now
            ? { count: previous.count + 1, resetAt: previous.resetAt }
            : { count: 1, resetAt: now + 1000 };
        entries.set(key, entry);
        return { totalHits: entry.count, resetTime: new Date(entry.resetAt) };
      },
    };
    const allow = createBillboardUploadLimiter(store, { windowMs: 1000, max: 2 });
    expect(await allow(1)).toBe(true);
    expect(await allow(1)).toBe(true);
    expect(await allow(1)).toBe(false);
    now += 1500;
    expect(await allow(1)).toBe(true);
  });
});
