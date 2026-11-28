import { and, desc, eq, gte, inArray, lte, or, type SQL } from 'drizzle-orm';
import {
  agencies,
  agents,
  commercialAssets,
  commercialAvailabilities,
  commercialAvailabilityEconomics,
  commercialAvailabilityLeaseTerms,
  commercialAvailabilityListingLinks,
  commercialSpaceSpecifications,
  commercialSpaces,
  listingMedia,
  listings,
  placeName,
  users,
} from '../../drizzle/schema';
import { getDb } from '../db-connection';
import * as listingDb from '../db';
import {
  assertCommercialAvailabilityFreshness,
  assertCommercialEconomicsInput,
  assertCommercialPricingContract,
  assertCommercialSpaceAreas,
  assertCommercialSpaceIdentity,
  assertCommercialSpecificationInput,
  deriveCommercialMonthlyOccupancyCost,
  isCommercialConfirmationSource,
  isCommercialMarketingPropertyType,
  isCommercialNonpublicAvailabilityState,
  isCommercialSpaceClass,
  COMMERCIAL_CONFIRMATION_SOURCE_LABELS,
  COMMERCIAL_SPACE_CLASSES,
  type CommercialAssetKind,
  type CommercialConfirmationSource,
  type CommercialEconomicsInput,
  type CommercialNonpublicAvailabilityState,
  type CommercialPricingMode,
  type CommercialSpaceClass,
  type CommercialSpaceKind,
  type CommercialSpecificationInput,
} from '../../shared/commercial-domain';
import { isCanonicalPlaceId } from '../../shared/placeAuthority';
import type { PrivateAddress } from '../../shared/location-contract';
import {
  getListingMediaType,
  getListingMediaUrl,
  isCompletedListingMedia,
} from '../../shared/listing-media';
import { resolveMediaDeliveryUrl } from '../_core/mediaStorage';
import { verifyListingMediaUploadToken } from './listingMediaAuthority';
import { toMySqlDateTime } from './leadDeliveryService';
import { executePlace } from './placeDiscoveryService';
import { developmentSearchPlaceIds } from './placeLocalityRollupService';
import { requireCommercialVerticalAvailable } from '../../shared/commercialLaunchPolicy';
import '../_core/commercialRuntime';

/**
 * Commercial supply (authoring, review, public read, lifecycle). It is only
 * reachable while the Commercial gate is on (local preview). Geography comes
 * from our own canonical Place authority; address text never assigns a place.
 * Rebuilt for canonical Place after the legacy service was retired in #693.
 */

type Database = NonNullable<Awaited<ReturnType<typeof getDb>>>;
const publicCandidateStates = ['available_confirmed', 'available_upcoming'] as const;

async function database(): Promise<Database> {
  const db = await getDb();
  if (!db) throw new Error('Database not available');
  return db as Database;
}

const slugFor = (title: string) =>
  `commercial-${title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80)}-${Date.now().toString(36)}`;

const insertIdOf = (result: any) => Number(result?.[0]?.insertId ?? result?.insertId);

export function isCommercialAuthorRole(role: string | null | undefined) {
  return ['agent', 'agency_admin'].includes(String(role));
}

/* ------------------------------ custody ------------------------------ */

export type CommercialManagementScope =
  | { kind: 'supplier'; userId: number }
  | { kind: 'agency_principal'; userId: number; agencyId: number };

export function canManageCommercialMarketingListing(
  scope: CommercialManagementScope,
  listing: { ownerId: number | null; agencyId: number | null },
): boolean {
  if (Number(listing.ownerId) === scope.userId) return true;
  return scope.kind === 'agency_principal' && Number(listing.agencyId) === scope.agencyId;
}

async function resolveManagementScope(
  db: Database,
  userId: number,
): Promise<CommercialManagementScope> {
  const [user] = await db
    .select({ role: users.role, agencyId: users.agencyId })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user || !isCommercialAuthorRole(user.role)) {
    throw new Error('Commercial management requires an authorised supplier.');
  }
  if (user.role !== 'agency_admin') return { kind: 'supplier', userId };
  if (!user.agencyId) throw new Error('Commercial agency management requires a canonical agency.');
  const [agency] = await db
    .select({ id: agencies.id })
    .from(agencies)
    .where(eq(agencies.id, user.agencyId))
    .limit(1);
  if (!agency) throw new Error('Commercial supplier agency is not an active canonical authority.');
  return { kind: 'agency_principal', userId, agencyId: Number(user.agencyId) };
}

function inventoryScopeCondition(scope: CommercialManagementScope): SQL {
  if (scope.kind === 'agency_principal') {
    return or(eq(listings.ownerId, scope.userId), eq(listings.agencyId, scope.agencyId)) as SQL;
  }
  return eq(listings.ownerId, scope.userId);
}

export type CommercialListingSupplierCustody = { agentId: number | null; agencyId: number | null };

export function deriveCommercialListingSupplierCustody(input: {
  user: { role: string | null; agencyId: number | null };
  agent: { id: number; agencyId: number | null; status: string } | null;
  agencyExists: boolean;
}): CommercialListingSupplierCustody {
  const ownerAgencyId = input.user.agencyId;
  const agentAgencyId = input.agent?.agencyId ?? null;
  if (ownerAgencyId && agentAgencyId && ownerAgencyId !== agentAgencyId) {
    throw new Error('Commercial supplier and Agent profile belong to different agencies.');
  }
  const agencyId = ownerAgencyId || agentAgencyId || null;
  if (agencyId && !input.agencyExists) {
    throw new Error('Commercial supplier agency is not an active canonical authority.');
  }
  if (input.agent) {
    if (input.agent.status !== 'approved') {
      throw new Error('Commercial authoring requires an approved Agent profile.');
    }
    return { agentId: input.agent.id, agencyId };
  }
  if (input.user.role === 'agency_admin' && agencyId) return { agentId: null, agencyId };
  throw new Error(
    'Commercial authoring requires a canonical Agent or agency-principal enquiry recipient.',
  );
}

async function resolveSupplierCustody(
  tx: Database,
  userId: number,
): Promise<CommercialListingSupplierCustody> {
  const [user] = await tx
    .select({ role: users.role, agencyId: users.agencyId })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) throw new Error('Commercial supplier identity was not found.');
  const [agent] = await tx
    .select({ id: agents.id, agencyId: agents.agencyId, status: agents.status })
    .from(agents)
    .where(eq(agents.userId, userId))
    .limit(1);
  const agencyId = user.agencyId || agent?.agencyId || null;
  const [agency] = agencyId
    ? await tx.select({ id: agencies.id }).from(agencies).where(eq(agencies.id, agencyId)).limit(1)
    : [null];
  return deriveCommercialListingSupplierCustody({
    user: { role: user.role, agencyId: user.agencyId },
    agent: agent || null,
    agencyExists: agencyId ? Boolean(agency) : true,
  });
}

/* --------------------------- availability ---------------------------- */

export function effectiveCommercialAvailabilityState(
  input: { availabilityState: string; reconfirmationDueAt: string | Date | null },
  at = new Date(),
) {
  const due = input.reconfirmationDueAt ? new Date(input.reconfirmationDueAt) : null;
  if (
    (input.availabilityState === 'available_confirmed' ||
      input.availabilityState === 'available_upcoming') &&
    (!due || !Number.isFinite(due.getTime()) || due.getTime() < at.getTime())
  )
    return 'needs_reconfirmation' as const;
  return input.availabilityState;
}

