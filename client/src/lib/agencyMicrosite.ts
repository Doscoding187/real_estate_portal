import type { CSSProperties } from 'react';
import type {
  AgencyPropertySpecialisationOption,
  AgencyPublicBrandingDto,
  AgencyPublicProfileDto,
  AgencyServiceOption,
  AgencyTeamMemberDto,
} from '../../../server/services/agencyPublicProfileService';
import {
  AGENCY_PROPERTY_SPECIALISATION_DEFINITIONS,
  AGENCY_SERVICE_DEFINITIONS,
} from '@shared/agencyDiscoveryCatalogues';
import { PUBLIC_PROPERTY_TYPES, type PublicPropertyType } from '@shared/property-taxonomy';
import type { PublicPropertyDetailPresentation } from '@shared/public-property-detail-presentation';
import { normalizePublicPropertyCard } from '@/lib/property';
import { PROPERTY_IMAGE_FALLBACK } from '@/lib/mediaUtils';

/* ------------------------------------------------------------------ */
/* Enquiry journeys                                                    */
/* ------------------------------------------------------------------ */

export type AgencyEnquiryIntent = 'general' | 'buying' | 'selling' | 'renting' | 'letting';

export type AgencyPrimaryAction = {
  intent: AgencyEnquiryIntent;
  label: string;
  kind: 'valuation' | 'letting' | 'enquiry';
};

export type AgencyAcquisitionPanel = {
  intent: AgencyEnquiryIntent;
  kicker: string;
  title: string;
  copy: string;
  ctaLabel: string;
};

export type AgencyJourney = {
  intent: AgencyEnquiryIntent;
  title: string;
  description: string;
  actionLabel: string;
  secondaryLabel?: string;
  secondaryHref?: string;
};

type ServiceLike = Pick<AgencyServiceOption, 'key' | 'label'>;

function serviceKeys(services: ReadonlyArray<ServiceLike> | null | undefined): Set<string> {
  return new Set((services ?? []).map(service => service.key));
}

export function agencyOffersValuations(profile: Pick<AgencyPublicProfileDto, 'services'>): boolean {
  return serviceKeys(profile.services).has('property_valuations');
}

export function agencyOffersSales(profile: Pick<AgencyPublicProfileDto, 'services'>): boolean {
  return serviceKeys(profile.services).has('property_sales');
}

export function agencyOffersLettings(profile: Pick<AgencyPublicProfileDto, 'services'>): boolean {
  return serviceKeys(profile.services).has('rentals_and_letting');
}

export function agencyOffersPropertyManagement(
  profile: Pick<AgencyPublicProfileDto, 'services'>,
): boolean {
  const keys = serviceKeys(profile.services);
  return keys.has('property_management') || keys.has('landlord_representation');
}

export function agencyOffersLandlordServices(
  profile: Pick<AgencyPublicProfileDto, 'services'>,
): boolean {
  return agencyOffersLettings(profile) || agencyOffersPropertyManagement(profile);
}

/**
 * Primary conversion action adapts to the services the agency actually
 * declares. It never promises a valuation unless the agency offers one.
 */
export function resolveAgencyPrimaryAction(
  services: ReadonlyArray<ServiceLike> | null | undefined,
): AgencyPrimaryAction {
  const keys = serviceKeys(services);
  if (keys.has('property_valuations')) {
    return { intent: 'selling', label: 'Request a valuation', kind: 'valuation' };
  }
  if (keys.has('property_sales')) {
    return { intent: 'selling', label: 'Discuss selling your property', kind: 'enquiry' };
  }
  if (
    keys.has('rentals_and_letting') ||
    keys.has('property_management') ||
    keys.has('landlord_representation')
  ) {
    return { intent: 'letting', label: 'Let your property', kind: 'letting' };
  }
  return { intent: 'general', label: 'Send an enquiry', kind: 'enquiry' };
}

