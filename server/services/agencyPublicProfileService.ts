import { and, asc, desc, eq, gt, inArray, lt, or } from 'drizzle-orm';
import type { MySql2Database } from 'drizzle-orm/mysql2';
import type * as canonicalSchema from '../../drizzle/schema';

import {
  agencies,
  agencyAgentMemberships,
  agencyBranding,
  agencyServiceAreas,
  agencyServices,
  agencySpecialisations,
  agents,
  listings,
  properties,
} from '../../drizzle/schema';
import {
  parseAgentCoverageAreas,
  parseCanonicalAgentCoveragePlaceId,
  type AgentCoverageArea,
} from '../../shared/agentCoverageArea';
import { isCanonicalPlaceId } from '../../shared/placeAuthority';
import type { PublicPropertyType } from '../../shared/property-taxonomy';
import {
  agencyPropertySpecialisationOptions,
  agencyServiceOptions,
  type AgencyPropertySpecialisationKey,
  type AgencyServiceKey,
} from '../../shared/agencyDiscoveryCatalogues';
import { isCurrentActiveAgencyMembership } from './agencyMembershipService';
import {
  buildAgentPublicSlug,
  resolveCanonicalAgentAreas,
  type CanonicalAgentArea,
} from './agentPublicProfileService';
import {
  canonicalPlaceSearchMembers,
  loadCanonicalPlaceSearchProjection,
} from './canonicalPlaceSearchService';
import {
  hasMinimumPublicAgencyProfile,
  isPublicAgencyEligible,
  loadEntitledAgencyIds,
} from './agencyPublicEligibilityService';
import {
  loadEnquiryEligibleAgentIds,
  resolvePublicPropertyEligibilities,
} from './publicPropertyEligibilityService';
import { toPublicPropertyDetailDto } from './publicPropertyDto';

/**
 * Anonymous public projections for Agency discovery and the Agency web
 * presence. Persistence rows are private by default: every read selects an
 * explicit allowlist so billing, governance and contact-verification columns
 * can never cross the anonymous boundary.
 *
 * Directory eligibility is the same canonical predicate as agency lead
 * custody: verified (`isVerified = 1`) AND an active paid Agency Launch
 * Access term. Team membership follows current canonical memberships only,
 * and coverage is derived from the declared canonical coverage of those
 * enquiry-eligible members until agencies can declare their own coverage.
 */

export const VERIFIED_AGENCY = eq(agencies.isVerified, 1);

const AGENCY_PUBLIC_COLUMNS = {
  id: agencies.id,
  slug: agencies.slug,
  name: agencies.name,
  description: agencies.description,
  logo: agencies.logo,
  website: agencies.website,
  email: agencies.email,
  phone: agencies.phone,
  city: agencies.city,
  province: agencies.province,
  isVerified: agencies.isVerified,
  createdAt: agencies.createdAt,
  discoveryCoverageState: agencies.discoveryCoverageState,
};

type AgencyPublicRow = {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  logo: string | null;
  website: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  province: string | null;
  isVerified: number;
  createdAt: string | null;
  discoveryCoverageState: string;
};

export type AgencyCoverageSource = 'agency_declared' | 'team_derived';
export type AgencyServiceOption = { key: AgencyServiceKey; label: string };
export type AgencyPropertySpecialisationOption = {
  key: AgencyPropertySpecialisationKey;
  label: string;
};

type AgencyMemberRow = {
  agencyId: number;
  membershipStatus: string | null;
  effectiveFrom: string | Date | null;
  effectiveTo: string | Date | null;
  agentId: number;
  userId: number | null;
  agentStatus: string | null;
  agentSlug: string | null;
  firstName: string | null;
  lastName: string | null;
  displayName: string | null;
  profileImage: string | null;
  role: 'agent' | 'principal_agent' | 'broker' | null;
  specialization: string | null;
  areasServed: string | null;
  isVerified: number | null;
};