export function availabilityPresentation(input: {
  availabilityState: string;
  occupationDate: string | null;
  confirmationSource: string | null;
  confirmationSourceLabel: string | null;
  lastConfirmedAt: string | null;
  reconfirmationDueAt: string | null;
}) {
  const state = effectiveCommercialAvailabilityState(input);
  const confirmationSource = isCommercialConfirmationSource(input.confirmationSource)
    ? input.confirmationSource
    : null;
  const confirmationSourceLabel = input.confirmationSourceLabel?.trim() || null;
  const source =
    confirmationSource === null
      ? null
      : confirmationSourceLabel ||
        COMMERCIAL_CONFIRMATION_SOURCE_LABELS[confirmationSource as CommercialConfirmationSource] ||
        null;
  const provenance = {
    source,
    confirmationSource,
    confirmationSourceLabel,
    reconfirmationDueAt: input.reconfirmationDueAt,
    confirmedAt: input.lastConfirmedAt,
    occupationDate: state === 'available_confirmed' ? null : input.occupationDate,
  };
  const labels: Record<string, string> = {
    available_confirmed: 'Available — confirmed',
    available_upcoming: 'Available from',
    needs_reconfirmation: 'Availability needs reconfirmation',
    under_offer: 'Under offer',
    occupied: 'Let',
    withdrawn: 'Withdrawn',
  };
  return { state, label: labels[state] ?? 'Withdrawn', ...provenance };
}

export function isPublicCommercialAvailabilityDiscoverable(
  input: {
    availabilityState: string;
    reconfirmationDueAt: string | Date | null;
    occupationDate?: string | Date | null;
  },
  at = new Date(),
): boolean {
  const state = effectiveCommercialAvailabilityState(input, at);
  if (state !== 'available_confirmed' && state !== 'available_upcoming') return false;
  if (state === 'available_upcoming') {
    if (!input.occupationDate) return false;
    const occupation = new Date(input.occupationDate);
    if (!Number.isFinite(occupation.getTime())) return false;
    const todayUtc = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
    if (occupation.getTime() < todayUtc) return false;
  }
  return true;
}

export function commercialCostPassport(input: {
  rentableAreaM2: number | null;
  specifications: readonly { specificationCode: string; valueState: string; numericValue: string | number | null }[];
  pricingMode: CommercialPricingMode;
  economics: readonly CommercialEconomicsInput[];
}) {
  assertCommercialPricingContract({ pricingMode: input.pricingMode, economics: input.economics });
  const parking = input.specifications.find(
    item => item.specificationCode === 'parking_bays' && item.valueState === 'known',
  );
  const derived = deriveCommercialMonthlyOccupancyCost({
    rentableAreaM2: input.rentableAreaM2,
    parkingBays: parking?.numericValue == null ? null : Number(parking.numericValue),
    economics: input.economics,
  });
  return { ...derived, isComplete: derived.unknownComponentCodes.length === 0 };
}

/* ----------------------------- authoring ----------------------------- */

export type CreateCommercialDraftInput = {
  userId: number;
  asset: {
    mode: 'new';
    assetKind: CommercialAssetKind;
    name: string;
    canonicalPlaceId: string;
    privateAddress: PrivateAddress;
    coordinateSource: 'autocomplete' | 'map' | 'manual_confirmed';
    latitude?: number | null;
    longitude?: number | null;
    providerLocationPlaceId?: string | null;
    publicLocationPrecision?: 'approximate' | 'exact';
    confirmPhysicalLocation: true;
  };
  space: {
    spaceClass: CommercialSpaceClass;
    spaceKind: CommercialSpaceKind;
    identifier: string;
    rentableAreaM2: number;
    usableAreaM2?: number | null;
  };
  availability: {
    availabilityState: 'available_confirmed' | 'available_upcoming';
    occupationDate?: string | null;
    confirmationSource: CommercialConfirmationSource;
    confirmationSourceLabel?: string | null;
    lastConfirmedAt: string;
    reconfirmationDueAt: string;
    pricingMode: CommercialPricingMode;
    vatTreatment: 'included' | 'excluded' | 'not_applicable' | 'unknown';
  };
  economics: CommercialEconomicsInput[];
  specifications: CommercialSpecificationInput[];
  leaseTerms?: {
    minimumLeaseMonths?: number | null;
    quotedLeaseMonths?: number | null;
    annualEscalationPercent?: number | null;
    depositMinor?: number | null;
    tenantInstallationAllowanceMinor?: number | null;
    beneficialOccupationDays?: number | null;
    sourceLabel?: string | null;
    suppliedAt?: string | null;
  };
  marketing: { title: string; description: string };
};