export function buildSellerAcquisitionPanel(
  profile: Pick<AgencyPublicProfileDto, 'services'>,
): AgencyAcquisitionPanel | null {
  const keys = serviceKeys(profile.services);
  const hasValuations = keys.has('property_valuations');
  const hasSales = keys.has('property_sales');
  if (!hasValuations && !hasSales) return null;
  if (hasValuations) {
    return {
      intent: 'selling',
      kicker: 'For sellers',
      title: 'Find out what your home is worth.',
      copy: 'Request a valuation and get an honest, market-informed view of your home before you decide.',
      ctaLabel: 'Request a valuation',
    };
  }
  return {
    intent: 'selling',
    kicker: 'For sellers',
    title: 'Thinking of selling your property?',
    copy: 'Talk to our sales team about timing, pricing and the right way to bring your property to market.',
    ctaLabel: 'Discuss selling your property',
  };
}

export function buildLandlordAcquisitionPanel(
  profile: Pick<AgencyPublicProfileDto, 'services'>,
): AgencyAcquisitionPanel | null {
  const keys = serviceKeys(profile.services);
  const hasLettings = keys.has('rentals_and_letting');
  const hasManagement = keys.has('property_management') || keys.has('landlord_representation');
  if (!hasLettings && !hasManagement) return null;

  const title = hasManagement ? 'Letting, handled properly.' : 'Letting, made straightforward.';
  const copy =
    hasLettings && hasManagement
      ? 'Tenant sourcing, vetting and full property management — one accountable team from first viewing to lease renewal.'
      : hasLettings
        ? 'Tenant sourcing, vetting and a clear letting process from first viewing to signed lease.'
        : 'Property management for landlords — tenant relationships, inspections, maintenance and compliance handled with care.';
  return {
    intent: 'letting',
    kicker: 'For landlords',
    title,
    copy,
    ctaLabel: 'Arrange a consultation',
  };
}

