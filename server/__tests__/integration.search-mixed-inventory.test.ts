/**
 * Mandate A/B integrated search acceptance on a real disposable database.
 *
 * Runs only in the governed CI database lane (`listify_test`): the suite seeds
 * a platform-managed 24-listing set plus one development with two available
 * unit types on the admitted Alexandra Place, then asserts the blended
 * Homes result set end-to-end through the real `publicSearchService` (real
 * SQL, eligibility, Place projection and paging). Locally it is skipped
 * because no test database is configured.
 *
 * The fixture rows clone the deterministic Search-to-Lead platform listing and
 * projection so the public-eligibility authorities see a coherent approved
 * source, and every inserted identity is removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';

import {
  cataloguePublishers,
  developmentPlaceAssignments,
  developments,
  listingMedia,
  listings,
  properties,
  propertyImages,
  unitTypes,
} from '../../drizzle/schema';
import { getDb } from '../db';
import { publicSearchService } from '../services/publicSearchService';
import { canonicalListingLocationSchema } from '../../shared/canonicalListingLocation';
import { buildCanonicalCorePropertyDetails } from '../../shared/core-property-information';
import { normalizeFeaturesContext } from '../../shared/features-context';
import { buildPricingContract } from '../../shared/pricing-contract';
import { normalizeRentalTerms } from '../../shared/rental-terms-contract';
import {
  canonicalListingLocationPersistence,
  resolveCanonicalListingPlace,
} from '../services/canonicalListingPlaceResolver';
import { loadCanonicalPlaceSearchProjection } from '../services/canonicalPlaceSearchService';
import { SEARCH_TO_LEAD_SCENARIO_IDS } from '../_core/databaseAuthority/dataAdapters/searchToLeadScenario';
import { randomUUID } from 'node:crypto';

function testDatabaseReady(): boolean {
  if (process.env.NODE_ENV !== 'test' || process.env.APP_ENV !== 'test') return false;
  try {
    const url = new URL(process.env.DATABASE_URL || '');
    return url.pathname.replace(/^\//, '') === 'listify_test';
  } catch {
    return false;
  }
}

const describeWithDatabase: typeof describe = testDatabaseReady()
  ? describe
  : (((name: string, fn: Parameters<typeof describe>[1]) =>
      describe.skip(`${name} (requires the governed listify_test database)`, fn)) as typeof describe);

/**
 * A dedicated admitted locality no other suite seeds inventory on, so the
 * acceptance universe is exactly the fixture set. (North Riding and Sandton
 * carry the shared canonical fixture and Search-to-Lead scenario inventory.)
 */
const SEARCH_PLACE_ID = 'pl-place-01-bfc3caf0051eec2934bcad83'; // Alexandra
const SEARCH_PLACE_LABEL = 'Alexandra';
const FIXTURE_SUFFIX = `search-mandate-b-${Date.now().toString(36)}`;
const MANUAL_COUNT = 24;
const created = {
  listingIds: [] as number[],
  propertyIds: [] as number[],
  developmentIds: [] as number[],
  unitTypeIds: [] as string[],
  mediaIds: [] as number[],
  imageIds: [] as number[],
};

function idOf(result: any): number {
  return Number(result?.insertId || result?.[0]?.insertId || 0);
}

/**
 * The approved source may embed a versioned pricing contract, which wins over
 * the listing price columns. Rewrite that embedded asking price (in both the
 * source details and the approval snapshot) so the clones stay coherent at
 * their own price.
 */
function parseMaybeJson(value: unknown): unknown {
  let current = value;
  for (let depth = 0; depth < 2 && typeof current === 'string'; depth += 1) {
    try {
      current = JSON.parse(current);
    } catch {
      return value;
    }
  }
  return current;
}

