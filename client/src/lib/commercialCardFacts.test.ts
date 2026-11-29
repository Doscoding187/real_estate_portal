import { describe, expect, it } from 'vitest';
import {
  commercialAllInFragment,
  commercialAllInLine,
  commercialCardBadges,
  commercialCardFacts,
  commercialImageCount,
  commercialShortAvailability,
  commercialPriceBlock,
  estimatedOccupancyLine,
  unresolvedCostsSentence,
} from './commercialCardFacts';

const flat = (text?: string) => (text ?? '').replace(/\s/g, ' ');

const space = (overrides: any = {}) => ({
  space: { useType: 'office', rentableAreaM2: '250' },
  availability: { state: 'available_confirmed', label: 'Available — confirmed' },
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
    expect(flat(block.derived)).toBe('≈ R 37 500 / month · 250 m²');
    expect(block.vatNote).toBe('excl. VAT');
    expect(block.leaseTag).toBe('Gross lease');
    expect(flat(block.secondary)).toBe('≈ R 37 500 / month · 250 m² · excl. VAT · Gross lease');
    expect(flat(block.line.rent)).toBe('R 150 / m²');
    expect(flat(block.line.muted)).toBe('excl. VAT · ≈ R 37 500 / month · Gross lease');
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
    expect(flat(block.line.rent)).toBe('R 37 500 / month');
    expect(flat(block.line.muted)).toBe('incl. VAT · R 150 / m²');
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
    expect(block).toEqual({ primary: 'Rent on request', line: { rent: 'Rent on request' } });
  });
});

