/* global console, process, Buffer, URL */
// LOCAL PREVIEW ONLY. Never deployed, never imported by client/ or server/.
// A tiny mock of the Property Listify tRPC API so the homepage data sections render with
// sample data in the local Vite preview and in screenshots. See scripts/preview/README.md.
//
// Wire format (read from client/src/main.tsx):
//   httpBatchLink + superjson, URL <API>/api/trpc/<proc>[,<proc>...]?batch=1&input={"0":{"json":...}}
//   queries use GET, mutations use POST with the same input shape in the body.
//   Response to a batch is a JSON array: [{ result: { data: { json, meta? } } }]
//   or [{ error: { json: { message, code, data } } }]. Content-Type must be application/json.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.NODE_ENV === 'production') {
  console.error('[mock-api] Refusing to start: NODE_ENV is production. Local preview only.');
  process.exit(1);
}

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 5000);
const HOST = '127.0.0.1';
const ALLOWED_ORIGINS = new Set(['http://localhost:3010', 'http://localhost:3011']);

function loadFixture(name) {
  // Read on every request so fixture edits show up without restarting the mock.
  return JSON.parse(readFileSync(join(HERE, 'fixtures', `${name}.json`), 'utf8'));
}

const DAY_MS = 24 * 60 * 60 * 1000;

// MOCK_LEGACY_API=1 makes the mock behave like the currently deployed API, which does not know the
// newer input fields and rejects them with a tRPC BAD_REQUEST (strict zod input), so the
// homepage's version-skew fallbacks can be seen in the preview.
const LEGACY_API = process.env.MOCK_LEGACY_API === '1';

class InputRejected extends Error {
  constructor(issues) {
    // Same shape as tRPC's zod error formatter: the message is the JSON-stringified issue list.
    super(JSON.stringify(issues, null, 2));
    this.issues = issues;
  }
}

function rejectUnknownKeys(input, keys) {
  const present = keys.filter(key => input && input[key] !== undefined);
  if (present.length === 0) return;
  throw new InputRejected([
    {
      code: 'unrecognized_keys',
      keys: present,
      path: [],
      message: `Unrecognized key(s) in object: ${present.map(key => `'${key}'`).join(', ')}`,
    },
  ]);
}

function expandUnitTypeCard(entry, listingType, placeId, province, fixture) {
  const image =
    entry.image === null
      ? ''
      : `${fixture.imageBase}${fixture.images[entry.image % fixture.images.length]}`;
  const title = entry.bedrooms !== null ? `${entry.bedrooms}-bed ${entry.label}` : entry.label;
  const id = `${entry.developmentId}:${entry.unitId}`;
  const route = `/development/${entry.slug}`;
  return {
    kind: 'development',
    id,
    href: `${route}/unit/${encodeURIComponent(entry.unitId)}`,
    title,
    location: `${entry.area}, ${province}`,
    city: '',
    suburb: '',
    province: '',
    canonicalPlaceId: placeId,
    locationLabels: [entry.area],
    price: entry.priceFrom,
    image,
    images: image ? [{ url: image }] : [],
    bedrooms: entry.bedrooms,
    bathrooms: entry.bathrooms,
    area: entry.unitSize,
    internalAreaM2: entry.unitSize,
    propertyType: 'house',
    listingType,
    listingSource: 'development',
    contactRole: 'developer',
    identity: {
      role: 'developer',
      provenance: 'developer',
      name: `${entry.developmentName} Developer`,
      organizationName: `${entry.developmentName} Developer`,
      cataloguePublisherId: 9000 + (entry.developmentId % 100),
    },
    development: { id: entry.developmentId, name: entry.developmentName, slug: entry.slug },
    developerBrand: {
      id: 9000 + (entry.developmentId % 100),
      brandName: `${entry.developmentName} Developer`,
      slug: `${entry.slug}-developer`,
    },
    highlights: [],
    badges: ['selling'],
    imageCount: image ? 1 : 0,
    transactionType: listingType === 'rent' ? 'for_rent' : 'for_sale',
    listedDate: new Date(Date.now() - 2 * DAY_MS).toISOString(),
    developmentId: entry.developmentId,
    unitTypeId: entry.unitId,
    availableUnits: entry.availableUnits,
    unitType: {
      id: entry.unitId,
      label: entry.label,
      developmentId: entry.developmentId,
      developmentName: entry.developmentName,
      bedrooms: entry.bedrooms,
      bathrooms: entry.bathrooms,
      unitSizeM2: entry.unitSize,
      priceFrom: entry.priceFrom,
      availableUnits: entry.availableUnits,
      // Optional, like the real API: only some sample unit types carry these.
      ...(entry.yardSizeM2 !== undefined ? { yardSizeM2: entry.yardSizeM2 } : {}),
      ...(entry.parking !== undefined ? { parking: entry.parking } : {}),
    },
    sample: true,
  };
}

