import { and, asc, desc, eq, inArray, like, or, sql } from 'drizzle-orm';
import { TRPCError } from '@trpc/server';
import { getDb } from '../db-connection';
import {
  cataloguePublishers,
  developerOrganisationMemberships,
  developerOrganisations,
  developments,
  leads,
  place,
  placeName,
  users,
} from '../../drizzle/schema';
import { normalizePlaceQuery } from '../../shared/placeAuthority';
import { assertCataloguePublisherContentMutation } from './cataloguePublisherMutationPolicy';
import { publicDevelopmentEligibilityConditions } from './publicDevelopmentEligibility';
import {
  listDevelopmentIdsForCanonicalPlace,
  listDevelopmentIdsForCanonicalPlaces,
  listDevelopmentPlaceGeography,
} from './developmentPlaceAssignmentService';
import {
  canonicalPlaceSearchMembers,
  loadCanonicalPlaceSearchProjection,
} from './canonicalPlaceSearchService';
import { isPlaceId } from '../../drizzle/schema/placeAuthority';
import {
  resolveDeveloperActorForUser,
  type DeveloperActorResolution,
} from './developerActorResolution';

export type PublisherAuthorityKind = 'platform_reference' | 'developer_first_party';
export type DeveloperOrganisationStatus = 'pending' | 'approved' | 'rejected';

export interface CreateDeveloperOrganisationInput {
  name: string;
  description?: string | null;
  logo?: string | null;
  website?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  province?: string | null;
  category?: 'residential' | 'commercial' | 'mixed_use' | 'industrial';
  establishedYear?: number | null;
  trackRecord?: string | null;
  specializations?: string[] | null;
  createdByUserId: number;
}

export interface UpdateCataloguePublisherInput {
  name?: string;
  slug?: string;
  logoUrl?: string | null;
  about?: string | null;
  foundedYear?: number | null;
  headOfficeLocation?: string | null;
  operatingProvinces?: string[];
  propertyFocus?: string[];
  websiteUrl?: string | null;
  publicContactEmail?: string | null;
  brandTier?: 'national' | 'regional' | 'boutique';
  sourceAttribution?: string | null;
  isVisible?: boolean;
  isContactVerified?: boolean;
}

export type PublisherSector = 'residential' | 'commercial' | 'industrial' | 'mixed_use' | 'land';
export type PublisherSort = 'relevant' | 'name' | 'recent';

export interface PublisherFilters {
  brandTier?: 'national' | 'regional' | 'boutique';
  isSubscriber?: boolean;
  isVisible?: boolean;
  authorityKind?: PublisherAuthorityKind;
  /** Declared-or-demonstrated sector match (see sectorMatchCondition). */
  sector?: PublisherSector;
  /** Declared specialisation match over normalized propertyFocus values. */
  specialization?: string;
  sort?: PublisherSort;
  search?: string;
  canonicalPlaceId?: string;
  /**
   * Province scope: counts developments assigned to the province or any place
   * inside it. Mutually exclusive with `canonicalPlaceId`.
   */
  provincePlaceId?: string;
  limit?: number;
  offset?: number;
}

export type LocalPublisherDiscovery = {
  id: number;
  slug: string;
  brandName: string;
  logoUrl: string | null;
  headOfficeLocation: string | null;
  localStats: {
    activeDevelopments: number;
    sellingNow: number;
    launchingSoon: number;
  };
};

export type DeveloperIdentity = typeof developerOrganisations.$inferSelect & {
  organisation: typeof developerOrganisations.$inferSelect;
  membership: typeof developerOrganisationMemberships.$inferSelect;
  publisher: typeof cataloguePublishers.$inferSelect;
  organisationId: number;
  publisherId: number;
  userId: number;
  /** Compatibility DTO fields. These are projections, not persistence authority. */
  id: number;
  userIdLegacy: number;
  name: string;
  status: DeveloperOrganisationStatus;
  rejectionReason: string | null;
  cataloguePublisherId: number;
};

function slugify(value: string): string {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 200);
  return slug || 'publisher';
}

async function uniquePublisherSlug(
  database: any,
  source: string,
  excludeId?: number,
): Promise<string> {
  const base = slugify(source);
  for (let suffix = 0; suffix < 1000; suffix += 1) {
    const candidate = suffix === 0 ? base : `${base}-${suffix + 1}`;
    const conditions = [eq(cataloguePublishers.slug, candidate)];
    if (excludeId) conditions.push(sql`${cataloguePublishers.id} <> ${excludeId}` as any);
    const [existing] = await database
      .select({ id: cataloguePublishers.id })
      .from(cataloguePublishers)
      .where(and(...conditions))
      .limit(1);
    if (!existing) return candidate;
  }
  throw new TRPCError({
    code: 'CONFLICT',
    message: 'A unique public publisher slug is unavailable.',
  });
}

async function uniqueOrganisationSlug(database: any, source: string): Promise<string> {
  const base = slugify(source);
  for (let suffix = 0; suffix < 1000; suffix += 1) {
    const candidate = suffix === 0 ? base : `${base}-${suffix + 1}`;
    const [existing] = await database
      .select({ id: developerOrganisations.id })
      .from(developerOrganisations)
      .where(eq(developerOrganisations.slug, candidate))
      .limit(1);
    if (!existing) return candidate;
  }
  throw new TRPCError({ code: 'CONFLICT', message: 'A unique organisation slug is unavailable.' });
}

function identityFromRows(
  organisation: typeof developerOrganisations.$inferSelect,
  membership: typeof developerOrganisationMemberships.$inferSelect,
  publisher: typeof cataloguePublishers.$inferSelect,
): DeveloperIdentity {
  return {
    ...organisation,
    organisation,
    membership,
    publisher,
    organisationId: organisation.id,
    publisherId: publisher.id,
    userId: membership.userId,
    id: organisation.id,
    userIdLegacy: membership.userId,
    name: organisation.name,
    status: organisation.status,
    rejectionReason: organisation.rejectionReason,
    cataloguePublisherId: publisher.id,
  };
}

function identityFromResolution(resolution: DeveloperActorResolution): DeveloperIdentity {
  return identityFromRows(resolution.organisation, resolution.membership, resolution.publisher);
}