function withPrice(details: unknown, price: number): unknown {
  const parsed = parseMaybeJson(details);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return parsed;
  const copy = structuredClone(parsed) as Record<string, any>;
  const contract = copy.pricingContract;
  if (contract && typeof contract === 'object' && contract.intent === 'sale') {
    copy.pricingContract = { ...contract, askingPrice: price };
  }
  return copy;
}

/**
 * The column types differ: `listings.propertyDetails` is JSON (an object is
 * correct there), while `properties.propertySettings` is TEXT. Publication
 * writes `JSON.stringify(canonicalDetails)` to the text column
 * (`server/db.ts` `buildCanonicalPublicPropertyProjection`), and public
 * eligibility rebuilds that same canonical snapshot from the source listing
 * (`buildApprovedSourceDetails`). Mirror both exactly, using the same shared
 * builders, so the projection passes the approved-source match and carries
 * the `corePropertyInformation` fact the public bathroom filter reads.
 * Passing the object itself for the text column would be stored by the
 * driver as the literal '[object Object]' and fail eligibility outright.
 */
function canonicalProjectionSettings(
  rawDetails: unknown,
  propertyType: string,
  action: string,
): string {
  const parsed = parseMaybeJson(rawDetails);
  const source: Record<string, any> =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, any>)
      : {};
  const canonical: Record<string, any> = {
    ...source,
    featuresContext: normalizeFeaturesContext(source.featuresContext, source),
    ...buildCanonicalCorePropertyDetails(propertyType as any, source),
  };
  const pricingContract = buildPricingContract(action, undefined, canonical);
  if (pricingContract) canonical.pricingContract = pricingContract;
  if (action === 'rent') {
    const rentalTerms = normalizeRentalTerms(source.rentalTerms);
    if (rentalTerms) canonical.rentalTerms = rentalTerms;
    else delete canonical.rentalTerms;
  } else {
    delete canonical.rentalTerms;
  }
  return JSON.stringify(canonical);
}

function iso(offsetDays: number): string {
  return new Date(Date.UTC(2026, 5, 1 + offsetDays, 8, 0, 0))
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
}

