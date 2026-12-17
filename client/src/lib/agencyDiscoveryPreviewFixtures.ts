import type {
  AgencyDiscoveryCardDto,
  AgencyPublicProfileDto,
} from '../../../server/services/agencyPublicProfileService';
import {
  agencyPropertySpecialisationOptions,
  agencyServiceOptions,
} from '@shared/agencyDiscoveryCatalogues';

/**
 * Development-only sample content for founder design review. These are
 * clearly labelled fictional fixtures using isolated preview imagery; they are
 * never live database records and are unreachable in production builds.
 * Preview cards keep routing to the public agency destination shape so no
 * separate preview data contract is invented.
 */
export type AgencyDiscoveryPreviewState = 'live' | 'populated' | 'sparse' | 'empty';

export type AgencyPreviewClassification =
  | 'top_performing'
  | 'top_rated'
  | 'rising_star'
  | 'new'
  | 'independent'
  | 'established';

export type PreviewAgencyCard = AgencyDiscoveryCardDto & {
  coverImageUrl?: string | null;
  previewClassifications?: AgencyPreviewClassification[];
  previewRating?: { score: number; reviews: number } | null;
  previewStat?: { label: string; value: string } | null;
};

export const PREVIEW_CLASSIFICATION_LABELS: Record<AgencyPreviewClassification, string> = {
  top_performing: 'Top performing',
  top_rated: 'Top rated',
  rising_star: 'Rising stars',
  new: 'New on Property Listify',
  independent: 'Independent agencies',
  established: 'Established agencies',
};

export function parseAgencyDiscoveryPreviewState(search: string): AgencyDiscoveryPreviewState {
  if (!import.meta.env.DEV) return 'live';
  const value = new URLSearchParams(search).get('preview');
  return value === 'populated' || value === 'sparse' || value === 'empty' ? value : 'live';
}

const PLACE_SANDTON = 'pl-place-01-dee61758ef3bda7cd1a258ad';
const PLACE_JOHANNESBURG = 'pl-place-01-21f154cd5d0954c29ec7525f';
const PLACE_PRETORIA = 'pl-place-01-d0401eba0f556a60bb02e528';
const PLACE_CENTURION = 'pl-place-01-1a30ae4d635ef747d6c987df';
const PLACE_MIDRAND = 'pl-place-01-0614f47352b29b431aee83fd';
const PLACE_CAPE_TOWN = 'pl-place-01-13ed41eeb1c2f1c0f9dd45b3';
const PLACE_STELLENBOSCH = 'pl-place-01-60511c8e98656bb21a7b3f50';
const PLACE_DURBAN = 'pl-place-01-64b4aab651d573698cb257be';
const PLACE_BALLITO = 'pl-place-01-b66346f76c62941e18ca6ae8';
const PLACE_GQEBERHA = 'pl-place-01-ac826ee0a4e6b23f974d0b7a';
const PLACE_EAST_LONDON = 'pl-place-01-da9960b68468d9c88a0918eb';
const PLACE_BLOEMFONTEIN = 'pl-place-01-f027383082fe13c5407c3a3e';
const PLACE_KIMBERLEY = 'pl-place-01-bd85870dd1c2331ba1900510';

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

