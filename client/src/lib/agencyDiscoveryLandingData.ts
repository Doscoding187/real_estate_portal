import { HOME_PROVINCES } from './homeProvinceOptions';
import type {
  AgencyPropertySpecialisationKey,
  AgencyServiceKey,
} from '@shared/agencyDiscoveryCatalogues';

export type ProvinceCity = {
  name: string;
  placeId: string;
  placeType: string;
  scope: 'locality' | 'metro_city';
};

export type ProvinceDiscovery = {
  name: string;
  slug: string;
  placeId: string;
  image: string;
  description: string;
  cities: ProvinceCity[];
};

const provincePlaceId = (name: string) => HOME_PROVINCES.find(item => item.name === name)!.placeId;

const city = (
  name: string,
  placeId: string,
  placeType = 'town',
  scope: ProvinceCity['scope'] = 'metro_city',
): ProvinceCity => ({
  name,
  placeId,
  placeType,
  scope,
});

export const PROVINCE_DISCOVERY: ProvinceDiscovery[] = [
  {
    name: 'Gauteng',
    slug: 'gauteng',
    placeId: provincePlaceId('Gauteng'),
    image: '/images/province-guides-v1/gauteng-desktop.webp',
    description:
      "South Africa's economic heartland, from Johannesburg's northern suburbs to Pretoria, Centurion and the East Rand.",
    cities: [
      city('Johannesburg', 'pl-place-01-21f154cd5d0954c29ec7525f', 'city'),
      city('Pretoria', 'pl-place-01-d0401eba0f556a60bb02e528', 'city'),
      city('Centurion', 'pl-place-01-1a30ae4d635ef747d6c987df'),
      city('Sandton', 'pl-place-01-dee61758ef3bda7cd1a258ad', 'suburb', 'locality'),
      city('Midrand', 'pl-place-01-0614f47352b29b431aee83fd'),
    ],
  },
  {
    name: 'Western Cape',
    slug: 'western-cape',
    placeId: provincePlaceId('Western Cape'),
    image: '/images/province-guides-v1/western-cape-desktop.webp',
    description:
      'A diverse property market spanning Cape Town, the Winelands, the Garden Route and the West Coast.',
    cities: [
      city('Cape Town', 'pl-place-01-13ed41eeb1c2f1c0f9dd45b3', 'city'),
      city('Stellenbosch', 'pl-place-01-60511c8e98656bb21a7b3f50'),
      city('Paarl', 'pl-place-01-40ff640a847609c568e5abde'),
      city('George', 'pl-place-01-1eb4ae2cecb4fd8ed1730ad8'),
      city('Somerset West', 'pl-place-01-9cf07967dbc22c224ecbf1a7', 'city'),
    ],
  },
  {
    name: 'KwaZulu-Natal',
    slug: 'kwazulu-natal',
    placeId: provincePlaceId('KwaZulu-Natal'),
    image: '/images/province-guides-v1/kwazulu-natal-desktop.webp',
    description:
      'Coastal living, Midlands retreats and a strong commercial market centred on Durban and the North and South Coasts.',
    cities: [
      city('Durban', 'pl-place-01-64b4aab651d573698cb257be'),
      city('Pietermaritzburg', 'pl-place-01-2df398651d1ac5447c246db0', 'city'),
      city('Richards Bay', 'pl-place-01-decd604ff5f449979d6d6de6'),
      city('Ballito', 'pl-place-01-b66346f76c62941e18ca6ae8'),
      city('Newcastle', 'pl-place-01-9bdfc6eed6a3c97b689e449b'),
    ],
  },
  {
    name: 'Eastern Cape',
    slug: 'eastern-cape',
    placeId: provincePlaceId('Eastern Cape'),
    image: '/images/province-guides-v1/eastern-cape-desktop.webp',
    description:
      'From Gqeberha and East London to the Wild Coast and the Karoo, a province with coastline, agriculture and growth corridors.',
    cities: [
      city('Gqeberha', 'pl-place-01-ac826ee0a4e6b23f974d0b7a'),
      city('East London', 'pl-place-01-da9960b68468d9c88a0918eb'),
      city('Bhisho', 'pl-place-01-95a40859c42594218dc90b02', 'city'),
      city('Mthatha', 'pl-place-01-9f06b0a61b44728a4f40603d', 'city'),
    ],
  },
  {
    name: 'Free State',
    slug: 'free-state',
    placeId: provincePlaceId('Free State'),
    image: '/images/province-guides-v1/free-state-desktop.webp',
    description:
      'Centrally positioned between Gauteng and the Karoo, with established towns and agricultural property markets.',
    cities: [
      city('Bloemfontein', 'pl-place-01-f027383082fe13c5407c3a3e', 'city'),
      city('Bethlehem', 'pl-place-01-3723481c4f58965028b6cb4f'),
      city('Harrismith', 'pl-place-01-aa30076cd87ac9305ffc606d'),
      city('Sasolburg', 'pl-place-01-ba2381c2dc074299d222ae9f'),
    ],
  },
  {
    name: 'Limpopo',
    slug: 'limpopo',
    placeId: provincePlaceId('Limpopo'),
    image: '/images/province-guides-v1/limpopo-desktop.webp',
    description:
      'Bushveld, mining and agricultural markets across Polokwane, the Waterberg, Lowveld and northern regions.',
    cities: [
      city('Polokwane', 'pl-place-01-2fb67dcdf3f294d903c60f2e', 'city'),
      city('Thohoyandou', 'pl-place-01-7015905f27e3e0cd29bcb270'),
      city('Tzaneen', 'pl-place-01-2db98a85f33f124216dce4f9'),
      city('Mokopane', 'pl-place-01-200a92a34ca306b318e61f21'),
      city('Lephalale', 'pl-place-01-397b77dc6cc020a7a1b61ed2'),
    ],
  },
  {
    name: 'Mpumalanga',
    slug: 'mpumalanga',
    placeId: provincePlaceId('Mpumalanga'),
    image: '/images/province-guides-v1/mpumalanga-desktop.webp',
    description:
      'A gateway to the Lowveld, escarpment towns and industrial centres, with Lifestyle and country property options.',
    cities: [
      city('Mbombela', 'pl-place-01-0fee11726d524e50b89fb39d', 'city'),
      city('Secunda', 'pl-place-01-a42420ff1930099ea1ac058e'),
      city('Standerton', 'pl-place-01-c2652bb500d65c80cbbf6b48'),
    ],
  },
  {
    name: 'North West',
    slug: 'north-west',
    placeId: provincePlaceId('North West'),
    image: '/images/province-guides-v1/north-west-desktop.webp',
    description:
      'Mining, agriculture and bushveld estates around Mafikeng, Rustenburg, Potchefstroom and the Hartbeespoort area.',
    cities: [
      city('Mafikeng', 'pl-place-01-30239f30c13e9f470ac582a0', 'city'),
      city('Rustenburg', 'pl-place-01-0d515ac3b17971cbe6b3729e'),
      city('Potchefstroom', 'pl-place-01-7baabf7e9376a8c37c2fba54'),
      city('Brits', 'pl-place-01-4bd4dd7e99fcb8985d759bcd'),
      city('Klerksdorp', 'pl-place-01-aef2d7d7979759b0b74a0893'),
    ],
  },
  {
    name: 'Northern Cape',
    slug: 'noord-kaap',
    placeId: provincePlaceId('Northern Cape'),
    image: '/images/province-guides-v1/northern-cape-desktop.webp',
    description:
      "South Africa's largest and most sparsely populated province, with property markets from Kimberley to the Kalahari and Namaqualand.",
    cities: [
      city('Kimberley', 'pl-place-01-bd85870dd1c2331ba1900510', 'city'),
      city('Upington', 'pl-place-01-c33e52ca7cb349c0e3b4dc14'),
      city('De Aar', 'pl-place-01-0932a145aafdcffd89930064'),
      city('Springbok', 'pl-place-01-ecb7a4bded49c9a42ad35284'),
      city('Kuruman', 'pl-place-01-26c45e31af5ee57a6ef2c56a'),
    ],
  },
];

