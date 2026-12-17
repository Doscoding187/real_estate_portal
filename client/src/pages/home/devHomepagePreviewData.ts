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

export function devPreviewListings(
  listingType: 'sale' | 'rent',
  sparse: boolean,
): DevPreviewListing[] {
  const all = listingType === 'rent' ? RENT_LISTINGS : SALE_LISTINGS;
  return sparse ? all.slice(0, 2) : all;
}

/**
 * Sample developments for the New Developments rail preview: whole projects
 * (one card per development) demonstrating the final card design:
 * apartment-only, freestanding-house, apartments+houses, three-or-more
 * property types (with a long name), and missing optional information.
 * Imagery matches each stated configuration; hrefs stay on the public
 * developments directory so preview cards never point at fake detail pages.
 */
export type DevPreviewDevelopment = {
  id: string;
  name: string;
  image: string;
  href: string;
  locationLabels: string[];
  priceFrom: number;
  priceTo: number;
  bedroomRange: { min: number | null; max: number | null };
  /** Offering keys (see DEVELOPMENT_OFFERING_ICONS); empty = unstated. */
  offerings: string[];
  /** Stated classification label (badge); absent = generic badge. */
  classification?: string;
};

const PREVIEW_DEVELOPMENTS: DevPreviewDevelopment[] = [
  {
    id: 'preview-development-1',
    name: 'Sample Amberfield Heights',
    image: '/properties/ZcWGSahwTdDK.jpg',
    href: '/new-developments',
    locationLabels: ['Midrand'],
    priceFrom: 895_000,
    priceTo: 1_295_000,
    bedroomRange: { min: 1, max: 3 },
    offerings: ['apartments'],
    classification: 'Lifestyle estate',
  },
  {
    id: 'preview-development-2',
    name: 'Sample Sapphire Residences',
    image: '/properties/property-detail-preview-v1/hero-exterior.webp',
    href: '/new-developments',
    locationLabels: ['Alberton'],
    priceFrom: 2_150_000,
    priceTo: 3_400_000,
    bedroomRange: { min: 3, max: 4 },
    offerings: ['houses'],
    classification: 'Security estate',
  },
  {
    id: 'preview-development-3',
    name: 'Sample Northview Estate',
    image: '/properties/property-detail-preview-v1/arrival-exterior.webp',
    href: '/new-developments',
    locationLabels: ['North Riding'],
    priceFrom: 1_895_000,
    priceTo: 3_400_000,
    bedroomRange: { min: 2, max: 5 },
    offerings: ['apartments', 'houses'],
  },
  {
    id: 'preview-development-4',
    name: 'Sample Cedar Junction Riverside Village',
    image: '/properties/40O7UI0lbxUn.jpg',
    href: '/new-developments',
    locationLabels: ['Johannesburg'],
    priceFrom: 1_100_000,
    priceTo: 2_400_000,
    bedroomRange: { min: 1, max: 5 },
    offerings: ['apartments', 'houses', 'townhouses'],
    classification: 'Residential complex',
  },
  {
    id: 'preview-development-5',
    name: 'Sample Kloof View',
    image: '/properties/cb6IeI4pBCAG.jpg',
    href: '/new-developments',
    locationLabels: ['Pretoria'],
    priceFrom: 1_600_000,
    priceTo: 1_600_000,
    bedroomRange: { min: null, max: null },
    offerings: [],
  },
];