const previewCards: PreviewAgencyCard[] = [
  {
    id: 9001,
    slug: 'preview-northpoint-realty',
    name: 'Northpoint Realty',
    description:
      'Full-service residential agency known for Sandton family homes, luxury estates and trusted local advice.',
    logoUrl: '/preview/agency-discovery/brands/northpoint.svg',
    coverImageUrl: '/preview/agency-discovery/covers/northpoint.webp',
    city: 'Johannesburg',
    province: 'Gauteng',
    isVerified: 1,
    joinedAt: '2023-03-12T00:00:00.000Z',
    acceptingEnquiries: true,
    agentCount: 6,
    coverageSource: 'agency_declared',
    coverageAreas: [
      { canonicalPlaceId: PLACE_SANDTON, label: 'Sandton, Johannesburg, Gauteng' },
      { canonicalPlaceId: PLACE_CENTURION, label: 'Centurion, Pretoria, Gauteng' },
      { canonicalPlaceId: PLACE_MIDRAND, label: 'Midrand, Johannesburg, Gauteng' },
    ],
    services: agencyServiceOptions([
      'property_sales',
      'property_valuations',
      'rentals_and_letting',
    ]),
    propertySpecialisations: agencyPropertySpecialisationOptions([
      'residential_property',
      'luxury_property',
      'new_developments',
    ]),
    previewClassifications: ['top_performing', 'top_rated'],
    previewRating: { score: 4.9, reviews: 128 },
    previewStat: { label: 'Homes sold', value: '312' },
  },
  {
    id: 9002,
    slug: 'preview-urban-nest-properties',
    name: 'Urban Nest Properties',
    description:
      'Cape Town apartment and rental specialists helping urban movers buy, let and manage city homes.',
    logoUrl: '/preview/agency-discovery/brands/urban-nest.svg',
    coverImageUrl: '/preview/agency-discovery/covers/urban-nest.webp',
    city: 'Cape Town',
    province: 'Western Cape',
    isVerified: 1,
    joinedAt: daysAgo(32),
    acceptingEnquiries: true,
    agentCount: 4,
    coverageSource: 'agency_declared',
    coverageAreas: [
      { canonicalPlaceId: PLACE_CAPE_TOWN, label: 'Cape Town, Western Cape' },
      { canonicalPlaceId: PLACE_STELLENBOSCH, label: 'Stellenbosch, Western Cape' },
    ],
    services: agencyServiceOptions([
      'property_sales',
      'rentals_and_letting',
      'property_management',
    ]),
    propertySpecialisations: agencyPropertySpecialisationOptions([
      'apartments_and_sectional_title',
      'investment_property',
    ]),
    previewClassifications: ['new', 'rising_star', 'top_rated'],
    previewRating: { score: 4.8, reviews: 96 },
    previewStat: { label: 'Rentals placed', value: '184' },
  },
  {
    id: 9003,
    slug: 'preview-summit-real-estate',
    name: 'Summit Real Estate',
    description:
      'Established Pretoria agency focused on family homes, first-time buyers and considered property valuations.',
    logoUrl: '/preview/agency-discovery/brands/summit.svg',
    coverImageUrl: '/preview/agency-discovery/covers/summit.webp',
    city: 'Pretoria',
    province: 'Gauteng',
    isVerified: 1,
    joinedAt: '2021-09-08T00:00:00.000Z',
    acceptingEnquiries: true,
    agentCount: 5,
    coverageSource: 'agency_declared',
    coverageAreas: [
      { canonicalPlaceId: PLACE_PRETORIA, label: 'Pretoria, Gauteng' },
      { canonicalPlaceId: PLACE_CENTURION, label: 'Centurion, Pretoria, Gauteng' },
    ],
    services: agencyServiceOptions([
      'property_sales',
      'property_valuations',
      'buyer_representation',
    ]),
    propertySpecialisations: agencyPropertySpecialisationOptions([
      'residential_property',
      'luxury_property',
    ]),
    previewClassifications: ['top_performing', 'established'],
    previewRating: { score: 4.7, reviews: 54 },
    previewStat: { label: 'Homes sold', value: '196' },
  },
  {
    id: 9004,
    slug: 'preview-coastal-haven-properties',
    name: 'Coastal Haven Properties',
    description:
      'KwaZulu-Natal coastal property team pairing beachfront apartments, family homes and rental management.',
    logoUrl: '/preview/agency-discovery/brands/coastal-haven.svg',
    coverImageUrl: '/preview/agency-discovery/covers/coastal-haven.webp',
    city: 'Durban',
    province: 'KwaZulu-Natal',
    isVerified: 1,
    joinedAt: '2022-07-19T00:00:00.000Z',
    acceptingEnquiries: true,
    agentCount: 3,
    coverageSource: 'agency_declared',
    coverageAreas: [
      { canonicalPlaceId: PLACE_DURBAN, label: 'Durban, KwaZulu-Natal' },
      { canonicalPlaceId: PLACE_BALLITO, label: 'Ballito, KwaZulu-Natal' },
    ],
    services: agencyServiceOptions([
      'property_sales',
      'rentals_and_letting',
      'property_management',
    ]),
    propertySpecialisations: agencyPropertySpecialisationOptions([
      'apartments_and_sectional_title',
      'luxury_property',
      'investment_property',
    ]),
    previewClassifications: ['rising_star', 'top_rated'],
    previewRating: { score: 4.8, reviews: 73 },
    previewStat: { label: 'Coastal homes sold', value: '87' },
  },
  {
    id: 9005,
    slug: 'preview-horizon-commercial',
    name: 'Horizon Commercial',
    description:
      'Commercial and industrial property advisers connecting growing businesses with offices, retail and warehousing.',
    logoUrl: '/preview/agency-discovery/brands/horizon-commercial.svg',
    coverImageUrl: '/preview/agency-discovery/covers/horizon-commercial.webp',
    city: 'Johannesburg',
    province: 'Gauteng',
    isVerified: 1,
    joinedAt: '2020-02-04T00:00:00.000Z',
    acceptingEnquiries: true,
    agentCount: 4,
    coverageSource: 'agency_declared',
    coverageAreas: [
      { canonicalPlaceId: PLACE_SANDTON, label: 'Sandton, Johannesburg, Gauteng' },
      { canonicalPlaceId: PLACE_MIDRAND, label: 'Midrand, Johannesburg, Gauteng' },
    ],
    services: agencyServiceOptions([
      'property_sales',
      'property_valuations',
      'buyer_representation',
    ]),
    propertySpecialisations: agencyPropertySpecialisationOptions([
      'commercial_property',
      'industrial_property',
    ]),
    previewClassifications: ['top_performing', 'established'],
    previewRating: { score: 4.6, reviews: 41 },
    previewStat: { label: 'Commercial deals', value: '64' },
  },
  {
    id: 9006,
    slug: 'preview-karoo-country-collective',
    name: 'Karoo & Country Collective',
    description:
      'Independent country property collective spanning the Karoo, Free State and North West town and land markets.',
    logoUrl: '/preview/agency-discovery/brands/karoo-country.svg',
    coverImageUrl: '/preview/agency-discovery/covers/karoo-country.webp',
    city: 'Kimberley',
    province: 'Northern Cape',
    isVerified: 1,
    joinedAt: '2019-05-21T00:00:00.000Z',
    acceptingEnquiries: true,
    agentCount: 2,
    coverageSource: 'agency_declared',
    coverageAreas: [
      { canonicalPlaceId: PLACE_KIMBERLEY, label: 'Kimberley, Northern Cape' },
      { canonicalPlaceId: PLACE_BLOEMFONTEIN, label: 'Bloemfontein, Free State' },
      {
        canonicalPlaceId: 'pl-place-01-7baabf7e9376a8c37c2fba54',
        label: 'Potchefstroom, North West',
      },
    ],
    services: agencyServiceOptions([
      'property_sales',
      'property_valuations',
      'landlord_representation',
    ]),
    propertySpecialisations: agencyPropertySpecialisationOptions([
      'land_and_plots',
      'residential_property',
      'investment_property',
    ]),
    previewClassifications: ['independent', 'established'],
    previewRating: { score: 4.9, reviews: 37 },
    previewStat: { label: 'Town & farm sales', value: '148' },
  },
  {
    id: 9007,
    slug: 'preview-vela-new-developments',
    name: 'Vela New Developments',
    description:
      'New-build and off-plan specialists guiding buyers through contemporary apartments and lifestyle estates.',
    logoUrl: '/preview/agency-discovery/brands/vela-developments.svg',
    coverImageUrl: '/preview/agency-discovery/covers/vela-developments.webp',
    city: 'Cape Town',
    province: 'Western Cape',
    isVerified: 1,
    joinedAt: daysAgo(58),
    acceptingEnquiries: true,
    agentCount: 3,
    coverageSource: 'agency_declared',
    coverageAreas: [
      { canonicalPlaceId: PLACE_CAPE_TOWN, label: 'Cape Town, Western Cape' },
      { canonicalPlaceId: PLACE_STELLENBOSCH, label: 'Stellenbosch, Western Cape' },
    ],
    services: agencyServiceOptions(['property_sales', 'buyer_representation']),
    propertySpecialisations: agencyPropertySpecialisationOptions([
      'new_developments',
      'apartments_and_sectional_title',
    ]),
    previewClassifications: ['new', 'rising_star'],
    previewRating: { score: 4.6, reviews: 38 },
    previewStat: { label: 'Active developments', value: '6' },
  },
  {
    id: 9008,
    slug: 'preview-legacy-co-properties',
    name: 'Legacy & Co. Properties',
    description:
      'Independent Eastern Cape agency built on long-standing local relationships, family homes and rental support.',
    logoUrl: '/preview/agency-discovery/brands/legacy-co.svg',
    coverImageUrl: '/preview/agency-discovery/covers/legacy-co.webp',
    city: 'Gqeberha',
    province: 'Eastern Cape',
    isVerified: 1,
    joinedAt: '2018-11-02T00:00:00.000Z',
    acceptingEnquiries: true,
    agentCount: 4,
    coverageSource: 'agency_declared',
    coverageAreas: [
      { canonicalPlaceId: PLACE_GQEBERHA, label: 'Gqeberha, Eastern Cape' },
      { canonicalPlaceId: PLACE_EAST_LONDON, label: 'East London, Eastern Cape' },
    ],
    services: agencyServiceOptions([
      'property_sales',
      'rentals_and_letting',
      'property_valuations',
    ]),
    propertySpecialisations: agencyPropertySpecialisationOptions([
      'residential_property',
      'luxury_property',
    ]),
    previewClassifications: ['independent', 'established', 'top_rated'],
    previewRating: { score: 4.7, reviews: 52 },
    previewStat: { label: 'Local families served', value: '240' },
  },
];