async function loadIdentityForMembership(database: any, membershipId: number) {
  const rows = await database
    .select({
      organisation: developerOrganisations,
      membership: developerOrganisationMemberships,
      publisher: cataloguePublishers,
    })
    .from(developerOrganisationMemberships)
    .innerJoin(
      developerOrganisations,
      eq(developerOrganisationMemberships.organisationId, developerOrganisations.id),
    )
    .innerJoin(
      cataloguePublishers,
      and(
        eq(cataloguePublishers.developerOrganisationId, developerOrganisations.id),
        eq(cataloguePublishers.authorityKind, 'developer_first_party'),
      ),
    )
    .where(
      and(
        eq(developerOrganisationMemberships.id, membershipId),
        eq(developerOrganisationMemberships.status, 'active'),
      ),
    )
    .limit(1);
  const row = rows[0];
  return row ? identityFromRows(row.organisation, row.membership, row.publisher) : null;
}

export async function createDeveloperOrganisation(input: CreateDeveloperOrganisationInput) {
  const database = await getDb();
  if (!database) throw new Error('Database not available');

  const name = input.name.trim();
  if (name.length < 2) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Organisation name must be at least 2 characters.',
    });
  }

  return database.transaction(async (tx: any) => {
    // Serialize onboarding attempts for the authenticated principal. The
    // membership uniqueness constraint protects one organisation's rows, but
    // only a user-row lock makes the "one active organisation" decision
    // deterministic when two requests arrive concurrently before either has
    // inserted its membership.
    const [principal] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, input.createdByUserId))
      .for('update')
      .limit(1);
    if (!principal) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Authenticated user was not found.' });
    }

    const existingMemberships = await tx
      .select({ id: developerOrganisationMemberships.id })
      .from(developerOrganisationMemberships)
      .where(
        and(
          eq(developerOrganisationMemberships.userId, input.createdByUserId),
          eq(developerOrganisationMemberships.status, 'active'),
        ),
      )
      .orderBy(asc(developerOrganisationMemberships.id))
      .limit(2);

    if (existingMemberships.length > 1) {
      throw new TRPCError({
        code: 'CONFLICT',
        message:
          'Multiple active developer organisations require an explicit organisation context.',
      });
    }

    if (existingMemberships[0]) {
      const existing = await loadIdentityForMembership(tx, existingMemberships[0].id);
      if (existing) return existing;
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'The user already has an active developer organisation without a valid publisher.',
      });
    }

    const organisationSlug = await uniqueOrganisationSlug(tx, name);
    const [organisationResult] = await tx.insert(developerOrganisations).values({
      name,
      slug: organisationSlug,
      description: input.description ?? null,
      logo: input.logo ?? null,
      website: input.website ?? null,
      email: input.email ?? null,
      phone: input.phone ?? null,
      address: input.address ?? null,
      city: input.city ?? null,
      province: input.province ?? null,
      category: input.category ?? 'residential',
      establishedYear: input.establishedYear ?? null,
      trackRecord: input.trackRecord ?? null,
      specializations: input.specializations ?? [],
      status: 'pending',
    });
    const organisationId = Number(organisationResult.insertId);

    const [membershipResult] = await tx.insert(developerOrganisationMemberships).values({
      organisationId,
      userId: input.createdByUserId,
      role: 'owner',
      status: 'active',
    });

    const publisherSlug = await uniquePublisherSlug(tx, name);
    const [publisherResult] = await tx.insert(cataloguePublishers).values({
      authorityKind: 'developer_first_party',
      publisherType: 'developer',
      developerOrganisationId: organisationId,
      name,
      slug: publisherSlug,
      logoUrl: input.logo ?? null,
      about: input.description ?? null,
      foundedYear: input.establishedYear ?? null,
      headOfficeLocation:
        input.city && input.province ? `${input.city}, ${input.province}` : (input.city ?? null),
      operatingProvinces: input.province ? [input.province] : [],
      propertyFocus: input.specializations ?? [],
      websiteUrl: input.website ?? null,
      publicContactEmail: input.email ?? null,
      isVisible: 0,
      isContactVerified: 0,
      createdByUserId: input.createdByUserId,
    });

    const identity = await loadIdentityForMembership(tx, Number(membershipResult.insertId));
    if (!identity || identity.publisherId !== Number(publisherResult.insertId)) {
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Developer organisation was created without a coherent first-party publisher.',
      });
    }
    return identity;
  });
}

export async function getDeveloperByUserId(userId: number): Promise<DeveloperIdentity | null> {
  const database = await getDb();
  if (!database) throw new Error('Database not available');
  const resolution = await resolveDeveloperActorForUser(database, userId);
  return resolution ? identityFromResolution(resolution) : null;
}

export async function requireDeveloperIdentityByUserId(userId: number): Promise<DeveloperIdentity> {
  const identity = await getDeveloperByUserId(userId);
  if (!identity) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'Developer organisation not found. Please complete onboarding.',
    });
  }
  return identity;
}

export interface ResubmitDeveloperOrganisationInput {
  organisationId: number;
  name?: string | null;
  description?: string | null;
  logo?: string | null;
  website?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  province?: string | null;
  category?: 'residential' | 'commercial' | 'mixed_use' | 'industrial';
  establishedYear?: number | null;
  specializations?: string[] | null;
}

/**
 * Apply a rejected developer organisation's corrections and return the
 * identity to identity review. This is the only developer-owned transition
 * out of `rejected`; `pending` and `approved` organisations are immutable
 * through this path so identity approval stays a Property Listify decision.
 */
