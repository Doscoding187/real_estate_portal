export const BILLBOARD_CTA_MAX_LENGTH = 2048;

export type BillboardCtaResult = { ok: true; url: string } | { ok: false; reason: string };

// Whitespace, ASCII control characters and DEL.
// eslint-disable-next-line no-control-regex
const FORBIDDEN_CHARACTERS = /[\s\u0000-\u001f\u007f-\u009f\\]/;

/**
 * Validate a billboard call-to-action destination. Only an absolute https URL
 * with a host and no embedded credentials is accepted. The returned URL is the
 * parser's normalised form; callers must store and redirect to that value only.
 */
export function validateBillboardCtaUrl(raw: unknown): BillboardCtaResult {
  if (typeof raw !== 'string') return { ok: false, reason: 'not_a_string' };
  if (raw.length === 0) return { ok: false, reason: 'empty' };
  if (raw.length > BILLBOARD_CTA_MAX_LENGTH) return { ok: false, reason: 'too_long' };
  if (FORBIDDEN_CHARACTERS.test(raw)) return { ok: false, reason: 'forbidden_character' };

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, reason: 'unparseable' };
  }
  if (parsed.protocol !== 'https:') return { ok: false, reason: 'https_required' };
  if (!parsed.hostname) return { ok: false, reason: 'host_required' };
  if (parsed.username || parsed.password) return { ok: false, reason: 'credentials_not_allowed' };

  const url = parsed.toString();
  if (url.length > BILLBOARD_CTA_MAX_LENGTH) return { ok: false, reason: 'too_long' };
  return { ok: true, url };
}
