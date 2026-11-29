import { createHash } from 'node:crypto';
import { resolveAppRuntimeEnv } from '../_core/runtimeBootstrap';
import {
  isValidAuthRateLimitRedisUrl,
  RedisAuthRateLimitStore,
  resolveAuthRateLimitStoreConfiguration,
} from '../_core/authRateLimitStore';

/** Billboard image uploads per signed-in user: 20 per hour. */
export const BILLBOARD_UPLOAD_RATE_LIMIT = Object.freeze({
  windowMs: 60 * 60 * 1000,
  max: 20,
});
export const BILLBOARD_UPLOAD_RATE_LIMITED_MESSAGE =
  'You have uploaded a lot of images recently. Please try again later.';

type Increment = { totalHits: number; resetTime: Date };
export type BillboardUploadCounterStore = {
  init(options: { windowMs: number }): void;
  increment(key: string): Promise<Increment>;
};

class InMemoryStore implements BillboardUploadCounterStore {
  private readonly entries = new Map<string, { count: number; resetAt: number }>();
  private windowMs: number = BILLBOARD_UPLOAD_RATE_LIMIT.windowMs;
  init(options: { windowMs: number }) {
    this.windowMs = options.windowMs;
  }
  async increment(key: string): Promise<Increment> {
    const now = Date.now();
    const previous = this.entries.get(key);
    const entry =
      previous && previous.resetAt > now
        ? { count: previous.count + 1, resetAt: previous.resetAt }
        : { count: 1, resetAt: now + this.windowMs };
    this.entries.set(key, entry);
    if (this.entries.size > 5000) {
      for (const [storedKey, stored] of this.entries) {
        if (stored.resetAt <= now) this.entries.delete(storedKey);
      }
    }
    return { totalHits: entry.count, resetTime: new Date(entry.resetAt) };
  }
}

/** Same store mechanism as the public enquiry limiter: Redis when deployed, memory locally. */
export function createBillboardUploadStore(
  env: NodeJS.ProcessEnv = process.env,
): BillboardUploadCounterStore {
  const runtimeEnv = resolveAppRuntimeEnv(env);
  const deployed = runtimeEnv === 'production' || runtimeEnv === 'staging';
  const redisUrl = String(env.REDIS_URL ?? '').trim();
  if (deployed && redisUrl && isValidAuthRateLimitRedisUrl(redisUrl)) {
    return new RedisAuthRateLimitStore(redisUrl, {
      ...resolveAuthRateLimitStoreConfiguration(env),
      keyPrefix: 'property-listify:rate-limit:billboard-upload:',
      scopeLabel: 'billboard-upload',
    });
  }
  return new InMemoryStore();
}

export function createBillboardUploadLimiter(
  store: BillboardUploadCounterStore,
  limit: { windowMs: number; max: number } = BILLBOARD_UPLOAD_RATE_LIMIT,
): (userId: number) => Promise<boolean> {
  store.init({ windowMs: limit.windowMs });
  return async userId => {
    const key = createHash('sha256').update(`user:${userId}`).digest('hex');
    const { totalHits } = await store.increment(key);
    return totalHits <= limit.max;
  };
}

let configured: ((userId: number) => Promise<boolean>) | null = null;

/** True when this user may upload another billboard image. */
export async function checkBillboardUploadRateLimit(userId: number): Promise<boolean> {
  configured ??= createBillboardUploadLimiter(createBillboardUploadStore());
  return configured(userId);
}