function expandCard(entry, listingType, placeId, province, fixture) {
  const imageName = fixture.images[entry.image % fixture.images.length];
  const image = `${fixture.imageBase}${imageName}`;
  const location = `${entry.suburb}, ${entry.city}`;
  return {
    kind: 'property',
    canonicalPlaceId: placeId,
    id: entry.id,
    href: `/property/${entry.id}`,
    title: entry.title,
    location: `${location}, ${province}`,
    locationLabels: [location],
    city: entry.city,
    suburb: entry.suburb,
    province,
    price: entry.price,
    image,
    images: [{ url: image }],
    description: `Sample listing for local preview. ${entry.title} in ${location}.`,
    bedrooms: entry.bedrooms,
    bathrooms: entry.bathrooms,
    area: entry.area,
    yardSize: entry.yardSize,
    parking: {
      key: 'parking',
      label: 'Parking',
      value: String(entry.parking),
      compactValue: String(entry.parking),
    },
    propertyType: entry.propertyType,
    listingType,
    listingSource: 'manual',
    listerType: 'agent',
    contactRole: 'agent',
    identity: { role: 'agent', provenance: 'agent', name: 'Sample Agent' },
    highlights: [],
    badges: [],
    imageCount: 1,
    propertyId: Number(entry.id),
    sample: true,
    // The real API returns a Date here; superjson marks it in `meta` (added in the handler).
    listedDate: new Date(Date.now() - entry.daysAgo * DAY_MS).toISOString(),
  };
}

function searchPublicInventory(input) {
  const fixture = loadFixture('searchPublicInventory');
  const listingType = input?.listingType === 'rent' ? 'rent' : 'sale';
  const pageSize = Math.min(Math.max(Number(input?.pageSize) || 12, 1), 50);
  const requestedPage = Math.max(Number(input?.page) || 0, 0);
  const sortOption = input?.sortOption || 'relevance';

  if (LEGACY_API) {
    rejectUnknownKeys(input, ['requirePhoto', 'developmentResultShape']);
    if (sortOption === 'trending') {
      throw new InputRejected([
        {
          received: 'trending',
          code: 'invalid_enum_value',
          options: ['relevance', 'price_asc', 'price_desc', 'date_desc', 'date_asc'],
          path: ['sortOption'],
          message:
            "Invalid enum value. Expected 'relevance' | 'price_asc' | 'price_desc' | 'date_desc' | 'date_asc', received 'trending'",
        },
      ]);
    }
  }
  const mixUnitTypes =
    !LEGACY_API &&
    input?.developmentResultShape === 'unit_type' &&
    input?.listingSource !== 'manual';
  const requirePhoto = input?.requirePhoto === true;

  let cards = [];
  const unitTypeCards = [];
  for (const [placeId, province] of Object.entries(fixture.provinces)) {
    if (input?.canonicalPlaceId && input.canonicalPlaceId !== placeId) continue;
    for (const entry of province[listingType] || []) {
      cards.push(expandCard(entry, listingType, placeId, province.province, fixture));
    }
    if (mixUnitTypes) {
      for (const entry of province.unitTypes?.[listingType] || []) {
        if (requirePhoto && entry.image === null) continue;
        unitTypeCards.push({
          position: entry.position,
          card: expandUnitTypeCard(entry, listingType, placeId, province.province, fixture),
        });
      }
    }
  }
  if (requirePhoto) cards = cards.filter(card => Boolean(card.image));
  if (sortOption === 'price_asc') cards.sort((a, b) => a.price - b.price);
  if (sortOption === 'price_desc') cards.sort((a, b) => b.price - a.price);
  if (sortOption === 'date_asc') cards.sort((a, b) => a.listedDate.localeCompare(b.listedDate));
  if (sortOption === 'date_desc' || sortOption === 'relevance') {
    cards.sort((a, b) => b.listedDate.localeCompare(a.listedDate));
  }

  // Unit types are spliced in at their 1-based slot (clamped to the end), like the server's even spread.
  unitTypeCards
    .sort((a, b) => a.position - b.position)
    .forEach(({ position, card }) => {
      cards.splice(Math.min(Math.max(position - 1, 0), cards.length), 0, card);
    });

  const total = cards.length;
  const lastPage = Math.max(Math.ceil(total / pageSize) - 1, 0);
  const page = Math.min(requestedPage, lastPage);
  cards = cards.slice(page * pageSize, page * pageSize + pageSize);

  const meta = { values: {} };
  cards.forEach((_, index) => {
    meta.values[`cards.${index}.listedDate`] = ['Date'];
  });
  const developmentCount = cards.filter(card => card.kind === 'development').length;

  return {
    json: {
      cards,
      total,
      page,
      pageSize,
      hasMore: (page + 1) * pageSize < total,
      locationState: input?.canonicalPlaceId ? 'resolved' : 'not_requested',
      sourceCounts: { manual: total - developmentCount, development: developmentCount },
    },
    meta: cards.length ? meta : undefined,
  };
}