export async function createCommercialDraft(input: CreateCommercialDraftInput) {
  requireCommercialVerticalAvailable('Commercial draft creation');
  const confirmationSourceLabel = input.availability.confirmationSourceLabel?.trim() || null;
  if (!isCanonicalPlaceId(input.asset.canonicalPlaceId)) {
    throw new Error('Select an active, searchable canonical locality for this Commercial asset.');
  }
  if (input.asset.confirmPhysicalLocation !== true) {
    throw new Error('Explicit supplier physical-location confirmation is required.');
  }
  assertCommercialSpaceAreas(input.space);
  if (!Number.isFinite(Number(input.space.rentableAreaM2)) || Number(input.space.rentableAreaM2) <= 0) {
    throw new Error('Commercial authoring requires a positive rentable area.');
  }
  if (!input.marketing.title?.trim() || !input.marketing.description?.trim()) {
    throw new Error('Commercial marketing requires a title and description.');
  }
  assertCommercialAvailabilityFreshness({ ...input.availability, confirmationSourceLabel });
  input.specifications.forEach(assertCommercialSpecificationInput);
  input.economics.forEach(assertCommercialEconomicsInput);
  assertCommercialPricingContract({
    pricingMode: input.availability.pricingMode,
    economics: input.economics,
  });
  assertCommercialSpaceIdentity({
    spaceClass: input.space.spaceClass,
    spaceKind: input.space.spaceKind,
    assetKind: input.asset.assetKind,
  });

  const db = await database();
  return db.transaction(async tx => {
    const resolution = await executePlace(input.asset.canonicalPlaceId, tx as any, { lock: true });
    if (!resolution.ok || resolution.execution.scope !== 'locality') {
      throw new Error('Select an active, searchable canonical locality for this Commercial asset.');
    }
    const names = await tx
      .select({ placeId: placeName.placeId, name: placeName.name })
      .from(placeName)
      .where(
        and(
          inArray(placeName.placeId, [
            input.asset.canonicalPlaceId,
            resolution.execution.provincePlaceId,
          ]),
          eq(placeName.nameRole, 'preferred_public'),
          eq(placeName.nameState, 'active'),
        ),
      );
    const localityName = names.find(name => name.placeId === input.asset.canonicalPlaceId)?.name;
    const provinceName = names.find(
      name => name.placeId === resolution.execution.provincePlaceId,
    )?.name;
    if (!localityName || !provinceName) {
      throw new Error('The selected canonical locality is missing its public name or province context.');
    }

    const supplierCustody = await resolveSupplierCustody(tx as Database, input.userId);
    const privateAddress = input.asset.privateAddress;
    const addressText =
      [
        privateAddress.streetNumber,
        privateAddress.streetName,
        privateAddress.buildingName,
        privateAddress.unitNumber,
      ]
        .filter(Boolean)
        .join(' ') || null;
    const assetResult = await tx.insert(commercialAssets).values({
      assetKind: input.asset.assetKind,
      name: input.asset.name.trim(),
      // The street address stays on the asset only (private); it is never copied to the listing.
      address: addressText,
      canonicalPlaceId: input.asset.canonicalPlaceId,
      privateAddress,
      latitude: input.asset.latitude == null ? null : String(input.asset.latitude),
      longitude: input.asset.longitude == null ? null : String(input.asset.longitude),
      providerLocationPlaceId: input.asset.providerLocationPlaceId ?? null,
      coordinateSource: input.asset.coordinateSource,
      locationConfirmationState: 'confirmed',
      publicLocationPrecision: input.asset.publicLocationPrecision ?? 'approximate',
      locationConfirmedByUserId: input.userId,
      locationConfirmedAt: toMySqlDateTime(),
      createdByUserId: input.userId,
    } as any);
    const commercialAssetId = insertIdOf(assetResult);

    const spaceResult = await tx.insert(commercialSpaces).values({
      commercialAssetId,
      spaceClass: input.space.spaceClass,
      spaceKind: input.space.spaceKind,
      identifier: input.space.identifier.trim(),
      rentableAreaM2: String(input.space.rentableAreaM2),
      usableAreaM2: input.space.usableAreaM2 == null ? null : String(input.space.usableAreaM2),
    });
    const commercialSpaceId = insertIdOf(spaceResult);
    if (input.specifications.length) {
      await tx.insert(commercialSpaceSpecifications).values(
        input.specifications.map(specification => ({
          commercialSpaceId,
          specificationCode: specification.specificationCode,
          valueState: specification.valueState,
          numericValue:
            specification.numericValue == null ? null : String(specification.numericValue),
          textValue: specification.textValue,
          booleanValue:
            specification.booleanValue == null ? null : specification.booleanValue ? 1 : 0,
        })) as any,
      );
    }
    const availabilityResult = await tx.insert(commercialAvailabilities).values({
      commercialSpaceId,
      transactionType: 'lease',
      availabilityState: input.availability.availabilityState,
      occupationDate: input.availability.occupationDate || null,
      confirmationSource: input.availability.confirmationSource,
      confirmationSourceLabel,
      lastConfirmedAt: toMySqlDateTime(input.availability.lastConfirmedAt),
      reconfirmationDueAt: toMySqlDateTime(input.availability.reconfirmationDueAt),
      confirmedByUserId: input.userId,
      pricingMode: input.availability.pricingMode,
      vatTreatment: input.availability.vatTreatment,
    });
    const commercialAvailabilityId = insertIdOf(availabilityResult);
    await tx.insert(commercialAvailabilityEconomics).values(
      input.economics.map(item => ({
        commercialAvailabilityId,
        componentCode: item.componentCode as any,
        valueState: item.valueState,
        chargeBasis: item.chargeBasis,
        amountMinor: item.amountMinor,
        rangeMaximumMinor: item.rangeMaximumMinor,
        vatTreatment: input.availability.vatTreatment,
      })) as any,
    );
    if (input.leaseTerms) {
      await tx.insert(commercialAvailabilityLeaseTerms).values({
        commercialAvailabilityId,
        ...input.leaseTerms,
        suppliedAt: input.leaseTerms.suppliedAt
          ? toMySqlDateTime(input.leaseTerms.suppliedAt)
          : null,
        annualEscalationPercent:
          input.leaseTerms.annualEscalationPercent == null
            ? null
            : String(input.leaseTerms.annualEscalationPercent),
      } as any);
    }
    const listingResult = await tx.insert(listings).values({
      ownerId: input.userId,
      agentId: supplierCustody.agentId,
      agencyId: supplierCustody.agencyId,
      action: 'rent',
      propertyType: 'commercial',
      title: input.marketing.title.trim(),
      description: input.marketing.description.trim(),
      // Locality only: no street address on the generic listing.
      address: null,
      city: localityName,
      province: provinceName,
      canonicalPlaceId: input.asset.canonicalPlaceId,
      status: 'draft',
      approvalStatus: 'pending',
      slug: slugFor(input.marketing.title),
      propertyDetails: { commercialMarketingProjection: true },
    } as any);
    const listingId = insertIdOf(listingResult);
    await tx
      .insert(commercialAvailabilityListingLinks)
      .values({ commercialAvailabilityId, listingId, linkStatus: 'active' });
    return { listingId, commercialAssetId, commercialSpaceId, commercialAvailabilityId };
  });
}

/* ------------------------------- media -------------------------------- */

export function commercialMarketingMediaPlacement(
  existingMedia: readonly {
    displayOrder?: number | null;
    mediaType?: 'image' | 'video' | 'floorplan' | 'pdf' | null;
    type?: 'image' | 'video' | 'floorplan' | 'pdf' | null;
    processingStatus?: 'pending' | 'processing' | 'completed' | 'failed' | null;
    originalUrl?: string | null;
    processedUrl?: string | null;
    previewUrl?: string | null;
    thumbnailUrl?: string | null;
  }[],
  mediaType: 'image' | 'video' | 'floorplan' | 'pdf',
) {
  const displayOrder =
    existingMedia.reduce((maximum, item) => {
      const value = Number(item.displayOrder);
      return Number.isFinite(value) ? Math.max(maximum, value) : maximum;
    }, -1) + 1;
  const hasCompletedImage = existingMedia.some(
    item =>
      getListingMediaType(item) === 'image' &&
      isCompletedListingMedia(item) &&
      Boolean(getListingMediaUrl(item)),
  );
  return { displayOrder, isPrimary: mediaType === 'image' && !hasCompletedImage ? 1 : 0 } as const;
}

export function commercialMarketingMediaSummary(
  media: readonly {
    mediaType?: 'image' | 'video' | 'floorplan' | 'pdf' | null;
    type?: 'image' | 'video' | 'floorplan' | 'pdf' | null;
    processingStatus?: 'pending' | 'processing' | 'completed' | 'failed' | null;
    originalUrl?: string | null;
    processedUrl?: string | null;
    previewUrl?: string | null;
    thumbnailUrl?: string | null;
  }[],
) {
  const completed = media.filter(
    item => isCompletedListingMedia(item) && Boolean(getListingMediaUrl(item)),
  );
  return {
    completedMediaCount: completed.length,
    completedImageCount: completed.filter(item => getListingMediaType(item) === 'image').length,
  };
}

