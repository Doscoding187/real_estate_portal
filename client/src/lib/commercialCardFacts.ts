import { money, moneyRange } from '@/lib/commercialMoney';
import type { CommercialFactIcon } from '@/components/property-results/commercialFactIcons';

/** Shared by the Commercial result card and the detail page so both use the same wording. */

export type CommercialCardFact = {
  key: string;
  icon: CommercialFactIcon;
  label: string;
  /** Full wording for the tooltip / accessible name. */
  title?: string;
};

const MAX_HIGHLIGHTS = 3;

function specifications(space: any): any[] {
  return Array.isArray(space?.specifications) ? space.specifications : [];
}

/** A specification that is present and not flagged unknown / unavailable / not applicable. */
function knownSpecification(space: any, code: string): any | null {
  const item = specifications(space).find((entry: any) => entry?.specificationCode === code);
  if (!item) return null;
  if (item.valueState !== undefined && item.valueState !== 'known') return null;
  return item;
}

function knownNumber(space: any, code: string): number | undefined {
  const item = knownSpecification(space, code);
  if (!item || item.numericValue == null) return undefined;
  const value = Number(item.numericValue);
  return Number.isFinite(value) ? value : undefined;
}

function knownYes(space: any, code: string): boolean {
  const item = knownSpecification(space, code);
  return Boolean(item) && (item.booleanValue === 1 || item.booleanValue === true);
}

function buildUseTypeFact(useType: string, label: string): CommercialCardFact {
  const icon: CommercialFactIcon =
    useType === 'industrial_logistics'
      ? 'use_industrial'
      : useType === 'retail'
        ? 'use_retail'
        : 'use_office';
  return { key: 'use', icon, label };
}

const formatNumber = (value: number) => value.toLocaleString('en-ZA');

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Mar 2027" from an ISO date string; undefined when it is not a usable date. */
function shortMonthYear(value: unknown): string | undefined {
  const match = /^(\d{4})-(\d{2})/.exec(String(value ?? ''));
  if (!match) return undefined;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return undefined;
  return `${MONTH_NAMES[month - 1]} ${match[1]}`;
}

/** Short availability wording that always fits the card; full wording goes in the title. */
export function commercialShortAvailability(space: any): string {
  const state = space?.availability?.state;
  if (state === 'available_confirmed') return 'Available now';
  if (state === 'available_upcoming') {
    const when = shortMonthYear(space?.availability?.occupationDate);
    if (when) return `From ${when}`;
  }
  return 'Ask for date';
}