export async function resubmitRejectedDeveloperOrganisation(
  input: ResubmitDeveloperOrganisationInput,
): Promise<DeveloperIdentity> {
  const database = await getDb();
  if (!database) throw new Error('Database not available');

  if (input.name !== undefined && input.name !== null && input.name.trim().length < 2) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Organisation name must be at least 2 characters.',
    });
  }

  return database.transaction(async (tx: any) => {
    const [organisation] = await tx
      .select()
      .from(developerOrganisations)
      .where(eq(developerOrganisations.id, input.organisationId))
      .for('update')
      .limit(1);

    if (!organisation) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Developer organisation not found.' });
    }
    if (organisation.status !== 'rejected') {
      throw new TRPCError({
        code: 'CONFLICT',
        message:
          organisation.status === 'pending'
            ? 'Your developer organisation is already pending review.'
            : 'Your developer organisation is already approved.',
      });
    }

    const organisationValues: Record<string, unknown> = {};
    for (const key of [
      'name',
      'description',
      'logo',
      'website',
      'email',
      'phone',
      'address',
      'city',
      'province',
      'category',
      'establishedYear',
      'specializations',
    ] as const) {
      if (input[key] === undefined) continue;
      // Category is a non-null enum column: an absent/empty submission must
      // retain the existing value rather than attempt to write null.
      if (key === 'category' && !input.category) continue;
      organisationValues[key] = input[key];
    }
    // Identity review re-runs on the corrected submission.
    organisationValues.status = 'pending';
    organisationValues.rejectionReason = null;

    await tx
      .update(developerOrganisations)
      .set(organisationValues as any)
      .where(eq(developerOrganisations.id, input.organisationId));

    const publisherValues: Record<string, unknown> = {};
    if (input.name !== undefined && input.name !== null) publisherValues.name = input.name.trim();
    if (input.logo !== undefined) publisherValues.logoUrl = input.logo;
    if (input.description !== undefined) publisherValues.about = input.description;
    if (input.website !== undefined) publisherValues.websiteUrl = input.website;
    if (input.email !== undefined) publisherValues.publicContactEmail = input.email;
    if (input.establishedYear !== undefined) publisherValues.foundedYear = input.establishedYear;
    if (input.city !== undefined || input.province !== undefined) {
      const city = input.city !== undefined ? input.city : organisation.city;
      const province = input.province !== undefined ? input.province : organisation.province;
      publisherValues.headOfficeLocation =
        city && province ? `${city}, ${province}` : (city ?? null);
    }
    if (input.province !== undefined) {
      publisherValues.operatingProvinces = input.province ? [input.province] : [];
    }
    if (input.specializations !== undefined) {
      publisherValues.propertyFocus = input.specializations ?? [];
    }
    if (Object.keys(publisherValues).length) {
      await tx
        .update(cataloguePublishers)
        .set(publisherValues as any)
        .where(
          and(
            eq(cataloguePublishers.developerOrganisationId, input.organisationId),
            eq(cataloguePublishers.authorityKind, 'developer_first_party'),
          ),
        );
    }

    const memberships = await tx
      .select({ id: developerOrganisationMemberships.id })
      .from(developerOrganisationMemberships)
      .where(
        and(
          eq(developerOrganisationMemberships.organisationId, input.organisationId),
          eq(developerOrganisationMemberships.status, 'active'),
        ),
      )
      .orderBy(asc(developerOrganisationMemberships.id))
      .limit(1);

    if (!memberships[0]) {
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Developer organisation has no active owner membership.',
      });
    }

    const identity = await loadIdentityForMembership(tx, memberships[0].id);
    if (!identity) {
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Resubmitted developer organisation lost its coherent first-party publisher.',
      });
    }
    return identity;
  });
}

export async function getPublisherById(
  id: number,
  database?: NonNullable<Awaited<ReturnType<typeof getDb>>>,
) {
  // Workers keep their admitted connection; standalone API lookups resolve
  // the normal runtime pool.
  const selectedDatabase = database ?? (await getDb());
  if (!selectedDatabase) throw new Error('Database not available');
  const [publisher] = await selectedDatabase
    .select()
    .from(cataloguePublishers)
    .where(eq(cataloguePublishers.id, id))
    .limit(1);
  return publisher ?? null;
}

export async function getPublisherBySlug(slug: string, visibleOnly = true) {
  const database = await getDb();
  if (!database) throw new Error('Database not available');
  const conditions = [eq(cataloguePublishers.slug, slug.trim())];
  if (visibleOnly) conditions.push(eq(cataloguePublishers.isVisible, 1));
  const [publisher] = await database
    .select()
    .from(cataloguePublishers)
    .where(and(...conditions))
    .limit(1);
  return publisher ?? null;
}

export async function getPlatformPublisherById(id: number) {
  const publisher = await getPublisherById(id);
  if (
    !publisher ||
    publisher.authorityKind !== 'platform_reference' ||
    publisher.developerOrganisationId !== null ||
    Number(publisher.isVisible) !== 1 ||
    !publisher.sourceAttribution?.trim()
  ) {
    return null;
  }
  return publisher;
}

function publicPublisherAuthorityCondition() {
  return or(
    and(
      eq(cataloguePublishers.authorityKind, 'platform_reference'),
      sql`CHAR_LENGTH(TRIM(COALESCE(${cataloguePublishers.sourceAttribution}, ''))) > 0`,
    ),
    and(
      eq(cataloguePublishers.authorityKind, 'developer_first_party'),
      eq(developerOrganisations.status, 'approved'),
    ),
  );
}

export async function getPublicPublisherById(id: number) {
  const database = await getDb();
  if (!database) throw new Error('Database not available');
  const rows = await database
    .select({ publisher: cataloguePublishers })
    .from(cataloguePublishers)
    .leftJoin(
      developerOrganisations,
      eq(cataloguePublishers.developerOrganisationId, developerOrganisations.id),
    )
    .where(
      and(
        eq(cataloguePublishers.id, id),
        eq(cataloguePublishers.isVisible, 1),
        publicPublisherAuthorityCondition(),
      ),
    )
    .limit(1);
  return rows[0]?.publisher ?? null;
}

export async function getPublicPublisherBySlug(slug: string) {
  const database = await getDb();
  if (!database) throw new Error('Database not available');
  const rows = await database
    .select({ publisher: cataloguePublishers })
    .from(cataloguePublishers)
    .leftJoin(
      developerOrganisations,
      eq(cataloguePublishers.developerOrganisationId, developerOrganisations.id),
    )
    .where(
      and(
        eq(cataloguePublishers.slug, slug.trim()),
        eq(cataloguePublishers.isVisible, 1),
        publicPublisherAuthorityCondition(),
      ),
    )
    .limit(1);
  return rows[0]?.publisher ?? null;
}