export type AgencyDiscoveryCoverageArea = AgentCoverageArea & {
  /** Canonical Place Authority hierarchy context for directory refinement. */
  scope?: 'province' | 'metro_city' | 'locality' | null;
  provincePlaceId?: string | null;
  provinceName?: string | null;
  cityPlaceId?: string | null;
  cityName?: string | null;
};

export type AgencyDiscoveryCardDto = {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  logoUrl: string | null;
  city: string | null;
  province: string | null;
  isVerified: number;
  joinedAt: string | null;
  acceptingEnquiries: boolean;
  agentCount: number;
  coverageSource: AgencyCoverageSource;
  coverageAreas: AgencyDiscoveryCoverageArea[];
  services: AgencyServiceOption[];
  propertySpecialisations: AgencyPropertySpecialisationOption[];
};

export type AgencyTeamMemberDto = {
  id: number;
  slug: string;
  firstName: string;
  lastName: string;
  displayName: string | null;
  profileImage: string | null;
  role: 'agent' | 'principal_agent' | 'broker' | null;
  specialization: string | null;
  areasServed: AgentCoverageArea[];
  isVerified: number;
};

export type AgencyPublicProfileDto = {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  logoUrl: string | null;
  website: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  province: string | null;
  isVerified: number;
  joinedAt: string | null;
  acceptingEnquiries: boolean;
  agentCount: number;
  coverageSource: AgencyCoverageSource;
  coverageAreas: CanonicalAgentArea[];
  services: AgencyServiceOption[];
  propertySpecialisations: AgencyPropertySpecialisationOption[];
  team: AgencyTeamMemberDto[];
};

/**
 * Public, enabled agency branding only. Raw branding rows stay private; this
 * projection exposes just the values the public microsite can display.
 */
export type AgencyPublicBrandingDto = {
  primaryColor: string | null;
  secondaryColor: string | null;
  accentColor: string | null;
  logoUrl: string | null;
  tagline: string | null;
};

function positiveId(value: unknown): number | null {
  const normalized = Number(value || 0);
  return Number.isSafeInteger(normalized) && normalized > 0 ? normalized : null;
}

function distinctPositiveIds(values: Array<number | null | undefined>): number[] {
  return Array.from(new Set(values.map(positiveId).filter((id): id is number => id !== null)));
}

function agencyPublicBase(row: AgencyPublicRow) {
  return {
    id: Number(row.id),
    slug: row.slug,
    name: row.name,
    description: row.description ?? null,
    logoUrl: row.logo ?? null,
    city: row.city ?? null,
    province: row.province ?? null,
    isVerified: 1,
    joinedAt: row.createdAt ? String(row.createdAt) : null,
  };
}

async function loadCurrentApprovedAgencyMembers(
  db: any,
  agencyIds: number[],
  evaluatedAt: Date,
): Promise<AgencyMemberRow[]> {
  const uniqueIds = distinctPositiveIds(agencyIds);
  if (uniqueIds.length === 0) return [];
  const rows: AgencyMemberRow[] = await db
    .select({
      agencyId: agencyAgentMemberships.agencyId,
      membershipStatus: agencyAgentMemberships.status,
      effectiveFrom: agencyAgentMemberships.effectiveFrom,
      effectiveTo: agencyAgentMemberships.effectiveTo,
      agentId: agents.id,
      userId: agents.userId,
      agentStatus: agents.status,
      agentSlug: agents.slug,
      firstName: agents.firstName,
      lastName: agents.lastName,
      displayName: agents.displayName,
      profileImage: agents.profileImage,
      role: agents.role,
      specialization: agents.specialization,
      areasServed: agents.areasServed,
      isVerified: agents.isVerified,
    })
    .from(agencyAgentMemberships)
    .innerJoin(agents, eq(agencyAgentMemberships.agentId, agents.id))
    .where(inArray(agencyAgentMemberships.agencyId, uniqueIds));

  return rows.filter(
    row =>
      isCurrentActiveAgencyMembership(
        {
          status: row.membershipStatus,
          effectiveFrom: row.effectiveFrom,
          effectiveTo: row.effectiveTo,
        },
        evaluatedAt,
      ) &&
      row.agentStatus === 'approved' &&
      positiveId(row.userId) !== null,
  );
}