describeWithDatabase('Mandate A/B integrated search on the disposable database', () => {
  let platformListing: typeof listings.$inferSelect;
  let platformProperty: typeof properties.$inferSelect;

  beforeAll(async () => {
    const db = await getDb();
    if (!db) throw new Error('Database not available');

    const [seededListing] = await db
      .select()
      .from(listings)
      .where(eq(listings.id, SEARCH_TO_LEAD_SCENARIO_IDS.platformListing));
    const [seededProperty] = await db
      .select()
      .from(properties)
      .where(eq(properties.id, SEARCH_TO_LEAD_SCENARIO_IDS.platformProperty));
    if (!seededListing || !seededProperty) {
      throw new Error(
        'The Search-to-Lead platform fixtures are missing; the governed scenario prepare must run first.',
      );
    }
    platformListing = seededListing;
    platformProperty = seededProperty;

    // The approved-source contract mirrors the source media and the public
    // projection images one-for-one; the clones below must copy both exactly.
    const seededMedia = await db
      .select()
      .from(listingMedia)
      .where(eq(listingMedia.listingId, seededListing.id))
      .orderBy(listingMedia.displayOrder, listingMedia.id);
    const seededImages = await db
      .select()
      .from(propertyImages)
      .where(eq(propertyImages.propertyId, seededProperty.id))
      .orderBy(propertyImages.displayOrder, propertyImages.id);
    if (!seededMedia.some(media => media.mediaType === 'image')) {
      throw new Error('The Search-to-Lead platform listing media fixture is missing.');
    }

    const [platformPublisher] = await db
      .select()
      .from(cataloguePublishers)
      .where(eq(cataloguePublishers.id, SEARCH_TO_LEAD_SCENARIO_IDS.platformPublisher));
    if (!platformPublisher || platformPublisher.authorityKind !== 'platform_reference') {
      throw new Error('The Search-to-Lead platform publisher fixture is missing.');
    }
    const placeProjection = await loadCanonicalPlaceSearchProjection(db, {
      placeIds: [SEARCH_PLACE_ID],
    });
    const placeLabel = placeProjection.labels.get(SEARCH_PLACE_ID);
    if (!placeLabel || placeLabel.label !== SEARCH_PLACE_LABEL) {
      throw new Error(
        `The admitted ${SEARCH_PLACE_LABEL} Place is missing; the governed national Place fixtures must run first.`,
      );
    }
    const placeLocation = canonicalListingLocationSchema.parse({
      version: 2,
      canonicalPlaceId: SEARCH_PLACE_ID,
      privateAddress: { streetNumber: '71', streetName: 'Mandate B Street', postalCode: '2090' },
      coordinates: null,
      coordinateSource: 'manual_confirmed',
      locationConfirmationState: 'confirmed',
      publicLocationPrecision: 'approximate',
      providerObservation: null,
    });
    const placeAssignment = await resolveCanonicalListingPlace(placeLocation, {
      database: db,
      propertyType: 'house',
      publication: false,
    });
    if (placeAssignment?.execution.scope !== 'locality') {
      throw new Error(`The ${SEARCH_PLACE_LABEL} Place did not resolve to a locality assignment.`);
    }
    const placePersistence = canonicalListingLocationPersistence(placeLocation, placeAssignment);

    // 24 approved platform-managed listings from R1m in R50k steps.
    for (let index = 1; index <= MANUAL_COUNT; index += 1) {
      const price = 1_000_000 + (index - 1) * 50_000;
      const { id: _listingId, ...listingRest } = platformListing;
      const rawDetails = withPrice(platformListing.propertyDetails, price);
      const [listingResult] = await db.insert(listings).values({
        ...listingRest,
        title: `[Mandate B] Platform listing ${index} ${FIXTURE_SUFFIX}`,
        slug: `mandate-b-platform-${index}-${FIXTURE_SUFFIX}`,
        askingPrice: price.toFixed(2),
        status: 'published',
        approvalStatus: 'approved',
        propertyDetails: rawDetails,
        publishedAt: iso(index),
        createdAt: iso(index),
        updatedAt: iso(index),
        ...placePersistence,
      } as any);
      const listingId = idOf(listingResult);
      created.listingIds.push(listingId);

      const clonedMediaIdBySourceId = new Map<number, number>();
      for (const { id: mediaId, ...mediaRest } of seededMedia) {
        const [mediaResult] = await db.insert(listingMedia).values({
          ...mediaRest,
          listingId,
          createdAt: iso(index),
          uploadedAt: iso(index),
          processedAt: iso(index),
        } as any);
        const clonedMediaId = idOf(mediaResult);
        clonedMediaIdBySourceId.set(Number(mediaId), clonedMediaId);
        created.mediaIds.push(clonedMediaId);
      }
      // Keep the listing's primary-media pointer inside its own media set.
      const remappedMainMediaId =
        platformListing.mainMediaId != null
          ? clonedMediaIdBySourceId.get(Number(platformListing.mainMediaId))
          : undefined;
      if (remappedMainMediaId !== undefined) {
        await db
          .update(listings)
          .set({ mainMediaId: remappedMainMediaId } as any)
          .where(eq(listings.id, listingId));
      }

      const { id: _propertyId, ...propertyRest } = platformProperty;
      const [propertyResult] = await db.insert(properties).values({
        ...propertyRest,
        title: `[Mandate B] Platform listing ${index} ${FIXTURE_SUFFIX}`,
        price,
        sourceListingId: listingId,
        status: 'available',
        propertySettings: canonicalProjectionSettings(
          rawDetails,
          String(platformListing.propertyType),
          String(platformListing.action),
        ),
        createdAt: iso(index),
        updatedAt: iso(index),
        ...placePersistence,
      } as any);
      const propertyId = idOf(propertyResult);
      created.propertyIds.push(propertyId);

      for (const { id: _imageId, ...imageRest } of seededImages) {
        const [imageResult] = await db.insert(propertyImages).values({
          ...imageRest,
          propertyId,
          createdAt: iso(index),
        } as any);
        created.imageIds.push(idOf(imageResult));
      }
    }

    // One published development with two available unit types (R700k/R800k,
    // 60 m², one bathroom) on the same admitted Place.
    const [developmentResult] = await db.insert(developments).values({
      cataloguePublisherId: SEARCH_TO_LEAD_SCENARIO_IDS.platformPublisher,
      name: `[Mandate B] Platform Development ${FIXTURE_SUFFIX}`,
      slug: `mandate-b-platform-development-${FIXTURE_SUFFIX}`,
      developmentType: 'residential',
      nature: 'new',
      status: 'selling',
      transactionType: 'for_sale',
      devOwnerType: 'platform',
      isPublished: 1,
      approvalStatus: 'approved',
      images: JSON.stringify(['https://example.invalid/development.jpg']),
      totalUnits: 3,
      availableUnits: 3,
      createdAt: iso(1),
      updatedAt: iso(1),
    } as any);
    const developmentId = idOf(developmentResult);
    created.developmentIds.push(developmentId);

    await db.insert(developmentPlaceAssignments).values({
      developmentId,
      phaseId: null,
      placeId: SEARCH_PLACE_ID,
      assignmentKind: 'site',
      reviewState: 'accepted',
      evidenceReference: `mandate-b:${FIXTURE_SUFFIX}:site-place`,
      createdByUserId: SEARCH_TO_LEAD_SCENARIO_IDS.platformOperationsUser,
      reviewedByUserId: SEARCH_TO_LEAD_SCENARIO_IDS.platformOperationsUser,
      reviewedAt: iso(1),
      reviewNote: 'Disposable Mandate B integrated search fixture.',
    } as any);

    const unitFixtures = [
      { label: 'Compact seven hundred', price: 700_000 },
      { label: 'Compact eight hundred', price: 800_000 },
    ];
    for (const [order, unit] of unitFixtures.entries()) {
      const unitId = randomUUID();
      await db.insert(unitTypes).values({
        id: unitId,
        developmentId,
        name: unit.label,
        label: unit.label,
        bedrooms: 1,
        bathrooms: 1,
        basePriceFrom: unit.price,
        basePriceTo: unit.price,
        monthlyRentFrom: null,
        monthlyRentTo: null,
        totalUnits: order === 0 ? 2 : 1,
        availableUnits: order === 0 ? 2 : 1,
        reservedUnits: 0,
        isActive: 1,
        unitSize: 60,
        displayOrder: order + 1,
        baseMedia: JSON.stringify({ gallery: [] }),
      } as any);
      created.unitTypeIds.push(unitId);
    }
  }, 120_000);

  afterAll(async () => {
    const db = await getDb();
    if (!db) return;
    if (created.unitTypeIds.length) {
      await db.delete(unitTypes).where(inArray(unitTypes.id, created.unitTypeIds));
    }
    if (created.developmentIds.length) {
      await db
        .delete(developmentPlaceAssignments)
        .where(inArray(developmentPlaceAssignments.developmentId, created.developmentIds));
      await db.delete(developments).where(inArray(developments.id, created.developmentIds));
    }
    if (created.imageIds.length) {
      await db.delete(propertyImages).where(inArray(propertyImages.id, created.imageIds));
    }
    if (created.propertyIds.length) {
      await db.delete(properties).where(inArray(properties.id, created.propertyIds));
    }
    if (created.mediaIds.length) {
      await db.delete(listingMedia).where(inArray(listingMedia.id, created.mediaIds));
    }
    if (created.listingIds.length) {
      await db.delete(listings).where(inArray(listings.id, created.listingIds));
    }
  }, 120_000);

  const search = (over: Record<string, unknown> = {}) =>
    publicSearchService.searchInventory({
      canonicalPlaceId: SEARCH_PLACE_ID,
      listingType: 'sale',
      developmentResultShape: 'unit_type',
      pageSize: 12,
      ...over,
    } as never);

  it('returns the 24+2 universe once at 12 per page in ascending price order', async () => {
    const pages = await Promise.all([0, 1, 2].map(page => search({ sortOption: 'price_asc', page })));
    const ids = pages.flatMap(result => result.cards.map(card => card.id));

    expect(pages.map(result => result.total)).toEqual([26, 26, 26]);
    expect(pages.map(result => result.cards.length)).toEqual([12, 12, 2]);
    expect(pages.map(result => result.hasMore)).toEqual([true, true, false]);
    expect(new Set(ids).size).toBe(26);
    expect(pages.map(result => result.sourceCounts)).toEqual([
      { manual: 24, development: 2 },
      { manual: 24, development: 2 },
      { manual: 24, development: 2 },
    ]);

    const prices = pages.flatMap(result => result.cards.map(card => Number(card.price)));
    for (let index = 1; index < prices.length; index += 1) {
      expect(prices[index]).toBeGreaterThanOrEqual(prices[index - 1] ?? 0);
    }
    expect(pages[0].cards.slice(0, 2).map(card => card.price)).toEqual([700_000, 800_000]);
    const unitIds = pages.flatMap(result => result.cards.map(card => (card as any).unitTypeId));
    expect(unitIds.filter(Boolean)).toHaveLength(2);
  }, 120_000);

  it('is page-size stable: a smaller first page is a prefix of the larger one', async () => {
    const [small, large] = await Promise.all([
      search({ sortOption: 'price_asc', page: 0, pageSize: 5 }),
      search({ sortOption: 'price_asc', page: 0, pageSize: 12 }),
    ]);
    expect(large.cards.slice(0, 5).map(card => card.id)).toEqual(
      small.cards.map(card => card.id),
    );
    const second = await search({ sortOption: 'price_asc', page: 1, pageSize: 5 });
    expect(second.cards.map(card => card.id)).toEqual(
      large.cards.slice(5, 10).map(card => card.id),
    );
  }, 120_000);

  it('applies bathroom and floor-area bounds to the unit facts only', async () => {
    const result = await search({ sortOption: 'price_asc', minBathrooms: 2, minArea: 90 });
    expect(result.sourceCounts.development).toBe(0);
    expect(result.total).toBe(24);
    expect(result.cards.every(card => card.kind === 'property')).toBe(true);
  }, 120_000);

  it('orders descending on request and canonicalizes overflow to the last page', async () => {
    const first = await search({ sortOption: 'price_desc', page: 0 });
    const overflow = await search({ sortOption: 'price_desc', page: 98 });
    const last = await search({ sortOption: 'price_desc', page: 2 });

    expect(first.cards[0]?.price).toBe(2_150_000);
    expect(overflow.page).toBe(2);
    expect(overflow.hasMore).toBe(false);
    expect(overflow.cards.map(card => card.id)).toEqual(last.cards.map(card => card.id));
    expect(overflow.total).toBe(26);
  }, 120_000);

  it('keeps an exact locality scope without widening into other places', async () => {
    const scoped = await Promise.all(
      [0, 1, 2].map(page => search({ sortOption: 'price_asc', page })),
    );
    expect(scoped[0]?.locationState).toBe('resolved');
    const scopedIds = new Set(scoped.flatMap(result => result.cards.map(card => card.id)));

    const other = await publicSearchService.searchInventory({
      canonicalPlaceId: 'pl-place-01-dee61758ef3bda7cd1a258ad',
      listingType: 'sale',
      developmentResultShape: 'unit_type',
      page: 0,
      pageSize: 12,
    });
    // Sandton has its own scenario inventory; none of the North Riding
    // fixtures may appear there.
    expect(other.cards.some(card => scopedIds.has(card.id))).toBe(false);
  }, 120_000);
});