export async function listCataloguePublishers(filters: PublisherFilters = {}) {
  const database = await getDb();
  if (!database) throw new Error('Database not available');
  const conditions: any[] = [];
  if (filters.isVisible !== undefined)
    conditions.push(eq(cataloguePublishers.isVisible, filters.isVisible ? 1 : 0));
  if (filters.authorityKind)
    conditions.push(eq(cataloguePublishers.authorityKind, filters.authorityKind));
  if (filters.brandTier) conditions.push(eq(cataloguePublishers.brandTier, filters.brandTier));
  if (filters.isSubscriber !== undefined) {
    conditions.push(
      eq(
        cataloguePublishers.authorityKind,
        filters.isSubscriber ? 'developer_first_party' : 'platform_reference',
      ),
    );
  }
  if (filters.search?.trim()) {
    const term = `%${filters.search.trim()}%`;
    conditions.push(
      or(like(cataloguePublishers.name, term), like(cataloguePublishers.headOfficeLocation, term)),
    );
  }
  const publishers = await database
    .select()
    .from(cataloguePublishers)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(cataloguePublishers.createdAt))
    .limit(filters.limit ?? 50)
    .offset(filters.offset ?? 0);
  const ids = publishers.map(publisher => publisher.id);
  if (!ids.length) return [];
  const developmentCounts = await database
    .select({ publisherId: developments.cataloguePublisherId, count: sql<number>`COUNT(*)` })
    .from(developments)
    .where(inArray(developments.cataloguePublisherId, ids))
    .groupBy(developments.cataloguePublisherId);
  const countByPublisher = new Map(
    developmentCounts.map(row => [Number(row.publisherId), Number(row.count)]),
  );
  return publishers.map(publisher => ({
    ...publisher,
    brandName: publisher.name,
    identityType: publisher.publisherType,
    ownerType: publisher.authorityKind === 'platform_reference' ? 'platform' : 'developer',
    isSubscriber: publisher.authorityKind === 'developer_first_party' ? 1 : 0,
    developmentCount: countByPublisher.get(publisher.id) ?? 0,
  }));
}

/**
 * Development IDs assigned to a province or to any place inside it. Membership
 * comes from the same projection the listing search uses for province scope.
 */
async function listDevelopmentIdsForProvince(provincePlaceId: string): Promise<number[]> {
  if (!isPlaceId(provincePlaceId)) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'A province Place ID is required.' });
  }
  const projection = await loadCanonicalPlaceSearchProjection(undefined, {
    placeIds: [provincePlaceId],
    includeProvinceMembers: true,
  });
  const selected = projection.executions.get(provincePlaceId);
  if (!selected || selected.scope !== 'province' || !projection.labels.has(provincePlaceId)) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Choose a province to list developers by province.',
    });
  }
  const memberIds = canonicalPlaceSearchMembers(selected, projection);
  return listDevelopmentIdsForCanonicalPlaces(memberIds);
}

/**
 * Declared sector values as stored in propertyFocus by the registration
 * wizard (IDs are lowercase; mixed-use also appears hyphenated). Land has
 * no declared vocabulary today, so land matches demonstrated projects only.
 */
const SECTOR_DECLARED_VALUES: Record<PublisherSector, readonly string[]> = {
  residential: ['residential'],
  commercial: ['commercial'],
  industrial: ['industrial'],
  mixed_use: ['mixed_use', 'mixed-use'],
  land: [],
};

/**
 * Development types that demonstrate a sector through eligible published
 * projects. Commercial/industrial demonstrated experience cannot be derived
 * today: commercial developments are excluded from the residential public
 * eligibility authority and commercial assets carry no publisher linkage.
 */
const SECTOR_DEMONSTRATED_TYPES: Record<PublisherSector, readonly string[]> = {
  residential: ['residential'],
  commercial: ['commercial'],
  industrial: [],
  mixed_use: ['mixed_use'],
  land: ['land'],
};

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, character => `\\${character}`);
}

/** Exact-token match over the lowercased JSON text of propertyFocus. */
function declaredFocusCondition(values: readonly string[]) {
  const patterns = values
    .map(value => value.trim().toLowerCase())
    .filter(Boolean)
    .map(value => `%${escapeLikePattern(`"${value}"`)}%`);
  if (!patterns.length) return undefined;
  return or(
    ...patterns.map(
      pattern =>
        sql`LOWER(CAST(${cataloguePublishers.propertyFocus} AS CHAR)) LIKE ${pattern} ESCAPE '\\'`,
    ),
  );
}

/** EXISTS eligible demonstrated-sector development for the publisher row. */
function demonstratedSectorCondition(sector: PublisherSector) {
  const types = SECTOR_DEMONSTRATED_TYPES[sector];
  if (!types.length) return undefined;
  return sql`EXISTS (
    SELECT 1 FROM ${developments}
    WHERE ${developments.cataloguePublisherId} = ${cataloguePublishers.id}
      AND ${inArray(developments.developmentType, [...types] as Array<'residential' | 'commercial' | 'mixed_use' | 'land'>)}
      AND ${publicDevelopmentEligibilityConditions()}
  )`;
}

/** Declared-or-demonstrated sector match; each side only where supported. */
function sectorMatchCondition(sector: PublisherSector) {
  const declared = declaredFocusCondition(SECTOR_DECLARED_VALUES[sector]);
  const demonstrated = demonstratedSectorCondition(sector);
  if (declared && demonstrated) return or(declared, demonstrated);
  return declared ?? demonstrated;
}

/**
 * Resolve developer-declared operating provinces (stored province-name
 * strings) to canonical province Place IDs. Resolution uses the Place
 * Authority's own normalization over active province names; a normalized
 * name mapping to more than one province is ambiguous and resolves to
 * nothing (fail closed). Unrecognized values never match.
 */
export function resolveDeclaredProvincePlaceIds(
  values: readonly unknown[],
  provinces: ReadonlyArray<{ placeId: string; names: readonly string[] }>,
): string[] {
  const byNormalizedName = new Map<string, Set<string>>();
  for (const province of provinces) {
    for (const name of province.names) {
      const normalized = normalizePlaceQuery(name);
      if (!normalized) continue;
      const ids = byNormalizedName.get(normalized) ?? new Set<string>();
      ids.add(province.placeId);
      byNormalizedName.set(normalized, ids);
    }
  }
  const resolved: string[] = [];
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const normalized = normalizePlaceQuery(value);
    const ids = normalized ? byNormalizedName.get(normalized) : undefined;
    if (ids && ids.size === 1) {
      const [placeId] = [...ids];
      if (!resolved.includes(placeId)) resolved.push(placeId);
    }
  }
  return resolved;
}