describe('commercialCardFacts', () => {
  const spec = (code: string, extra: any) => ({
    specificationCode: code,
    valueState: 'known',
    ...extra,
  });

  it('always returns the four fixed facts with short labels and no em-dash', () => {
    const { facts } = commercialCardFacts(
      space({ specifications: [spec('parking_bays', { numericValue: 12 })] }),
      'Office',
    );
    expect(facts.map(fact => fact.key)).toEqual(['size', 'use', 'parking', 'availability']);
    expect(facts.map(fact => fact.label)).toEqual(['250 m²', 'Office', '12 bays', 'Available now']);
    expect(facts[0].icon).toBe('size');
    expect(facts[1].icon).toBe('use_office');
    for (const fact of facts) expect(fact.label).not.toContain('—');
  });

  it('uses short availability wording for now, a date, and unknown', () => {
    const labelFor = (availability: any) =>
      commercialCardFacts(space({ availability }), 'Office').facts[3];
    const now = labelFor({ state: 'available_confirmed', label: 'Available — confirmed' });
    expect(now.label).toBe('Available now');
    expect(now.title).toBe('Available — confirmed');
    expect(
      labelFor({ state: 'available_upcoming', occupationDate: '2027-03-01', label: 'Available from' })
        .label,
    ).toBe('From Mar 2027');
    expect(labelFor({ state: 'available_upcoming', occupationDate: null }).label).toBe('Ask for date');
    expect(labelFor({ state: 'needs_reconfirmation' }).label).toBe('Ask for date');
    expect(commercialShortAvailability({})).toBe('Ask for date');
  });

  it('says "Parking TBC" for unknown parking and singular bay for one', () => {
    expect(commercialCardFacts(space(), 'Office').facts[2].label).toBe('Parking TBC');
    expect(
      commercialCardFacts(space({ specifications: [spec('parking_bays', { numericValue: 1 })] }), 'Office')
        .facts[2].label,
    ).toBe('1 bay');
  });

  it('fills the row from structured fields when no specs are known (walk fixture)', () => {
    const { highlights } = commercialCardFacts(
      space({
        space: { useType: 'office', rentableAreaM2: '250', kind: 'office_suite' },
        asset: { kind: 'office_building' },
      }),
      'Office',
    );
    expect(highlights.map(item => item.label)).toEqual([
      'Office suite',
      'Office building',
      'Rent + costs itemised',
    ]);
    expect(
      commercialCardFacts(
        space({
          space: { useType: 'office', rentableAreaM2: '250', kind: 'office_suite' },
          asset: { kind: 'office_building' },
          pricing: { mode: 'gross_quote', quotedRent: null },
        }),
        'Office',
      ).highlights.map(item => item.label),
    ).toEqual(['Office suite', 'Office building', 'Gross rental']);
  });

  it('skips other kinds and tops up with To let; real highlights stay first', () => {
    const { highlights } = commercialCardFacts(
      space({
        space: { useType: 'industrial_logistics', rentableAreaM2: '1200', kind: 'other' },
        asset: { kind: 'other' },
        pricing: { mode: 'unknown', quotedRent: null },
        specifications: [spec('loading_docks', { numericValue: 2 })],
      }),
      'Industrial & logistics',
    );
    expect(highlights.map(item => item.label)).toEqual(['2 docks', 'To let']);
    const mixed = commercialCardFacts(
      space({
        space: { useType: 'office', rentableAreaM2: '250', kind: 'office_suite' },
        asset: { kind: 'mixed_use' },
        specifications: [spec('backup_power', { booleanValue: 1 })],
      }),
      'Office',
    ).highlights;
    expect(mixed.map(item => item.label)).toEqual(['Backup power', 'Office suite', 'Mixed-use building']);
  });

  it('puts industrial highlights first, caps at three, and omits unknown values', () => {
    const { highlights } = commercialCardFacts(
      space({
        space: { useType: 'industrial_logistics', rentableAreaM2: '1200' },
        specifications: [
          spec('loading_docks', { numericValue: 4 }),
          spec('eaves_height_m', { numericValue: 9 }),
          spec('power_capacity_kva', { numericValue: 500 }),
          { specificationCode: 'yard_hardstand', valueState: 'unknown', booleanValue: null },
        ],
        leaseTerms: { minimumLeaseMonths: 12 },
      }),
      'Industrial & logistics',
    );
    expect(highlights.map(item => item.label)).toEqual(['4 docks', '9 m eaves', '500 kVA']);
  });

  it('shows office backup power and fibre only when known', () => {
    const { highlights } = commercialCardFacts(
      space({
        specifications: [
          spec('backup_power', { booleanValue: 1 }),
          { specificationCode: 'fibre_connectivity', valueState: 'unknown', booleanValue: null },
        ],
      }),
      'Office',
    );
    expect(highlights.map(item => item.key).slice(0, 1)).toEqual(['backup_power']);
    expect(highlights.map(item => item.key)).not.toContain('fibre');
  });

  it('uses retail highlights only when known', () => {
    const { facts, highlights } = commercialCardFacts(
      space({
        space: { useType: 'retail', rentableAreaM2: '90' },
        specifications: [
          spec('extraction_capability', { booleanValue: 1 }),
          spec('frontage_visibility', { textValue: 'High street frontage' }),
          { specificationCode: 'backup_power', valueState: 'unknown', booleanValue: null },
        ],
      }),
      'Retail',
    );
    expect(facts[1].icon).toBe('use_retail');
    expect(highlights.map(item => item.key).slice(0, 2)).toEqual(['frontage', 'extraction']);
  });

  it('builds lease-term chips only for terms present, after use-specific highlights', () => {
    const { highlights } = commercialCardFacts(
      space({
        specifications: [spec('backup_power', { booleanValue: 1 })],
        leaseTerms: {
          minimumLeaseMonths: 12,
          beneficialOccupationDays: 30,
          tenantInstallationAllowanceMinor: 500_000,
          annualEscalationPercent: 8,
        },
      }),
      'Office',
    );
    expect(highlights.map(item => item.label)).toEqual([
      'Backup power',
      '12-month lease min',
      '30 days rent-free fit-out',
    ]);
    const all = commercialCardFacts(
      space({
        leaseTerms: {
          minimumLeaseMonths: null,
          beneficialOccupationDays: null,
          tenantInstallationAllowanceMinor: 500_000,
          annualEscalationPercent: 8,
        },
      }),
      'Office',
    ).highlights;
    expect(all.map(item => item.label).slice(0, 2)).toEqual([
      'Fit-out allowance',
      '8% p.a. escalation',
    ]);
    expect(all).toHaveLength(3);
    expect(
      commercialCardFacts(space({ leaseTerms: null }), 'Office').highlights.map(item => item.key),
    ).toEqual(['lease_basis', 'transaction']);
  });

  it('computes the parking ratio per 100 m2 only when bays and area are known', () => {
    const withBays = commercialCardFacts(
      space({
        space: { useType: 'office', rentableAreaM2: '250' },
        specifications: [spec('parking_bays', { numericValue: 12 })],
      }),
      'Office',
    ).highlights;
    expect(withBays.map(item => item.label)[0]).toBe('4.8 bays / 100 m²');
    expect(commercialCardFacts(space(), 'Office').highlights.map(item => item.label)).not.toContain(
      '4.8 bays / 100 m²',
    );
  });
});

