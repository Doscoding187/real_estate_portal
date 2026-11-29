import { describe, expect, it } from 'vitest';
import {
  commercialCardFacts,
  commercialPriceBlock,
  estimatedOccupancyLine,
  unresolvedCostsSentence,
} from './commercialCardFacts';

const flat = (text?: string) => (text ?? '').replace(/\s/g, ' ');

const space = (overrides: any = {}) => ({
  space: { useType: 'office', rentableAreaM2: '250' },
  availability: { label: 'Available now' },
  pricing: { mode: 'componentised', vatTreatment: 'excluded', quotedRent: null },
  specifications: [],
  ...overrides,
});

describe('commercialPriceBlock', () => {
  it('shows a per m2 quote with the monthly total, VAT note and lease tag', () => {
    const block = commercialPriceBlock(
      space({
        pricing: {
          mode: 'gross_quote',
          vatTreatment: 'excluded',
          quotedRent: { amountMinor: 15_000, chargeBasis: 'per_m2_month' },
        },
      }),
    );
    expect(flat(block.primary)).toBe('R 150 / m²');
    expect(flat(block.secondary)).toBe('≈ R 37 500 / month for 250 m² · excl. VAT · Gross lease');
  });

  it('shows a monthly quote with the derived rate per m2 and incl. VAT', () => {
    const block = commercialPriceBlock(
      space({
        pricing: {
          vatTreatment: 'included',
          quotedRent: { amountMinor: 3_750_000, chargeBasis: 'fixed_monthly' },
        },
      }),
    );
    expect(flat(block.primary)).toBe('R 37 500 / month');
    expect(flat(block.secondary)).toBe('R 150 / m² · incl. VAT');
  });

  it('omits derived figures when the area is unknown and the VAT note when unknown', () => {
    const block = commercialPriceBlock(
      space({
        space: { useType: 'office', rentableAreaM2: null },
        pricing: {
          vatTreatment: 'unknown',
          quotedRent: { amountMinor: 15_000, chargeBasis: 'per_m2_month' },
        },
      }),
    );
    expect(flat(block.primary)).toBe('R 150 / m²');
    expect(block.secondary).toBeUndefined();
  });

  it('says rent on request without inventing numbers', () => {
    const block = commercialPriceBlock(space());
    expect(block).toEqual({ primary: 'Rent on request' });
  });
});

describe('commercialCardFacts', () => {
  const spec = (code: string, extra: any) => ({
    specificationCode: code,
    valueState: 'known',
    ...extra,
  });

  it('orders size, use, parking, availability for an office with highlights', () => {
    const { facts } = commercialCardFacts(
      space({
        specifications: [
          spec('parking_bays', { numericValue: 6 }),
          spec('backup_power', { booleanValue: 1 }),
          spec('fibre_connectivity', { booleanValue: 1 }),
        ],
      }),
      'Office',
    );
    expect(facts.map(fact => fact.key)).toEqual([
      'size',
      'use',
      'parking',
      'availability',
      'backup_power',
      'fibre',
    ]);
    expect(facts[0].icon).toBe('size');
    expect(facts[1].icon).toBe('use_office');
    expect(facts[2].label).toBe('6 bays');
  });

  it('always shows docks for industrial and "Docks to confirm" when unknown', () => {
    const { facts } = commercialCardFacts(
      space({ space: { useType: 'industrial_logistics', rentableAreaM2: '1200' } }),
      'Industrial & logistics',
    );
    expect(facts.find(fact => fact.key === 'docks')?.label).toBe('Docks to confirm');
    expect(facts.find(fact => fact.key === 'parking')?.label).toBe('Parking to confirm');
    expect(facts[1].icon).toBe('use_industrial');
    // Unknown non-dock highlights are hidden.
    expect(facts.map(fact => fact.key)).not.toContain('eaves');
  });

  it('shows known industrial values and counts highlights that did not fit', () => {
    const { facts, more } = commercialCardFacts(
      space({
        space: { useType: 'industrial_logistics', rentableAreaM2: '1200' },
        specifications: [
          spec('loading_docks', { numericValue: 4 }),
          spec('eaves_height_m', { numericValue: 9 }),
          spec('power_capacity_kva', { numericValue: 500 }),
        ],
      }),
      'Industrial & logistics',
    );
    expect(facts.slice(-2).map(fact => fact.label)).toEqual(['4 docks', '9 m eaves']);
    expect(more).toBe(1);
  });

  it('uses retail highlights only when known', () => {
    const { facts } = commercialCardFacts(
      space({
        space: { useType: 'retail', rentableAreaM2: '90' },
        specifications: [
          spec('extraction_capability', { booleanValue: 1 }),
          { specificationCode: 'backup_power', valueState: 'unknown', booleanValue: null },
        ],
      }),
      'Retail',
    );
    expect(facts[1].icon).toBe('use_retail');
    expect(facts.map(fact => fact.key)).toContain('extraction');
    expect(facts.map(fact => fact.key)).not.toContain('backup_power');
  });
});

describe('occupancy and unresolved wording', () => {
  it('formats a range, a single figure and to confirm', () => {
    expect(
      flat(estimatedOccupancyLine({ monthlyMinimumMinor: 5_000_000, monthlyMaximumMinor: 6_000_000 })),
    ).toBe('Estimated occupancy R 50 000 – R 60 000 / month');
    expect(
      flat(estimatedOccupancyLine({ monthlyMinimumMinor: 5_000_000, monthlyMaximumMinor: 5_000_000 })),
    ).toBe('Estimated occupancy R 50 000 / month');
    expect(estimatedOccupancyLine({})).toBe('Estimated occupancy: To confirm');
  });

  it('turns cost codes into plain words, never raw codes', () => {
    expect(unresolvedCostsSentence(['operating_costs', 'rates_recoveries'])).toBe(
      'Operating costs and rates recoveries still to confirm',
    );
    expect(unresolvedCostsSentence([])).toBeUndefined();
  });
});