/**
 * Publisher IDs whose declared operating provinces resolve to the given
 * canonical province. Province-level only: a province declaration never
 * establishes city/suburb coverage and is never used for non-province
 * Places. Candidates use the same visibility/authority rules as discovery.
 */
async function listDeclaredPublisherIdsForProvince(
  database: Awaited<ReturnType<typeof getDb>>,
  provincePlaceId: string,
): Promise<number[]> {
  const provinces = await loadCanonicalProvinceNames(database);
  if (!provinces.some(province => province.placeId === provincePlaceId)) return [];
  const candidates = await database
    .select({
      id: cataloguePublishers.id,
      operatingProvinces: cataloguePublishers.operatingProvinces,
    })
    .from(cataloguePublishers)
    .leftJoin(
      developerOrganisations,
      eq(cataloguePublishers.developerOrganisationId, developerOrganisations.id),
    )
    .where(
      and(
        eq(cataloguePublishers.isVisible, 1),
        publicPublisherAuthorityCondition(),
        inArray(cataloguePublishers.publisherType, ['developer', 'hybrid']),
        sql`${cataloguePublishers.operatingProvinces} IS NOT NULL`,
      ),
    );
  const ids: number[] = [];
  for (const candidate of candidates) {
    const values = Array.isArray(candidate.operatingProvinces) ? candidate.operatingProvinces : [];
    if (resolveDeclaredProvincePlaceIds(values, provinces).includes(provincePlaceId)) {
      ids.push(Number(candidate.id));
    }
  }
  return ids;
}

/** Active, search-eligible canonical provinces with their active names. */
async function loadCanonicalProvinceNames(
  database: NonNullable<Awaited<ReturnType<typeof getDb>>>,
): Promise<Array<{ placeId: string; names: string[] }>> {
  const provinceRows = await database
    .select({ placeId: place.placeId })
    .from(place)
    .where(
      and(
        eq(place.placeType, 'province'),
        eq(place.lifecycleStatus, 'active'),
        eq(place.searchEligible, 1),
      ),
    );
  const provinceIds = provinceRows.map(row => row.placeId).filter(id => typeof id === 'string');
  if (!provinceIds.length) return [];
  const nameRows = await database
    .select({ placeId: placeName.placeId, name: placeName.name })
    .from(placeName)
    .where(
      and(
        inArray(placeName.placeId, provinceIds),
        eq(placeName.nameState, 'active'),
        or(eq(placeName.nameRole, 'preferred_public'), eq(placeName.isSearchable, 1)),
      ),
    );
  const namesByProvince = new Map<string, string[]>();
  for (const row of nameRows) {
    const names = namesByProvince.get(row.placeId) ?? [];
    names.push(row.name);
    namesByProvince.set(row.placeId, names);
  }
  return provinceIds.map(placeId => ({
    placeId,
    names: namesByProvince.get(placeId) ?? [],
  }));
}

/**
 * Public profile facts derived only from existing authorities: eligible
 * published developments (count + demonstrated sectors) and canonical
 * geography (demonstrated province labels from assigned Places, declared
 * province labels resolved through Canonical Place Authority).
 */