export const PROVINCE_DISCOVERY_BY_NAME = new Map(
  PROVINCE_DISCOVERY.map(province => [province.name, province]),
);

export type AgencyNeedTile = {
  key: string;
  label: string;
  description: string;
  /** Permanent repository asset retained for the live surface until preview assets are promoted. */
  image: string;
  /** Isolated development-preview photography. */
  previewImage: string;
  service?: AgencyServiceKey;
  specialisation?: AgencyPropertySpecialisationKey;
  intentLabel: string;
};

export const AGENCY_NEED_TILES: AgencyNeedTile[] = [
  {
    key: 'buying',
    label: 'Buying a property',
    description: 'Find an agency to help you buy with confidence.',
    image: '/properties/property-detail-preview-v1/hero-exterior.webp',
    previewImage: '/preview/agency-discovery/tiles/buying.webp',
    service: 'property_sales',
    intentLabel: 'Buying',
  },
  {
    key: 'selling',
    label: 'Selling your property',
    description: 'Get expert support to sell with confidence.',
    image: '/properties/property-detail-preview-v1/pool-garden.webp',
    previewImage: '/preview/agency-discovery/tiles/selling.webp',
    service: 'property_sales',
    intentLabel: 'Selling',
  },
  {
    key: 'finding-rental',
    label: 'Finding a rental',
    description: 'Discover trusted agencies with rental homes.',
    image: '/properties/ZcWGSahwTdDK.jpg',
    previewImage: '/preview/agency-discovery/tiles/finding-rental.webp',
    service: 'rentals_and_letting',
    intentLabel: 'Renting',
  },
  {
    key: 'letting',
    label: 'Letting your property',
    description: 'Partner with an agency to find quality tenants.',
    image: '/properties/property-detail-preview-v1/living-kitchen.webp',
    previewImage: '/preview/agency-discovery/tiles/letting.webp',
    service: 'rentals_and_letting',
    intentLabel: 'Letting',
  },
  {
    key: 'commercial',
    label: 'Commercial property',
    description: 'Find specialists in commercial and business property.',
    image: '/images/categories/offices-480.webp',
    previewImage: '/preview/agency-discovery/tiles/commercial.webp',
    specialisation: 'commercial_property',
    intentLabel: 'Commercial property',
  },
  {
    key: 'new-developments',
    label: 'New developments',
    description: 'Explore new-build and off-plan property opportunities.',
    image: '/properties/40O7UI0lbxUn.jpg',
    previewImage: '/preview/agency-discovery/tiles/new-developments.webp',
    specialisation: 'new_developments',
    intentLabel: 'New developments',
  },
];

