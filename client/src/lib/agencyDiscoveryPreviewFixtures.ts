import type {
  AgencyDiscoveryCardDto,
  AgencyDiscoveryCoverageArea,
  AgencyPublicBrandingDto,
  AgencyPublicProfileDto,
} from '../../../server/services/agencyPublicProfileService';
import type { PublicPropertyType } from '@shared/property-taxonomy';
import { homeProvincePlaceId } from './homeProvinceOptions';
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
  propertyCount?: number | null;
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
const PLACE_POTCHEFSTROOM = 'pl-place-01-7baabf7e9376a8c37c2fba54';

/**
 * Fictional preview cards reuse canonical Place identities and the same
 * hierarchy shape the server projects from Place Authority. The context is
 * preview-only so the approved discovery surfaces can be reviewed with
 * province → city/town → suburb refinement before live agency coverage exists.
 */
const PREVIEW_PLACE_SPECS: Record<
  string,
  {
    label: string;
    scope: 'province' | 'metro_city' | 'locality';
    provinceName: string;
    cityName: string | null;
    cityPlaceId?: string | null;
  }
> = {
  [PLACE_SANDTON]: {
    label: 'Sandton, Johannesburg, Gauteng',
    scope: 'locality',
    provinceName: 'Gauteng',
    cityName: 'Johannesburg',
    cityPlaceId: PLACE_JOHANNESBURG,
  },
  [PLACE_JOHANNESBURG]: {
    label: 'Johannesburg, Gauteng',
    scope: 'metro_city',
    provinceName: 'Gauteng',
    cityName: 'Johannesburg',
  },
  [PLACE_PRETORIA]: {
    label: 'Pretoria, Gauteng',
    scope: 'metro_city',
    provinceName: 'Gauteng',
    cityName: 'Pretoria',
  },
  [PLACE_CENTURION]: {
    label: 'Centurion, Gauteng',
    scope: 'metro_city',
    provinceName: 'Gauteng',
    cityName: 'Centurion',
  },
  [PLACE_MIDRAND]: {
    label: 'Midrand, Gauteng',
    scope: 'metro_city',
    provinceName: 'Gauteng',
    cityName: 'Midrand',
  },
  [PLACE_CAPE_TOWN]: {
    label: 'Cape Town, Western Cape',
    scope: 'metro_city',
    provinceName: 'Western Cape',
    cityName: 'Cape Town',
  },
  [PLACE_STELLENBOSCH]: {
    label: 'Stellenbosch, Western Cape',
    scope: 'metro_city',
    provinceName: 'Western Cape',
    cityName: 'Stellenbosch',
  },
  [PLACE_DURBAN]: {
    label: 'Durban, KwaZulu-Natal',
    scope: 'metro_city',
    provinceName: 'KwaZulu-Natal',
    cityName: 'Durban',
  },
  [PLACE_BALLITO]: {
    label: 'Ballito, KwaZulu-Natal',
    scope: 'metro_city',
    provinceName: 'KwaZulu-Natal',
    cityName: 'Ballito',
  },
  [PLACE_GQEBERHA]: {
    label: 'Gqeberha, Eastern Cape',
    scope: 'metro_city',
    provinceName: 'Eastern Cape',
    cityName: 'Gqeberha',
  },
  [PLACE_EAST_LONDON]: {
    label: 'East London, Eastern Cape',
    scope: 'metro_city',
    provinceName: 'Eastern Cape',
    cityName: 'East London',
  },
  [PLACE_BLOEMFONTEIN]: {
    label: 'Bloemfontein, Free State',
    scope: 'metro_city',
    provinceName: 'Free State',
    cityName: 'Bloemfontein',
  },
  [PLACE_KIMBERLEY]: {
    label: 'Kimberley, Northern Cape',
    scope: 'metro_city',
    provinceName: 'Northern Cape',
    cityName: 'Kimberley',
  },
  [PLACE_POTCHEFSTROOM]: {
    label: 'Potchefstroom, North West',
    scope: 'metro_city',
    provinceName: 'North West',
    cityName: 'Potchefstroom',
  },
};