export async function getPublicPublisherProfileFacts(
  publisherId: number,
  operatingProvinces: unknown,
  propertyFocus?: unknown,
) {
  const empty = {
    publishedProjectCount: 0,
    demonstratedSectors: [] as string[],
    declaredSectors: [] as string[],
    demonstratedProvinceLabels: [] as string[],
    declaredProvinceLabels: [] as string[],
    demonstratedPlaces: [] as Array<{
      developmentId: number;
      canonicalPlaceId: string;
      label: string;
      placeType: string;
      scope: string;
      province: string;
      provincePlaceId: string;
      city: string | null;
      cityPlaceId: string | null;
      locality: string | null;
      localityPlaceId: string | null;
    }>,
  };
  const database = await getDb();
  if (!database) return empty;
  const devRows = await database
    .select({ id: developments.id, developmentType: developments.developmentType })
    .from(developments)
    .where(
      and(
        eq(developments.cataloguePublisherId, publisherId),
        publicDevelopmentEligibilityConditions(),
      ),
    );
  const demonstratedSectors = [
    ...new Set(
      devRows
        .map(row => row.developmentType)
        .filter((value): value is string => typeof value === 'string'),
    ),
  ].sort();
  const declaredValues = Array.isArray(operatingProvinces) ? operatingProvinces : [];
  const provinces = await loadCanonicalProvinceNames(database);
  const declaredPlaceIds = resolveDeclaredProvincePlaceIds(declaredValues, provinces);
  const geography =
    devRows.length > 0
      ? await listDevelopmentPlaceGeography(devRows.map(row => Number(row.id)))
      : new Map<number, { canonicalPlaceId: string | null }>();
  const demonstratedPlaceIds = [
    ...new Set(
      [...geography.values()]
        .map(entry => entry.canonicalPlaceId)
        .filter((value): value is string => Boolean(value)),
    ),
  ];
  const allPlaceIds = [...new Set([...demonstratedPlaceIds, ...declaredPlaceIds])];
  const labelsByPlace = new Map<string, { label: string; province: string }>();
  let projection: Awaited<ReturnType<typeof loadCanonicalPlaceSearchProjection>> | null = null;
  if (allPlaceIds.length) {
    projection = await loadCanonicalPlaceSearchProjection(undefined, {
      placeIds: allPlaceIds,
    });
    for (const placeId of allPlaceIds) {
      const label = projection.labels.get(placeId);
      if (label) labelsByPlace.set(placeId, { label: label.label, province: label.province });
    }
  }
  const demonstratedPlaces = devRows
    .map(row => {
      const placeId = geography.get(Number(row.id))?.canonicalPlaceId;
      if (!placeId || !projection) return null;
      const label = projection.labels.get(placeId);
      const execution = projection.executions.get(placeId);
      if (!label || !execution) return null;
      return {
        developmentId: Number(row.id),
        canonicalPlaceId: placeId,
        label: label.label,
        placeType: label.placeType,
        scope: label.scope as string,
        province: label.province,
        provincePlaceId: execution.provincePlaceId,
        city: label.city || null,
        cityPlaceId: execution.cityPlaceId,
        locality: label.locality || null,
        localityPlaceId: execution.localityPlaceId,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((left, right) =>
      [left.province, left.city ?? '', left.locality ?? '', left.label]
        .join('\u0000')
        .localeCompare(
          [right.province, right.city ?? '', right.locality ?? '', right.label].join('\u0000'),
        ),
    );
  const demonstratedProvinceLabels = [
    ...new Set(
      demonstratedPlaceIds
        .map(placeId => labelsByPlace.get(placeId)?.province)
        .filter((value): value is string => Boolean(value)),
    ),
  ].sort();
  const declaredProvinceLabels = declaredPlaceIds
    .map(placeId => labelsByPlace.get(placeId)?.label)
    .filter((value): value is string => Boolean(value));
  const focusValues = (Array.isArray(propertyFocus) ? propertyFocus : [])
    .filter((value): value is string => typeof value === 'string')
    .map(value => value.trim().toLowerCase().replace('mixed-use', 'mixed_use'));
  const declaredSectors = (
    Object.entries(SECTOR_DECLARED_VALUES) as Array<[PublisherSector, readonly string[]]>
  )
    .filter(([, values]) => values.some(value => focusValues.includes(value)))
    .map(([sector]) => sector);
  return {
    publishedProjectCount: devRows.length,
    demonstratedSectors,
    declaredSectors,
    demonstratedProvinceLabels,
    declaredProvinceLabels,
    demonstratedPlaces,
  };
}

export async function listPublicCataloguePublishers(filters: PublisherFilters = {}) {
  const database = await getDb();
  if (!database) throw new Error('Database not available');
  const conditions: any[] = [
    eq(cataloguePublishers.isVisible, 1),
    publicPublisherAuthorityCondition(),
  ];
  let placeDevelopmentIds: number[] | undefined;
  const provinceScope = filters.provincePlaceId !== undefined;
  if (provinceScope && filters.canonicalPlaceId !== undefined) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Choose either a Place or a province, not both.',
    });
  }
  if (filters.canonicalPlaceId !== undefined || provinceScope) {
    let developmentIds: number[];
    if (provinceScope) {
      developmentIds = await listDevelopmentIdsForProvince(filters.provincePlaceId!);
    } else {
      if (!isPlaceId(filters.canonicalPlaceId)) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'A canonical Place ID is required.' });
      }
      developmentIds = await listDevelopmentIdsForCanonicalPlace(filters.canonicalPlaceId!);
    }
    if (!developmentIds.length) return [];
    placeDevelopmentIds = developmentIds;
    const matchingPublishers = await database
      .select({ publisherId: developments.cataloguePublisherId })
      .from(developments)
      .where(
        and(inArray(developments.id, developmentIds), publicDevelopmentEligibilityConditions()),
      );
    const publisherIds = Array.from(
      new Set<number>(
        matchingPublishers
          .map(row => row.publisherId)
          .filter(
            (publisherId): publisherId is number =>
              typeof publisherId === 'number' &&
              Number.isSafeInteger(publisherId) &&
              publisherId > 0,
          ),
      ),
    );
    // Declared operating coverage (canonical province scope only): an
    // approved publisher declaring this province matches even without
    // published projects here. Province declarations never establish
    // city/suburb coverage, and the homepage province scope above stays
    // project-derived only.
    if (!provinceScope && filters.canonicalPlaceId) {
      const scopeRows = await database
        .select({ searchScope: place.searchScope })
        .from(place)
        .where(eq(place.placeId, filters.canonicalPlaceId))
        .limit(1);
      if (scopeRows[0]?.searchScope === 'province') {
        const declaredIds = await listDeclaredPublisherIdsForProvince(
          database,
          filters.canonicalPlaceId,
        );
        for (const id of declaredIds) {
          if (!publisherIds.includes(id)) publisherIds.push(id);
        }
      }
    }
    if (!publisherIds.length) return [];
    conditions.push(inArray(cataloguePublishers.id, publisherIds));
    conditions.push(inArray(cataloguePublishers.publisherType, ['developer', 'hybrid']));
  }
  if (filters.brandTier) conditions.push(eq(cataloguePublishers.brandTier, filters.brandTier));
  if (filters.authorityKind)
    conditions.push(eq(cataloguePublishers.authorityKind, filters.authorityKind));
  if (filters.isSubscriber !== undefined) {
    conditions.push(
      eq(
        cataloguePublishers.authorityKind,
        filters.isSubscriber ? 'developer_first_party' : 'platform_reference',
      ),
    );
  }
  if (filters.search?.trim()) {
    const term = `%${filters.search.trim()}%`;
    conditions.push(
      or(like(cataloguePublishers.name, term), like(cataloguePublishers.headOfficeLocation, term)),
    );
  }
  if (filters.sector) {
    // Sector + specialisation combined: the stored taxonomy does not link a
    // declared specialisation to a sector, so an independent AND of declared
    // values could falsely claim e.g. industrial apartment expertise. Only
    // demonstrated projects in that sector can support the combination;
    // where no demonstrated source exists (industrial today), the combined
    // filter matches nothing rather than inventing expertise.
    const sectorCondition = filters.specialization
      ? (demonstratedSectorCondition(filters.sector) ?? sql`1 = 0`)
      : sectorMatchCondition(filters.sector);
    if (sectorCondition) conditions.push(sectorCondition);
  }
  if (filters.specialization?.trim()) {
    const declared = declaredFocusCondition([filters.specialization]);
    if (declared) conditions.push(declared);
  }

  // Ordering: explicit name/recent always win. Relevant (default) rotates
  // fairly by day when unfiltered nationally, puts demonstrated-sector
  // publishers first when a sector filter is applied, and keeps the
  // established createdAt order for place-scoped and specialization-only
  // lists. Province scope keeps its count-based ordering below unless an
  // explicit sort overrides it.
  const demonstratedForOrder = filters.sector
    ? demonstratedSectorCondition(filters.sector)
    : undefined;
  const orderByArgs =
    filters.sort === 'name'
      ? [asc(cataloguePublishers.name), desc(cataloguePublishers.id)]
      : filters.sort === 'recent'
        ? [desc(cataloguePublishers.createdAt), desc(cataloguePublishers.id)]
        : filters.sector && demonstratedForOrder
          ? [
              sql`CASE WHEN ${demonstratedForOrder} THEN 0 ELSE 1 END`,
              desc(cataloguePublishers.createdAt),
              desc(cataloguePublishers.id),
            ]
          : filters.sector || filters.specialization
            ? [desc(cataloguePublishers.createdAt), desc(cataloguePublishers.id)]
            : provinceScope || filters.canonicalPlaceId !== undefined
              ? [desc(cataloguePublishers.createdAt), desc(cataloguePublishers.id)]
              : [
                  sql`MD5(CONCAT(DATE_FORMAT(UTC_DATE(), '%Y%m%d'), '-', ${cataloguePublishers.id}))`,
                  desc(cataloguePublishers.id),
                ];

  const orderedPublisherQuery = database
    .select({ publisher: cataloguePublishers })
    .from(cataloguePublishers)
    .leftJoin(
      developerOrganisations,
      eq(cataloguePublishers.developerOrganisationId, developerOrganisations.id),
    )
    .where(and(...conditions))
    .orderBy(...orderByArgs);
  // Province scope orders by development counts, so paging happens after counting.
  const rows = provinceScope
    ? await orderedPublisherQuery
    : await orderedPublisherQuery.limit(filters.limit ?? 50).offset(filters.offset ?? 0);
  const publishers = rows.map(row => row.publisher);
  if (!publishers.length) return [];
  const ids = publishers.map(publisher => publisher.id);
  const developmentCountConditions: any[] = [
    inArray(developments.cataloguePublisherId, ids),
    publicDevelopmentEligibilityConditions(),
  ];
  if (placeDevelopmentIds) {
    developmentCountConditions.push(inArray(developments.id, placeDevelopmentIds));
  }
  const developmentCounts = await database
    .select({
      publisherId: developments.cataloguePublisherId,
      count: sql<number>`COUNT(*)`,
      sellingNow: sql<number>`SUM(CASE WHEN ${developments.status} = 'selling' THEN 1 ELSE 0 END)`,
      launchingSoon: sql<number>`SUM(CASE WHEN ${developments.status} = 'launching-soon' THEN 1 ELSE 0 END)`,
    })
    .from(developments)
    .where(and(...developmentCountConditions))
    .groupBy(developments.cataloguePublisherId);
  const countByPublisher = new Map(
    developmentCounts.map(row => [Number(row.publisherId), Number(row.count)]),
  );
  // Demonstrated sectors: distinct eligible development types per publisher
  // (same conditions as the counts above, so place scope stays exact).
  const sectorRows = await database
    .select({
      publisherId: developments.cataloguePublisherId,
      developmentType: developments.developmentType,
    })
    .from(developments)
    .where(and(...developmentCountConditions))
    .groupBy(developments.cataloguePublisherId, developments.developmentType);
  const demonstratedByPublisher = new Map<number, string[]>();
  for (const row of sectorRows) {
    const publisherId = Number(row.publisherId);
    const sector = typeof row.developmentType === 'string' ? row.developmentType : null;
    if (!Number.isSafeInteger(publisherId) || publisherId <= 0 || !sector) continue;
    const sectors = demonstratedByPublisher.get(publisherId) ?? [];
    if (!sectors.includes(sector)) sectors.push(sector);
    demonstratedByPublisher.set(publisherId, sectors);
  }
  if (provinceScope) {
    const statsByPublisher = new Map<
      number,
      { activeDevelopments: number; sellingNow: number; launchingSoon: number }
    >(
      developmentCounts.map(row => [
        Number(row.publisherId),
        {
          activeDevelopments: Number(row.count || 0),
          sellingNow: Number(row.sellingNow || 0),
          launchingSoon: Number(row.launchingSoon || 0),
        },
      ]),
    );
    const start = filters.offset ?? 0;
    return publishers
      .filter(publisher => (statsByPublisher.get(publisher.id)?.activeDevelopments ?? 0) > 0)
      .map(publisher => ({
        ...publisher,
        brandName: publisher.name,
        identityType: publisher.publisherType,
        ownerType: publisher.authorityKind === 'platform_reference' ? 'platform' : 'developer',
        isSubscriber: publisher.authorityKind === 'developer_first_party' ? 1 : 0,
        developmentCount: countByPublisher.get(publisher.id) ?? 0,
        activeDevelopments: statsByPublisher.get(publisher.id)?.activeDevelopments ?? 0,
        sellingNow: statsByPublisher.get(publisher.id)?.sellingNow ?? 0,
        launchingSoon: statsByPublisher.get(publisher.id)?.launchingSoon ?? 0,
        demonstratedSectors: demonstratedByPublisher.get(publisher.id) ?? [],
      }))
      .sort((left, right) => {
        if (filters.sort === 'name') {
          return left.name.localeCompare(right.name) || right.id - left.id;
        }
        if (filters.sort === 'recent') {
          return (
            String(right.createdAt).localeCompare(String(left.createdAt)) || right.id - left.id
          );
        }
        return (
          right.sellingNow - left.sellingNow ||
          right.activeDevelopments - left.activeDevelopments ||
          left.name.localeCompare(right.name)
        );
      })
      .slice(start, start + (filters.limit ?? 50));
  }
  return publishers.map(publisher => ({
    ...publisher,
    brandName: publisher.name,
    identityType: publisher.publisherType,
    ownerType: publisher.authorityKind === 'platform_reference' ? 'platform' : 'developer',
    isSubscriber: publisher.authorityKind === 'developer_first_party' ? 1 : 0,
    developmentCount: countByPublisher.get(publisher.id) ?? 0,
    demonstratedSectors: demonstratedByPublisher.get(publisher.id) ?? [],
  }));
}