async function assertMediaCustodyInDatabase(
  db: Database,
  input: { listingId: number; userId: number },
): Promise<void> {
  const scope = await resolveManagementScope(db, input.userId);
  const [listing] = await db
    .select({
      ownerId: listings.ownerId,
      agencyId: listings.agencyId,
      propertyType: listings.propertyType,
    })
    .from(listings)
    .where(eq(listings.id, input.listingId))
    .limit(1);
  const [link] = listing
    ? await db
        .select({ id: commercialAvailabilityListingLinks.id })
        .from(commercialAvailabilityListingLinks)
        .where(
          and(
            eq(commercialAvailabilityListingLinks.listingId, input.listingId),
            eq(commercialAvailabilityListingLinks.linkStatus, 'active'),
          ),
        )
        .limit(1)
    : [null];
  if (
    !listing ||
    !link ||
    !isCommercialMarketingPropertyType(listing.propertyType) ||
    !canManageCommercialMarketingListing(scope, listing)
  ) {
    throw new Error('Commercial marketing listing was not found or is not owned by this supplier.');
  }
}

/** Lets the shared Listing-media reservation honour Commercial custody (gate must be on). */
export async function assertCommercialMarketingMediaCustody(input: {
  listingId: number;
  userId: number;
}): Promise<void> {
  requireCommercialVerticalAvailable('Commercial media');
  await assertMediaCustodyInDatabase(await database(), input);
}

export async function attachCommercialMarketingMedia(input: {
  listingId: number;
  userId: number;
  uploadToken: string;
}) {
  requireCommercialVerticalAvailable('Commercial media');
  const db = await database();
  await assertMediaCustodyInDatabase(db, input);
  const media = verifyListingMediaUploadToken(input.uploadToken, {
    userId: input.userId,
    listingId: input.listingId,
    requireConfirmed: true,
  });
  const existingMedia = await db
    .select()
    .from(listingMedia)
    .where(eq(listingMedia.listingId, input.listingId));
  const existingUpload = existingMedia.find(
    item => item.originalUrl === media.key || item.processedUrl === media.key,
  );
  if (existingUpload) return { mediaId: Number(existingUpload.id) };
  const placement = commercialMarketingMediaPlacement(existingMedia as any, media.mediaType);
  const result = await db.insert(listingMedia).values({
    listingId: input.listingId,
    mediaType: media.mediaType,
    originalUrl: media.key,
    originalFileName: media.fileName,
    originalFileSize: media.fileSize,
    processedUrl: media.key,
    mimeType: media.contentType,
    processingStatus: 'completed',
    isPrimary: placement.isPrimary,
    displayOrder: placement.displayOrder,
  });
  return { mediaId: insertIdOf(result) };
}

/* --------------------- ownership-scoped row loading -------------------- */

async function loadOwnedByListing(db: Database, scope: CommercialManagementScope, listingId: number) {
  const [row] = await db
    .select({
      listing: listings,
      availability: commercialAvailabilities,
      space: commercialSpaces,
      asset: commercialAssets,
    })
    .from(commercialAvailabilityListingLinks)
    .innerJoin(listings, eq(commercialAvailabilityListingLinks.listingId, listings.id))
    .innerJoin(
      commercialAvailabilities,
      eq(commercialAvailabilityListingLinks.commercialAvailabilityId, commercialAvailabilities.id),
    )
    .innerJoin(commercialSpaces, eq(commercialAvailabilities.commercialSpaceId, commercialSpaces.id))
    .innerJoin(commercialAssets, eq(commercialSpaces.commercialAssetId, commercialAssets.id))
    .where(
      and(
        eq(listings.id, listingId),
        eq(listings.propertyType, 'commercial'),
        eq(commercialAvailabilityListingLinks.linkStatus, 'active'),
      ),
    )
    .limit(1);
  if (!row || !canManageCommercialMarketingListing(scope, row.listing)) return null;
  return row;
}

async function loadOwnedByAvailability(
  db: Database,
  scope: CommercialManagementScope,
  commercialAvailabilityId: number,
) {
  const [owned] = await db
    .select({
      availability: commercialAvailabilities,
      space: commercialSpaces,
      listing: { ownerId: listings.ownerId, agencyId: listings.agencyId, status: listings.status },
    })
    .from(commercialAvailabilityListingLinks)
    .innerJoin(
      commercialAvailabilities,
      eq(commercialAvailabilityListingLinks.commercialAvailabilityId, commercialAvailabilities.id),
    )
    .innerJoin(commercialSpaces, eq(commercialAvailabilities.commercialSpaceId, commercialSpaces.id))
    .innerJoin(listings, eq(commercialAvailabilityListingLinks.listingId, listings.id))
    .where(
      and(
        eq(commercialAvailabilityListingLinks.commercialAvailabilityId, commercialAvailabilityId),
        eq(listings.propertyType, 'commercial'),
        eq(commercialAvailabilityListingLinks.linkStatus, 'active'),
      ),
    )
    .limit(1);
  if (
    !owned ||
    !canManageCommercialMarketingListing(scope, owned.listing) ||
    !isCommercialSpaceClass(owned.space.spaceClass) ||
    owned.availability.transactionType !== 'lease'
  ) {
    throw new Error('Commercial availability was not found or is not owned by this supplier.');
  }
  return owned;
}

/* ------------------------------ submission ------------------------------ */

const HARD_REJECTED_MARKER = 'rejected';

/**
 * The reasons column is JSON, but the rejection writer stores an already
 * stringified array, so it can read back as a string (even twice encoded).
 */
export function parseCommercialRejectionReasons(value: unknown): string[] {
  let current: unknown = value;
  for (let depth = 0; depth < 3 && typeof current === 'string'; depth += 1) {
    const text = current.trim();
    if (!text) return [];
    try {
      current = JSON.parse(text);
    } catch {
      return [text];
    }
  }
  return Array.isArray(current) ? current.map(String).filter(Boolean) : [];
}

/** A rejected listing can be resubmitted after "request changes" but never after a hard reject. */
export function assertCommercialResubmittable(listing: {
  status?: unknown;
  rejectionReasons?: unknown;
}): void {
  if (
    listing.status === 'rejected' &&
    parseCommercialRejectionReasons(listing.rejectionReasons).includes(HARD_REJECTED_MARKER)
  ) {
    throw new Error('This listing was rejected and cannot be resubmitted. Create a new draft instead.');
  }
}

export async function submitCommercialForReview(input: { listingId: number; userId: number }) {
  requireCommercialVerticalAvailable('Commercial submission');
  const db = await database();
  const scope = await resolveManagementScope(db, input.userId);
  const row = await loadOwnedByListing(db, scope, input.listingId);
  if (
    !row ||
    row.listing.action !== 'rent' ||
    row.asset.lifecycleStatus !== 'active' ||
    row.asset.locationConfirmationState !== 'confirmed' ||
    !row.asset.canonicalPlaceId ||
    row.asset.canonicalPlaceId !== row.listing.canonicalPlaceId ||
    row.space.lifecycleStatus !== 'active' ||
    !isCommercialSpaceClass(row.space.spaceClass) ||
    row.availability.transactionType !== 'lease' ||
    !isPublicCommercialAvailabilityDiscoverable(row.availability)
  )
    throw new Error('Commercial marketing listing was not found or is not owned by this supplier.');
  assertCommercialResubmittable(row.listing);
  assertCommercialAvailabilityFreshness(row.availability as any);
  assertCommercialSpaceAreas({
    rentableAreaM2: row.space.rentableAreaM2 == null ? null : Number(row.space.rentableAreaM2),
    usableAreaM2: row.space.usableAreaM2 == null ? null : Number(row.space.usableAreaM2),
  });
  if (row.space.rentableAreaM2 == null || Number(row.space.rentableAreaM2) <= 0) {
    throw new Error('Commercial submission requires a positive rentable area.');
  }
  const media = await db
    .select({
      mediaType: listingMedia.mediaType,
      originalUrl: listingMedia.originalUrl,
      processedUrl: listingMedia.processedUrl,
      previewUrl: listingMedia.previewUrl,
      thumbnailUrl: listingMedia.thumbnailUrl,
      processingStatus: listingMedia.processingStatus,
    })
    .from(listingMedia)
    .where(eq(listingMedia.listingId, input.listingId));
  if (commercialMarketingMediaSummary(media).completedMediaCount === 0)
    throw new Error('Add at least one confirmed marketing medium before submitting.');
  const economics = await db
    .select()
    .from(commercialAvailabilityEconomics)
    .where(eq(commercialAvailabilityEconomics.commercialAvailabilityId, row.availability.id));
  assertCommercialPricingContract({
    pricingMode: row.availability.pricingMode as CommercialPricingMode,
    economics: economics.map(item => ({
      componentCode: item.componentCode,
      valueState: item.valueState,
      chargeBasis: item.chargeBasis,
      amountMinor: item.amountMinor,
      rangeMaximumMinor: item.rangeMaximumMinor,
    })) as any,
  });
  await listingDb.submitListingForReview(input.listingId, db);
  return { success: true };
}