function previewCoverage(placeId: string): AgencyDiscoveryCoverageArea {
  const spec = PREVIEW_PLACE_SPECS[placeId];
  const provincePlaceId = homeProvincePlaceId(spec.provinceName) ?? null;
  return {
    canonicalPlaceId: placeId,
    label: spec.label,
    scope: spec.scope,
    provincePlaceId,
    provinceName: spec.provinceName,
    cityPlaceId:
      spec.cityPlaceId !== undefined
        ? spec.cityPlaceId
        : spec.scope === 'metro_city'
          ? placeId
          : null,
    cityName: spec.cityName,
  };
}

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
      previewCoverage(PLACE_SANDTON),
      previewCoverage(PLACE_CENTURION),
      previewCoverage(PLACE_MIDRAND),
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
    propertyCount: 8,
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
    coverageAreas: [previewCoverage(PLACE_CAPE_TOWN), previewCoverage(PLACE_STELLENBOSCH)],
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
    propertyCount: 5,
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
    coverageAreas: [previewCoverage(PLACE_PRETORIA), previewCoverage(PLACE_CENTURION)],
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
    coverageAreas: [previewCoverage(PLACE_DURBAN), previewCoverage(PLACE_BALLITO)],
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
    coverageAreas: [previewCoverage(PLACE_SANDTON), previewCoverage(PLACE_MIDRAND)],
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
      previewCoverage(PLACE_KIMBERLEY),
      previewCoverage(PLACE_BLOEMFONTEIN),
      previewCoverage(PLACE_POTCHEFSTROOM),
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
    propertyCount: 2,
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
    coverageAreas: [previewCoverage(PLACE_CAPE_TOWN), previewCoverage(PLACE_STELLENBOSCH)],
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
    coverageAreas: [previewCoverage(PLACE_GQEBERHA), previewCoverage(PLACE_EAST_LONDON)],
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

/* ------------------------------------------------------------------ */
/* Agency microsite development previews (fictional, dev-only)        */
/* ------------------------------------------------------------------ */

const PLACE_BRYANSTON = 'pl-place-01-f175328139bb845a4645b9d4';

type PreviewInventoryItem = {
  id: number;
  title: string;
  price: number;
  listingType: 'sale' | 'rent';
  propertyType: string;
  bedrooms: number;
  bathrooms: number;
  area: number;
  city: string;
  suburb: string;
  location: string;
  canonicalPlaceId: string;
  images: Array<{ url: string; isPrimary: number }>;
  detailPresentation: { location: { label: string } };
};

const PREVIEW_PLACE_MEMBERS: Record<string, string[]> = {
  [PLACE_JOHANNESBURG]: [PLACE_JOHANNESBURG, PLACE_SANDTON, PLACE_BRYANSTON],
  [PLACE_MIDRAND]: [PLACE_MIDRAND],
  [PLACE_CENTURION]: [PLACE_CENTURION],
  [PLACE_CAPE_TOWN]: [PLACE_CAPE_TOWN],
  [PLACE_STELLENBOSCH]: [PLACE_STELLENBOSCH],
  [PLACE_KIMBERLEY]: [PLACE_KIMBERLEY],
  [PLACE_BLOEMFONTEIN]: [PLACE_BLOEMFONTEIN],
};

