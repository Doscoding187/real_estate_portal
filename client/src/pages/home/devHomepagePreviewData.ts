/**
 * Representative content for the development-only homepage preview states
 * (see devHomepagePreview.tsx). Fictional sample listings/brands used solely
 * so the founder can review populated compositions before the canonical
 * preview has eligible inventory. Every consumer labels these sections
 * "Preview data"; production builds never import a non-live state.
 */

export type DevPreviewListing = {
  id: string;
  title: string;
  suburb: string;
  city: string;
  price: number;
  bedrooms: number;
  bathrooms: number;
  area: number;
  yardSize?: number;
  parkingCount?: number;
  propertyType: string;
  image: string;
};

const SALE_LISTINGS: DevPreviewListing[] = [
  {
    id: 'preview-sale-1',
    title: 'Sun-filled family home with pool and study',
    suburb: 'Bryanston',
    city: 'Johannesburg',
    price: 4_850_000,
    bedrooms: 4,
    bathrooms: 3,
    area: 286,
    yardSize: 512,
    parkingCount: 2,
    propertyType: 'house',
    image: '/properties/property-detail-preview-v1/hero-exterior.webp',
  },
  {
    id: 'preview-sale-2',
    title: 'Modern apartment with balcony and skyline views',
    suburb: 'Sandton',
    city: 'Johannesburg',
    price: 2_450_000,
    bedrooms: 2,
    bathrooms: 2,
    area: 118,
    parkingCount: 1,
    propertyType: 'apartment',
    image: '/properties/ZcWGSahwTdDK.jpg',
  },
  {
    id: 'preview-sale-3',
    title: 'Contemporary lock-up-and-go cluster home',
    suburb: 'Dainfern',
    city: 'Johannesburg',
    price: 3_299_000,
    bedrooms: 3,
    bathrooms: 2,
    area: 174,
    yardSize: 240,
    parkingCount: 2,
    propertyType: 'cluster_home',
    image: '/properties/35t5znQJ1v9V.jpg',
  },
  {
    id: 'preview-sale-4',
    title: 'Garden townhouse near schools and parks',
    suburb: 'Fourways',
    city: 'Johannesburg',
    price: 1_895_000,
    bedrooms: 3,
    bathrooms: 2,
    area: 142,
    parkingCount: 1,
    propertyType: 'townhouse',
    image: '/properties/cb6IeI4pBCAG.jpg',
  },
  {
    id: 'preview-sale-5',
    title: 'Elegant apartment in a secure lifestyle estate',
    suburb: 'Waterfall',
    city: 'Midrand',
    price: 2_999_000,
    bedrooms: 3,
    bathrooms: 2,
    area: 156,
    parkingCount: 2,
    propertyType: 'apartment',
    image: '/properties/40O7UI0lbxUn.jpg',
  },
  {
    id: 'preview-sale-6',
    title: 'Classic family home with mature garden',
    suburb: 'Hyde Park',
    city: 'Johannesburg',
    price: 5_600_000,
    bedrooms: 5,
    bathrooms: 4,
    area: 340,
    yardSize: 688,
    parkingCount: 3,
    propertyType: 'house',
    image: '/properties/property-detail-preview-v1/pool-garden.webp',
  },
];

const RENT_LISTINGS: DevPreviewListing[] = [
  {
    id: 'preview-rent-1',
    title: 'Furnished apartment near schools and the Gautrain',
    suburb: 'Sandton',
    city: 'Johannesburg',
    price: 28_500,
    bedrooms: 2,
    bathrooms: 2,
    area: 104,
    parkingCount: 1,
    propertyType: 'apartment',
    image: '/properties/40O7UI0lbxUn.jpg',
  },
  {
    id: 'preview-rent-2',
    title: 'Secure townhouse with private garden',
    suburb: 'Midrand',
    city: 'Midrand',
    price: 19_800,
    bedrooms: 3,
    bathrooms: 2,
    area: 168,
    yardSize: 210,
    parkingCount: 2,
    propertyType: 'townhouse',
    image: '/properties/f0xp6VWeaZSN.jpg',
  },
  {
    id: 'preview-rent-3',
    title: 'Bright family rental in a leafy suburb',
    suburb: 'Linden',
    city: 'Johannesburg',
    price: 24_000,
    bedrooms: 4,
    bathrooms: 2,
    area: 232,
    yardSize: 455,
    parkingCount: 2,
    propertyType: 'house',
    image: '/properties/khdLfaNTTtsd.jpg',
  },
];

export function devPreviewListings(listingType: 'sale' | 'rent', sparse: boolean): DevPreviewListing[] {
  const all = listingType === 'rent' ? RENT_LISTINGS : SALE_LISTINGS;
  return sparse ? all.slice(0, 2) : all;
}