function coverageFromMembers(members: readonly AgencyMemberRow[]): AgentCoverageArea[] {
  const byPlaceId = new Map<string, AgentCoverageArea>();
  for (const member of members) {
    for (const area of parseAgentCoverageAreas(member.areasServed)) {
      const parsed = parseCanonicalAgentCoveragePlaceId(area.canonicalPlaceId);
      if (!parsed || byPlaceId.has(parsed.canonicalPlaceId)) continue;
      byPlaceId.set(parsed.canonicalPlaceId, {
        canonicalPlaceId: parsed.canonicalPlaceId,
        label: area.label,
      });
    }
  }
  return [...byPlaceId.values()];
}

async function loadEligibleMembersByAgency(
  db: any,
  agencyIds: number[],
  evaluatedAt: Date,
): Promise<Map<number, AgencyMemberRow[]>> {
  const candidates = await loadCurrentApprovedAgencyMembers(db, agencyIds, evaluatedAt);
  const eligibleIds = await loadEnquiryEligibleAgentIds(
    db,
    candidates.map(member => ({
      agentId: Number(member.agentId),
      userId: positiveId(member.userId),
    })),
  );
  const byAgency = new Map<number, AgencyMemberRow[]>();
  for (const member of candidates) {
    if (!eligibleIds.has(Number(member.agentId))) continue;
    const agencyId = Number(member.agencyId);
    const current = byAgency.get(agencyId) || [];
    current.push(member);
    byAgency.set(agencyId, current);
  }
  return byAgency;
}

type AgencyDeclarations = {
  serviceAreaIds: string[];
  services: AgencyServiceKey[];
  propertySpecialisations: AgencyPropertySpecialisationKey[];
};

async function loadDeclarationsByAgency(
  db: any,
  agencyIds: number[],
): Promise<Map<number, AgencyDeclarations>> {
  const uniqueIds = distinctPositiveIds(agencyIds);
  const result = new Map<number, AgencyDeclarations>();
  for (const id of uniqueIds) {
    result.set(id, { serviceAreaIds: [], services: [], propertySpecialisations: [] });
  }
  if (uniqueIds.length === 0) return result;

  const areaRows: Array<{ agencyId: number; canonicalPlaceId: string }> = await db
    .select({
      agencyId: agencyServiceAreas.agencyId,
      canonicalPlaceId: agencyServiceAreas.canonicalPlaceId,
    })
    .from(agencyServiceAreas)
    .where(inArray(agencyServiceAreas.agencyId, uniqueIds));
  const serviceRows: Array<{ agencyId: number; serviceKey: AgencyServiceKey }> = await db
    .select({ agencyId: agencyServices.agencyId, serviceKey: agencyServices.serviceKey })
    .from(agencyServices)
    .where(inArray(agencyServices.agencyId, uniqueIds));
  const specialisationRows: Array<{
    agencyId: number;
    specialisationKey: AgencyPropertySpecialisationKey;
  }> = await db
    .select({
      agencyId: agencySpecialisations.agencyId,
      specialisationKey: agencySpecialisations.specialisationKey,
    })
    .from(agencySpecialisations)
    .where(inArray(agencySpecialisations.agencyId, uniqueIds));

  for (const row of areaRows) {
    const entry = result.get(Number(row.agencyId));
    if (entry) entry.serviceAreaIds.push(String(row.canonicalPlaceId));
  }
  for (const row of serviceRows) {
    const entry = result.get(Number(row.agencyId));
    if (entry && !entry.services.includes(row.serviceKey)) entry.services.push(row.serviceKey);
  }
  for (const row of specialisationRows) {
    const entry = result.get(Number(row.agencyId));
    if (entry && !entry.propertySpecialisations.includes(row.specialisationKey)) {
      entry.propertySpecialisations.push(row.specialisationKey);
    }
  }
  return result;
}

function emptyDeclarations(): AgencyDeclarations {
  return { serviceAreaIds: [], services: [], propertySpecialisations: [] };
}