const previewProfile: AgencyPublicProfileDto = {
  ...previewCards[0],
  website: 'https://northpoint.example.test',
  email: 'hello@northpoint.example.test',
  phone: '+27 11 000 0000',
  coverageAreas: [
    {
      canonicalPlaceId: PLACE_SANDTON,
      name: 'Sandton, Johannesburg, Gauteng',
      type: 'suburb',
      url: null,
    },
    {
      canonicalPlaceId: PLACE_CENTURION,
      name: 'Centurion, Pretoria, Gauteng',
      type: 'suburb',
      url: null,
    },
  ],
  team: [
    {
      id: 9101,
      slug: 'preview-thandi-mokoena',
      firstName: 'Thandi',
      lastName: 'Mokoena',
      displayName: 'Thandi Mokoena',
      profileImage: '/properties/preview-professionals/agent-thandi-sample.jpg',
      role: 'principal_agent',
      specialization: 'Residential sales · Sandton & Bryanston',
      areasServed: [{ canonicalPlaceId: PLACE_SANDTON, label: 'Sandton, Johannesburg, Gauteng' }],
      isVerified: 1,
    },
    {
      id: 9102,
      slug: 'preview-pieter-van-der-merwe',
      firstName: 'Pieter',
      lastName: 'van der Merwe',
      displayName: 'Pieter van der Merwe',
      profileImage: '/properties/preview-professionals/agent-pieter-sample.jpg',
      role: 'agent',
      specialization: 'Family homes · Pretoria east',
      areasServed: [{ canonicalPlaceId: PLACE_CENTURION, label: 'Centurion, Pretoria, Gauteng' }],
      isVerified: 1,
    },
  ],
};