/* ------------------------- reconfirm and lifecycle ------------------------- */

export type CommercialAvailabilityReconfirmationInput = {
  userId: number;
  commercialAvailabilityId: number;
  availabilityState: 'available_confirmed' | 'available_upcoming';
  occupationDate?: string | null;
  confirmationSource: CommercialConfirmationSource;
  confirmationSourceLabel?: string | null;
  lastConfirmedAt: string;
  reconfirmationDueAt: string;
};

export function normalizeCommercialAvailabilityReconfirmation(
  input: Omit<CommercialAvailabilityReconfirmationInput, 'userId' | 'commercialAvailabilityId'>,
) {
  const confirmationSourceLabel = input.confirmationSourceLabel?.trim() || null;
  if (input.confirmationSource === 'other' && !confirmationSourceLabel) {
    throw new Error('Describe the source of the availability confirmation.');
  }
  assertCommercialAvailabilityFreshness(input);
  return {
    availabilityState: input.availabilityState,
    occupationDate: input.occupationDate || null,
    confirmationSource: input.confirmationSource,
    confirmationSourceLabel,
    lastConfirmedAt: toMySqlDateTime(input.lastConfirmedAt),
    reconfirmationDueAt: toMySqlDateTime(input.reconfirmationDueAt),
  };
}

export async function reconfirmCommercialAvailability(
  input: CommercialAvailabilityReconfirmationInput,
) {
  requireCommercialVerticalAvailable('Commercial reconfirmation');
  const update = normalizeCommercialAvailabilityReconfirmation(input);
  const db = await database();
  const scope = await resolveManagementScope(db, input.userId);
  const owned = await loadOwnedByAvailability(db, scope, input.commercialAvailabilityId);
  await db
    .update(commercialAvailabilities)
    .set({ ...update, confirmedByUserId: input.userId })
    .where(eq(commercialAvailabilities.id, input.commercialAvailabilityId));
  return {
    commercialAvailabilityId: input.commercialAvailabilityId,
    availability: availabilityPresentation({ ...owned.availability, ...update } as any),
  };
}

export type CommercialAvailabilityStatusInput = {
  userId: number;
  commercialAvailabilityId: number;
  availabilityState: CommercialNonpublicAvailabilityState;
};

export function normalizeCommercialAvailabilityStatusUpdate(
  input: Omit<CommercialAvailabilityStatusInput, 'userId' | 'commercialAvailabilityId'>,
) {
  if (!isCommercialNonpublicAvailabilityState(input.availabilityState)) {
    throw new Error('Use a non-public Commercial availability state for this transition.');
  }
  return { availabilityState: input.availabilityState, occupationDate: null } as const;
}

/** Let (occupied), withdrawn or under offer: the space leaves public discovery. */
export async function setCommercialAvailabilityStatus(input: CommercialAvailabilityStatusInput) {
  requireCommercialVerticalAvailable('Commercial availability update');
  const update = normalizeCommercialAvailabilityStatusUpdate(input);
  const db = await database();
  const scope = await resolveManagementScope(db, input.userId);
  const owned = await loadOwnedByAvailability(db, scope, input.commercialAvailabilityId);
  // A space waiting for review (or not yet approved) cannot be closed: it would sit in the review queue as unavailable.
  if (owned.listing.status !== 'published') {
    throw new Error('Only a live (approved and published) space can be marked let, withdrawn or under offer.');
  }
  await db
    .update(commercialAvailabilities)
    .set(update)
    .where(eq(commercialAvailabilities.id, input.commercialAvailabilityId));
  return {
    commercialAvailabilityId: input.commercialAvailabilityId,
    availability: availabilityPresentation({ ...owned.availability, ...update } as any),
  };
}

/** Supplier inventory: Asset → Space → Availability → Listing, scoped to the author (or their agency principal). */
export async function myCommercialInventoryForAuthor(userId: number) {
  requireCommercialVerticalAvailable('Commercial inventory');
  const db = await database();
  const scope = await resolveManagementScope(db, userId);
  const rows = await db
    .select({
      listing: listings,
      availability: commercialAvailabilities,
      space: commercialSpaces,
      asset: commercialAssets,
    })
    .from(commercialAvailabilityListingLinks)
    .innerJoin(listings, eq(commercialAvailabilityListingLinks.listingId, listings.id))
    .innerJoin(
      commercialAvailabilities,
      eq(commercialAvailabilityListingLinks.commercialAvailabilityId, commercialAvailabilities.id),
    )
    .innerJoin(commercialSpaces, eq(commercialAvailabilities.commercialSpaceId, commercialSpaces.id))
    .innerJoin(commercialAssets, eq(commercialSpaces.commercialAssetId, commercialAssets.id))
    .where(
      and(
        eq(commercialAvailabilityListingLinks.linkStatus, 'active'),
        eq(listings.propertyType, 'commercial'),
        eq(commercialAssets.lifecycleStatus, 'active'),
        inventoryScopeCondition(scope),
        eq(commercialAvailabilities.transactionType, 'lease'),
        inArray(commercialSpaces.spaceClass, COMMERCIAL_SPACE_CLASSES as any),
      ),
    )
    .orderBy(desc(commercialAvailabilities.updatedAt), desc(listings.updatedAt));

  const listingIds: number[] = Array.from(new Set<number>(rows.map(row => Number(row.listing.id))));
  const mediaRows = listingIds.length
    ? await db
        .select({
          listingId: listingMedia.listingId,
          mediaType: listingMedia.mediaType,
          originalUrl: listingMedia.originalUrl,
          processedUrl: listingMedia.processedUrl,
          previewUrl: listingMedia.previewUrl,
          thumbnailUrl: listingMedia.thumbnailUrl,
          processingStatus: listingMedia.processingStatus,
        })
        .from(listingMedia)
        .where(inArray(listingMedia.listingId, listingIds))
    : [];
  const mediaByListingId = new Map<number, (typeof mediaRows)[number][]>();
  for (const medium of mediaRows) {
    const listingId = Number(medium.listingId);
    const forListing = mediaByListingId.get(listingId) || [];
    forListing.push(medium);
    mediaByListingId.set(listingId, forListing);
  }

  return rows.map(row => {
    const availability = availabilityPresentation(row.availability);
    return {
      listing: {
        id: row.listing.id,
        title: row.listing.title,
        slug: row.listing.slug,
        status: row.listing.status,
        approvalStatus: row.listing.approvalStatus,
        publishedAt: row.listing.publishedAt,
        // Reviewer feedback, shown to the author after changes are requested or a rejection.
        rejectionReason: row.listing.status === 'rejected' ? row.listing.rejectionReason : null,
        rejectionNote: row.listing.status === 'rejected' ? row.listing.rejectionNote : null,
      },
      marketing: commercialMarketingMediaSummary(mediaByListingId.get(Number(row.listing.id)) || []),
      asset: {
        id: row.asset.id,
        name: row.asset.name,
        canonicalPlaceId: row.asset.canonicalPlaceId,
        locality: row.listing.city,
        province: row.listing.province,
      },
      space: {
        id: row.space.id,
        useType: row.space.spaceClass,
        kind: row.space.spaceKind,
        identifier: row.space.identifier,
        rentableAreaM2: row.space.rentableAreaM2,
      },
      availability: {
        id: row.availability.id,
        pricingMode: row.availability.pricingMode,
        vatTreatment: row.availability.vatTreatment,
        ...availability,
        isPubliclyDiscoverable:
          row.listing.status === 'published' &&
          row.listing.approvalStatus === 'approved' &&
          isPublicCommercialAvailabilityDiscoverable(row.availability),
      },
    };
  });
}