function positiveNumber(value: unknown): number | undefined {
  if (value == null) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/** Lease terms present on the public record, as short chips. Unknown terms are omitted. */
function leaseTermHighlights(space: any): CommercialCardFact[] {
  const terms = space?.leaseTerms;
  if (!terms) return [];
  const found: CommercialCardFact[] = [];
  const minMonths = positiveNumber(terms.minimumLeaseMonths);
  if (minMonths !== undefined) {
    found.push({ key: 'lease_min', icon: 'lease', label: `${formatNumber(minMonths)}-month lease min` });
  }
  const rentFree = positiveNumber(terms.beneficialOccupationDays);
  if (rentFree !== undefined) {
    found.push({
      key: 'rent_free',
      icon: 'fitout',
      label: `${formatNumber(rentFree)} days rent-free fit-out`,
    });
  }
  if (positiveNumber(terms.tenantInstallationAllowanceMinor) !== undefined) {
    found.push({ key: 'fitout_allowance', icon: 'fitout', label: 'Fit-out allowance' });
  }
  const escalation = positiveNumber(terms.annualEscalationPercent);
  if (escalation !== undefined) {
    found.push({
      key: 'escalation',
      icon: 'escalation',
      label: `${formatNumber(Number(escalation.toFixed(2)))}% p.a. escalation`,
    });
  }
  return found;
}

/** Bays per 100 m², one decimal; only when both bays and area are known. */
function parkingRatioHighlight(space: any): CommercialCardFact[] {
  const bays = knownNumber(space, 'parking_bays');
  const area = positiveNumber(space?.space?.rentableAreaM2);
  if (bays === undefined || bays <= 0 || area === undefined) return [];
  const ratio = ((bays / area) * 100).toFixed(1);
  return [{ key: 'parking_ratio', icon: 'parking_ratio', label: `${ratio} bays / 100 m²` }];
}

function specificHighlights(space: any, useType: string): CommercialCardFact[] {
  const found: CommercialCardFact[] = [];
  if (useType === 'industrial_logistics') {
    const docks = knownNumber(space, 'loading_docks');
    if (docks !== undefined && docks > 0) {
      found.push({
        key: 'docks',
        icon: 'docks',
        label: `${formatNumber(docks)} ${docks === 1 ? 'dock' : 'docks'}`,
      });
    }
    const eaves = knownNumber(space, 'eaves_height_m');
    if (eaves !== undefined) {
      found.push({ key: 'eaves', icon: 'eaves', label: `${formatNumber(eaves)} m eaves` });
    }
    const kva = knownNumber(space, 'power_capacity_kva');
    if (kva !== undefined) found.push({ key: 'power', icon: 'power', label: `${formatNumber(kva)} kVA` });
    if (knownYes(space, 'yard_hardstand')) found.push({ key: 'yard', icon: 'yard', label: 'Yard' });
  } else if (useType === 'retail') {
    const frontage = knownSpecification(space, 'frontage_visibility');
    const frontageText = typeof frontage?.textValue === 'string' ? frontage.textValue.trim() : '';
    if (frontageText) found.push({ key: 'frontage', icon: 'frontage', label: frontageText });
    if (knownYes(space, 'extraction_capability')) {
      found.push({ key: 'extraction', icon: 'extraction', label: 'Extraction' });
    }
  } else if (useType !== 'retail') {
    if (knownYes(space, 'backup_power')) {
      found.push({ key: 'backup_power', icon: 'backup_power', label: 'Backup power' });
    }
    if (knownYes(space, 'fibre_connectivity')) {
      found.push({ key: 'fibre', icon: 'fibre', label: 'Fibre' });
    }
  }
  return found;
}

const SPACE_KIND_FACTS: Record<string, [CommercialFactIcon, string]> = {
  office_suite: ['space_office', 'Office suite'],
  warehouse: ['space_warehouse', 'Warehouse'],
  retail_unit: ['space_retail', 'Retail unit'],
  whole_building: ['space_building', 'Whole building'],
  yard: ['space_yard', 'Yard'],
};

const ASSET_KIND_FACTS: Record<string, [CommercialFactIcon, string]> = {
  office_building: ['asset_office', 'Office building'],
  industrial_park: ['asset_industrial', 'Industrial park'],
  retail_centre: ['asset_retail', 'Retail centre'],
  standalone_premises: ['asset_standalone', 'Standalone premises'],
  mixed_use: ['asset_mixed', 'Mixed-use building'],
};

/** Fillers from structured fields every published space has, in priority order. */
function fillerHighlights(space: any): CommercialCardFact[] {
  const found: CommercialCardFact[] = [];
  const spaceKind = SPACE_KIND_FACTS[String(space?.space?.kind ?? '')];
  if (spaceKind) found.push({ key: 'space_kind', icon: spaceKind[0], label: spaceKind[1] });
  const assetKind = ASSET_KIND_FACTS[String(space?.asset?.kind ?? '')];
  if (assetKind) found.push({ key: 'asset_kind', icon: assetKind[0], label: assetKind[1] });
  const mode = space?.pricing?.mode ?? space?.availability?.pricingMode;
  if (mode === 'gross_quote') {
    found.push({ key: 'lease_basis', icon: 'lease_gross', label: 'Gross rental' });
  } else if (mode === 'componentised') {
    found.push({ key: 'lease_basis', icon: 'lease_itemised', label: 'Rent + costs itemised' });
  }
  return found;
}

/**
 * Four fixed short facts (size, use, parking, availability) that always fit on one line, and up
 * to three highlight chips built only from known data, in priority order: use-specific first,
 * then lease terms, then the parking ratio.
 */
export function commercialCardFacts(
  space: any,
  useTypeLabel: string,
): { facts: CommercialCardFact[]; highlights: CommercialCardFact[] } {
  const useType = String(space?.space?.useType ?? '');
  const facts: CommercialCardFact[] = [];
  const area = Number(space?.space?.rentableAreaM2);
  if (Number.isFinite(area) && area > 0) {
    facts.push({ key: 'size', icon: 'size', label: `${formatNumber(area)} m²`, title: 'Rentable area' });
  }
  facts.push({ ...buildUseTypeFact(useType, useTypeLabel), title: `Use: ${useTypeLabel}` });
  const bays = knownNumber(space, 'parking_bays');
  facts.push({
    key: 'parking',
    icon: 'parking',
    label: bays === undefined ? 'Parking TBC' : `${bays} ${bays === 1 ? 'bay' : 'bays'}`,
    title: bays === undefined ? 'Parking to be confirmed' : 'Parking bays',
  });
  facts.push({
    key: 'availability',
    icon: 'availability',
    label: commercialShortAvailability(space),
    title: String(space?.availability?.label ?? '') || undefined,
  });
  const highlights = [
    ...specificHighlights(space, useType),
    ...leaseTermHighlights(space),
    ...parkingRatioHighlight(space),
  ].slice(0, MAX_HIGHLIGHTS);
  // Always aim for a full row: fill from structured fields, skipping repeats of the facts row.
  const seen = new Set([...facts, ...highlights].map(item => item.label.toLowerCase()));
  const fillers = fillerHighlights(space);
  // The public search is lease-only (server-enforced), so "To let" is a true last filler.
  fillers.push({ key: 'transaction', icon: 'transaction', label: 'To let' });
  for (const filler of fillers) {
    if (highlights.length >= MAX_HIGHLIGHTS) break;
    if (seen.has(filler.label.toLowerCase())) continue;
    seen.add(filler.label.toLowerCase());
    highlights.push(filler);
  }
  return { facts, highlights };
}

/**
 * Overlay badge for the image: only the availability, and only when the data backs it
 * ("Available now", or "From Mar 2027" when a future date is known). The use type is in the
 * facts row, so it is not repeated on the photo.
 */
export function commercialCardBadges(space: any): string[] {
  const state = space?.availability?.state;
  if (state === 'available_confirmed') return ['Available now'];
  if (state === 'available_upcoming') {
    const when = shortMonthYear(space?.availability?.occupationDate);
    if (when) return [`From ${when}`];
  }
  return [];
}

/** Number of public image media items. */
export function commercialImageCount(space: any): number {
  return (Array.isArray(space?.media) ? space.media : []).filter(
    (item: any) =>
      item?.mediaType === 'image' && typeof item.url === 'string' && item.url.trim().length > 0,
  ).length;
}

/**
 * Single compact all-in cost line. The full plain-language list of open costs is in `title`.
 * A zero total is never shown as a figure: with nothing costed it reads "to confirm".
 */
export function commercialAllInLine(
  costPassport: any,
  monthlyRentMinor?: number,
): { text: string; unknownNote?: string; muted?: boolean; title: string } | null {
  const min = costPassport?.monthlyMinimumMinor;
  const max = costPassport?.monthlyMaximumMinor;
  const hasFigure = (min != null || max != null) && Number(max ?? min) > 0;
  const codes = Array.isArray(costPassport?.unknownComponentCodes)
    ? costPassport.unknownComponentCodes
    : [];
  const sentence = unresolvedCostsSentence(codes);
  // The all-in figure is only worth a line when it adds known costs on top of the rent.
  const equalsRent =
    hasFigure &&
    monthlyRentMinor !== undefined &&
    Number(min ?? max) === monthlyRentMinor &&
    Number(max ?? min) === monthlyRentMinor;
  if (hasFigure && !equalsRent) {
    const text = `All-in ≈ ${moneyRange(min, max).replace('–', ' – ')} / month`;
    const unknownNote =
      codes.length > 0
        ? `· ${codes.length} ${codes.length === 1 ? 'cost' : 'costs'} to confirm`
        : undefined;
    return { text, unknownNote, title: [text, sentence].filter(Boolean).join('. ') };
  }
  if (codes.length > 0) {
    const text = `${codes.length} other ${codes.length === 1 ? 'cost' : 'costs'} to confirm`;
    return { text, muted: true, title: [text, sentence].filter(Boolean).join('. ') };
  }
  if (equalsRent) return null;
  return { text: 'All-in estimate to confirm', muted: true, title: 'All-in estimate to confirm' };
}

/**
 * Muted card fragment "all-in ≈ R 42 000", only when a monthly all-in figure is known and differs
 * from the rent. Never a cost line on its own, and never "costs to confirm".
 */
export function commercialAllInFragment(
  costPassport: any,
  monthlyRentMinor?: number,
): string | undefined {
  const min = costPassport?.monthlyMinimumMinor;
  const max = costPassport?.monthlyMaximumMinor;
  if ((min == null && max == null) || !(Number(max ?? min) > 0)) return undefined;
  if (
    monthlyRentMinor !== undefined &&
    Number(min ?? max) === monthlyRentMinor &&
    Number(max ?? min) === monthlyRentMinor
  ) {
    return undefined;
  }
  return `all-in ≈ ${moneyRange(min, max).replace('–', ' – ')}`;
}

export type CommercialPriceBlock = {
  primary: string;
  /** Derived figure, VAT note and lease tag, joined; undefined when there is nothing to add. */
  secondary?: string;
  /** The derived figure alone ("≈ R 37 500 / month · 250 m²"), for the card's sub line. */
  derived?: string;
  vatNote?: string;
  leaseTag?: string;
  /** The single card price line: prominent rent plus a muted remainder. */
  line: { rent: string; muted?: string };
};

export function commercialVatNote(vatTreatment: unknown): string | undefined {
  if (vatTreatment === 'excluded') return 'excl. VAT';
  if (vatTreatment === 'included') return 'incl. VAT';
  return undefined;
}

export function commercialLeaseTag(pricingMode: unknown): string | undefined {
  // Only gross quotes are labelled; a componentised quote is not assumed to be a net lease.
  return pricingMode === 'gross_quote' ? 'Gross lease' : undefined;
}

export function commercialPriceBlock(space: any): CommercialPriceBlock {
  const quoted = space?.pricing?.quotedRent;
  const amount = quoted?.amountMinor == null ? NaN : Number(quoted.amountMinor);
  if (!Number.isFinite(amount)) return { primary: 'Rent on request', line: { rent: 'Rent on request' } };
  const area = Number(space?.space?.rentableAreaM2);
  const hasArea = Number.isFinite(area) && area > 0;
  const vatNote = commercialVatNote(space?.pricing?.vatTreatment);
  const leaseTag = commercialLeaseTag(space?.pricing?.mode ?? space?.availability?.pricingMode);
  let primary: string;
  let derived: string | undefined;
  if (quoted.chargeBasis === 'per_m2_month') {
    primary = `${money(amount)} / m²`;
    if (hasArea) derived = `≈ ${money(amount * area)} / month · ${formatNumber(area)} m²`;
  } else {
    primary = `${money(amount)} / month`;
    if (hasArea) derived = `${money(amount / area)} / m²`;
  }
  const secondary = [derived, vatNote, leaseTag].filter(Boolean).join(' · ') || undefined;
  // Card price line: the rent stays prominent, the rest is muted. Area is in the facts row.
  let otherFigure: string | undefined;
  if (hasArea) {
    otherFigure =
      quoted.chargeBasis === 'per_m2_month'
        ? `≈ ${money(amount * area)} / month`
        : `${money(amount / area)} / m²`;
  }
  const muted = [vatNote, otherFigure, leaseTag].filter(Boolean).join(' · ') || undefined;
  return { primary, secondary, derived, vatNote, leaseTag, line: { rent: primary, muted } };
}

const UNRESOLVED_WORDS: Record<string, string> = {
  base_rent: 'base rent',
  gross_rent: 'gross rent',
  operating_costs: 'operating costs',
  rates_recoveries: 'rates recoveries',
  parking: 'parking charges',
  fixed_levies: 'levies',
  utilities: 'utilities',
  security_service: 'security',
  other_recovery: 'other recoveries',
  deposit: 'deposit',
  incentive: 'incentives',
};

/** "Operating costs and rates recoveries still to confirm"; undefined when nothing is open. */
export function unresolvedCostsSentence(codes: unknown): string | undefined {
  const words = (Array.isArray(codes) ? codes : [])
    .map(code => UNRESOLVED_WORDS[String(code)] ?? String(code).replace(/_/g, ' '))
    .filter(Boolean);
  if (!words.length) return undefined;
  const list =
    words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
  return `${list.charAt(0).toUpperCase()}${list.slice(1)} still to confirm`;
}

/** "Estimated occupancy R x – R y / month", or "Estimated occupancy: To confirm". */
export function estimatedOccupancyLine(costPassport: any): string {
  const range = moneyRange(costPassport?.monthlyMinimumMinor, costPassport?.monthlyMaximumMinor);
  if (range === 'To confirm') return 'Estimated occupancy: To confirm';
  return `Estimated occupancy ${range.replace('–', ' – ')} / month`;
}