function toDiscoveryCoverageArea(area: CanonicalAgentArea): AgencyDiscoveryCoverageArea {
  const result: AgencyDiscoveryCoverageArea = {
    canonicalPlaceId: area.canonicalPlaceId,
    label: area.name,
  };
  if (area.scope !== undefined) result.scope = area.scope;
  if (area.provincePlaceId !== undefined) result.provincePlaceId = area.provincePlaceId;
  if (area.provinceName !== undefined) result.provinceName = area.provinceName;
  if (area.cityPlaceId !== undefined) result.cityPlaceId = area.cityPlaceId;
  if (area.cityName !== undefined) result.cityName = area.cityName;
  return result;
}

async function resolveDeclaredAreasById(
  db: any,
  rows: readonly AgencyPublicRow[],
  declarationsByAgency: Map<number, AgencyDeclarations>,
): Promise<Map<string, CanonicalAgentArea>> {
  const placeIds: string[] = [];
  for (const row of rows) {
    if (row.discoveryCoverageState !== 'configured') continue;
    for (const id of declarationsByAgency.get(Number(row.id))?.serviceAreaIds ?? []) {
      if (!placeIds.includes(id)) placeIds.push(id);
    }
  }
  if (placeIds.length === 0) return new Map();
  const resolved = await resolveCanonicalAgentAreas(
    db,
    placeIds.map(canonicalPlaceId => ({ canonicalPlaceId, label: canonicalPlaceId })),
    { includeContext: true },
  );
  return new Map(
    resolved.filter(area => area.type !== null).map(area => [area.canonicalPlaceId, area] as const),
  );
}

async function resolveTeamCoverageAreasById(
  db: any,
  rows: readonly AgencyPublicRow[],
  membersByAgency: Map<number, AgencyMemberRow[]>,
): Promise<Map<number, AgencyDiscoveryCoverageArea[]>> {
  const rawByAgency = new Map<number, AgentCoverageArea[]>();
  const rawByPlaceId = new Map<string, AgentCoverageArea>();
  for (const row of rows) {
    if (row.discoveryCoverageState === 'configured') continue;
    const agencyId = Number(row.id);
    const raw = coverageFromMembers(membersByAgency.get(agencyId) || []);
    rawByAgency.set(agencyId, raw);
    for (const area of raw) {
      if (!rawByPlaceId.has(area.canonicalPlaceId)) rawByPlaceId.set(area.canonicalPlaceId, area);
    }
  }
  if (rawByPlaceId.size === 0) return new Map();
  const resolved = await resolveCanonicalAgentAreas(db, [...rawByPlaceId.values()], {
    includeContext: true,
  });
  const canonicalByPlaceId = new Map(
    resolved.filter(area => area.type !== null).map(area => [area.canonicalPlaceId, area] as const),
  );
  return new Map(
    [...rawByAgency.entries()].map(([agencyId, raw]) => [
      agencyId,
      raw.flatMap(area => {
        const canonical = canonicalByPlaceId.get(area.canonicalPlaceId);
        return canonical ? [toDiscoveryCoverageArea(canonical)] : [];
      }),
    ]),
  );
}

function toDiscoveryCard(
  row: AgencyPublicRow,
  members: readonly AgencyMemberRow[],
  declarations: AgencyDeclarations,
  declaredAreasById: ReadonlyMap<string, CanonicalAgentArea>,
  teamCoverageAreas: readonly AgencyDiscoveryCoverageArea[],
): AgencyDiscoveryCardDto {
  const coverageSource: AgencyCoverageSource =
    row.discoveryCoverageState === 'configured' ? 'agency_declared' : 'team_derived';
  const coverageAreas: AgencyDiscoveryCoverageArea[] =
    coverageSource === 'agency_declared'
      ? declarations.serviceAreaIds
          .map(id => declaredAreasById.get(id))
          .filter((area): area is CanonicalAgentArea => Boolean(area))
          .map(toDiscoveryCoverageArea)
      : [...teamCoverageAreas];

  return {
    ...agencyPublicBase(row),
    acceptingEnquiries: true,
    agentCount: members.length,
    coverageSource,
    coverageAreas,
    services: agencyServiceOptions(declarations.services),
    propertySpecialisations: agencyPropertySpecialisationOptions(
      declarations.propertySpecialisations,
    ),
  };
}