/**
 * Organic discovery for publishers with qualifying live work assigned to one
 * exact, reviewed canonical Place. Labels and parent relationships are not
 * used to match.
 */
export async function listPublicPublishersByPlace(
  placeId: string,
  limit = 10,
): Promise<LocalPublisherDiscovery[]> {
  if (!isPlaceId(placeId)) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'A canonical Place ID is required.' });
  }
  const developmentIds = await listDevelopmentIdsForCanonicalPlace(placeId);
  if (!developmentIds.length) return [];

  const database = await getDb();
  if (!database) throw new Error('Database not available');

  const rows = await database
    .select({
      id: cataloguePublishers.id,
      slug: cataloguePublishers.slug,
      brandName: cataloguePublishers.name,
      logoUrl: cataloguePublishers.logoUrl,
      headOfficeLocation: cataloguePublishers.headOfficeLocation,
      activeDevelopments: sql<number>`COUNT(*)`,
      sellingNow: sql<number>`SUM(CASE WHEN ${developments.status} = 'selling' THEN 1 ELSE 0 END)`,
      launchingSoon: sql<number>`SUM(CASE WHEN ${developments.status} = 'launching-soon' THEN 1 ELSE 0 END)`,
    })
    .from(developments)
    .innerJoin(cataloguePublishers, eq(developments.cataloguePublisherId, cataloguePublishers.id))
    .where(
      and(
        inArray(developments.id, developmentIds),
        inArray(cataloguePublishers.publisherType, ['developer', 'hybrid']),
        publicDevelopmentEligibilityConditions(),
      ),
    )
    .groupBy(
      cataloguePublishers.id,
      cataloguePublishers.slug,
      cataloguePublishers.name,
      cataloguePublishers.logoUrl,
      cataloguePublishers.headOfficeLocation,
    )
    .orderBy(
      desc(sql`COUNT(*)`),
      desc(sql`MAX(${developments.publishedAt})`),
      asc(cataloguePublishers.name),
    )
    .limit(limit);

  return rows.map(row => ({
    id: row.id,
    slug: row.slug,
    brandName: row.brandName,
    logoUrl: row.logoUrl,
    headOfficeLocation: row.headOfficeLocation,
    localStats: {
      activeDevelopments: Number(row.activeDevelopments || 0),
      sellingNow: Number(row.sellingNow || 0),
      launchingSoon: Number(row.launchingSoon || 0),
    },
  }));
}

