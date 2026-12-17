import type { CanonicalPropertyType } from './property-taxonomy';

/**
 * Bounded, self-declared agency service and property-specialisation catalogues
 * for public agency discovery. These are product classifications declared by
 * an agency; they are not independently verified credentials.
 *
 * Property specialisations map to the canonical property taxonomy where a
 * canonical physical property type exists instead of introducing a competing
 * property-type vocabulary.
 */
export const AGENCY_SERVICE_KEYS = [
  'property_sales',
  'rentals_and_letting',
  'property_management',
  'property_valuations',
  'buyer_representation',
  'landlord_representation',
] as const;

export type AgencyServiceKey = (typeof AGENCY_SERVICE_KEYS)[number];

export const AGENCY_SERVICE_DEFINITIONS: ReadonlyArray<{
  key: AgencyServiceKey;
  label: string;
  description: string;
}> = [
  {
    key: 'property_sales',
    label: 'Property sales',
    description: 'Representing sellers and buyers in property sales.',
  },
  {
    key: 'rentals_and_letting',
    label: 'Rentals and letting',
    description: 'Letting homes and helping tenants find rental property.',
  },
  {
    key: 'property_management',
    label: 'Property management',
    description: 'Managing rental property and tenant relationships.',
  },
  {
    key: 'property_valuations',
    label: 'Property valuations',
    description: 'Providing property valuation guidance.',
  },
  {
    key: 'buyer_representation',
    label: 'Buyer representation',
    description: 'Representing buyers during a property purchase.',
  },
  {
    key: 'landlord_representation',
    label: 'Landlord representation',
    description: 'Representing landlords in leasing and property matters.',
  },
];

export const AGENCY_PROPERTY_SPECIALISATION_KEYS = [
  'residential_property',
  'apartments_and_sectional_title',
  'luxury_property',
  'affordable_housing',
  'commercial_property',
  'industrial_property',
  'new_developments',
  'land_and_plots',
  'student_accommodation',
  'investment_property',
] as const;

export type AgencyPropertySpecialisationKey = (typeof AGENCY_PROPERTY_SPECIALISATION_KEYS)[number];

export const AGENCY_PROPERTY_SPECIALISATION_DEFINITIONS: ReadonlyArray<{
  key: AgencyPropertySpecialisationKey;
  label: string;
  description: string;
  /** Canonical property taxonomy values represented by this specialisation. */
  canonicalPropertyTypes: readonly CanonicalPropertyType[];
}> = [
  {
    key: 'residential_property',
    label: 'Residential property',
    description: 'Houses, townhouses, cluster homes and smallholdings.',
    canonicalPropertyTypes: ['house', 'townhouse', 'cluster_home', 'farm'],
  },
  {
    key: 'apartments_and_sectional_title',
    label: 'Apartments and sectional title',
    description: 'Apartments, flats and sectional-title homes.',
    canonicalPropertyTypes: ['apartment'],
  },
  {
    key: 'luxury_property',
    label: 'Luxury property',
    description: 'Premium and high-value residential property.',
    canonicalPropertyTypes: [],
  },
  {
    key: 'affordable_housing',
    label: 'Affordable housing',
    description: 'Entry-level and affordable housing options.',
    canonicalPropertyTypes: [],
  },
  {
    key: 'commercial_property',
    label: 'Commercial property',
    description: 'Office, retail and mixed-use commercial property.',
    canonicalPropertyTypes: ['commercial'],
  },
  {
    key: 'industrial_property',
    label: 'Industrial property',
    description: 'Warehouses, factories and industrial premises.',
    canonicalPropertyTypes: ['commercial'],
  },
  {
    key: 'new_developments',
    label: 'New developments',
    description: 'New-build and off-plan development property.',
    canonicalPropertyTypes: [],
  },
  {
    key: 'land_and_plots',
    label: 'Land and plots',
    description: 'Vacant land, plots and development land.',
    canonicalPropertyTypes: ['plot'],
  },
  {
    key: 'student_accommodation',
    label: 'Student accommodation',
    description: 'Student housing and accommodation-focused property.',
    canonicalPropertyTypes: [],
  },
  {
    key: 'investment_property',
    label: 'Investment property',
    description: 'Property acquired or managed for investment return.',
    canonicalPropertyTypes: [],
  },
];

const serviceLabelByKey = new Map(
  AGENCY_SERVICE_DEFINITIONS.map(definition => [definition.key, definition.label]),
);
const specialisationLabelByKey = new Map(
  AGENCY_PROPERTY_SPECIALISATION_DEFINITIONS.map(definition => [definition.key, definition.label]),
);

export function isAgencyServiceKey(value: unknown): value is AgencyServiceKey {
  return typeof value === 'string' && AGENCY_SERVICE_KEYS.includes(value as AgencyServiceKey);
}

export function isAgencyPropertySpecialisationKey(
  value: unknown,
): value is AgencyPropertySpecialisationKey {
  return (
    typeof value === 'string' &&
    AGENCY_PROPERTY_SPECIALISATION_KEYS.includes(value as AgencyPropertySpecialisationKey)
  );
}

export function agencyServiceLabel(key: AgencyServiceKey): string {
  return serviceLabelByKey.get(key) ?? key;
}

export function agencyPropertySpecialisationLabel(key: AgencyPropertySpecialisationKey): string {
  return specialisationLabelByKey.get(key) ?? key;
}

export function agencyServiceOptions(keys: readonly AgencyServiceKey[]) {
  const selected = new Set(keys);
  return AGENCY_SERVICE_DEFINITIONS.filter(definition => selected.has(definition.key)).map(
    definition => ({ key: definition.key, label: definition.label }),
  );
}

export function agencyPropertySpecialisationOptions(
  keys: readonly AgencyPropertySpecialisationKey[],
) {
  const selected = new Set(keys);
  return AGENCY_PROPERTY_SPECIALISATION_DEFINITIONS.filter(definition =>
    selected.has(definition.key),
  ).map(definition => ({ key: definition.key, label: definition.label }));
}