function listPublishers(input) {
  const fixture = loadFixture('listPublishers');
  if (LEGACY_API) rejectUnknownKeys(input, ['provincePlaceId']);
  const limit = Number(input?.limit) || fixture.publishers.length;
  // With provincePlaceId: only that province's developers, carrying the three per-province counts.
  // Provinces without a fixture entry are empty.
  const source = input?.provincePlaceId
    ? fixture.provincePublishers[input.provincePlaceId] || []
    : fixture.publishers;
  const publishers = source.slice(0, limit).map(publisher => ({
    ...publisher,
    name: publisher.brandName,
    cataloguePublisherId: publisher.id,
    sample: true,
  }));
  return { json: publishers };
}

const BAND_DEFINITIONS = [
  { key: 'under_1m', label: 'Under R1m', minPrice: 0, maxPrice: 1_000_000 },
  { key: '1m_2m', label: 'R1m – R2m', minPrice: 1_000_000, maxPrice: 2_000_000 },
  { key: '2m_5m', label: 'R2m – R5m', minPrice: 2_000_000, maxPrice: 5_000_000 },
  { key: '5m_10m', label: 'R5m – R10m', minPrice: 5_000_000, maxPrice: 10_000_000 },
  { key: 'over_10m', label: 'Over R10m', minPrice: 10_000_000, maxPrice: null },
];

// MOCK_EMPTY_INSIGHTS=1: no city has enough homes (the server returns an empty list).
// MOCK_LEGACY_API=1: the procedure does not exist yet on the deployed API (tRPC NOT_FOUND).
class ProcedureMissing extends Error {}

function getHomepageCityInsights(input) {
  if (LEGACY_API) throw new ProcedureMissing('homeMarketInsights.getHomepageCityInsights');
  if (process.env.MOCK_EMPTY_INSIGHTS === '1') return { json: [] };
  const fixture = loadFixture('getHomepageCityInsights');
  const computedAt = new Date(Date.now() - 12 * 60 * 1000).toISOString();
  const cities = fixture.cities
    .slice(0, Number(input?.limit) || fixture.cities.length)
    .map(city => {
      const { bandCounts, ...rest } = city;
      return {
        ...rest,
        askingPriceBands: BAND_DEFINITIONS.map((band, index) => ({
          ...band,
          count: bandCounts[index] ?? 0,
        })),
        computedAt,
        sample: true,
      };
    });
  return { json: cities };
}

function bandsFor(counts) {
  return BAND_DEFINITIONS.map((band, index) => ({ ...band, count: counts[index] ?? 0 }));
}

function expandInsight(city, computedAt) {
  const { bandCounts, ...rest } = city;
  return { ...rest, askingPriceBands: bandsFor(bandCounts), computedAt, sample: true };
}

// Both new procedures answer NOT_FOUND under MOCK_LEGACY_API=1 (an API that does not have them yet).
function getProvinceInsights(input) {
  if (LEGACY_API) throw new ProcedureMissing('homeMarketInsights.getProvinceInsights');
  const fixture = loadFixture('getProvinceInsights');
  const entry = input?.provincePlaceId ? fixture.provinces[input.provincePlaceId] : undefined;
  if (!entry || process.env.MOCK_EMPTY_INSIGHTS === '1') {
    return { json: { province: null, cities: [] } };
  }
  const computedAt = new Date(Date.now() - 12 * 60 * 1000).toISOString();
  return {
    json: {
      province: entry.province ? expandInsight(entry.province, computedAt) : null,
      cities: entry.cities.map(city => expandInsight(city, computedAt)),
    },
  };
}

function getPopularAreasByProvince(input) {
  if (LEGACY_API) throw new ProcedureMissing('homeAreas.getPopularAreasByProvince');
  const fixture = loadFixture('getPopularAreasByProvince');
  const entry = fixture.provinces[input?.provincePlaceId];
  const limit = Math.min(Math.max(Number(input?.limit) || 12, 1), 24);
  const areas = (entry?.areas || []).slice(0, limit).map(([name, href, listingCount], index) => ({
    placeId: `${input.provincePlaceId.slice(0, -4)}${String(index).padStart(4, '0')}`,
    name,
    kind: 'city',
    href,
    listingCount,
    saleCount: Math.ceil(listingCount * 0.7),
    rentCount: listingCount - Math.ceil(listingCount * 0.7),
  }));
  return {
    json: {
      province: {
        placeId: input?.provincePlaceId,
        name: entry?.name ?? '',
        href: entry?.href ?? null,
      },
      areas,
      totalListings: areas.reduce((sum, area) => sum + area.listingCount, 0),
      computedAt: new Date().toISOString(),
    },
  };
}