export async function updateCataloguePublisher(id: number, input: UpdateCataloguePublisherInput) {
  assertCataloguePublisherContentMutation(input);
  const database = await getDb();
  if (!database) throw new Error('Database not available');
  const existing = await getPublisherById(id);
  if (!existing) throw new TRPCError({ code: 'NOT_FOUND', message: `Publisher ${id} not found.` });
  const values: Record<string, unknown> = {};
  if (input.name !== undefined) values.name = input.name.trim();
  if (input.slug !== undefined) values.slug = await uniquePublisherSlug(database, input.slug, id);
  if (input.logoUrl !== undefined) values.logoUrl = input.logoUrl;
  if (input.about !== undefined) values.about = input.about;
  if (input.foundedYear !== undefined) values.foundedYear = input.foundedYear;
  if (input.headOfficeLocation !== undefined) values.headOfficeLocation = input.headOfficeLocation;
  if (input.operatingProvinces !== undefined) values.operatingProvinces = input.operatingProvinces;
  if (input.propertyFocus !== undefined) values.propertyFocus = input.propertyFocus;
  if (input.websiteUrl !== undefined) values.websiteUrl = input.websiteUrl;
  if (input.publicContactEmail !== undefined) values.publicContactEmail = input.publicContactEmail;
  if (input.brandTier !== undefined) values.brandTier = input.brandTier;
  if (input.sourceAttribution !== undefined) values.sourceAttribution = input.sourceAttribution;
  if (input.isVisible !== undefined) values.isVisible = input.isVisible ? 1 : 0;
  if (input.isContactVerified !== undefined)
    values.isContactVerified = input.isContactVerified ? 1 : 0;
  if (Object.keys(values).length)
    await database
      .update(cataloguePublishers)
      .set(values as any)
      .where(eq(cataloguePublishers.id, id));
  return getPublisherById(id);
}

export async function setPublisherVisibility(id: number, visible: boolean) {
  return updateCataloguePublisher(id, { isVisible: visible });
}

export async function getPublisherDevelopments(publisherId: number) {
  const database = await getDb();
  if (!database) throw new Error('Database not available');
  return database
    .select()
    .from(developments)
    .where(eq(developments.cataloguePublisherId, publisherId))
    .orderBy(desc(developments.createdAt));
}

export async function getPublisherLeadStats(publisherId: number) {
  const database = await getDb();
  if (!database) throw new Error('Database not available');
  const publisher = await getPublisherById(publisherId);
  if (!publisher) return null;
  const [total] = await database
    .select({ count: sql<number>`COUNT(*)` })
    .from(leads)
    .where(eq(leads.cataloguePublisherId, publisherId));
  const breakdown = await database
    .select({ status: leads.brandLeadStatus, count: sql<number>`COUNT(*)` })
    .from(leads)
    .where(eq(leads.cataloguePublisherId, publisherId))
    .groupBy(leads.brandLeadStatus);
  return {
    totalLeadsReceived: Number(total?.count ?? 0),
    unclaimedLeadCount: 0,
    lastLeadDate: null,
    isSubscriber: publisher.authorityKind === 'developer_first_party' ? 1 : 0,
    isContactVerified: publisher.isContactVerified,
    leadBreakdown: breakdown,
    totalLeads: Number(total?.count ?? 0),
    developmentCount: Number((await getPublisherDevelopments(publisherId)).length),
    propertyCount: 0,
  };
}

export async function assertPublisherForOrganisation(publisherId: number, organisationId: number) {
  const publisher = await getPublisherById(publisherId);
  if (
    !publisher ||
    publisher.authorityKind !== 'developer_first_party' ||
    Number(publisher.developerOrganisationId) !== Number(organisationId)
  ) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'Publisher is not owned by this organisation.',
    });
  }
  return publisher;
}

export async function assertPublisherReadable(publisherId: number) {
  const publisher = await getPublisherById(publisherId);
  if (!publisher || Number(publisher.isVisible) !== 1) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Catalogue publisher not found.' });
  }
  return publisher;
}

export const developerIdentityService = {
  createDeveloperOrganisation,
  resubmitRejectedDeveloperOrganisation,
  getDeveloperByUserId,
  resolveDeveloperActorForUser,
  requireDeveloperIdentityByUserId,
  getPublisherById,
  getPublisherBySlug,
  getPlatformPublisherById,
  getPublicPublisherById,
  getPublicPublisherBySlug,
  listCataloguePublishers,
  listPublicCataloguePublishers,
  listPublicPublishersByPlace,
  updateCataloguePublisher,
  setPublisherVisibility,
  getPublisherDevelopments,
  getPublicPublisherProfileFacts,
  getPublisherLeadStats,
  assertPublisherForOrganisation,
  assertPublisherReadable,
};
