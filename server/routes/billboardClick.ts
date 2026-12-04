import { createHash, randomBytes } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { ENV } from '../_core/env';
import {
  getDeliverableCampaignById,
  recordBillboardClick,
} from '../services/locationBillboardService';

let cachedSalt: string | null = null;

/**
 * Salt for the visitor hash. BILLBOARD_CLICK_SALT when configured; otherwise a
 * value derived from the existing server signing secret; otherwise a random
 * per-process salt (dedupe then resets on restart) with a one-time warning.
 */
function clickSalt(): string {
  if (cachedSalt) return cachedSalt;
  const configured = process.env.BILLBOARD_CLICK_SALT?.trim();
  if (configured) {
    cachedSalt = configured;
  } else if (ENV.cookieSecret) {
    cachedSalt = createHash('sha256').update(`billboard-click:${ENV.cookieSecret}`).digest('hex');
  } else {
    console.warn(
      '[Billboard] No click salt or server secret configured; using a per-process random salt.',
    );
    cachedSalt = randomBytes(32).toString('hex');
  }
  return cachedSalt;
}

export function resetBillboardClickSaltForTests() {
  cachedSalt = null;
}

export function buildVisitorHash(input: {
  salt: string;
  ip: string;
  userAgent: string;
  day: string;
}) {
  return createHash('sha256')
    .update(`${input.salt}|${input.ip}|${input.userAgent}|${input.day}`)
    .digest('hex');
}

/** The ONLY redirect target is the stored, validated cta_url. Never request input. */
export async function handleBillboardClick(req: Request, res: Response) {
  const raw = req.params.campaignId;
  const campaignId = /^\d{1,10}$/.test(raw ?? '') ? Number(raw) : NaN;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (!Number.isSafeInteger(campaignId) || campaignId <= 0) {
    res.status(404).type('text/plain').send('Not found');
    return;
  }

  const { deliverable, canonicalPlaceId } = await getDeliverableCampaignById(campaignId);
  if (!deliverable) {
    // No longer deliverable: send the visitor to the place, or 404.
    res.status(404).type('text/plain').send('Not found');
    void canonicalPlaceId;
    return;
  }

  try {
    const day = new Date().toISOString().slice(0, 10);
    await recordBillboardClick({
      campaignId,
      dayBucket: day,
      visitorHash: buildVisitorHash({
        salt: clickSalt(),
        ip: req.ip ?? '',
        userAgent: String(req.headers['user-agent'] ?? '').slice(0, 512),
        day,
      }),
    });
  } catch (error) {
    // A counting failure must not strand the visitor.
    console.error('[Billboard] Click not recorded', {
      message: error instanceof Error ? error.message : 'unknown',
    });
  }
  // Internal destinations are server-built same-origin paths (one leading slash,
  // never protocol-relative); anything else fails closed. External is the stored
  // https link, as before.
  const target = deliverable.ctaUrl;
  if (deliverable.destinationKind === 'internal' && !/^\/(?![/\\])[^\s\\]*$/.test(target)) {
    res.status(404).type('text/plain').send('Not found');
    return;
  }
  res.redirect(302, target);
}

export function createBillboardClickRouter(options: { limitPerMinute?: number } = {}) {
  const limiter = rateLimit({
    windowMs: 60 * 1000,
    max: options.limitPerMinute ?? 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: 'Too many requests.',
  });
  const router = Router();
  router.get('/api/billboard/click/:campaignId', limiter, handleBillboardClick);
  return router;
}