/* ------------------------------ admin review ------------------------------ */

/** One definition of "awaiting review", shared by the list and the counts. */
export function commercialAwaitingReviewCondition(): SQL {
  return and(eq(listings.propertyType, 'commercial'), eq(listings.status, 'pending_review')) as SQL;
}

/**
 * The single query behind both the list and the count. Left joins keep an
 * orphan pending listing (no active link) visible, flagged "needs link"; one
 * row per listing.
 */
async function loadAwaitingReviewRows(db: Database) {
  const rows = await db
    .select({
      listing: listings,
      availability: commercialAvailabilities,
      space: commercialSpaces,
      asset: commercialAssets,
      agentFirstName: agents.firstName,
      agentLastName: agents.lastName,
    })
    .from(listings)
    .leftJoin(
      commercialAvailabilityListingLinks,
      and(
        eq(commercialAvailabilityListingLinks.listingId, listings.id),
        eq(commercialAvailabilityListingLinks.linkStatus, 'active'),
      ),
    )
    .leftJoin(
      commercialAvailabilities,
      eq(commercialAvailabilityListingLinks.commercialAvailabilityId, commercialAvailabilities.id),
    )
    .leftJoin(commercialSpaces, eq(commercialAvailabilities.commercialSpaceId, commercialSpaces.id))
    .leftJoin(commercialAssets, eq(commercialSpaces.commercialAssetId, commercialAssets.id))
    .leftJoin(agents, eq(listings.agentId, agents.id))
    .where(commercialAwaitingReviewCondition())
    .orderBy(listings.updatedAt);
  const seen = new Set<number>();
  return rows.filter(row => {
    const id = Number(row.listing.id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export async function countCommercialAwaitingReview(): Promise<number> {
  const db = await database();
  return (await loadAwaitingReviewRows(db)).length;
}

export async function commercialReviewQueue() {
  const db = await database();
  const rows = await loadAwaitingReviewRows(db);

  return Promise.all(
    rows.map(async row => {
      const [economics, media] = await Promise.all([
        row.availability
          ? db
              .select()
              .from(commercialAvailabilityEconomics)
              .where(eq(commercialAvailabilityEconomics.commercialAvailabilityId, row.availability.id))
          : Promise.resolve([] as any[]),
        db.select().from(listingMedia).where(eq(listingMedia.listingId, row.listing.id)),
      ]);
      return {
        listingId: row.listing.id,
        title: row.listing.title,
        description: row.listing.description,
        submittedAt: row.listing.updatedAt,
        // No active asset/space/availability link: it cannot be approved until relinked.
        needsLink: !row.availability || !row.space || !row.asset,
        agentName: [row.agentFirstName, row.agentLastName].filter(Boolean).join(' ') || null,
        locality: row.listing.city,
        province: row.listing.province,
        assetName: row.asset?.name ?? null,
        useType: row.space?.spaceClass ?? null,
        spaceIdentifier: row.space?.identifier ?? null,
        rentableAreaM2: row.space?.rentableAreaM2 ?? null,
        pricingMode: row.availability?.pricingMode ?? null,
        vatTreatment: row.availability?.vatTreatment ?? null,
        availability: row.availability ? availabilityPresentation(row.availability) : null,
        economics: economics.map((item: any) => ({
          componentCode: item.componentCode,
          valueState: item.valueState,
          chargeBasis: item.chargeBasis,
          amountMinor: item.amountMinor,
          rangeMaximumMinor: item.rangeMaximumMinor,
        })),
        marketing: commercialMarketingMediaSummary(media),
      };
    }),
  );
}

export async function reviewCommercialListing(input: {
  listingId: number;
  reviewerUserId: number;
  action: 'approve' | 'request_changes' | 'reject';
  reason?: string;
}) {
  requireCommercialVerticalAvailable('Commercial review');
  const db = await database();
  const [pending] = await db
    .select({ id: listings.id })
    .from(listings)
    .where(and(eq(listings.id, input.listingId), commercialAwaitingReviewCondition()))
    .limit(1);
  if (!pending) throw new Error('This listing is not waiting for Commercial review.');
  if (input.action === 'approve') {
    await listingDb.approveListing(
      input.listingId,
      input.reviewerUserId,
      input.reason,
      'commercial_review',
    );
    return { success: true };
  }
  const reason = input.reason?.trim();
  if (!reason) throw new Error('Give the supplier a specific reason.');
  const reasonCode = input.action === 'request_changes' ? 'changes_requested' : HARD_REJECTED_MARKER;
  await listingDb.rejectListing(
    input.listingId,
    input.reviewerUserId,
    `${input.action === 'request_changes' ? 'Changes requested' : 'Rejected'}: ${reason}`,
    [reasonCode],
    reason,
    'commercial_review',
  );
  return { success: true };
}

/* ------------------------------- public read ------------------------------- */

export type CommercialSearchInput = {
  canonicalPlaceId: string;
  useTypes?: CommercialSpaceClass[];
  pricingMode?: CommercialPricingMode;
  minAreaM2?: number;
  maxAreaM2?: number;
  maxMonthlyBudgetMinor?: number;
  availability?: 'now' | 'future';
  fitOutCondition?: string;
  backupPower?: boolean;
  backupWater?: boolean;
  fibreConnectivity?: boolean;
  minParkingBays?: number;
  minEavesHeightM?: number;
  minPowerCapacityKva?: number;
  minLoadingDocks?: number;
  yardHardstand?: boolean;
  extractionCapability?: boolean;
};

/**
 * A locality searches itself; a city or province rolls up to its admitted
 * child localities (same helper resale and Land use). Anything else is empty.
 */
export async function resolveCommercialSearchPlaceIds(
  db: Database,
  placeId: string,
): Promise<string[]> {
  if (!isCanonicalPlaceId(placeId)) return [];
  const resolution = await executePlace(placeId, db as any);
  if (!resolution.ok) return [];
  const scope = resolution.execution.scope;
  if (scope === 'metro_city' || scope === 'province') {
    return developmentSearchPlaceIds(db as any, placeId);
  }
  return scope === 'locality' ? [placeId] : [];
}

const PUBLIC_LISTING_CONDITIONS = () => [
  eq(commercialAvailabilityListingLinks.linkStatus, 'active'),
  eq(listings.propertyType, 'commercial'),
  eq(listings.action, 'rent'),
  eq(commercialSpaces.lifecycleStatus, 'active'),
  eq(commercialAssets.lifecycleStatus, 'active'),
  eq(commercialAssets.locationConfirmationState, 'confirmed'),
  eq(commercialAvailabilities.transactionType, 'lease'),
  eq(listings.status, 'published'),
  eq(listings.approvalStatus, 'approved'),
];

async function selectCommercialRows(db: Database, conditions: SQL[]) {
  return db
    .select({
      listing: listings,
      availability: commercialAvailabilities,
      space: commercialSpaces,
      asset: commercialAssets,
    })
    .from(commercialAvailabilityListingLinks)
    .innerJoin(listings, eq(commercialAvailabilityListingLinks.listingId, listings.id))
    .innerJoin(
      commercialAvailabilities,
      eq(commercialAvailabilityListingLinks.commercialAvailabilityId, commercialAvailabilities.id),
    )
    .innerJoin(commercialSpaces, eq(commercialAvailabilities.commercialSpaceId, commercialSpaces.id))
    .innerJoin(commercialAssets, eq(commercialSpaces.commercialAssetId, commercialAssets.id))
    .where(and(...PUBLIC_LISTING_CONDITIONS(), ...conditions))
    .orderBy(desc(listings.publishedAt), desc(listings.createdAt));
}

export function projectPublicCommercialMedia(
  media: readonly any[],
  resolveMedia: (rawUrl: string | null | undefined) => string | null = resolveMediaDeliveryUrl,
) {
  return media
    .filter(isCompletedListingMedia)
    .map(item => {
      const rawUrl = getListingMediaUrl(item);
      const mediaType = getListingMediaType(item);
      if (!rawUrl || !mediaType) return null;
      try {
        const url = resolveMedia(rawUrl);
        if (!url) return null;
        return {
          id: item.id,
          url,
          thumbnailUrl: item.thumbnailUrl ? resolveMedia(item.thumbnailUrl) : null,
          previewUrl: item.previewUrl ? resolveMedia(item.previewUrl) : null,
          mediaType,
          isPrimary: item.isPrimary ? 1 : 0,
          displayOrder: Number(item.displayOrder || 0),
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort(
      (left: any, right: any) =>
        left.displayOrder - right.displayOrder || Number(left.id) - Number(right.id),
    );
}

/**
 * Explicit allow-list projection. Locality only: the asset's private street
 * address is never part of the public record, and unknown money is never R0.
 */
export function projectPublicCommercialRecord(
  row: any,
  related: { specifications: readonly any[]; economics: readonly any[]; leaseTerms: readonly any[]; media: readonly any[] },
) {
  try {
    if (!row?.listing || !row?.asset || !row?.space || !row?.availability) return null;
    if (
      row.listing.status !== 'published' ||
      row.listing.approvalStatus !== 'approved' ||
      row.listing.action !== 'rent' ||
      !isCommercialSpaceClass(row.space.spaceClass) ||
      row.space.rentableAreaM2 == null ||
      !row.listing.canonicalPlaceId ||
      !row.listing.city ||
      !row.listing.province
    ) {
      return null;
    }
    assertCommercialSpaceIdentity({
      spaceClass: row.space.spaceClass,
      spaceKind: row.space.spaceKind as CommercialSpaceKind,
      assetKind: row.asset.assetKind as CommercialAssetKind,
    });
    assertCommercialAvailabilityFreshness({
      availabilityState: row.availability.availabilityState,
      occupationDate: row.availability.occupationDate,
      lastConfirmedAt: row.availability.lastConfirmedAt,
      confirmationSource: row.availability.confirmationSource,
      confirmationSourceLabel: row.availability.confirmationSourceLabel,
      reconfirmationDueAt: row.availability.reconfirmationDueAt,
    } as any);
    if (!isPublicCommercialAvailabilityDiscoverable(row.availability)) return null;
    const specifications = related.specifications.map(item => {
      const specification = {
        specificationCode: item.specificationCode,
        valueState: item.valueState,
        numericValue: item.numericValue == null ? null : Number(item.numericValue),
        textValue: item.textValue,
        booleanValue: item.booleanValue == null ? null : Number(item.booleanValue) === 1,
      } as CommercialSpecificationInput;
      assertCommercialSpecificationInput(specification);
      return {
        ...specification,
        booleanValue: specification.booleanValue == null ? null : specification.booleanValue ? 1 : 0,
      };
    });
    const economics = related.economics.map(item => ({
      componentCode: item.componentCode,
      valueState: item.valueState,
      chargeBasis: item.chargeBasis,
      amountMinor: item.amountMinor == null ? null : Number(item.amountMinor),
      rangeMaximumMinor: item.rangeMaximumMinor == null ? null : Number(item.rangeMaximumMinor),
      vatTreatment: item.vatTreatment,
    })) as (CommercialEconomicsInput & { vatTreatment?: string | null })[];
    assertCommercialPricingContract({
      pricingMode: row.availability.pricingMode as CommercialPricingMode,
      economics,
    });
    const passport = commercialCostPassport({
      rentableAreaM2: Number(row.space.rentableAreaM2),
      specifications,
      pricingMode: row.availability.pricingMode as CommercialPricingMode,
      economics,
    });
    const quoted =
      economics.find(
        item =>
          item.componentCode === (row.availability.pricingMode === 'gross_quote' ? 'gross_rent' : 'base_rent'),
      ) || null;
    const lease = related.leaseTerms[0] ?? null;
    return {
      listingId: row.listing.id,
      slug: row.listing.slug,
      href: `/commercial/${row.listing.slug}`,
      title: row.listing.title,
      description: row.listing.description,
      asset: { id: row.asset.id, kind: row.asset.assetKind, name: row.asset.name },
      canonicalPlace: {
        placeId: row.listing.canonicalPlaceId,
        label: `${row.listing.city}, ${row.listing.province}`,
        locality: row.listing.city,
        province: row.listing.province,
        precision: row.asset.publicLocationPrecision,
      },
      space: {
        id: row.space.id,
        useType: row.space.spaceClass,
        kind: row.space.spaceKind,
        identifier: row.space.identifier,
        rentableAreaM2: row.space.rentableAreaM2,
        usableAreaM2: row.space.usableAreaM2,
      },
      availability: { id: row.availability.id, ...availabilityPresentation(row.availability) },
      pricing: {
        mode: row.availability.pricingMode,
        vatTreatment: row.availability.vatTreatment,
        quotedRent: quoted
          ? {
              valueState: quoted.valueState,
              chargeBasis: quoted.chargeBasis,
              amountMinor: quoted.amountMinor,
              rangeMaximumMinor: quoted.rangeMaximumMinor,
            }
          : null,
      },
      costPassport: passport,
      economics,
      leaseTerms: lease
        ? {
            minimumLeaseMonths: lease.minimumLeaseMonths ?? null,
            quotedLeaseMonths: lease.quotedLeaseMonths ?? null,
            annualEscalationPercent:
              lease.annualEscalationPercent == null ? null : Number(lease.annualEscalationPercent),
            depositMinor: lease.depositMinor ?? null,
            tenantInstallationAllowanceMinor: lease.tenantInstallationAllowanceMinor ?? null,
            beneficialOccupationDays: lease.beneficialOccupationDays ?? null,
          }
        : null,
      specifications,
      media: projectPublicCommercialMedia(related.media),
    };
  } catch {
    // Public reads fail closed record by record.
    return null;
  }
}

async function publicDto(db: Database, row: any) {
  const [specifications, economics, leaseTerms, media] = await Promise.all([
    db
      .select()
      .from(commercialSpaceSpecifications)
      .where(eq(commercialSpaceSpecifications.commercialSpaceId, row.space.id)),
    db
      .select()
      .from(commercialAvailabilityEconomics)
      .where(eq(commercialAvailabilityEconomics.commercialAvailabilityId, row.availability.id)),
    db
      .select()
      .from(commercialAvailabilityLeaseTerms)
      .where(eq(commercialAvailabilityLeaseTerms.commercialAvailabilityId, row.availability.id))
      .limit(1),
    db.select().from(listingMedia).where(eq(listingMedia.listingId, row.listing.id)),
  ]);
  return projectPublicCommercialRecord(row, { specifications, economics, leaseTerms, media });
}

export function passesCommercialSearchFilters(item: any, input: Partial<CommercialSearchInput>): boolean {
  const specs = new Map<string, any>(item.specifications.map((s: any) => [s.specificationCode, s]));
  if (input.availability === 'now' && item.availability.state !== 'available_confirmed') return false;
  if (input.availability === 'future' && item.availability.state !== 'available_upcoming') return false;
  if (input.pricingMode && item.pricing.mode !== input.pricingMode) return false;
  if (input.fitOutCondition && specs.get('fit_out_condition')?.textValue !== input.fitOutCondition) return false;
  if (input.backupPower && specs.get('backup_power')?.booleanValue !== 1) return false;
  if (input.backupWater && specs.get('backup_water')?.booleanValue !== 1) return false;
  if (input.fibreConnectivity && specs.get('fibre_connectivity')?.booleanValue !== 1) return false;
  if (input.minParkingBays != null && Number(specs.get('parking_bays')?.numericValue || 0) < input.minParkingBays) return false;
  if (input.minEavesHeightM != null && Number(specs.get('eaves_height_m')?.numericValue || 0) < input.minEavesHeightM) return false;
  if (input.minPowerCapacityKva != null && Number(specs.get('power_capacity_kva')?.numericValue || 0) < input.minPowerCapacityKva) return false;
  if (input.minLoadingDocks != null && Number(specs.get('loading_docks')?.numericValue || 0) < input.minLoadingDocks) return false;
  if (input.yardHardstand && specs.get('yard_hardstand')?.booleanValue !== 1) return false;
  if (input.extractionCapability && specs.get('extraction_capability')?.booleanValue !== 1) return false;
  // Incomplete cost passports never pass an estimated-total budget filter.
  if (
    input.maxMonthlyBudgetMinor != null &&
    (!item.costPassport.isComplete || item.costPassport.monthlyMaximumMinor > input.maxMonthlyBudgetMinor)
  )
    return false;
  return true;
}

export async function searchPublicCommercial(input: CommercialSearchInput) {
  requireCommercialVerticalAvailable('Commercial search');
  const useTypes = Array.from(new Set(input.useTypes || COMMERCIAL_SPACE_CLASSES));
  if (!useTypes.length || useTypes.some(useType => !isCommercialSpaceClass(useType))) return [];
  const db = await database();
  const placeIds = await resolveCommercialSearchPlaceIds(db, input.canonicalPlaceId);
  if (!placeIds.length) return [];
  const rows = await selectCommercialRows(db, [
    inArray(commercialAssets.canonicalPlaceId, placeIds),
    inArray(listings.canonicalPlaceId, placeIds),
    inArray(commercialAvailabilities.availabilityState, [...publicCandidateStates]),
    inArray(commercialSpaces.spaceClass, useTypes as any),
    ...(input.minAreaM2 != null ? [gte(commercialSpaces.rentableAreaM2, String(input.minAreaM2))] : []),
    ...(input.maxAreaM2 != null ? [lte(commercialSpaces.rentableAreaM2, String(input.maxAreaM2))] : []),
  ]);
  const dtos = (await Promise.all(rows.map(row => publicDto(db, row)))).filter(Boolean) as any[];
  return dtos.filter(item => passesCommercialSearchFilters(item, input));
}

/**
 * Detail by slug. A live space returns its record; a space the supplier has
 * let or withdrawn returns a minimal "no longer available" record (no price,
 * no media); anything else is not found.
 */
export async function publicCommercialDetail(slug: string) {
  requireCommercialVerticalAvailable('Commercial detail');
  const db = await database();
  const rows = await selectCommercialRows(db, [eq(listings.slug, slug)]);
  const row = rows[0];
  if (!row) return null;
  const live = await publicDto(db, row);
  if (live) return { ...live, unavailable: false as const };
  if (['occupied', 'withdrawn', 'under_offer'].includes(String(row.availability.availabilityState))) {
    return {
      unavailable: true as const,
      slug: row.listing.slug,
      title: row.listing.title,
      canonicalPlace: {
        placeId: row.listing.canonicalPlaceId,
        label: `${row.listing.city}, ${row.listing.province}`,
        locality: row.listing.city,
        province: row.listing.province,
      },
      availability: availabilityPresentation(row.availability),
    };
  }
  return null;
}

/** Enquiry custody: only a live, approved, published space resolves to its listing agent/agency. */
export async function resolvePublicCommercialLeadCustody(input: {
  listingId: number;
  commercialAvailabilityId: number;
}) {
  requireCommercialVerticalAvailable('Commercial enquiries');
  const db = await database();
  const rows = await selectCommercialRows(db, [
    eq(listings.id, input.listingId),
    eq(commercialAvailabilities.id, input.commercialAvailabilityId),
    inArray(commercialAvailabilities.availabilityState, [...publicCandidateStates]),
  ]);
  const row = rows[0];
  if (!row || !(await publicDto(db, row))) return null;
  const agentId = row.listing.agentId ?? null;
  const agencyId = row.listing.agencyId ?? null;
  if (agentId && agencyId) {
    const [agent] = await db
      .select({ agencyId: agents.agencyId })
      .from(agents)
      .where(eq(agents.id, agentId))
      .limit(1);
    if (!agent || (agent.agencyId && Number(agent.agencyId) !== Number(agencyId))) return null;
  }
  return {
    listingId: input.listingId,
    commercialAssetId: row.asset.id,
    commercialSpaceId: row.space.id,
    commercialAvailabilityId: row.availability.id,
    agentId,
    agencyId,
  };
}