function toTeamMember(member: AgencyMemberRow): AgencyTeamMemberDto {
  const base = {
    id: Number(member.agentId),
    slug: buildAgentPublicSlug({
      id: Number(member.agentId),
      slug: member.agentSlug,
    }),
    firstName: member.firstName || '',
    lastName: member.lastName || '',
    displayName: member.displayName ?? null,
    profileImage: member.profileImage ?? null,
    role: member.role ?? null,
    specialization: member.specialization ?? null,
    areasServed: parseAgentCoverageAreas(member.areasServed),
    isVerified: Number(member.isVerified || 0),
  };
  return base;
}

export interface PublicAgencyListOptions {
  canonicalPlaceId?: string;
  q?: string;
  service?: AgencyServiceKey;
  propertySpecialisation?: AgencyPropertySpecialisationKey;
}

/**
 * Eligible agencies for public discovery. The optional canonical place filter
 * matches exact declared team coverage through the admitted Place Authority;
 * there is no label, partial-text or free-text office fallback.
 */
export async function listPublicAgencies(
  db: any,
  options: PublicAgencyListOptions = {},
): Promise<AgencyDiscoveryCardDto[]> {
  let canonicalPlaceId: string | null = null;
  let matchingPlaceIds: Set<string> | null = null;
  if (options.canonicalPlaceId) {
    if (!isCanonicalPlaceId(options.canonicalPlaceId)) return [];
    const parsed = parseCanonicalAgentCoveragePlaceId(options.canonicalPlaceId);
    if (!parsed) return [];
    canonicalPlaceId = parsed.canonicalPlaceId;
    const projection = await loadCanonicalPlaceSearchProjection(db, {
      placeIds: [canonicalPlaceId],
      includeProvinceMembers: true,
    });
    const execution = projection.executions.get(canonicalPlaceId);
    if (!execution || !projection.labels.has(canonicalPlaceId)) {
      return [];
    }
    matchingPlaceIds = new Set([
      canonicalPlaceId,
      ...canonicalPlaceSearchMembers(execution, projection),
    ]);
  }

  const rows: AgencyPublicRow[] = await db
    .select(AGENCY_PUBLIC_COLUMNS)
    .from(agencies)
    .where(VERIFIED_AGENCY)
    .orderBy(asc(agencies.name));
  if (!rows.length) return [];

  const entitledIds = await loadEntitledAgencyIds(
    db,
    rows.map(row => Number(row.id)),
  );
  const eligibleRows = rows.filter(row =>
    isPublicAgencyEligible(row, entitledIds.has(Number(row.id))),
  );
  if (!eligibleRows.length) return [];

  const membersByAgency = await loadEligibleMembersByAgency(
    db,
    eligibleRows.map(row => Number(row.id)),
    new Date(),
  );
  const declarationsByAgency = await loadDeclarationsByAgency(
    db,
    eligibleRows.map(row => Number(row.id)),
  );
  const declaredAreasById = await resolveDeclaredAreasById(db, eligibleRows, declarationsByAgency);
  const teamCoverageByAgency = await resolveTeamCoverageAreasById(
    db,
    eligibleRows,
    membersByAgency,
  );
  const query = options.q?.trim().toLowerCase() || '';

  return eligibleRows
    .map(row =>
      toDiscoveryCard(
        row,
        membersByAgency.get(Number(row.id)) || [],
        declarationsByAgency.get(Number(row.id)) ?? emptyDeclarations(),
        declaredAreasById,
        teamCoverageByAgency.get(Number(row.id)) ?? [],
      ),
    )
    .filter(card => !query || card.name.toLowerCase().includes(query))
    .filter(
      card =>
        !matchingPlaceIds ||
        card.coverageAreas.some(area => matchingPlaceIds.has(area.canonicalPlaceId)),
    )
    .filter(
      card => !options.service || card.services.some(service => service.key === options.service),
    )
    .filter(
      card =>
        !options.propertySpecialisation ||
        card.propertySpecialisations.some(
          specialisation => specialisation.key === options.propertySpecialisation,
        ),
    );
}