const northpointProfile: AgencyPublicProfileDto = {
  id: 9001,
  slug: 'preview-northpoint-realty',
  name: 'Northpoint Realty',
  description:
    'Northpoint Realty is a full-service residential agency representing family homes, apartments and lifestyle estates across Johannesburg’s northern suburbs.\n\nWe are a team of local specialists who believe property advice should be honest, considered and grounded in what buyers are actually paying — street by street. From first valuation to final transfer, a senior team member stays close to your move.\n\nOur clients come back to us as sellers, landlords, buyers and tenants. That quiet continuity is the part of our business we are proudest of.',
  logoUrl: '/preview/agency-discovery/brands/northpoint.svg',
  website: 'https://northpoint.example.test',
  email: 'hello@northpoint.example.test',
  phone: '+27 11 000 0000',
  city: 'Johannesburg',
  province: 'Gauteng',
  isVerified: 1,
  joinedAt: '2019-03-12T00:00:00.000Z',
  acceptingEnquiries: true,
  agentCount: 3,
  coverageSource: 'agency_declared',
  coverageAreas: [
    {
      canonicalPlaceId: PLACE_JOHANNESBURG,
      name: 'Johannesburg, Gauteng',
      type: 'city',
      url: null,
    },
    { canonicalPlaceId: PLACE_MIDRAND, name: 'Midrand, Gauteng', type: 'city', url: null },
    {
      canonicalPlaceId: PLACE_CENTURION,
      name: 'Centurion, Gauteng',
      type: 'city',
      url: null,
    },
  ],
  services: agencyServiceOptions([
    'property_sales',
    'rentals_and_letting',
    'property_management',
    'property_valuations',
    'landlord_representation',
  ]),
  propertySpecialisations: agencyPropertySpecialisationOptions([
    'residential_property',
    'apartments_and_sectional_title',
    'luxury_property',
    'investment_property',
  ]),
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
      slug: 'preview-nandi-dlamini',
      firstName: 'Nandi',
      lastName: 'Dlamini',
      displayName: 'Nandi Dlamini',
      profileImage: '/preview/agency-discovery/stories/founder-spotlight.webp',
      role: 'agent',
      specialization: 'Luxury property · Sandton & Bryanston',
      areasServed: [
        { canonicalPlaceId: PLACE_SANDTON, label: 'Sandton, Johannesburg, Gauteng' },
        { canonicalPlaceId: PLACE_BRYANSTON, label: 'Bryanston, Johannesburg, Gauteng' },
      ],
      isVerified: 1,
    },
    {
      id: 9103,
      slug: 'preview-pieter-van-der-merwe',
      firstName: 'Pieter',
      lastName: 'van der Merwe',
      displayName: 'Pieter van der Merwe',
      profileImage: '/properties/preview-professionals/agent-pieter-sample.jpg',
      role: 'agent',
      specialization: 'Family homes & rentals · Centurion and Midrand',
      areasServed: [
        { canonicalPlaceId: PLACE_CENTURION, label: 'Centurion, Gauteng' },
        { canonicalPlaceId: PLACE_MIDRAND, label: 'Midrand, Gauteng' },
      ],
      isVerified: 1,
    },
  ],
};

const urbanNestProfile: AgencyPublicProfileDto = {
  id: 9002,
  slug: 'preview-urban-nest-properties',
  name: 'Urban Nest Properties',
  description:
    'Urban Nest Properties is a Cape Town rental and property management specialist helping tenants find well-run city homes and helping landlords protect their investments.\n\nFrom Gardens and the city centre to Stellenbosch, we handle tenant sourcing, vetting, lease administration, inspections and day-to-day maintenance — one accountable team from first viewing to renewal.',
  logoUrl: '/preview/agency-discovery/brands/urban-nest.svg',
  website: 'https://urbannest.example.test',
  email: 'hello@urbannest.example.test',
  phone: '+27 21 000 0000',
  city: 'Cape Town',
  province: 'Western Cape',
  isVerified: 1,
  joinedAt: daysAgo(42),
  acceptingEnquiries: true,
  agentCount: 2,
  coverageSource: 'agency_declared',
  coverageAreas: [
    {
      canonicalPlaceId: PLACE_CAPE_TOWN,
      name: 'Cape Town, Western Cape',
      type: 'city',
      url: null,
    },
    {
      canonicalPlaceId: PLACE_STELLENBOSCH,
      name: 'Stellenbosch, Western Cape',
      type: 'city',
      url: null,
    },
  ],
  services: agencyServiceOptions([
    'rentals_and_letting',
    'property_management',
    'landlord_representation',
    'buyer_representation',
  ]),
  propertySpecialisations: agencyPropertySpecialisationOptions([
    'apartments_and_sectional_title',
    'investment_property',
    'student_accommodation',
  ]),
  team: [
    {
      id: 9201,
      slug: 'preview-lerato-khumalo',
      firstName: 'Lerato',
      lastName: 'Khumalo',
      displayName: 'Lerato Khumalo',
      profileImage: '/preview/agency-discovery/stories/founder-spotlight.webp',
      role: 'principal_agent',
      specialization: 'Rentals & landlord services · Cape Town',
      areasServed: [{ canonicalPlaceId: PLACE_CAPE_TOWN, label: 'Cape Town, Western Cape' }],
      isVerified: 1,
    },
    {
      id: 9202,
      slug: 'preview-james-arendse',
      firstName: 'James',
      lastName: 'Arendse',
      displayName: 'James Arendse',
      profileImage: '/properties/preview-professionals/agent-pieter-sample.jpg',
      role: 'agent',
      specialization: 'Tenant placements · Cape Town & Stellenbosch',
      areasServed: [
        { canonicalPlaceId: PLACE_CAPE_TOWN, label: 'Cape Town, Western Cape' },
        { canonicalPlaceId: PLACE_STELLENBOSCH, label: 'Stellenbosch, Western Cape' },
      ],
      isVerified: 1,
    },
  ],
};