// Canonical Place Authority discovery options for local preview only. These ids mirror
// the committed national place projection and preview fixtures.
const MOCK_PLACES = [
  {"label": "Gauteng", "placeId": "pl-place-01-131e3e75ad70424e0f9c869a", "placeType": "province", "scope": "province", "provinceName": "Gauteng", "provinceId": "pl-place-01-131e3e75ad70424e0f9c869a", "cityId": null, "cityName": null, "adminContext": null},
  {"label": "Johannesburg", "placeId": "pl-place-01-21f154cd5d0954c29ec7525f", "placeType": "city", "scope": "metro_city", "provinceName": "Gauteng", "provinceId": "pl-place-01-131e3e75ad70424e0f9c869a", "cityId": null, "cityName": null, "adminContext": "Gauteng"},
  {"label": "Pretoria", "placeId": "pl-place-01-d0401eba0f556a60bb02e528", "placeType": "city", "scope": "metro_city", "provinceName": "Gauteng", "provinceId": "pl-place-01-131e3e75ad70424e0f9c869a", "cityId": null, "cityName": null, "adminContext": "Gauteng"},
  {"label": "Centurion", "placeId": "pl-place-01-1a30ae4d635ef747d6c987df", "placeType": "town", "scope": "metro_city", "provinceName": "Gauteng", "provinceId": "pl-place-01-131e3e75ad70424e0f9c869a", "cityId": null, "cityName": null, "adminContext": "Gauteng"},
  {"label": "Sandton", "placeId": "pl-place-01-dee61758ef3bda7cd1a258ad", "placeType": "suburb", "scope": "locality", "provinceName": "Gauteng", "provinceId": "pl-place-01-131e3e75ad70424e0f9c869a", "cityId": "pl-place-01-21f154cd5d0954c29ec7525f", "cityName": "Johannesburg", "adminContext": "Johannesburg, Gauteng"},
  {"label": "Midrand", "placeId": "pl-place-01-0614f47352b29b431aee83fd", "placeType": "town", "scope": "metro_city", "provinceName": "Gauteng", "provinceId": "pl-place-01-131e3e75ad70424e0f9c869a", "cityId": null, "cityName": null, "adminContext": "Gauteng"},
  {"label": "Western Cape", "placeId": "pl-place-01-203f5f71cb3565521db4718f", "placeType": "province", "scope": "province", "provinceName": "Western Cape", "provinceId": "pl-place-01-203f5f71cb3565521db4718f", "cityId": null, "cityName": null, "adminContext": null},
  {"label": "Cape Town", "placeId": "pl-place-01-13ed41eeb1c2f1c0f9dd45b3", "placeType": "city", "scope": "metro_city", "provinceName": "Western Cape", "provinceId": "pl-place-01-203f5f71cb3565521db4718f", "cityId": null, "cityName": null, "adminContext": "Western Cape"},
  {"label": "Stellenbosch", "placeId": "pl-place-01-60511c8e98656bb21a7b3f50", "placeType": "town", "scope": "metro_city", "provinceName": "Western Cape", "provinceId": "pl-place-01-203f5f71cb3565521db4718f", "cityId": null, "cityName": null, "adminContext": "Western Cape"},
  {"label": "Paarl", "placeId": "pl-place-01-40ff640a847609c568e5abde", "placeType": "town", "scope": "metro_city", "provinceName": "Western Cape", "provinceId": "pl-place-01-203f5f71cb3565521db4718f", "cityId": null, "cityName": null, "adminContext": "Western Cape"},
  {"label": "George", "placeId": "pl-place-01-1eb4ae2cecb4fd8ed1730ad8", "placeType": "town", "scope": "metro_city", "provinceName": "Western Cape", "provinceId": "pl-place-01-203f5f71cb3565521db4718f", "cityId": null, "cityName": null, "adminContext": "Western Cape"},
  {"label": "Somerset West", "placeId": "pl-place-01-9cf07967dbc22c224ecbf1a7", "placeType": "city", "scope": "metro_city", "provinceName": "Western Cape", "provinceId": "pl-place-01-203f5f71cb3565521db4718f", "cityId": null, "cityName": null, "adminContext": "Western Cape"},
  {"label": "KwaZulu-Natal", "placeId": "pl-place-01-153d9daaed02608619c762aa", "placeType": "province", "scope": "province", "provinceName": "KwaZulu-Natal", "provinceId": "pl-place-01-153d9daaed02608619c762aa", "cityId": null, "cityName": null, "adminContext": null},
  {"label": "Durban", "placeId": "pl-place-01-64b4aab651d573698cb257be", "placeType": "town", "scope": "metro_city", "provinceName": "KwaZulu-Natal", "provinceId": "pl-place-01-153d9daaed02608619c762aa", "cityId": null, "cityName": null, "adminContext": "KwaZulu-Natal"},
  {"label": "Pietermaritzburg", "placeId": "pl-place-01-2df398651d1ac5447c246db0", "placeType": "city", "scope": "metro_city", "provinceName": "KwaZulu-Natal", "provinceId": "pl-place-01-153d9daaed02608619c762aa", "cityId": null, "cityName": null, "adminContext": "KwaZulu-Natal"},
  {"label": "Richards Bay", "placeId": "pl-place-01-decd604ff5f449979d6d6de6", "placeType": "town", "scope": "metro_city", "provinceName": "KwaZulu-Natal", "provinceId": "pl-place-01-153d9daaed02608619c762aa", "cityId": null, "cityName": null, "adminContext": "KwaZulu-Natal"},
  {"label": "Ballito", "placeId": "pl-place-01-b66346f76c62941e18ca6ae8", "placeType": "town", "scope": "metro_city", "provinceName": "KwaZulu-Natal", "provinceId": "pl-place-01-153d9daaed02608619c762aa", "cityId": null, "cityName": null, "adminContext": "KwaZulu-Natal"},
  {"label": "Newcastle", "placeId": "pl-place-01-9bdfc6eed6a3c97b689e449b", "placeType": "town", "scope": "metro_city", "provinceName": "KwaZulu-Natal", "provinceId": "pl-place-01-153d9daaed02608619c762aa", "cityId": null, "cityName": null, "adminContext": "KwaZulu-Natal"},
  {"label": "Eastern Cape", "placeId": "pl-place-01-9892b872a77f27e90c5cf091", "placeType": "province", "scope": "province", "provinceName": "Eastern Cape", "provinceId": "pl-place-01-9892b872a77f27e90c5cf091", "cityId": null, "cityName": null, "adminContext": null},
  {"label": "Gqeberha", "placeId": "pl-place-01-ac826ee0a4e6b23f974d0b7a", "placeType": "town", "scope": "metro_city", "provinceName": "Eastern Cape", "provinceId": "pl-place-01-9892b872a77f27e90c5cf091", "cityId": null, "cityName": null, "adminContext": "Eastern Cape"},
  {"label": "East London", "placeId": "pl-place-01-da9960b68468d9c88a0918eb", "placeType": "town", "scope": "metro_city", "provinceName": "Eastern Cape", "provinceId": "pl-place-01-9892b872a77f27e90c5cf091", "cityId": null, "cityName": null, "adminContext": "Eastern Cape"},
  {"label": "Bhisho", "placeId": "pl-place-01-95a40859c42594218dc90b02", "placeType": "city", "scope": "metro_city", "provinceName": "Eastern Cape", "provinceId": "pl-place-01-9892b872a77f27e90c5cf091", "cityId": null, "cityName": null, "adminContext": "Eastern Cape"},
  {"label": "Mthatha", "placeId": "pl-place-01-9f06b0a61b44728a4f40603d", "placeType": "city", "scope": "metro_city", "provinceName": "Eastern Cape", "provinceId": "pl-place-01-9892b872a77f27e90c5cf091", "cityId": null, "cityName": null, "adminContext": "Eastern Cape"},
  {"label": "Free State", "placeId": "pl-place-01-a5e69690b90509167e54a142", "placeType": "province", "scope": "province", "provinceName": "Free State", "provinceId": "pl-place-01-a5e69690b90509167e54a142", "cityId": null, "cityName": null, "adminContext": null},
  {"label": "Bloemfontein", "placeId": "pl-place-01-f027383082fe13c5407c3a3e", "placeType": "city", "scope": "metro_city", "provinceName": "Free State", "provinceId": "pl-place-01-a5e69690b90509167e54a142", "cityId": null, "cityName": null, "adminContext": "Free State"},
  {"label": "Bethlehem", "placeId": "pl-place-01-3723481c4f58965028b6cb4f", "placeType": "town", "scope": "metro_city", "provinceName": "Free State", "provinceId": "pl-place-01-a5e69690b90509167e54a142", "cityId": null, "cityName": null, "adminContext": "Free State"},
  {"label": "Harrismith", "placeId": "pl-place-01-aa30076cd87ac9305ffc606d", "placeType": "town", "scope": "metro_city", "provinceName": "Free State", "provinceId": "pl-place-01-a5e69690b90509167e54a142", "cityId": null, "cityName": null, "adminContext": "Free State"},
  {"label": "Sasolburg", "placeId": "pl-place-01-ba2381c2dc074299d222ae9f", "placeType": "town", "scope": "metro_city", "provinceName": "Free State", "provinceId": "pl-place-01-a5e69690b90509167e54a142", "cityId": null, "cityName": null, "adminContext": "Free State"},
  {"label": "Limpopo", "placeId": "pl-place-01-191d11b42d5b13319fa7fca2", "placeType": "province", "scope": "province", "provinceName": "Limpopo", "provinceId": "pl-place-01-191d11b42d5b13319fa7fca2", "cityId": null, "cityName": null, "adminContext": null},
  {"label": "Polokwane", "placeId": "pl-place-01-2fb67dcdf3f294d903c60f2e", "placeType": "city", "scope": "metro_city", "provinceName": "Limpopo", "provinceId": "pl-place-01-191d11b42d5b13319fa7fca2", "cityId": null, "cityName": null, "adminContext": "Limpopo"},
  {"label": "Thohoyandou", "placeId": "pl-place-01-7015905f27e3e0cd29bcb270", "placeType": "town", "scope": "metro_city", "provinceName": "Limpopo", "provinceId": "pl-place-01-191d11b42d5b13319fa7fca2", "cityId": null, "cityName": null, "adminContext": "Limpopo"},
  {"label": "Tzaneen", "placeId": "pl-place-01-2db98a85f33f124216dce4f9", "placeType": "town", "scope": "metro_city", "provinceName": "Limpopo", "provinceId": "pl-place-01-191d11b42d5b13319fa7fca2", "cityId": null, "cityName": null, "adminContext": "Limpopo"},
  {"label": "Mokopane", "placeId": "pl-place-01-200a92a34ca306b318e61f21", "placeType": "town", "scope": "metro_city", "provinceName": "Limpopo", "provinceId": "pl-place-01-191d11b42d5b13319fa7fca2", "cityId": null, "cityName": null, "adminContext": "Limpopo"},
  {"label": "Lephalale", "placeId": "pl-place-01-397b77dc6cc020a7a1b61ed2", "placeType": "town", "scope": "metro_city", "provinceName": "Limpopo", "provinceId": "pl-place-01-191d11b42d5b13319fa7fca2", "cityId": null, "cityName": null, "adminContext": "Limpopo"},
  {"label": "Mpumalanga", "placeId": "pl-place-01-c987af17ca8c4427cb59abf5", "placeType": "province", "scope": "province", "provinceName": "Mpumalanga", "provinceId": "pl-place-01-c987af17ca8c4427cb59abf5", "cityId": null, "cityName": null, "adminContext": null},
  {"label": "Mbombela", "placeId": "pl-place-01-0fee11726d524e50b89fb39d", "placeType": "city", "scope": "metro_city", "provinceName": "Mpumalanga", "provinceId": "pl-place-01-c987af17ca8c4427cb59abf5", "cityId": null, "cityName": null, "adminContext": "Mpumalanga"},
  {"label": "Secunda", "placeId": "pl-place-01-a42420ff1930099ea1ac058e", "placeType": "town", "scope": "metro_city", "provinceName": "Mpumalanga", "provinceId": "pl-place-01-c987af17ca8c4427cb59abf5", "cityId": null, "cityName": null, "adminContext": "Mpumalanga"},
  {"label": "Standerton", "placeId": "pl-place-01-c2652bb500d65c80cbbf6b48", "placeType": "town", "scope": "metro_city", "provinceName": "Mpumalanga", "provinceId": "pl-place-01-c987af17ca8c4427cb59abf5", "cityId": null, "cityName": null, "adminContext": "Mpumalanga"},
  {"label": "North West", "placeId": "pl-place-01-ee7ac2ac3ad791ae7a83a4e9", "placeType": "province", "scope": "province", "provinceName": "North West", "provinceId": "pl-place-01-ee7ac2ac3ad791ae7a83a4e9", "cityId": null, "cityName": null, "adminContext": null},
  {"label": "Mafikeng", "placeId": "pl-place-01-30239f30c13e9f470ac582a0", "placeType": "city", "scope": "metro_city", "provinceName": "North West", "provinceId": "pl-place-01-ee7ac2ac3ad791ae7a83a4e9", "cityId": null, "cityName": null, "adminContext": "North West"},
  {"label": "Rustenburg", "placeId": "pl-place-01-0d515ac3b17971cbe6b3729e", "placeType": "town", "scope": "metro_city", "provinceName": "North West", "provinceId": "pl-place-01-ee7ac2ac3ad791ae7a83a4e9", "cityId": null, "cityName": null, "adminContext": "North West"},
  {"label": "Potchefstroom", "placeId": "pl-place-01-7baabf7e9376a8c37c2fba54", "placeType": "town", "scope": "metro_city", "provinceName": "North West", "provinceId": "pl-place-01-ee7ac2ac3ad791ae7a83a4e9", "cityId": null, "cityName": null, "adminContext": "North West"},
  {"label": "Brits", "placeId": "pl-place-01-4bd4dd7e99fcb8985d759bcd", "placeType": "town", "scope": "metro_city", "provinceName": "North West", "provinceId": "pl-place-01-ee7ac2ac3ad791ae7a83a4e9", "cityId": null, "cityName": null, "adminContext": "North West"},
  {"label": "Klerksdorp", "placeId": "pl-place-01-aef2d7d7979759b0b74a0893", "placeType": "town", "scope": "metro_city", "provinceName": "North West", "provinceId": "pl-place-01-ee7ac2ac3ad791ae7a83a4e9", "cityId": null, "cityName": null, "adminContext": "North West"},
  {"label": "Northern Cape", "placeId": "pl-place-01-e7be97ff5aaae9fa7ff7d28f", "placeType": "province", "scope": "province", "provinceName": "Northern Cape", "provinceId": "pl-place-01-e7be97ff5aaae9fa7ff7d28f", "cityId": null, "cityName": null, "adminContext": null},
  {"label": "Kimberley", "placeId": "pl-place-01-bd85870dd1c2331ba1900510", "placeType": "city", "scope": "metro_city", "provinceName": "Northern Cape", "provinceId": "pl-place-01-e7be97ff5aaae9fa7ff7d28f", "cityId": null, "cityName": null, "adminContext": "Northern Cape"},
  {"label": "Upington", "placeId": "pl-place-01-c33e52ca7cb349c0e3b4dc14", "placeType": "town", "scope": "metro_city", "provinceName": "Northern Cape", "provinceId": "pl-place-01-e7be97ff5aaae9fa7ff7d28f", "cityId": null, "cityName": null, "adminContext": "Northern Cape"},
  {"label": "De Aar", "placeId": "pl-place-01-0932a145aafdcffd89930064", "placeType": "town", "scope": "metro_city", "provinceName": "Northern Cape", "provinceId": "pl-place-01-e7be97ff5aaae9fa7ff7d28f", "cityId": null, "cityName": null, "adminContext": "Northern Cape"},
  {"label": "Springbok", "placeId": "pl-place-01-ecb7a4bded49c9a42ad35284", "placeType": "town", "scope": "metro_city", "provinceName": "Northern Cape", "provinceId": "pl-place-01-e7be97ff5aaae9fa7ff7d28f", "cityId": null, "cityName": null, "adminContext": "Northern Cape"},
  {"label": "Kuruman", "placeId": "pl-place-01-26c45e31af5ee57a6ef2c56a", "placeType": "town", "scope": "metro_city", "provinceName": "Northern Cape", "provinceId": "pl-place-01-e7be97ff5aaae9fa7ff7d28f", "cityId": null, "cityName": null, "adminContext": "Northern Cape"},
];