async function buildPublicAgencyProfile(
  db: any,
  row: AgencyPublicRow,
): Promise<AgencyPublicProfileDto | null> {
  const agencyId = Number(row.id);
  if (!hasMinimumPublicAgencyProfile(row)) return null;
  const entitledIds = await loadEntitledAgencyIds(db, [agencyId]);
  if (!isPublicAgencyEligible(row, entitledIds.has(agencyId))) return null;

  const membersByAgency = await loadEligibleMembersByAgency(db, [agencyId], new Date());
  const members = membersByAgency.get(agencyId) || [];
  const team = members.map(toTeamMember);
  const declarationsByAgency = await loadDeclarationsByAgency(db, [agencyId]);
  const declarations = declarationsByAgency.get(agencyId) ?? emptyDeclarations();
  const coverageSource: AgencyCoverageSource =
    row.discoveryCoverageState === 'configured' ? 'agency_declared' : 'team_derived';
  let canonicalCoverage: CanonicalAgentArea[];
  if (coverageSource === 'agency_declared') {
    canonicalCoverage = declarations.serviceAreaIds.length
      ? (
          await resolveCanonicalAgentAreas(
            db,
            declarations.serviceAreaIds.map(canonicalPlaceId => ({
              canonicalPlaceId,
              label: canonicalPlaceId,
            })),
          )
        ).filter(area => area.type !== null)
      : [];
  } else {
    const coverage = coverageFromMembers(members);
    canonicalCoverage = coverage.length
      ? (await resolveCanonicalAgentAreas(db, coverage)).filter(area => area.type !== null)
      : [];
  }

  return {
    ...agencyPublicBase(row),
    website: row.website ?? null,
    email: row.email ?? null,
    phone: row.phone ?? null,
    acceptingEnquiries: true,
    agentCount: team.length,
    coverageSource,
    coverageAreas: canonicalCoverage,
    services: agencyServiceOptions(declarations.services),
    propertySpecialisations: agencyPropertySpecialisationOptions(
      declarations.propertySpecialisations,
    ),
    team,
  };
}

export async function findPublicAgencyBySlug(
  db: any,
  slug: string,
): Promise<AgencyPublicProfileDto | null> {
  const normalizedSlug = String(slug || '').trim();
  if (!normalizedSlug) return null;
  const [row] = (await db
    .select(AGENCY_PUBLIC_COLUMNS)
    .from(agencies)
    .where(and(eq(agencies.slug, normalizedSlug), VERIFIED_AGENCY))
    .limit(1)) as AgencyPublicRow[];
  if (!row) return null;
  return buildPublicAgencyProfile(db, row);
}

export async function findPublicAgencyBrandingBySlug(
  db: any,
  slug: string,
): Promise<AgencyPublicBrandingDto | null> {
  const agencyId = await findPublicAgencyIdBySlug(db, slug);
  if (!agencyId) return null;
  const [row] = await db
    .select({
      primaryColor: agencyBranding.primaryColor,
      secondaryColor: agencyBranding.secondaryColor,
      accentColor: agencyBranding.accentColor,
      logoUrl: agencyBranding.logoUrl,
      tagline: agencyBranding.tagline,
    })
    .from(agencyBranding)
    .where(and(eq(agencyBranding.agencyId, agencyId), eq(agencyBranding.isEnabled, 1)))
    .limit(1);
  if (!row) return null;
  return {
    primaryColor: row.primaryColor ?? null,
    secondaryColor: row.secondaryColor ?? null,
    accentColor: row.accentColor ?? null,
    logoUrl: row.logoUrl ?? null,
    tagline: row.tagline ?? null,
  };
}