describe('commercialCardBadges and commercialImageCount', () => {
  it('has no use-type badge; availability only when the data says so', () => {
    expect(commercialCardBadges({ availability: { state: 'available_confirmed' } })).toEqual([
      'Available now',
    ]);
    expect(
      commercialCardBadges({
        availability: { state: 'available_upcoming', occupationDate: '2027-03-01' },
      }),
    ).toEqual(['From Mar 2027']);
    expect(commercialCardBadges({ availability: { state: 'available_upcoming' } })).toEqual([]);
    expect(commercialCardBadges({ availability: { state: 'under_offer' } })).toEqual([]);
  });

  it('counts only usable image media', () => {
    expect(
      commercialImageCount({
        media: [
          { mediaType: 'image', url: '/a.jpg' },
          { mediaType: 'image', url: ' ' },
          { mediaType: 'floorplan', url: '/b.pdf' },
          { mediaType: 'image', url: '/c.jpg' },
        ],
      }),
    ).toBe(2);
    expect(commercialImageCount({})).toBe(0);
  });
});

describe('commercialAllInFragment', () => {
  it('returns the muted all-in fragment only when the figure differs from the rent', () => {
    const passport = { monthlyMinimumMinor: 4_200_000, monthlyMaximumMinor: 4_200_000 };
    expect(flat(commercialAllInFragment(passport, 3_750_000))).toBe('all-in ≈ R 42 000');
    expect(commercialAllInFragment(passport, 4_200_000)).toBeUndefined();
  });

  it('never returns a fragment for unknown or zero totals, or for open costs alone', () => {
    expect(commercialAllInFragment({}, 100)).toBeUndefined();
    expect(
      commercialAllInFragment({ monthlyMinimumMinor: 0, monthlyMaximumMinor: 0 }, 100),
    ).toBeUndefined();
    expect(commercialAllInFragment({ unknownComponentCodes: ['utilities'] }, 100)).toBeUndefined();
  });
});

describe('commercialAllInLine', () => {
  it('shows the all-in figure only when it differs from the rent, with the unknown-cost count', () => {
    const line = commercialAllInLine(
      {
        monthlyMinimumMinor: 4_200_000,
        monthlyMaximumMinor: 4_200_000,
        unknownComponentCodes: ['operating_costs', 'rates_recoveries'],
      },
      3_750_000,
    );
    expect(flat(line?.text)).toBe('All-in ≈ R 42 000 / month');
    expect(line?.unknownNote).toBe('· 2 costs to confirm');
    expect(line?.muted).toBeUndefined();
    expect(line?.title).toContain('Operating costs and rates recoveries still to confirm');
  });

  it('shows a range and singular cost wording', () => {
    const line = commercialAllInLine(
      {
        monthlyMinimumMinor: 5_000_000,
        monthlyMaximumMinor: 6_000_000,
        unknownComponentCodes: ['deposit'],
      },
      3_750_000,
    );
    expect(flat(line?.text)).toBe('All-in ≈ R 50 000 – R 60 000 / month');
    expect(line?.unknownNote).toBe('· 1 cost to confirm');
  });

  it('shows only "N other costs to confirm" (muted) when all-in equals the rent', () => {
    const line = commercialAllInLine(
      {
        monthlyMinimumMinor: 3_750_000,
        monthlyMaximumMinor: 3_750_000,
        unknownComponentCodes: ['operating_costs', 'rates_recoveries'],
      },
      3_750_000,
    );
    expect(line?.text).toBe('2 other costs to confirm');
    expect(line?.muted).toBe(true);
    expect(line?.unknownNote).toBeUndefined();
    expect(
      commercialAllInLine(
        { monthlyMinimumMinor: 1, monthlyMaximumMinor: 1, unknownComponentCodes: ['deposit'] },
        1,
      )?.text,
    ).toBe('1 other cost to confirm');
  });

  it('shows no line when all-in equals the rent and nothing is open', () => {
    expect(
      commercialAllInLine(
        { monthlyMinimumMinor: 3_750_000, monthlyMaximumMinor: 3_750_000, unknownComponentCodes: [] },
        3_750_000,
      ),
    ).toBeNull();
  });

  it('shows only the open-cost count when the all-in figure is unknown, never R 0', () => {
    expect(commercialAllInLine({ unknownComponentCodes: ['deposit', 'utilities'] })?.text).toBe(
      '2 other costs to confirm',
    );
    expect(commercialAllInLine({})?.text).toBe('All-in estimate to confirm');
    expect(
      commercialAllInLine({ monthlyMinimumMinor: 0, monthlyMaximumMinor: 0, unknownComponentCodes: [] })
        ?.text,
    ).toBe('All-in estimate to confirm');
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