function discoverPlaces(input) {
  const raw = String(input?.query || '').trim();
  const normalized = raw
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  if (!normalized) {
    return { json: { query: '', outcome: 'no_result', results: [] } };
  }
  const matches = MOCK_PLACES.filter(place => {
    const label = place.label.toLowerCase();
    return label.includes(normalized) || normalized.includes(label);
  })
    .sort((a, b) => {
      const aExact = a.label.toLowerCase() === normalized ? 0 : 1;
      const bExact = b.label.toLowerCase() === normalized ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      return a.label.localeCompare(b.label);
    })
    .slice(0, 8);
  const results = matches.map(place => ({
    kind: 'canonical_place',
    placeId: place.placeId,
    preferredPublicLabel: place.label,
    matchedName: place.label,
    matchedNameRole: 'preferred_public',
    isAliasMatch: false,
    matchReason:
      place.label.toLowerCase() === normalized
        ? 'exact_preferred'
        : place.label.toLowerCase().startsWith(normalized)
          ? 'prefix_preferred'
          : 'substring_name',
    placeType: place.placeType,
    classification: place.placeType,
    verificationStatus: 'verified',
    searchEligible: true,
    publicationEligible: false,
    searchScope: place.scope,
    searchableNames: [],
    context: {
      provincePlaceId: place.provinceId,
      cityPlaceId: place.cityId,
      localityPlaceId: place.scope === 'locality' ? place.placeId : null,
      administrativeContext: place.adminContext,
    },
    canonicalPath: null,
  }));
  return {
    json: {
      query: normalized,
      outcome: results.length === 0 ? 'no_result' : results.length === 1 ? 'resolved' : 'ambiguous',
      results,
    },
  };
}