/**
 * Sample development unit types for the New Developments rail preview.
 * Shaped like live unit-type cards (title, price and unit facts) so the
 * populated/sparse composition can be reviewed through the same card the
 * live rail renders. Fictional developments; hrefs stay on the public
 * developments directory so preview cards never point at fake detail pages.
 */
export type DevPreviewDevelopmentUnit = {
  id: string;
  title: string;
  image: string;
  href: string;
  price: number;
  locationLabels: string[];
  unitType: {
    id: string;
    label: string;
    developmentId: number;
    developmentName: string;
    bedrooms: number;
    bathrooms: number;
    unitSizeM2: number;
    priceFrom: number;
    availableUnits: number;
    yardSizeM2?: number;
    parking?: number;
  };
};

const PREVIEW_DEVELOPMENT_UNITS: DevPreviewDevelopmentUnit[] = [
  {
    id: 'preview-dev-unit-1',
    title: '2-bed Apartment',
    image: '/properties/ZcWGSahwTdDK.jpg',
    href: '/new-developments',
    price: 1_295_000,
    locationLabels: ['Midrand'],
    unitType: {
      id: 'preview-unit-1',
      label: 'Apartment',
      developmentId: -1,
      developmentName: 'Sample Amberfield Heights',
      bedrooms: 2,
      bathrooms: 2,
      unitSizeM2: 84,
      priceFrom: 1_295_000,
      availableUnits: 6,
      parking: 1,
    },
  },
  {
    id: 'preview-dev-unit-2',
    title: '3-bed Cluster home',
    image: '/properties/35t5znQJ1v9V.jpg',
    href: '/new-developments',
    price: 2_150_000,
    locationLabels: ['Alberton'],
    unitType: {
      id: 'preview-unit-2',
      label: 'Cluster home',
      developmentId: -2,
      developmentName: 'Sample Sapphire Residences',
      bedrooms: 3,
      bathrooms: 2,
      unitSizeM2: 148,
      priceFrom: 2_150_000,
      availableUnits: 4,
      yardSizeM2: 220,
    },
  },
  {
    id: 'preview-dev-unit-3',
    title: '1-bed Apartment',
    image: '/properties/property-detail-preview-v1/arrival-exterior.webp',
    href: '/new-developments',
    price: 895_000,
    locationLabels: ['Midrand'],
    unitType: {
      id: 'preview-unit-3',
      label: 'Apartment',
      developmentId: -1,
      developmentName: 'Sample Amberfield Heights',
      bedrooms: 1,
      bathrooms: 1,
      unitSizeM2: 52,
      priceFrom: 895_000,
      availableUnits: 9,
      parking: 1,
    },
  },
  {
    id: 'preview-dev-unit-4',
    title: '4-bed House',
    image: '/properties/OSNX9i1Pc92d.jpg',
    href: '/new-developments',
    price: 3_400_000,
    locationLabels: ['Alberton'],
    unitType: {
      id: 'preview-unit-4',
      label: 'House',
      developmentId: -2,
      developmentName: 'Sample Sapphire Residences',
      bedrooms: 4,
      bathrooms: 3,
      unitSizeM2: 196,
      priceFrom: 3_400_000,
      availableUnits: 2,
      yardSizeM2: 420,
    },
  },
];

export function devPreviewDevelopmentUnits(sparse: boolean): DevPreviewDevelopmentUnit[] {
  return sparse ? PREVIEW_DEVELOPMENT_UNITS.slice(0, 2) : PREVIEW_DEVELOPMENT_UNITS;
}

export type DevPreviewDeveloper = {
  id: string;
  slug: string;
  brandName: string;
  headOfficeLocation: string;
  activeDevelopments: number;
  sellingNow: number;
  launchingSoon: number;
  image: string;
};

export const DEV_PREVIEW_DEVELOPERS: DevPreviewDeveloper[] = [
  {
    id: 'preview-dev-1',
    slug: 'preview-aurora',
    brandName: 'Sample Aurora Developments',
    headOfficeLocation: 'Sandton, Johannesburg',
    activeDevelopments: 6,
    sellingNow: 4,
    launchingSoon: 1,
    image: '/properties/property-detail-preview-v1/arrival-exterior.webp',
  },
  {
    id: 'preview-dev-2',
    slug: 'preview-harbour',
    brandName: 'Sample Harbour Living',
    headOfficeLocation: 'Umhlanga, Durban',
    activeDevelopments: 4,
    sellingNow: 3,
    launchingSoon: 2,
    image: '/properties/OSNX9i1Pc92d.jpg',
  },
  {
    id: 'preview-dev-3',
    slug: 'preview-cedar',
    brandName: 'Sample Cedar Estates',
    headOfficeLocation: 'Durbanville, Cape Town',
    activeDevelopments: 3,
    sellingNow: 2,
    launchingSoon: 0,
    image: '/properties/XP05F7nbEz5Z.jpg',
  },
  {
    id: 'preview-dev-4',
    slug: 'preview-highveld',
    brandName: 'Sample Highveld Homes',
    headOfficeLocation: 'Pretoria',
    activeDevelopments: 5,
    sellingNow: 5,
    launchingSoon: 1,
    image: '/properties/property-detail-preview-v1/living-kitchen.webp',
  },
];