export async function findPublicAgencyIdBySlug(db: any, slug: string): Promise<number | null> {
  const normalizedSlug = String(slug || '').trim();
  if (!normalizedSlug) return null;
  const [row] = (await db
    .select({
      id: agencies.id,
      slug: agencies.slug,
      name: agencies.name,
      isVerified: agencies.isVerified,
    })
    .from(agencies)
    .where(and(eq(agencies.slug, normalizedSlug), VERIFIED_AGENCY))
    .limit(1)) as Array<{
    id: number;
    slug: string;
    name: string;
    isVerified: number;
  }>;
  if (!row) return null;
  const agencyId = positiveId(row.id);
  if (!agencyId) return null;
  const entitledIds = await loadEntitledAgencyIds(db, [agencyId]);
  return isPublicAgencyEligible(row, entitledIds.has(agencyId)) ? agencyId : null;
}

export async function findPublicAgencyById(
  db: any,
  id: number,
): Promise<AgencyPublicProfileDto | null> {
  const agencyId = positiveId(id);
  if (!agencyId) return null;
  const [row] = (await db
    .select(AGENCY_PUBLIC_COLUMNS)
    .from(agencies)
    .where(and(eq(agencies.id, agencyId), VERIFIED_AGENCY))
    .limit(1)) as AgencyPublicRow[];
  if (!row) return null;
  return buildPublicAgencyProfile(db, row);
}

async function loadAgencyMemberAgentIds(db: any, agencyId: number): Promise<number[]> {
  const rows: Array<{
    agentId: number;
    status: string | null;
    effectiveFrom: string | Date | null;
    effectiveTo: string | Date | null;
  }> = await db
    .select({
      agentId: agencyAgentMemberships.agentId,
      status: agencyAgentMemberships.status,
      effectiveFrom: agencyAgentMemberships.effectiveFrom,
      effectiveTo: agencyAgentMemberships.effectiveTo,
    })
    .from(agencyAgentMemberships)
    .where(eq(agencyAgentMemberships.agencyId, agencyId));
  const now = new Date();
  return distinctPositiveIds(
    rows.filter(row => isCurrentActiveAgencyMembership(row, now)).map(row => Number(row.agentId)),
  );
}

function agencyInventoryScopeCondition(agencyId: number, memberAgentIds: readonly number[]) {
  const conditions = [eq(listings.agencyId, agencyId)];
  if (memberAgentIds.length) {
    conditions.push(
      inArray(properties.agentId, [...memberAgentIds]),
      inArray(listings.agentId, [...memberAgentIds]),
    );
  }
  return or(...conditions);
}

export interface AgencyPublicInventoryPageOptions {
  limit: number;
  cursor?: number;
  listingType?: 'sale' | 'rent';
  propertyType?: PublicPropertyType;
  canonicalPlaceId?: string;
  sort: 'newest' | 'oldest';
}

/**
 * Keyset pages over canonical public inventory attributed to the agency.
 * Candidates come from the agency's current members and listing agency
 * attribution, but the public property eligibility authority remains the
 * final word: only resolutions whose public identity names this agency are
 * returned, through the sole public property DTO boundary.
 */