// Procedure name -> handler(input) returning a superjson payload { json, meta? }.
const PROCEDURES = {
  'homeAreas.getPopularAreasByProvince': getPopularAreasByProvince,
  'homeMarketInsights.getProvinceInsights': getProvinceInsights,
  'homeMarketInsights.getHomepageCityInsights': getHomepageCityInsights,
  'properties.searchPublicInventory': searchPublicInventory,
  'cataloguePublisher.listPublishers': listPublishers,
  // Signed-out visitor: the real auth.me returns null without a session.
  'auth.me': () => ({ json: null }),
  // Preview navigation reads server-owned Land availability; off for the public preview.
  'landPublic.status': () => ({ json: { enabled: false } }),
  // Agency Showcase reuses the location billboard provider; no active campaign in local preview.
  'locationBillboard.public.getForPlace': () => ({ json: null }),
  // Canonical location search for the agency hero finder in local preview.
  'placeAuthority.discover': discoverPlaces,
};

function notFoundError(path) {
  return {
    error: {
      json: {
        message: `No mock fixture for procedure "${path}" (scripts/preview/mock-api.mjs)`,
        code: -32004,
        data: { code: 'NOT_FOUND', httpStatus: 404, path },
      },
    },
  };
}

function runProcedure(path, input) {
  const handler = PROCEDURES[path];
  if (!handler) {
    console.log(`[mock-api] NOT_FOUND procedure: ${path}`);
    return { status: 404, body: notFoundError(path) };
  }
  let payload;
  try {
    payload = handler(input);
  } catch (error) {
    if (error instanceof ProcedureMissing) {
      console.log(`[mock-api] legacy NOT_FOUND for ${path}`);
      return { status: 404, body: notFoundError(path) };
    }
    if (!(error instanceof InputRejected)) throw error;
    console.log(`[mock-api] legacy BAD_REQUEST for ${path}`);
    return {
      status: 400,
      body: {
        error: {
          json: {
            message: error.message,
            code: -32600,
            data: { code: 'BAD_REQUEST', httpStatus: 400, path },
          },
        },
      },
    };
  }
  const data = payload.meta ? { json: payload.json, meta: payload.meta } : { json: payload.json };
  return { status: 200, body: { result: { data } } };
}

