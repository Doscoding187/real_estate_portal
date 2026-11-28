import { describe, expect, it } from 'vitest';
import { finiteNumber, money, moneyRange } from '../commercialMoney';

describe('commercial money display', () => {
  it('shows one "To confirm" when neither figure is known', () => {
    expect(moneyRange(null, null)).toBe('To confirm');
    expect(moneyRange(undefined, undefined)).toBe('To confirm');
  });

  it('shows a single figure when min equals max, and a range otherwise', () => {
    expect(moneyRange(1_000_000, 1_000_000)).toBe(money(1_000_000));
    expect(moneyRange(1_000_000, 2_000_000)).toBe(`${money(1_000_000)}–${money(2_000_000)}`);
    expect(moneyRange(1_000_000, null)).toBe(`${money(1_000_000)}–To confirm`);
  });

  it('ignores non-numeric text instead of returning NaN', () => {
    expect(finiteNumber('abc')).toBeUndefined();
    expect(finiteNumber('')).toBeUndefined();
    expect(finiteNumber('Infinity')).toBeUndefined();
    expect(finiteNumber('25000')).toBe(25000);
  });
});