export async function pagePublicInventoryForAgency(
  db: MySql2Database<typeof canonicalSchema> | any,
  agencyId: number,
  options: AgencyPublicInventoryPageOptions,
) {
  const limit = Math.max(1, Math.min(24, options.limit));
  const memberAgentIds = await loadAgencyMemberAgentIds(db, agencyId);
  const scope = agencyInventoryScopeCondition(agencyId, memberAgentIds);
  let memberIds: string[] | undefined;
  if (options.canonicalPlaceId) {
    if (!isCanonicalPlaceId(options.canonicalPlaceId)) {
      return { items: [], nextCursor: null };
    }
    const projection = await loadCanonicalPlaceSearchProjection(db, {
      placeIds: [options.canonicalPlaceId],
      includeProvinceMembers: true,
    });
    const execution = projection.executions.get(options.canonicalPlaceId);
    if (!execution || !projection.labels.has(options.canonicalPlaceId)) {
      return { items: [], nextCursor: null };
    }
    memberIds = canonicalPlaceSearchMembers(execution, projection);
    if (!memberIds.length) return { items: [], nextCursor: null };
  }

  const cards: ReturnType<typeof toPublicPropertyDetailDto>['property'][] = [];
  let cursor = options.cursor;
  let lastScanned = cursor;
  // Bound eligibility work per request. A continuation can legitimately have no public rows.
  for (let batch = 0; batch < 10; batch += 1) {
    const candidates: Array<{ id: number }> = await db
      .select({ id: properties.id })
      .from(properties)
      .leftJoin(listings, eq(properties.sourceListingId, listings.id))
      .where(
        and(
          scope,
          cursor
            ? options.sort === 'oldest'
              ? gt(properties.id, cursor)
              : lt(properties.id, cursor)
            : undefined,
          options.listingType ? eq(properties.listingType, options.listingType) : undefined,
          options.propertyType ? eq(properties.propertyType, options.propertyType) : undefined,
          memberIds ? inArray(properties.canonicalPlaceId, memberIds) : undefined,
        ),
      )
      .orderBy(options.sort === 'oldest' ? asc(properties.id) : desc(properties.id))
      .limit(60);
    if (!candidates.length) return { items: cards, nextCursor: null };
    const ids = candidates.map(row => Number(row.id));
    const resolutions = await resolvePublicPropertyEligibilities(ids);
    for (const id of ids) {
      const resolution = resolutions.get(id);
      if (resolution && resolution.publicIdentity.agencyId === agencyId) {
        // Look ahead by one eligible property without skipping it on the next page.
        if (cards.length === limit) return { items: cards, nextCursor: lastScanned ?? null };
        cards.push(toPublicPropertyDetailDto(resolution).property);
      }
      lastScanned = id;
    }
    if (ids.length < 60) return { items: cards, nextCursor: null };
    cursor = lastScanned;
  }
  return { items: cards, nextCursor: lastScanned ?? null };
}

export async function listPublicInventoryForAgency(
  db: any,
  agencyId: number,
  limit = 24,
): Promise<Array<ReturnType<typeof toPublicPropertyDetailDto>['property']>> {
  const page = await pagePublicInventoryForAgency(db, agencyId, {
    limit,
    sort: 'newest',
  });
  return page.items;
}

/**
 * Locations are derived from eligible public inventory attributed to the
 * agency, never inferred from profile labels or free-text office location.
 */
export async function listPublicInventoryLocationsForAgency(
  db: MySql2Database<typeof canonicalSchema> | any,
  agencyId: number,
) {
  const memberAgentIds = await loadAgencyMemberAgentIds(db, agencyId);
  const scope = agencyInventoryScopeCondition(agencyId, memberAgentIds);
  const placeIds = new Set<string>();
  let cursor: number | undefined;
  for (;;) {
    const candidates: Array<{ id: number }> = await db
      .select({ id: properties.id })
      .from(properties)
      .leftJoin(listings, eq(properties.sourceListingId, listings.id))
      .where(and(scope, cursor ? lt(properties.id, cursor) : undefined))
      .orderBy(desc(properties.id))
      .limit(60);
    if (!candidates.length) break;
    const resolutions = await resolvePublicPropertyEligibilities(
      candidates.map(row => Number(row.id)),
    );
    for (const resolution of resolutions.values()) {
      if (resolution.publicIdentity.agencyId === agencyId && resolution.property.canonicalPlaceId) {
        placeIds.add(resolution.property.canonicalPlaceId);
      }
    }
    if (candidates.length < 60) break;
    cursor = Number(candidates[candidates.length - 1].id);
  }
  if (!placeIds.size) return [];
  const projection = await loadCanonicalPlaceSearchProjection(db, { placeIds: [...placeIds] });
  return [...placeIds]
    .flatMap(placeId => {
      const label = projection.labels.get(placeId);
      return label && projection.executions.has(placeId)
        ? [{ canonicalPlaceId: placeId, label: label.label }]
        : [];
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}