export function devPreviewDevelopments(sparse: boolean): DevPreviewDevelopment[] {
  return sparse ? PREVIEW_DEVELOPMENTS.slice(0, 2) : PREVIEW_DEVELOPMENTS;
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

/** Directory-page preview publishers (labelled sample companies, preview only). */
export type DevPreviewDirectoryPublisher = {
  id: number;
  slug: string;
  brandName: string;
  logoUrl: string | null;
  brandTier: 'national' | 'regional' | 'boutique';
  headOfficeLocation: string;
  about: string;
  propertyFocus: string[];
  demonstratedSectors: string[];
  developmentCount: number;
  /** Sample public-activation date for the New-to-Property-Listify preview. */
  createdAt?: string;
};

export const DEV_PREVIEW_DIRECTORY_PUBLISHERS: DevPreviewDirectoryPublisher[] = [
  {
    id: -101,
    slug: 'preview-amberfield',
    brandName: 'Sample Amberfield Homes',
    logoUrl: null,
    brandTier: 'regional',
    headOfficeLocation: 'Midrand',
    about: 'Sample residential developer building family estates and apartments.',
    propertyFocus: ['residential'],
    demonstratedSectors: ['residential'],
    developmentCount: 6,
    createdAt: '2024-02-01',
  },
  {
    id: -102,
    slug: 'preview-harbour-workspace',
    brandName: 'Sample Harbour Workspace',
    logoUrl: null,
    brandTier: 'national',
    headOfficeLocation: 'Umhlanga, Durban',
    about: 'Sample commercial developer (declared focus; no published projects yet).',
    propertyFocus: ['commercial', 'industrial'],
    demonstratedSectors: [],
    developmentCount: 0,
    createdAt: '2026-11-20',
  },
  {
    id: -103,
    slug: 'preview-cedar-mixed',
    brandName: 'Sample Cedar Mixed Developments',
    logoUrl: null,
    brandTier: 'national',
    headOfficeLocation: 'Cape Town',
    about: 'Sample mixed-use developer combining homes, workspace and retail.',
    propertyFocus: ['mixed-use', 'residential'],
    demonstratedSectors: ['residential', 'mixed_use'],
    developmentCount: 4,
    createdAt: '2025-06-15',
  },
  {
    id: -104,
    slug: 'preview-highveld-estates',
    brandName: 'Sample Highveld Estates',
    logoUrl: null,
    brandTier: 'boutique',
    headOfficeLocation: 'Pretoria',
    about: 'Sample boutique developer of security estates and cluster homes.',
    propertyFocus: ['residential', 'luxury'],
    demonstratedSectors: ['residential'],
    developmentCount: 3,
    createdAt: '2026-12-01',
  },
];

/** Company profile preview fixtures (labelled sample companies, preview only). */
export type DevPreviewProjectPlace = {
  province: string;
  city?: string | null;
  locality?: string | null;
};

export type DevPreviewCompanyProject = {
  id: number;
  name: string;
  slug: string;
  canonicalRoute: string;
  locationLabels: string[];
  developmentType?: 'residential' | 'commercial' | 'mixed_use' | 'land';
  description?: string;
  images: string[];
  priceFrom: number | null;
  priceTo: number | null;
  transactionType: string;
  status: string;
  highlights: string[];
  place?: DevPreviewProjectPlace;
  unitTypes: Array<{
    bedrooms: number | null;
    priceFrom: number | null;
    priceTo?: number | null;
    structuralType?: string | null;
    label?: string | null;
    unitSize?: number | null;
    availabilityState?: string;
  }>;
};

export type DevPreviewCompanyStory = {
  id: string;
  category: string;
  title: string;
  excerpt: string;
  date: string;
  readingTime: string;
  image: string;
  imageAlt: string;
};

export type DevPreviewCompanyProfile = {
  key: 'cedar' | 'harbour' | 'highveld';
  name: string;
  slug: string;
  logo: string | null;
  description: string;
  address: string | null;
  phones: string[];
  emails: string[];
  website: string | null;
  establishedYear: number | null;
  isOrganisationVerified: boolean;
  declaredProvinceLabels: string[];
  demonstratedProvinceLabels: string[];
  demonstratedSectors: string[];
  declaredSectors?: string[];
  publishedProjectCount: number;
  brandImage?: string | null;
  brandImageAlt?: string | null;
  brandImageCaption?: string | null;
  aboutImage?: string | null;
  aboutImageCaption?: string | null;
  stories?: DevPreviewCompanyStory[];
  projects: DevPreviewCompanyProject[];
};

export const DEV_PREVIEW_COMPANY_PROFILES: Record<
  DevPreviewCompanyProfile['key'],
  DevPreviewCompanyProfile
> = {
  cedar: {
    key: 'cedar',
    name: 'Cedar Developments',
    slug: 'cedar-developments',
    logo: null,
    description:
      'Cedar Developments creates secure residential estates, apartments and integrated precincts across South Africa, combining repeatable quality with places designed around everyday convenience.',
    address: 'Cape Town, Western Cape',
    phones: ['+27 21 555 0140'],
    emails: ['hello@cedar.example.co.za'],
    website: 'https://cedar.example.co.za',
    establishedYear: 2014,
    isOrganisationVerified: true,
    declaredProvinceLabels: ['Western Cape', 'Gauteng'],
    demonstratedProvinceLabels: ['Gauteng', 'Western Cape'],
    demonstratedSectors: ['mixed_use', 'residential'],
    declaredSectors: ['residential', 'mixed_use'],
    publishedProjectCount: 6,
    brandImage: '/properties/40O7UI0lbxUn.jpg',
    brandImageAlt: 'Contemporary Cedar Developments residential apartment building',
    brandImageCaption: 'Sample brand image for preview',
    aboutImage: '/properties/property-detail-preview-v1/living-kitchen.webp',
    aboutImageCaption: 'Sample interior image for preview',
    stories: [
      {
        id: 'cedar-story-1',
        category: 'Design notes',
        title: 'Designing for everyday ease in Sunningdale',
        excerpt:
          'How the Cedar design team plans courtyard, parking and shared green space so a security estate feels calm from the first day.',
        date: 'November 2026',
        readingTime: '4 min read',
        image: '/properties/property-detail-preview-v1/pool-garden.webp',
        imageAlt: 'Contemporary home and garden courtyard used as sample editorial imagery',
      },
      {
        id: 'cedar-story-2',
        category: 'Neighbourhood guide',
        title: 'Why Century City keeps families close to everything',
        excerpt:
          'A practical look at schools, commuting and weekend routines around Cedar Canal Apartments.',
        date: 'October 2026',
        readingTime: '3 min read',
        image: '/images/city-guides-v1/cape-town-960.webp',
        imageAlt: 'Cape Town city guide photograph',
      },
      {
        id: 'cedar-story-3',
        category: 'Company news',
        title: 'Cedar Waterfall Collection opens for early registrations',
        excerpt:
          'The first release of townhouses and freestanding homes at Cedar Waterfall Collection is now open for registration of interest.',
        date: 'September 2026',
        readingTime: '2 min read',
        image: '/properties/property-detail-preview-v1/hero-exterior.webp',
        imageAlt: 'Contemporary townhouse at dusk used as sample editorial imagery',
      },
    ],
    projects: [
      {
        id: -301,
        name: 'Cedar Park Residences',
        slug: 'cedar-park-residences',
        canonicalRoute: '/new-developments',
        locationLabels: ['Sunningdale', 'Cape Town', 'Western Cape'],
        developmentType: 'residential',
        description:
          'One and three bedroom apartments in a gated Sunningdale estate, arranged around landscaped courtyards and a residents’ clubhouse.',
        images: ['/properties/ZcWGSahwTdDK.jpg'],
        priceFrom: 1_250_000,
        priceTo: 2_450_000,
        transactionType: 'for_sale',
        status: 'selling',
        highlights: ['Security estate'],
        place: { province: 'Western Cape', city: 'Cape Town', locality: 'Sunningdale' },
        unitTypes: [
          {
            bedrooms: 1,
            label: '1 bed apartment',
            unitSize: 85,
            priceFrom: 1_250_000,
            structuralType: 'apartment',
            availabilityState: 'available',
          },
          {
            bedrooms: 3,
            label: '3 bed apartment',
            unitSize: 156,
            priceFrom: 2_450_000,
            structuralType: 'apartment',
            availabilityState: 'available',
          },
        ],
      },
      {
        id: -302,
        name: 'Cedar Lifestyle Precinct',
        slug: 'cedar-lifestyle-precinct',
        canonicalRoute: '/new-developments',
        locationLabels: ['Midrand', 'Johannesburg', 'Gauteng'],
        developmentType: 'mixed_use',
        description:
          'A mixed-use precinct pairing compact apartments and townhouses with workspace and everyday retail in Midrand.',
        images: ['/properties/property-detail-preview-v1/hero-exterior.webp'],
        priceFrom: 895_000,
        priceTo: 1_295_000,
        transactionType: 'for_sale',
        status: 'selling',
        highlights: [],
        place: { province: 'Gauteng', city: 'Johannesburg', locality: 'Midrand' },
        unitTypes: [
          {
            bedrooms: 1,
            label: '1 bed apartment',
            unitSize: 54,
            priceFrom: 895_000,
            structuralType: 'apartment',
            availabilityState: 'available',
          },
          {
            bedrooms: 2,
            label: '2 bed townhouse',
            unitSize: 104,
            priceFrom: 1_295_000,
            structuralType: 'townhouse',
            availabilityState: 'available',
          },
        ],
      },
      {
        id: -303,
        name: 'Cedar Grove Townhouses',
        slug: 'cedar-grove-townhouses',
        canonicalRoute: '/new-developments',
        locationLabels: ['Sunningdale', 'Cape Town', 'Western Cape'],
        developmentType: 'residential',
        description:
          'Two and three bedroom townhouses and duplexes with private gardens in a quiet, gated Sunningdale street.',
        images: ['/properties/property-detail-preview-v1/pool-garden.webp'],
        priceFrom: 1_895_000,
        priceTo: 2_150_000,
        transactionType: 'for_sale',
        status: 'launching-soon',
        highlights: ['Security estate'],
        place: { province: 'Western Cape', city: 'Cape Town', locality: 'Sunningdale' },
        unitTypes: [
          {
            bedrooms: 2,
            label: '2 bed townhouse',
            unitSize: 118,
            priceFrom: 1_895_000,
            structuralType: 'townhouse',
            availabilityState: 'available',
          },
          {
            bedrooms: 3,
            label: '3 bed duplex',
            unitSize: 146,
            priceFrom: 2_150_000,
            structuralType: 'duplex',
            availabilityState: 'available',
          },
        ],
      },
      {
        id: -304,
        name: 'Cedar Canal Apartments',
        slug: 'cedar-canal-apartments',
        canonicalRoute: '/new-developments',
        locationLabels: ['Century City', 'Cape Town', 'Western Cape'],
        developmentType: 'residential',
        description:
          'Canal-side apartments and penthouses next to Century City’s offices, shops and transport connections.',
        images: ['/properties/property-detail-preview-v1/arrival-exterior.webp'],
        priceFrom: 1_490_000,
        priceTo: 3_200_000,
        transactionType: 'for_sale',
        status: 'selling',
        highlights: ['Residential complex'],
        place: { province: 'Western Cape', city: 'Cape Town', locality: 'Century City' },
        unitTypes: [
          {
            bedrooms: 1,
            label: '1 bed apartment',
            unitSize: 62,
            priceFrom: 1_490_000,
            structuralType: 'apartment',
            availabilityState: 'available',
          },
          {
            bedrooms: 2,
            label: '2 bed apartment',
            unitSize: 98,
            priceFrom: 2_190_000,
            structuralType: 'apartment',
            availabilityState: 'available',
          },
          {
            bedrooms: 3,
            label: '3 bed penthouse',
            unitSize: 142,
            priceFrom: 3_200_000,
            structuralType: 'penthouse',
            availabilityState: 'available',
          },
        ],
      },
      {
        id: -305,
        name: 'Cedar Junction Quarter',
        slug: 'cedar-junction-quarter',
        canonicalRoute: '/new-developments',
        locationLabels: ['Rosebank', 'Johannesburg', 'Gauteng'],
        developmentType: 'mixed_use',
        description:
          'A completed Rosebank quarter combining studio apartments, family homes and street-level retail.',
        images: ['/properties/35t5znQJ1v9V.jpg'],
        priceFrom: 1_100_000,
        priceTo: 2_400_000,
        transactionType: 'for_sale',
        status: 'sold-out',
        highlights: ['Residential complex'],
        place: { province: 'Gauteng', city: 'Johannesburg', locality: 'Rosebank' },
        unitTypes: [
          {
            bedrooms: 1,
            label: '1 bed studio',
            unitSize: 42,
            priceFrom: 1_100_000,
            structuralType: 'studio',
            availabilityState: 'sold_out',
          },
          {
            bedrooms: 4,
            label: '4 bed house',
            unitSize: 240,
            priceFrom: 2_400_000,
            structuralType: 'freestanding-house',
            availabilityState: 'sold_out',
          },
        ],
      },
      {
        id: -306,
        name: 'Cedar Waterfall Collection',
        slug: 'cedar-waterfall-collection',
        canonicalRoute: '/new-developments',
        locationLabels: ['Waterfall', 'Johannesburg', 'Gauteng'],
        developmentType: 'residential',
        description:
          'A limited collection of townhouses and freestanding homes near Waterfall’s business and school nodes.',
        images: ['/properties/40O7UI0lbxUn.jpg'],
        priceFrom: 2_950_000,
        priceTo: 4_600_000,
        transactionType: 'for_sale',
        status: 'launching-soon',
        highlights: [],
        place: { province: 'Gauteng', city: 'Johannesburg', locality: 'Waterfall' },
        unitTypes: [
          {
            bedrooms: 3,
            label: '3 bed townhouse',
            unitSize: 188,
            priceFrom: 2_950_000,
            structuralType: 'townhouse',
            availabilityState: 'available',
          },
          {
            bedrooms: 4,
            label: '4 bed house',
            unitSize: 265,
            priceFrom: 4_600_000,
            structuralType: 'freestanding-house',
            availabilityState: 'available',
          },
        ],
      },
    ],
  },
  harbour: {
    key: 'harbour',
    name: 'Harbour Workspace',
    slug: 'harbour-workspace',
    logo: null,
    description:
      'Commercial and industrial developer specialising in office parks, business premises and logistics facilities along coastal and inland freight corridors.',
    address: 'Umhlanga, Durban',
    phones: ['+27 31 555 0180'],
    emails: ['spaces@harbour.example.co.za'],
    website: 'https://harbour.example.co.za',
    establishedYear: 2011,
    isOrganisationVerified: true,
    declaredProvinceLabels: ['KwaZulu-Natal', 'Gauteng'],
    demonstratedProvinceLabels: ['Gauteng', 'KwaZulu-Natal'],
    demonstratedSectors: ['commercial'],
    declaredSectors: ['commercial', 'industrial'],
    publishedProjectCount: 3,
    brandImage: '/properties/OSNX9i1Pc92d.jpg',
    brandImageAlt: 'Contemporary glass office tower',
    brandImageCaption: 'From the portfolio: Harbour Gate Offices, Umhlanga',
    aboutImage: '/images/city-guides-v1/durban-960.webp',
    aboutImageCaption: 'Durban, KwaZulu-Natal',
    stories: [
      {
        id: 'harbour-story-1',
        category: 'Market notes',
        title: 'What occupiers look for in a modern Umhlanga office',
        excerpt:
          'Connectivity, parking, backup power and amenity space now shape office decisions before floor plate size.',
        date: 'November 2026',
        readingTime: '4 min read',
        image: '/images/city-guides-v1/durban-hero.webp',
        imageAlt: 'Durban city guide photograph',
      },
      {
        id: 'harbour-story-2',
        category: 'Industrial',
        title: 'Freight corridors and the case for Midrand logistics',
        excerpt:
          'Why distribution occupiers are looking inland for larger yards close to the N1 and OR Tambo corridors.',
        date: 'October 2026',
        readingTime: '5 min read',
        image: '/images/province-guides-v1/gauteng-desktop.webp',
        imageAlt: 'Gauteng province guide photograph',
      },
      {
        id: 'harbour-story-3',
        category: 'Company news',
        title: 'Harbour Business Park reaches practical completion',
        excerpt:
          'The Pinetown business park has handed over its first warehouse units and is taking enquiries for the next phase.',
        date: 'September 2026',
        readingTime: '2 min read',
        image: '/properties/cb6IeI4pBCAG.jpg',
        imageAlt: 'Modern business park buildings',
      },
    ],
    projects: [
      {
        id: -311,
        name: 'Harbour Gate Offices',
        slug: 'harbour-gate-offices',
        canonicalRoute: '/new-developments',
        locationLabels: ['Umhlanga', 'Durban', 'KwaZulu-Natal'],
        developmentType: 'commercial',
        description:
          'A contemporary office address in Umhlanga with shared meeting rooms, secure parking and ground-floor retail.',
        images: ['/properties/OSNX9i1Pc92d.jpg'],
        priceFrom: 3_450_000,
        priceTo: 18_500_000,
        transactionType: 'for_sale',
        status: 'selling',
        highlights: ['Commercial precinct'],
        place: { province: 'KwaZulu-Natal', city: 'Durban', locality: 'Umhlanga' },
        unitTypes: [
          {
            bedrooms: null,
            label: 'Office suite',
            unitSize: 120,
            priceFrom: 3_450_000,
            priceTo: 6_800_000,
            availabilityState: 'available',
          },
          {
            bedrooms: null,
            label: 'Penthouse office',
            unitSize: 420,
            priceFrom: 12_000_000,
            priceTo: 18_500_000,
            availabilityState: 'available',
          },
        ],
      },
      {
        id: -312,
        name: 'Harbour Business Park',
        slug: 'harbour-business-park',
        canonicalRoute: '/new-developments',
        locationLabels: ['Pinetown', 'Durban', 'KwaZulu-Natal'],
        developmentType: 'commercial',
        description:
          'Flexible warehouse and light-industrial units with generous yards and direct access to the N3 freight route.',
        images: ['/properties/cb6IeI4pBCAG.jpg'],
        priceFrom: 2_900_000,
        priceTo: 24_000_000,
        transactionType: 'for_sale',
        status: 'selling',
        highlights: ['Logistics park'],
        place: { province: 'KwaZulu-Natal', city: 'Durban', locality: 'Pinetown' },
        unitTypes: [
          {
            bedrooms: null,
            label: 'Warehouse unit',
            unitSize: 650,
            priceFrom: 2_900_000,
            priceTo: 7_400_000,
            availabilityState: 'available',
          },
          {
            bedrooms: null,
            label: 'Distribution warehouse',
            unitSize: 2_400,
            priceFrom: 12_500_000,
            priceTo: 24_000_000,
            availabilityState: 'available',
          },
        ],
      },
      {
        id: -313,
        name: 'Harbour Midrand Logistics Hub',
        slug: 'harbour-midrand-logistics-hub',
        canonicalRoute: '/new-developments',
        locationLabels: ['Midrand', 'Johannesburg', 'Gauteng'],
        developmentType: 'commercial',
        description:
          'Purpose-built logistics and showroom space on the N1 corridor in Midrand, designed for high-throughput distribution.',
        images: ['/images/city-guides-v1/midrand-960.webp'],
        priceFrom: 4_200_000,
        priceTo: 32_000_000,
        transactionType: 'for_sale',
        status: 'launching-soon',
        highlights: ['Logistics park'],
        place: { province: 'Gauteng', city: 'Johannesburg', locality: 'Midrand' },
        unitTypes: [
          {
            bedrooms: null,
            label: 'Logistics unit',
            unitSize: 850,
            priceFrom: 4_200_000,
            priceTo: 9_800_000,
            availabilityState: 'available',
          },
          {
            bedrooms: null,
            label: 'Distribution hub',
            unitSize: 3_600,
            priceFrom: 16_500_000,
            priceTo: 32_000_000,
            availabilityState: 'available',
          },
        ],
      },
    ],
  },
  highveld: {
    key: 'highveld',
    name: 'Highveld Estates',
    slug: 'highveld-estates',
    logo: null,
    description:
      'Boutique residential developer focused on security estates and cluster homes. New to Property Listify, with its first published developments in preparation.',
    address: 'Pretoria, Gauteng',
    phones: [],
    emails: [],
    website: null,
    establishedYear: 2019,
    isOrganisationVerified: true,
    declaredProvinceLabels: ['Gauteng'],
    demonstratedProvinceLabels: [],
    demonstratedSectors: [],
    declaredSectors: ['residential'],
    publishedProjectCount: 0,
    projects: [],
  },
};