const previewInventory = [
  {
    id: 9901,
    title: 'Sun-filled family home with pool and study',
    price: 4_850_000,
    listingType: 'sale',
    propertyType: 'house',
    bedrooms: 4,
    bathrooms: 3,
    area: 286,
    city: 'Johannesburg',
    suburb: 'Bryanston',
    location: 'Bryanston, Johannesburg',
    images: [{ url: '/properties/property-detail-preview-v1/hero-exterior.webp', isPrimary: 1 }],
    detailPresentation: { location: { label: 'Bryanston, Johannesburg' } },
  },
  {
    id: 9902,
    title: 'Modern apartment with balcony and skyline views',
    price: 2_450_000,
    listingType: 'sale',
    propertyType: 'apartment',
    bedrooms: 2,
    bathrooms: 2,
    area: 118,
    city: 'Johannesburg',
    suburb: 'Sandton',
    location: 'Sandton, Johannesburg',
    images: [{ url: '/properties/ZcWGSahwTdDK.jpg', isPrimary: 1 }],
    detailPresentation: { location: { label: 'Sandton, Johannesburg' } },
  },
];

export function previewAgencyCards(state: AgencyDiscoveryPreviewState): PreviewAgencyCard[] {
  if (!import.meta.env.DEV || state === 'live') return [];
  if (state === 'empty') return [];
  return state === 'sparse' ? previewCards.slice(0, 1) : previewCards;
}

export function previewAgencyProfile(slug: string): AgencyPublicProfileDto | null {
  if (!import.meta.env.DEV) return null;
  return slug === previewProfile.slug ? previewProfile : null;
}

export function previewAgencyInventory(slug: string): {
  items: typeof previewInventory;
  nextCursor: null;
} {
  if (!import.meta.env.DEV || slug !== previewProfile.slug) {
    return { items: [], nextCursor: null };
  }
  return { items: previewInventory, nextCursor: null };
}

export function previewAgencyInventoryLocations(slug: string) {
  if (!import.meta.env.DEV || slug !== previewProfile.slug) return [];
  return [
    { canonicalPlaceId: PLACE_SANDTON, label: 'Sandton, Johannesburg' },
    { canonicalPlaceId: PLACE_CENTURION, label: 'Centurion, Pretoria' },
  ];
}

export function previewAgencySettings() {
  return {
    agencyId: 9001,
    slug: previewProfile.slug,
    profile: {
      name: previewProfile.name,
      description: previewProfile.description,
      logoUrl: previewProfile.logoUrl,
      website: previewProfile.website,
      email: previewProfile.email,
      phone: previewProfile.phone,
      city: previewProfile.city,
      province: previewProfile.province,
    },
    coverageMode: 'declared' as const,
    serviceAreas: previewProfile.coverageAreas as Array<{
      canonicalPlaceId: string;
      name: string;
      type: string | null;
      url: string | null;
    }>,
    services: previewProfile.services.map(service => service.key) as any,
    propertySpecialisations: previewProfile.propertySpecialisations.map(item => item.key) as any,
    publicProfile: {
      eligible: true,
      isVerified: true,
      hasActivePaidEntitlement: true,
      requirements: [],
    },
  };
}
