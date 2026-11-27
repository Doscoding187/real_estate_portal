import { describe, expect, it } from 'vitest';
import { validateBillboardCtaUrl } from './locationBillboardCta';

describe('validateBillboardCtaUrl', () => {
  it('accepts a plain https URL and returns the normalised form', () => {
    expect(validateBillboardCtaUrl('https://example.co.za/offer?a=1')).toEqual({
      ok: true,
      url: 'https://example.co.za/offer?a=1',
    });
  });

  it('accepts an IDN host', () => {
    const result = validateBillboardCtaUrl('https://bücher.example/pad');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.url).toContain('xn--bcher-kva.example');
  });

  it.each([
    ['backslash path', '/\\evil.example'],
    ['backslash in https URL', 'https://example.com\\@evil.example'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['data scheme', 'data:text/html,<script>1</script>'],
    ['http scheme', 'http://example.com'],
    ['credentials', 'https://user:pw@example.com'],
    ['username only', 'https://user@example.com'],
    ['relative', '/guide/sandton'],
    ['protocol relative', '//evil.example'],
    ['whitespace', 'https://example.com/a b'],
    ['leading space', ' https://example.com'],
    ['newline', 'https://example.com/\nx'],
    ['null byte', 'https://example.com/\u0000'],
    ['tab', 'https://example.com/\t'],
    ['empty', ''],
    ['no host', 'https://'],
  ])('rejects %s', (_label, value) => {
    expect(validateBillboardCtaUrl(value).ok).toBe(false);
  });

  it('rejects non-strings and over-long values', () => {
    expect(validateBillboardCtaUrl(undefined).ok).toBe(false);
    expect(validateBillboardCtaUrl(`https://example.com/${'a'.repeat(2048)}`).ok).toBe(false);
  });
});