const karooProfile: AgencyPublicProfileDto = {
  id: 9006,
  slug: 'preview-karoo-country-collective',
  name: 'Karoo & Country Collective',
  description:
    'Karoo & Country Collective is an independent agency representing town homes, farms, smallholdings and plots across the Karoo and Free State.\n\nWe are a small team who know the towns, water rights and dirt roads personally. Every mandate is handled by a partner from the first conversation to the day the keys change hands.',
  logoUrl: '/preview/agency-discovery/brands/karoo-country.svg',
  website: 'https://karooandcountry.example.test',
  email: 'hello@karooandcountry.example.test',
  phone: '+27 53 000 0000',
  city: 'Kimberley',
  province: 'Northern Cape',
  isVerified: 1,
  joinedAt: '2019-05-21T00:00:00.000Z',
  acceptingEnquiries: true,
  agentCount: 2,
  coverageSource: 'agency_declared',
  coverageAreas: [
    {
      canonicalPlaceId: PLACE_KIMBERLEY,
      name: 'Kimberley, Northern Cape',
      type: 'city',
      url: null,
    },
    {
      canonicalPlaceId: PLACE_BLOEMFONTEIN,
      name: 'Bloemfontein, Free State',
      type: 'city',
      url: null,
    },
  ],
  services: agencyServiceOptions(['property_sales', 'property_valuations']),
  propertySpecialisations: agencyPropertySpecialisationOptions([
    'residential_property',
    'land_and_plots',
  ]),
  team: [
    {
      id: 9301,
      slug: 'preview-marius-kotze',
      firstName: 'Marius',
      lastName: 'Kotze',
      displayName: 'Marius Kotze',
      profileImage: '/properties/preview-professionals/agent-pieter-sample.jpg',
      role: 'principal_agent',
      specialization: 'Town, farm and smallholding sales · Karoo',
      areasServed: [{ canonicalPlaceId: PLACE_KIMBERLEY, label: 'Kimberley, Northern Cape' }],
      isVerified: 1,
    },
    {
      id: 9302,
      slug: 'preview-thandi-mokoena',
      firstName: 'Thandi',
      lastName: 'Mokoena',
      displayName: 'Thandi Mokoena',
      profileImage: '/properties/preview-professionals/agent-thandi-sample.jpg',
      role: 'agent',
      specialization: 'Residential and land sales · Free State',
      areasServed: [{ canonicalPlaceId: PLACE_BLOEMFONTEIN, label: 'Bloemfontein, Free State' }],
      isVerified: 1,
    },
  ],
};

const newAgencyProfile: AgencyPublicProfileDto = {
  id: 9010,
  slug: 'preview-new-agency',
  name: 'New Horizon Realty',
  description: null,
  logoUrl: null,
  website: null,
  email: 'hello@newhorizon.example.test',
  phone: null,
  city: 'Durban',
  province: 'KwaZulu-Natal',
  isVerified: 1,
  joinedAt: daysAgo(3),
  acceptingEnquiries: true,
  agentCount: 0,
  coverageSource: 'agency_declared',
  coverageAreas: [],
  services: agencyServiceOptions(['property_sales']),
  propertySpecialisations: [],
  team: [],
};

function simplePreviewProfile(card: PreviewAgencyCard): AgencyPublicProfileDto {
  return {
    id: card.id,
    slug: card.slug,
    name: card.name,
    description: card.description,
    logoUrl: card.logoUrl,
    website: `https://${card.slug}.example.test`,
    email: `hello@${card.slug}.example.test`,
    phone: '+27 11 000 0000',
    city: card.city,
    province: card.province,
    isVerified: card.isVerified,
    joinedAt: card.joinedAt,
    acceptingEnquiries: true,
    agentCount: card.agentCount,
    coverageSource: card.coverageSource,
    coverageAreas: card.coverageAreas.map(area => ({
      canonicalPlaceId: area.canonicalPlaceId,
      name: area.label,
      type:
        area.scope === 'locality'
          ? 'suburb'
          : area.scope === 'metro_city'
            ? 'city'
            : area.scope === 'province'
              ? 'province'
              : null,
      url: null,
    })),
    services: card.services,
    propertySpecialisations: card.propertySpecialisations,
    team: [],
  };
}

