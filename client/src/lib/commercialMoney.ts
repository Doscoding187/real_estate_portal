/** Money formatting shared by the public Commercial pages (amounts are minor units). */
export const money = (minor?: number | null) =>
  minor == null
    ? 'To confirm'
    : `R ${(minor / 100).toLocaleString('en-ZA', { maximumFractionDigits: 0 })}`;

/**
 * One figure when the minimum equals the maximum, and a single "To confirm"
 * when neither is known; otherwise a range.
 */
export const moneyRange = (min?: number | null, max?: number | null) =>
  (min == null && max == null) || (min != null && min === max)
    ? money(min ?? max)
    : `${money(min)}–${money(max)}`;

/** A finite number from URL or form text, or undefined (never NaN). */
export function finiteNumber(value: string | null | undefined): number | undefined {
  if (value == null || !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}