function unwrapInput(raw) {
  if (raw === undefined || raw === null) return undefined;
  return typeof raw === 'object' && 'json' in raw ? raw.json : raw;
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  const headers = { Vary: 'Origin' };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] =
      req.headers['access-control-request-headers'] || 'content-type';
    headers['Access-Control-Max-Age'] = '600';
  }
  return headers;
}

function send(req, res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    ...corsHeaders(req),
  });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise(resolve => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(''));
  });
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${HOST}`);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(req));
      res.end();
      return;
    }

    if (url.pathname === '/api/readiness') {
      send(req, res, 200, { kind: 'readiness', ok: true, sample: true });
      return;
    }

    const prefix = '/api/trpc/';
    if (!url.pathname.startsWith(prefix)) {
      console.log(`[mock-api] NOT_FOUND path: ${req.method} ${url.pathname}`);
      send(req, res, 404, { error: 'not_found', path: url.pathname, sample: true });
      return;
    }

    const paths = decodeURIComponent(url.pathname.slice(prefix.length)).split(',');
    const isBatch = url.searchParams.get('batch') === '1';
    let inputs = {};
    const rawInput = req.method === 'GET' ? url.searchParams.get('input') : await readBody(req);
    if (rawInput) {
      try {
        inputs = JSON.parse(rawInput);
      } catch {
        send(req, res, 400, { error: 'invalid input JSON' });
        return;
      }
    }

    const results = paths.map((path, index) =>
      runProcedure(path, unwrapInput(isBatch ? inputs?.[index] : inputs)),
    );
    const statuses = new Set(results.map(result => result.status));
    const status = statuses.size === 1 ? results[0].status : 207;
    send(req, res, status, isBatch ? results.map(result => result.body) : results[0].body);
  } catch (error) {
    console.error('[mock-api] handler error', error);
    send(req, res, 500, { error: 'mock_api_failure' });
  }
});

server.listen(PORT, HOST, () => {
  console.log('==============================================================');
  console.log(' SAMPLE DATA MOCK API: local preview only, never deployed.');
  console.log(` Listening on http://${HOST}:${PORT}`);
  console.log(` Allowed origins: ${[...ALLOWED_ORIGINS].join(', ')}`);
  console.log(` Procedures: ${Object.keys(PROCEDURES).join(', ')}`);
  if (LEGACY_API) console.log(' MOCK_LEGACY_API=1: behaving like the currently deployed API.');
  console.log('==============================================================');
});