const previewProfilesBySlug: Record<string, AgencyPublicProfileDto> = {
  [northpointProfile.slug]: northpointProfile,
  [urbanNestProfile.slug]: urbanNestProfile,
  [karooProfile.slug]: karooProfile,
  [newAgencyProfile.slug]: newAgencyProfile,
  ...Object.fromEntries(
    previewCards
      .filter(
        card =>
          ![
            northpointProfile.slug,
            urbanNestProfile.slug,
            karooProfile.slug,
            newAgencyProfile.slug,
          ].includes(card.slug),
      )
      .map(card => [card.slug, simplePreviewProfile(card)]),
  ),
};

const PREVIEW_IMAGES = {
  heroExterior: '/properties/property-detail-preview-v1/hero-exterior.webp',
  arrivalExterior: '/properties/property-detail-preview-v1/arrival-exterior.webp',
  livingKitchen: '/properties/property-detail-preview-v1/living-kitchen.webp',
  poolGarden: '/properties/property-detail-preview-v1/pool-garden.webp',
  principalSuite: '/properties/property-detail-preview-v1/principal-suite.webp',
  study: '/properties/property-detail-preview-v1/study.webp',
  apartment: '/properties/ZcWGSahwTdDK.jpg',
  northpointCover: '/preview/agency-discovery/covers/northpoint.webp',
  summitCover: '/preview/agency-discovery/covers/summit.webp',
  urbanNestCover: '/preview/agency-discovery/covers/urban-nest.webp',
  karooCover: '/preview/agency-discovery/covers/karoo-country.webp',
  legacyCover: '/preview/agency-discovery/covers/legacy-co.webp',
};

