import { money, moneyRange } from '@/lib/commercialMoney';
import type { CommercialFactIcon } from '@/components/property-results/commercialFactIcons';

/** Shared by the Commercial result card and the detail page so both use the same wording. */

export type CommercialCardFact = { key: string; icon: CommercialFactIcon; label: string };

const MAX_HIGHLIGHTS = 2;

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

function specificHighlights(space: any, useType: string): CommercialCardFact[] {
  const found: CommercialCardFact[] = [];
  if (useType === 'industrial_logistics') {
    const docks = knownNumber(space, 'loading_docks');
    // Loading docks are always shown for industrial space.
    found.push({
      key: 'docks',
      icon: 'docks',
      label:
        docks === undefined
          ? 'Docks to confirm'
          : docks === 0
            ? 'No docks'
            : `${formatNumber(docks)} ${docks === 1 ? 'dock' : 'docks'}`,
    });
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
    if (knownYes(space, 'backup_power')) {
      found.push({ key: 'backup_power', icon: 'backup_power', label: 'Backup power' });
    }
  } else {
    if (knownYes(space, 'backup_power')) {
      found.push({ key: 'backup_power', icon: 'backup_power', label: 'Backup power' });
    }
    if (knownYes(space, 'fibre_connectivity')) {
      found.push({ key: 'fibre', icon: 'fibre', label: 'Fibre' });
    }
  }
  return found;
}

/**
 * Facts in priority order: size, use type, parking, availability, then up to two use-specific
 * highlights. `more` counts known highlights that did not fit, for a "+N more" marker.
 */
export function commercialCardFacts(
  space: any,
  useTypeLabel: string,
): { facts: CommercialCardFact[]; more: number } {
  const useType = String(space?.space?.useType ?? '');
  const facts: CommercialCardFact[] = [];
  const area = Number(space?.space?.rentableAreaM2);
  if (Number.isFinite(area) && area > 0) {
    facts.push({ key: 'size', icon: 'size', label: `${formatNumber(area)} m²` });
  }
  facts.push(buildUseTypeFact(useType, useTypeLabel));
  const bays = knownNumber(space, 'parking_bays');
  facts.push({
    key: 'parking',
    icon: 'parking',
    label: bays === undefined ? 'Parking to confirm' : `${bays} ${bays === 1 ? 'bay' : 'bays'}`,
  });
  facts.push({
    key: 'availability',
    icon: 'availability',
    label: String(space?.availability?.label ?? ''),
  });
  const highlights = specificHighlights(space, useType);
  facts.push(...highlights.slice(0, MAX_HIGHLIGHTS));
  return { facts, more: Math.max(0, highlights.length - MAX_HIGHLIGHTS) };
}

export type CommercialPriceBlock = {
  primary: string;
  /** Derived figure, VAT note and lease tag, joined; undefined when there is nothing to add. */
  secondary?: string;
  vatNote?: string;
  leaseTag?: string;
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
  if (!Number.isFinite(amount)) return { primary: 'Rent on request' };
  const area = Number(space?.space?.rentableAreaM2);
  const hasArea = Number.isFinite(area) && area > 0;
  const vatNote = commercialVatNote(space?.pricing?.vatTreatment);
  const leaseTag = commercialLeaseTag(space?.pricing?.mode ?? space?.availability?.pricingMode);
  let primary: string;
  let derived: string | undefined;
  if (quoted.chargeBasis === 'per_m2_month') {
    primary = `${money(amount)} / m²`;
    if (hasArea) derived = `≈ ${money(amount * area)} / month for ${formatNumber(area)} m²`;
  } else {
    primary = `${money(amount)} / month`;
    if (hasArea) derived = `${money(amount / area)} / m²`;
  }
  const secondary = [derived, vatNote, leaseTag].filter(Boolean).join(' · ') || undefined;
  return { primary, secondary, vatNote, leaseTag };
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