export function buildAgencyJourneys(
  profile: Pick<AgencyPublicProfileDto, 'services'>,
  propertiesHref: string,
  options: { hasInventory: boolean },
): AgencyJourney[] {
  const hasValuations = agencyOffersValuations(profile);
  const hasLettings = agencyOffersLettings(profile);
  const hasManagement = agencyOffersPropertyManagement(profile);

  return [
    {
      intent: 'selling',
      title: 'Sell your property',
      description: hasValuations
        ? 'Request a market-informed valuation and a clear, honest plan for achieving the best possible price.'
        : 'Talk to us about selling your property, the right timing and your next steps.',
      actionLabel: hasValuations ? 'Request a valuation' : 'Send a selling enquiry',
    },
    {
      intent: 'letting',
      title: 'Let your property',
      description:
        hasLettings && hasManagement
          ? 'Tenant sourcing, vetting and full management — for landlords who value peace of mind.'
          : hasLettings
            ? 'Tenant sourcing, vetting and a clear letting process from first viewing to signed lease.'
            : hasManagement
              ? 'Property management for landlords — tenant relationships, inspections and maintenance handled with care.'
              : 'Talk to us about letting your property and how we can help.',
      actionLabel: 'Arrange a consultation',
    },
    {
      intent: 'buying',
      title: 'Buying a home',
      description: 'Tell us what you are looking for and we will help you take the next step.',
      actionLabel: 'Send a buying enquiry',
      ...(options.hasInventory && {
        secondaryLabel: 'Browse properties',
        secondaryHref: propertiesHref,
      }),
    },
    {
      intent: 'renting',
      title: 'Renting a home',
      description:
        'Looking for a rental? Tell us what you need and we will point you in the right direction.',
      actionLabel: 'Send a renting enquiry',
      ...(options.hasInventory && {
        secondaryLabel: 'View rentals',
        secondaryHref: `${propertiesHref}?listingType=rent`,
      }),
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Branding and accessible colour tokens                               */
/* ------------------------------------------------------------------ */

export const AGENCY_DEFAULT_PRIMARY = '#005CA8';
export const AGENCY_DEFAULT_SECONDARY = '#3B82F6';
export const AGENCY_SURFACE_LIGHT = '#FFFDF9';
/** Darkest light microsite surface; accent text must stay readable on this tint too. */
export const AGENCY_SURFACE_CREAM_DEEP = '#EFE6D6';
export const AGENCY_CREAM_TEXT = '#FFF8EE';
export const AGENCY_INK = '#2B241D';

export type AgencyBrandTokens = {
  primary: string;
  primaryHover: string;
  onPrimary: string;
  primaryText: string;
  secondary: string;
  secondarySoft: string;
  tagline: string | null;
  logoUrl: string | null;
  isBranded: boolean;
};

const HEX_COLOR = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function normalizeHexColor(value?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!HEX_COLOR.test(trimmed)) return null;
  let hex = trimmed.replace('#', '');
  if (hex.length === 3) {
    hex = hex
      .split('')
      .map(char => char + char)
      .join('');
  }
  return `#${hex.toUpperCase()}`;
}

export function hexToRgb(hex: string): [number, number, number] {
  const normalized = normalizeHexColor(hex) ?? AGENCY_DEFAULT_PRIMARY;
  const value = normalized.slice(1);
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
}

export function relativeLuminance(hex: string): number {
  const channels = hexToRgb(hex).map(channel => {
    const srgb = channel / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Mixes `colorB` into `colorA`; weightB=0 returns colorA, weightB=1 returns colorB. */
export function mixHexColors(colorA: string, colorB: string, weightB: number): string {
  const weight = Math.min(1, Math.max(0, weightB));
  const a = hexToRgb(colorA);
  const b = hexToRgb(colorB);
  const mixed = a.map((channel, index) =>
    Math.round(channel * (1 - weight) + b[index] * weight)
      .toString(16)
      .padStart(2, '0'),
  );
  return `#${mixed.join('').toUpperCase()}`;
}

export function pickReadableText(
  background: string,
  candidates: readonly string[] = [AGENCY_CREAM_TEXT, AGENCY_INK],
): string {
  let best = candidates[0];
  let bestRatio = -1;
  for (const candidate of candidates) {
    const ratio = contrastRatio(candidate, background);
    if (ratio > bestRatio) {
      best = candidate;
      bestRatio = ratio;
    }
  }
  return best;
}

function darkenUntilContrast(colour: string, against: string, minimumRatio: number): string {
  let current = colour;
  for (let step = 0; step < 32 && contrastRatio(current, against) < minimumRatio; step += 1) {
    current = mixHexColors(current, '#000000', 0.06);
  }
  return current;
}

/**
 * Resolves enabled agency branding into safe design tokens. Invalid colours
 * fall back to the platform default; any primary colour is adjusted just far
 * enough to keep buttons and accent text at WCAG AA contrast.
 */
export function resolveAgencyBrand(branding?: AgencyPublicBrandingDto | null): AgencyBrandTokens {
  const declaredPrimary = normalizeHexColor(branding?.primaryColor);
  const declaredSecondary = normalizeHexColor(branding?.secondaryColor);
  const basePrimary = declaredPrimary ?? AGENCY_DEFAULT_PRIMARY;

  let primary = basePrimary;
  let onPrimary = pickReadableText(primary, [AGENCY_CREAM_TEXT, AGENCY_INK]);
  if (contrastRatio(onPrimary, primary) < 4.5) {
    primary = darkenUntilContrast(primary, onPrimary, 4.5);
    onPrimary = pickReadableText(primary, [AGENCY_CREAM_TEXT, AGENCY_INK]);
  }

  const primaryText = darkenUntilContrast(basePrimary, AGENCY_SURFACE_CREAM_DEEP, 4.5);
  const primaryHover = mixHexColors(primary, '#000000', 0.14);
  const secondary = declaredSecondary ?? AGENCY_DEFAULT_SECONDARY;
  const secondarySoft = mixHexColors(secondary, '#FFFFFF', 0.86);
  const tagline = branding?.tagline?.trim() || null;
  const logoUrl = branding?.logoUrl?.trim() || null;

  return {
    primary,
    primaryHover,
    onPrimary,
    primaryText,
    secondary,
    secondarySoft,
    tagline,
    logoUrl,
    isBranded: Boolean(declaredPrimary || declaredSecondary || tagline || logoUrl),
  };
}

export type AgencyBrandStyle = CSSProperties & Record<`--ams-${string}`, string>;

export function agencyBrandStyle(tokens: AgencyBrandTokens): AgencyBrandStyle {
  return {
    '--ams-brand': tokens.primary,
    '--ams-brand-hover': tokens.primaryHover,
    '--ams-brand-on': tokens.onPrimary,
    '--ams-brand-text': tokens.primaryText,
    '--ams-secondary': tokens.secondary,
    '--ams-brand-soft': tokens.secondarySoft,
  };
}

/* ------------------------------------------------------------------ */
/* Services, specialisations and customers                             */
/* ------------------------------------------------------------------ */

const SERVICE_DESCRIPTION_BY_KEY = new Map(
  AGENCY_SERVICE_DEFINITIONS.map(definition => [definition.key, definition.description]),
);

export function agencyServiceDescription(key: string): string {
  return (
    SERVICE_DESCRIPTION_BY_KEY.get(key as (typeof AGENCY_SERVICE_DEFINITIONS)[number]['key']) ?? ''
  );
}

export const PORTFOLIO_TYPE_LABELS: Record<string, string> = {
  house: 'Houses',
  apartment: 'Apartments',
  townhouse: 'Townhouses',
  cluster_home: 'Cluster homes',
  farm: 'Farms',
  plot: 'Land & plots',
  commercial: 'Commercial',
  villa: 'Villas',
  shared_living: 'Shared living',
};

export type AgencyPropertyTypeFilter = { value: PublicPropertyType | ''; label: string };

const BASE_PROPERTY_TYPE_FILTERS: PublicPropertyType[] = ['house', 'apartment', 'townhouse'];

/**
 * Property-type filters supported by the canonical public taxonomy. Additional
 * canonical types are offered only where the agency declares a matching
 * specialisation, keeping the filter row relevant and honest.
 */
export function agencyPropertyTypeFilters(
  profile: Pick<AgencyPublicProfileDto, 'propertySpecialisations'> | null | undefined,
): AgencyPropertyTypeFilter[] {
  const values: PublicPropertyType[] = [...BASE_PROPERTY_TYPE_FILTERS];
  const specialisations: ReadonlyArray<AgencyPropertySpecialisationOption> =
    profile?.propertySpecialisations ?? [];
  for (const specialisation of specialisations) {
    const definition = AGENCY_PROPERTY_SPECIALISATION_DEFINITIONS.find(
      item => item.key === specialisation.key,
    );
    for (const type of definition?.canonicalPropertyTypes ?? []) {
      if (
        (type === 'cluster_home' || type === 'farm' || type === 'plot' || type === 'commercial') &&
        !values.includes(type)
      ) {
        values.push(type);
      }
    }
  }
  const displayOrder: PublicPropertyType[] = [
    'house',
    'apartment',
    'townhouse',
    'cluster_home',
    'farm',
    'plot',
    'commercial',
    'villa',
    'shared_living',
  ];
  values.sort((a, b) => displayOrder.indexOf(a) - displayOrder.indexOf(b));
  return [
    { value: '', label: 'All homes' },
    ...values.map(value => ({ value, label: PORTFOLIO_TYPE_LABELS[value] ?? value })),
  ];
}

export const TEAM_ROLE_LABELS: Record<string, string> = {
  agent: 'Property Practitioner',
  principal_agent: 'Principal Property Practitioner',
  broker: 'Property Broker',
};

export function teamMemberName(
  member: Pick<AgencyTeamMemberDto, 'firstName' | 'lastName' | 'displayName'>,
): string {
  return (
    member.displayName?.trim() ||
    `${member.firstName ?? ''} ${member.lastName ?? ''}`.trim() ||
    'Property practitioner'
  );
}

export function teamMemberInitials(
  member: Pick<AgencyTeamMemberDto, 'firstName' | 'lastName' | 'displayName'>,
): string {
  const name = teamMemberName(member).split(/\s+/).filter(Boolean);
  if (name.length === 0) return 'A';
  return `${name[0]?.charAt(0) ?? ''}${name.length > 1 ? name[name.length - 1].charAt(0) : ''}`.toUpperCase();
}

export function teamRoleLabel(role: string | null | undefined): string {
  return TEAM_ROLE_LABELS[role ?? ''] ?? 'Property Practitioner';
}

export function memberAreaShortLabels(member: AgencyTeamMemberDto, limit = 2): string[] {
  return (member.areasServed ?? [])
    .map(area => area.label.split(',')[0]?.trim())
    .filter((label): label is string => Boolean(label))
    .slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* Inventory presentation                                              */
/* ------------------------------------------------------------------ */

export interface AgencyInventoryCardInput extends Record<string, unknown> {
  id: number;
  title: string;
  listingType?: string | null;
  propertyType?: string | null;
  price?: number | string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  area?: number | null;
  canonicalPlaceId?: string | null;
  suburb?: string | null;
  city?: string | null;
  location?: string | null;
  images?: Array<{ url: string; isPrimary?: number; displayOrder?: number }>;
  detailPresentation?: PublicPropertyDetailPresentation;
}

export interface AgencyCardData {
  id: string;
  propertyId: number | null;
  href: string;
  title: string;
  priceLabel: string;
  image: string;
  metaParts: string[];
  listingLabel: string;
  listingType: 'sale' | 'rent';
  propertyType: string | null;
  canonicalPlaceId: string | null;
  locationLabel: string;
}

export function agencyCardData(
  card: AgencyInventoryCardInput,
  fallbackLocation?: string,
): AgencyCardData {
  const normalized = normalizePublicPropertyCard({
    ...card,
    ...(card.listingType === 'rent'
      ? { monthlyRent: card.price ?? undefined }
      : { askingPrice: card.price ?? undefined }),
  });
  const detail = card.detailPresentation;
  const locationLabel =
    detail?.location?.label ||
    normalized.location ||
    [normalized.suburb, normalized.city].filter(Boolean).join(', ') ||
    fallbackLocation ||
    '';
  const metaParts: string[] = [];
  if (locationLabel) metaParts.push(locationLabel);
  if (normalized.bedrooms) {
    metaParts.push(`${normalized.bedrooms} bed${normalized.bedrooms === 1 ? '' : 's'}`);
  }
  if (normalized.bathrooms) {
    metaParts.push(`${normalized.bathrooms} bath${normalized.bathrooms === 1 ? '' : 's'}`);
  }
  if (normalized.area) metaParts.push(`${normalized.area} m²`);
  const priceLabel =
    normalized.priceLabel || (normalized.price ? String(normalized.price) : 'Price on request');
  const listingType = normalized.listingType === 'rent' ? 'rent' : 'sale';

  return {
    id: normalized.id,
    propertyId: normalized.propertyId ?? null,
    href: normalized.href,
    title: normalized.title,
    priceLabel,
    image: normalized.image || PROPERTY_IMAGE_FALLBACK,
    metaParts,
    listingLabel: listingType === 'rent' ? 'To rent' : 'For sale',
    listingType,
    propertyType: normalized.propertyType ?? null,
    canonicalPlaceId:
      typeof card.canonicalPlaceId === 'string' && card.canonicalPlaceId.trim()
        ? card.canonicalPlaceId.trim()
        : null,
    locationLabel,
  };
}

/* ------------------------------------------------------------------ */
/* Routes and copy helpers                                             */
/* ------------------------------------------------------------------ */

export function agencyMicrositeHref(slug: string): string {
  return `/agencies/${encodeURIComponent(slug)}`;
}

export function agencyMicrositePropertiesHref(slug: string): string {
  return `/agencies/${encodeURIComponent(slug)}/properties`;
}

export type AgencyMicrositePreviewState = 'live' | 'populated' | 'sparse' | 'empty';

/** Keeps dev-only preview fixtures reachable while navigating inside the preview. */
export function withPreviewQuery(href: string, previewState: AgencyMicrositePreviewState): string {
  if (previewState === 'live') return href;
  const hashIndex = href.indexOf('#');
  const hash = hashIndex >= 0 ? href.slice(hashIndex) : '';
  const withoutHash = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
  const [base, query = ''] = withoutHash.split('?');
  const params = new URLSearchParams(query);
  params.set('preview', previewState);
  return `${base}?${params.toString()}${hash}`;
}

export type AgencyPropertiesQueryState = {
  listingType: 'all' | 'sale' | 'rent';
  canonicalPlaceId: string;
  propertyType: PublicPropertyType | '';
  sort: 'newest' | 'oldest';
};

export function parseAgencyPropertiesQuery(search: string): AgencyPropertiesQueryState {
  const params = new URLSearchParams(search);
  const listingTypeParam = params.get('listingType');
  const propertyTypeParam = params.get('propertyType');
  return {
    listingType:
      listingTypeParam === 'sale' || listingTypeParam === 'rent' ? listingTypeParam : 'all',
    canonicalPlaceId: params.get('canonicalPlaceId')?.trim() || '',
    propertyType:
      propertyTypeParam && (PUBLIC_PROPERTY_TYPES as readonly string[]).includes(propertyTypeParam)
        ? (propertyTypeParam as PublicPropertyType)
        : '',
    sort: params.get('sort') === 'oldest' ? 'oldest' : 'newest',
  };
}

export function shortAreaName(label: string): string {
  return label.split(',')[0]?.trim() || label;
}

export function areaTypeLabel(type: string | null | undefined): string {
  if (type === 'suburb') return 'Suburb';
  if (type === 'city') return 'City';
  if (type === 'province') return 'Province';
  return 'Area';
}

export function coverageSourceCopy(
  profile: Pick<AgencyPublicProfileDto, 'name' | 'coverageSource'>,
): { note: string; empty: string; listLabel: string } {
  if (profile.coverageSource === 'agency_declared') {
    return {
      note: `These service areas are declared by ${profile.name}. They are self-declared coverage and not independently verified branches or credentials.`,
      empty:
        'This agency has declared no service areas. Team-derived coverage is not used while agency-declared coverage is configured.',
      listLabel: 'Agency-declared service areas',
    };
  }
  return {
    note: `Based on the areas listed by agents who currently belong to ${profile.name}. This is a team-derived fallback because the agency has not configured declared service areas.`,
    empty: `No current listed agents have public service areas for ${profile.name} yet.`,
    listLabel: 'Areas covered by listed agents',
  };
}

export function partnershipYear(joinedAt: string | null | undefined): number | null {
  if (!joinedAt) return null;
  const date = new Date(joinedAt);
  if (Number.isNaN(date.getTime())) return null;
  return date.getFullYear();
}

export function splitAgencyDescription(description?: string | null): {
  heroCopy: string | null;
  storyParagraphs: string[];
} {
  const paragraphs = (description ?? '')
    .split(/\n+/)
    .map(paragraph => paragraph.trim())
    .filter(Boolean);
  if (paragraphs.length === 0) return { heroCopy: null, storyParagraphs: [] };
  const first = paragraphs[0];
  const heroCopy = firstSentence(first, 260);
  // Only lift the opening line into the hero when it fully represents the
  // first paragraph and more story paragraphs remain, so nothing is repeated.
  if (paragraphs.length > 1 && heroCopy === first) {
    return { heroCopy, storyParagraphs: paragraphs.slice(1) };
  }
  return { heroCopy: null, storyParagraphs: paragraphs };
}

export function firstSentence(text: string, maxLength = 240): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const match = clean.match(/^(.+?[.!?])(\s|$)/);
  const sentence = match ? match[1] : clean;
  if (sentence.length <= maxLength) return sentence;
  return `${sentence.slice(0, maxLength).replace(/\s+\S*$/, '')}…`;
}