const northpointInventory: PreviewInventoryItem[] = [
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
    suburb: 'Sandton',
    location: 'Sandton, Johannesburg',
    canonicalPlaceId: PLACE_SANDTON,
    images: [{ url: PREVIEW_IMAGES.heroExterior, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Sandton, Johannesburg' } },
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
    canonicalPlaceId: PLACE_SANDTON,
    images: [{ url: PREVIEW_IMAGES.apartment, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Sandton, Johannesburg' } },
  },
  {
    id: 9903,
    title: 'Family home with garden in a quiet crescent',
    price: 3_695_000,
    listingType: 'sale',
    propertyType: 'house',
    bedrooms: 4,
    bathrooms: 3,
    area: 310,
    city: 'Johannesburg',
    suburb: 'Bryanston',
    location: 'Bryanston, Johannesburg',
    canonicalPlaceId: PLACE_BRYANSTON,
    images: [{ url: PREVIEW_IMAGES.poolGarden, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Bryanston, Johannesburg' } },
  },
  {
    id: 9904,
    title: 'Lock-up-and-go townhouse with private garden',
    price: 2_195_000,
    listingType: 'sale',
    propertyType: 'townhouse',
    bedrooms: 3,
    bathrooms: 2,
    area: 165,
    city: 'Centurion',
    suburb: 'Centurion',
    location: 'Centurion, Gauteng',
    canonicalPlaceId: PLACE_CENTURION,
    images: [{ url: PREVIEW_IMAGES.livingKitchen, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Centurion, Gauteng' } },
  },
  {
    id: 9905,
    title: 'Architect-designed home with entertainer’s patio',
    price: 5_250_000,
    listingType: 'sale',
    propertyType: 'house',
    bedrooms: 5,
    bathrooms: 4,
    area: 340,
    city: 'Midrand',
    suburb: 'Midrand',
    location: 'Midrand, Gauteng',
    canonicalPlaceId: PLACE_MIDRAND,
    images: [{ url: PREVIEW_IMAGES.arrivalExterior, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Midrand, Gauteng' } },
  },
  {
    id: 9806,
    title: 'Two-bedroom apartment with concierge and gym',
    price: 21_500,
    listingType: 'rent',
    propertyType: 'apartment',
    bedrooms: 2,
    bathrooms: 2,
    area: 92,
    city: 'Johannesburg',
    suburb: 'Sandton',
    location: 'Sandton, Johannesburg',
    canonicalPlaceId: PLACE_SANDTON,
    images: [{ url: PREVIEW_IMAGES.principalSuite, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Sandton, Johannesburg' } },
  },
  {
    id: 9807,
    title: 'Family home with garden in a quiet crescent',
    price: 29_500,
    listingType: 'rent',
    propertyType: 'house',
    bedrooms: 4,
    bathrooms: 3,
    area: 310,
    city: 'Centurion',
    suburb: 'Centurion',
    location: 'Centurion, Gauteng',
    canonicalPlaceId: PLACE_CENTURION,
    images: [{ url: PREVIEW_IMAGES.summitCover, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Centurion, Gauteng' } },
  },
  {
    id: 9808,
    title: 'Modern townhouse in a gated estate',
    price: 18_900,
    listingType: 'rent',
    propertyType: 'townhouse',
    bedrooms: 3,
    bathrooms: 2,
    area: 180,
    city: 'Midrand',
    suburb: 'Midrand',
    location: 'Midrand, Gauteng',
    canonicalPlaceId: PLACE_MIDRAND,
    images: [{ url: PREVIEW_IMAGES.study, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Midrand, Gauteng' } },
  },
];

const urbanNestInventory: PreviewInventoryItem[] = [
  {
    id: 9701,
    title: 'Garden townhouse with shared pool',
    price: 22_500,
    listingType: 'rent',
    propertyType: 'townhouse',
    bedrooms: 2,
    bathrooms: 2,
    area: 96,
    city: 'Stellenbosch',
    suburb: 'Stellenbosch Central',
    location: 'Stellenbosch, Western Cape',
    canonicalPlaceId: PLACE_STELLENBOSCH,
    images: [{ url: PREVIEW_IMAGES.arrivalExterior, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Stellenbosch, Western Cape' } },
  },
  {
    id: 9702,
    title: 'Student-friendly apartment near campus',
    price: 11_900,
    listingType: 'rent',
    propertyType: 'apartment',
    bedrooms: 1,
    bathrooms: 1,
    area: 42,
    city: 'Stellenbosch',
    suburb: 'Stellenbosch Central',
    location: 'Stellenbosch, Western Cape',
    canonicalPlaceId: PLACE_STELLENBOSCH,
    images: [{ url: PREVIEW_IMAGES.apartment, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Stellenbosch, Western Cape' } },
  },
  {
    id: 9703,
    title: 'Two-bedroom rental with secure parking',
    price: 19_500,
    listingType: 'rent',
    propertyType: 'apartment',
    bedrooms: 2,
    bathrooms: 2,
    area: 82,
    city: 'Cape Town',
    suburb: 'Gardens',
    location: 'Cape Town, Western Cape',
    canonicalPlaceId: PLACE_CAPE_TOWN,
    images: [{ url: PREVIEW_IMAGES.principalSuite, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Cape Town, Western Cape' } },
  },
  {
    id: 9704,
    title: 'Modern one-bedroom in the city centre',
    price: 14_500,
    listingType: 'rent',
    propertyType: 'apartment',
    bedrooms: 1,
    bathrooms: 1,
    area: 48,
    city: 'Cape Town',
    suburb: 'Cape Town City Centre',
    location: 'Cape Town, Western Cape',
    canonicalPlaceId: PLACE_CAPE_TOWN,
    images: [{ url: PREVIEW_IMAGES.study, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Cape Town, Western Cape' } },
  },
  {
    id: 9705,
    title: 'Sunlit apartment with balcony in Gardens',
    price: 17_800,
    listingType: 'rent',
    propertyType: 'apartment',
    bedrooms: 2,
    bathrooms: 1,
    area: 64,
    city: 'Cape Town',
    suburb: 'Gardens',
    location: 'Cape Town, Western Cape',
    canonicalPlaceId: PLACE_CAPE_TOWN,
    images: [{ url: PREVIEW_IMAGES.livingKitchen, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Cape Town, Western Cape' } },
  },
];

const karooInventory: PreviewInventoryItem[] = [
  {
    id: 9601,
    title: 'Smallholding with water rights on the city edge',
    price: 1_895_000,
    listingType: 'sale',
    propertyType: 'farm',
    bedrooms: 3,
    bathrooms: 2,
    area: 850,
    city: 'Bloemfontein',
    suburb: 'Bloemfontein',
    location: 'Bloemfontein, Free State',
    canonicalPlaceId: PLACE_BLOEMFONTEIN,
    images: [{ url: PREVIEW_IMAGES.karooCover, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Bloemfontein, Free State' } },
  },
  {
    id: 9602,
    title: 'Three-bedroom home with established garden',
    price: 2_150_000,
    listingType: 'sale',
    propertyType: 'house',
    bedrooms: 3,
    bathrooms: 2,
    area: 180,
    city: 'Kimberley',
    suburb: 'Kimberley',
    location: 'Kimberley, Northern Cape',
    canonicalPlaceId: PLACE_KIMBERLEY,
    images: [{ url: PREVIEW_IMAGES.legacyCover, isPrimary: 1 }],
    detailPresentation: { location: { label: 'Kimberley, Northern Cape' } },
  },
];

const previewInventoryBySlug: Record<string, PreviewInventoryItem[]> = {
  [northpointProfile.slug]: northpointInventory,
  [urbanNestProfile.slug]: urbanNestInventory,
  [karooProfile.slug]: karooInventory,
  [newAgencyProfile.slug]: [],
};

const previewBrandingBySlug: Record<string, AgencyPublicBrandingDto | null> = {
  [northpointProfile.slug]: {
    primaryColor: '#B2553B',
    secondaryColor: '#6E7355',
    accentColor: '#96432C',
    logoUrl: '/preview/agency-discovery/brands/northpoint.svg',
    tagline: 'Homes with a sense of place.',
  },
  [urbanNestProfile.slug]: {
    primaryColor: '#1F6F78',
    secondaryColor: '#C9A227',
    accentColor: '#145257',
    logoUrl: '/preview/agency-discovery/brands/urban-nest.svg',
    tagline: 'City living, well managed.',
  },
  [karooProfile.slug]: null,
  [newAgencyProfile.slug]: null,
};

const previewStoryImagesBySlug: Record<
  string,
  { url: string; alt: string; caption: string } | null
> = {
  [northpointProfile.slug]: {
    url: PREVIEW_IMAGES.northpointCover,
    alt: 'Contemporary Johannesburg home at dusk',
    caption: 'From the Northpoint Realty portfolio',
  },
  [urbanNestProfile.slug]: {
    url: PREVIEW_IMAGES.urbanNestCover,
    alt: 'Apartment building in Cape Town',
    caption: 'From the Urban Nest Properties portfolio',
  },
  [karooProfile.slug]: {
    url: PREVIEW_IMAGES.karooCover,
    alt: 'Open countryside at sunrise in the Karoo',
    caption: 'From the Karoo & Country Collective portfolio',
  },
  [newAgencyProfile.slug]: null,
};

const previewJournalBySlug: Record<
  string,
  Array<{
    id: string;
    category: string;
    title: string;
    readTime: string;
    image: string;
    alt: string;
  }>
> = {
  [northpointProfile.slug]: [
    {
      id: 'np-market',
      category: 'Market note',
      title: 'What buyers are looking for in Sandton and Bryanston right now',
      readTime: '5 min read',
      image: PREVIEW_IMAGES.summitCover,
      alt: 'Family home representing the northern suburbs market',
    },
    {
      id: 'np-team',
      category: 'Team story',
      title: 'Meet the team behind Northpoint Realty',
      readTime: '3 min read',
      image: '/preview/agency-discovery/stories/emerging-agency.webp',
      alt: 'Two property professionals in conversation',
    },
    {
      id: 'np-seller-guide',
      category: 'Seller guide',
      title: 'A practical guide to selling in a quieter market',
      readTime: '6 min read',
      image: PREVIEW_IMAGES.study,
      alt: 'Calm home study interior',
    },
  ],
  [urbanNestProfile.slug]: [
    {
      id: 'un-rentals',
      category: 'Market note',
      title: 'Cape Town rentals: what tenants are looking for this season',
      readTime: '4 min read',
      image: PREVIEW_IMAGES.urbanNestCover,
      alt: 'Apartment building in Cape Town',
    },
    {
      id: 'un-landlords',
      category: 'Landlord guide',
      title: 'Five questions landlords ask before letting',
      readTime: '5 min read',
      image: '/preview/agency-discovery/stories/emerging-agency.webp',
      alt: 'Property professionals in conversation with a client',
    },
  ],
  [karooProfile.slug]: [],
  [newAgencyProfile.slug]: [],
};

export function previewAgencyCards(state: AgencyDiscoveryPreviewState): PreviewAgencyCard[] {
  if (!import.meta.env.DEV || state === 'live') return [];
  if (state === 'empty') return [];
  return state === 'sparse' ? previewCards.slice(0, 1) : previewCards;
}

export function previewAgencyProfile(slug: string): AgencyPublicProfileDto | null {
  if (!import.meta.env.DEV) return null;
  return previewProfilesBySlug[slug] ?? null;
}

export function previewAgencyBranding(slug: string): AgencyPublicBrandingDto | null {
  if (!import.meta.env.DEV) return null;
  return previewBrandingBySlug[slug] ?? null;
}

export function previewAgencyStoryImage(
  slug: string,
): { url: string; alt: string; caption: string } | null {
  if (!import.meta.env.DEV) return null;
  return previewStoryImagesBySlug[slug] ?? null;
}

export function previewAgencyJournal(slug: string) {
  if (!import.meta.env.DEV) return [];
  return (previewJournalBySlug[slug] ?? []).map(article => ({ ...article }));
}

export type PreviewInventoryPageOptions = {
  limit: number;
  cursor?: number;
  listingType?: 'sale' | 'rent';
  propertyType?: PublicPropertyType;
  canonicalPlaceId?: string;
  sort?: 'newest' | 'oldest';
};

export function previewAgencyInventoryPage(slug: string, options: PreviewInventoryPageOptions) {
  if (!import.meta.env.DEV) return { items: [] as PreviewInventoryItem[], nextCursor: null };
  const all = previewInventoryBySlug[slug] ?? [];
  let matching = all.slice();
  if (options.listingType) {
    matching = matching.filter(item => item.listingType === options.listingType);
  }
  if (options.propertyType) {
    matching = matching.filter(item => item.propertyType === options.propertyType);
  }
  if (options.canonicalPlaceId) {
    const memberIds = new Set(
      PREVIEW_PLACE_MEMBERS[options.canonicalPlaceId] ?? [options.canonicalPlaceId],
    );
    matching = matching.filter(item => memberIds.has(item.canonicalPlaceId));
  }
  const sort = options.sort ?? 'newest';
  matching.sort((a, b) => (sort === 'oldest' ? a.id - b.id : b.id - a.id));
  if (options.cursor) {
    matching =
      sort === 'oldest'
        ? matching.filter(item => item.id > (options.cursor as number))
        : matching.filter(item => item.id < (options.cursor as number));
  }
  const items = matching.slice(0, Math.max(1, options.limit));
  const nextCursor =
    matching.length > items.length && items.length > 0 ? items[items.length - 1].id : null;
  return {
    items: items.map(item => ({ ...item, images: item.images.map(image => ({ ...image })) })),
    nextCursor,
  };
}

export function previewAgencyInventory(slug: string): {
  items: PreviewInventoryItem[];
  nextCursor: null;
} {
  if (!import.meta.env.DEV) return { items: [], nextCursor: null };
  const items = (previewInventoryBySlug[slug] ?? [])
    .slice()
    .sort((a, b) => b.id - a.id)
    .map(item => ({ ...item, images: item.images.map(image => ({ ...image })) }));
  return { items, nextCursor: null };
}

export function previewAgencyInventoryLocations(slug: string) {
  if (!import.meta.env.DEV) return [];
  const seen = new Map<string, string>();
  for (const item of previewInventoryBySlug[slug] ?? []) {
    if (!item.canonicalPlaceId || seen.has(item.canonicalPlaceId)) continue;
    seen.set(item.canonicalPlaceId, item.detailPresentation.location.label);
  }
  return Array.from(seen.entries())
    .map(([canonicalPlaceId, label]) => ({ canonicalPlaceId, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function previewAgencySettings() {
  return {
    agencyId: northpointProfile.id,
    slug: northpointProfile.slug,
    profile: {
      name: northpointProfile.name,
      description: northpointProfile.description,
      logoUrl: northpointProfile.logoUrl,
      website: northpointProfile.website,
      email: northpointProfile.email,
      phone: northpointProfile.phone,
      city: northpointProfile.city,
      province: northpointProfile.province,
    },
    coverageMode: 'declared' as const,
    serviceAreas: northpointProfile.coverageAreas as Array<{
      canonicalPlaceId: string;
      name: string;
      type: string | null;
      url: string | null;
    }>,
    services: northpointProfile.services.map(service => service.key) as any,
    propertySpecialisations: northpointProfile.propertySpecialisations.map(item => item.key) as any,
    publicProfile: {
      eligible: true,
      isVerified: true,
      hasActivePaidEntitlement: true,
      requirements: [],
    },
  };
}