export type PreviewAgencyStory = {
  id: string;
  category: string;
  title: string;
  excerpt: string;
  image: string;
  imageAlt: string;
  href: string;
  readTime: string;
};

/** Development-only editorial preview. Live production hides the collection until published content exists. */
export const PREVIEW_AGENCY_STORIES: PreviewAgencyStory[] = [
  {
    id: 'agency-spotlight',
    category: 'Agency spotlight',
    title: 'How Northpoint Realty helps families find home',
    excerpt:
      'A fictional spotlight on a Johannesburg agency built around local advice and long-term client relationships.',
    image: '/preview/agency-discovery/covers/northpoint.webp',
    imageAlt: 'Fictional Sandton family home for agency spotlight preview',
    href: '/insights/property-insights',
    readTime: '4 min read',
  },
  {
    id: 'founder-interview',
    category: 'Founder interview',
    title: 'Building a boutique agency with purpose',
    excerpt:
      'A fictional founder conversation on starting small, choosing a niche and earning trust in a competitive market.',
    image: '/preview/agency-discovery/stories/founder-spotlight.webp',
    imageAlt: 'Fictional founder portrait for the development preview',
    href: '/insights/property-insights',
    readTime: '5 min read',
  },
  {
    id: 'independent-agency-story',
    category: 'Independent agency story',
    title: 'How a small Cape Town team stays close to its clients',
    excerpt:
      'A fictional look at how an independent rental specialist balances personal service with steady growth.',
    image: '/preview/agency-discovery/stories/emerging-agency.webp',
    imageAlt: 'Fictional agency consultation for the development preview',
    href: '/insights/blog',
    readTime: '3 min read',
  },
  {
    id: 'market-expertise',
    category: 'Local market expertise',
    title: 'Why local expertise still matters',
    excerpt:
      'A fictional market view on street-level knowledge, pricing and helping buyers and sellers make informed moves.',
    image: '/preview/agency-discovery/stories/market-insight.webp',
    imageAlt: 'Fictional Cape Town property market preview',
    href: '/insights/market-trends',
    readTime: '5 min read',
  },
];