/** Listing counts per popular area name, for the Explore tiles preview. */
export const DEV_PREVIEW_AREA_COUNTS: Record<string, number> = {
  Johannesburg: 184,
  Pretoria: 142,
  Sandton: 96,
  Centurion: 61,
  Midrand: 58,
  Randburg: 74,
  Roodepoort: 43,
  Soweto: 29,
  Benoni: 25,
  Boksburg: 22,
  'Kempton Park': 19,
  Alberton: 17,
  'Cape Town': 168,
  Durban: 87,
  Gqeberha: 34,
  Bloemfontein: 31,
  Polokwane: 18,
  Kimberley: 12,
  Mbombela: 21,
  Mahikeng: 9,
};

export type DevPreviewNewDevelopment = {
  id: string;
  name: string;
  locationLabel: string;
  priceFrom: number;
  configLabel: string;
  image: string;
};

export const DEV_PREVIEW_NEW_DEVELOPMENTS: DevPreviewNewDevelopment[] = [
  {
    id: 'preview-newdev-1',
    name: 'Amberfield Heights',
    locationLabel: 'Centurion',
    priceFrom: 895_000,
    configLabel: '1–3 bed apartments',
    image: '/properties/property-detail-preview-v1/arrival-exterior.webp',
  },
  {
    id: 'preview-newdev-2',
    name: 'Sapphire Residences',
    locationLabel: 'Alberton',
    priceFrom: 1_430_000,
    configLabel: '2–4 bed family homes',
    image: '/properties/OSNX9i1Pc92d.jpg',
  },
  {
    id: 'preview-newdev-3',
    name: 'Northview Estate',
    locationLabel: 'North Riding',
    priceFrom: 1_595_000,
    configLabel: '3–5 bed cluster homes',
    image: '/properties/XP05F7nbEz5Z.jpg',
  },
];

export type DevPreviewProfessional = {
  id: string;
  kind: 'agent' | 'agency';
  name: string;
  agencyName?: string;
  specialization: string;
  areaLabel: string;
  yearsExperience?: number;
  image?: string;
  /** Sample active-listings count for agents (preview compositions only). */
  listingsCount?: number;
  /** Agency-only sample stats (preview composition only). */
  agentsCount?: number;
  forSaleCount?: number;
  toRentCount?: number;
};

export const DEV_PREVIEW_PROFESSIONALS: DevPreviewProfessional[] = [
  {
    id: 'preview-pro-1',
    kind: 'agent',
    name: 'Thandi Sample',
    agencyName: 'Sample Realty Group',
    specialization: 'Residential sales · Sandton & Bryanston',
    areaLabel: 'Sandton, Johannesburg',
    yearsExperience: 9,
    listingsCount: 24,
    image: '/properties/preview-professionals/agent-thandi-sample.jpg',
  },
  {
    id: 'preview-pro-2',
    kind: 'agent',
    name: 'Pieter Sample',
    agencyName: 'Sample Property Partners',
    specialization: 'Family homes · Pretoria east',
    areaLabel: 'Pretoria',
    yearsExperience: 12,
    listingsCount: 17,
    image: '/properties/preview-professionals/agent-pieter-sample.jpg',
  },
  {
    id: 'preview-pro-3',
    kind: 'agency',
    name: 'Sample Realty Group',
    specialization: 'Sales & rentals across northern Johannesburg',
    areaLabel: 'Johannesburg',
    image: '/properties/preview-professionals/agency-realty-group-logo.png',
    yearsExperience: 16,
    agentsCount: 14,
    forSaleCount: 52,
    toRentCount: 18,
  },
  {
    id: 'preview-pro-4',
    kind: 'agency',
    name: 'Sample Coastal Homes',
    specialization: 'Coastal apartments & estates, Durban north',
    areaLabel: 'Durban',
    image: '/properties/preview-professionals/agency-coastal-homes-logo.png',
    yearsExperience: 11,
    agentsCount: 9,
    forSaleCount: 37,
    toRentCount: 12,
  },
];
