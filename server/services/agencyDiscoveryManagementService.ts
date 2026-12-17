import { TRPCError } from '@trpc/server';
import { asc, eq } from 'drizzle-orm';

import {
  agencies,
  agencyServiceAreas,
  agencyServices,
  agencySpecialisations,
} from '../../drizzle/schema';
import {
  AGENCY_PROPERTY_SPECIALISATION_KEYS,
  AGENCY_SERVICE_KEYS,
  isAgencyPropertySpecialisationKey,
  isAgencyServiceKey,
  type AgencyPropertySpecialisationKey,
  type AgencyServiceKey,
} from '../../shared/agencyDiscoveryCatalogues';
import { isCanonicalPlaceId } from '../../shared/placeAuthority';
import { resolveCanonicalAgentAreas, type CanonicalAgentArea } from './agentPublicProfileService';
import {
  hasPublicAgencyIdentity,
  isPublicAgencyEligible,
  loadEntitledAgencyIds,
} from './agencyPublicEligibilityService';
import { loadCanonicalPlaceSearchProjection } from './canonicalPlaceSearchService';

const MAX_SERVICE_AREAS = 50;
const MAX_DESCRIPTION_LENGTH = 5000;
const MAX_URL_LENGTH = 2048;

export type AgencyDiscoveryCoverageMode = 'team_derived' | 'declared';

export type AgencyDiscoverySettingsProfile = {
  name: string;
  description: string | null;
  logoUrl: string | null;
  website: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  province: string | null;
};

export type AgencyDiscoverySettingsDto = {
  agencyId: number;
  slug: string;
  profile: AgencyDiscoverySettingsProfile;
  coverageMode: AgencyDiscoveryCoverageMode;
  serviceAreas: CanonicalAgentArea[];
  services: AgencyServiceKey[];
  propertySpecialisations: AgencyPropertySpecialisationKey[];
  publicProfile: {
    eligible: boolean;
    isVerified: boolean;
    hasActivePaidEntitlement: boolean;
    requirements: string[];
  };
};

export type SaveAgencyDiscoverySettingsInput = {
  profile: AgencyDiscoverySettingsProfile;
  coverage: {
    mode: AgencyDiscoveryCoverageMode;
    canonicalPlaceIds: string[];
  };
  services: AgencyServiceKey[];
  propertySpecialisations: AgencyPropertySpecialisationKey[];
};

function badRequest(message: string): never {
  throw new TRPCError({ code: 'BAD_REQUEST', message });
}

function normalizeOptionalText(value: string | null | undefined, maxLength: number, field: string) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) return null;
  if (trimmed.length > maxLength) {
    badRequest(`${field} must be ${maxLength} characters or fewer.`);
  }
  return trimmed;
}

function normalizeOptionalHttpUrl(value: string | null | undefined, field: string) {
  const trimmed = normalizeOptionalText(value, MAX_URL_LENGTH, field);
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      badRequest(`${field} must be a valid http(s) URL.`);
    }
  } catch {
    badRequest(`${field} must be a valid http(s) URL.`);
  }
  return trimmed;
}

function normalizeOptionalEmail(value: string | null | undefined) {
  const trimmed = normalizeOptionalText(value, 320, 'Email address');
  if (!trimmed) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    badRequest('Email address must be a valid email address.');
  }
  return trimmed.toLowerCase();
}

function normalizeProfileInput(
  profile: AgencyDiscoverySettingsProfile,
): AgencyDiscoverySettingsProfile {
  const name = typeof profile.name === 'string' ? profile.name.trim() : '';
  if (name.length < 2) badRequest('Agency name must be at least 2 characters.');
  if (name.length > 255) badRequest('Agency name must be 255 characters or fewer.');
  return {
    name,
    description: normalizeOptionalText(profile.description, MAX_DESCRIPTION_LENGTH, 'Description'),
    logoUrl: normalizeOptionalHttpUrl(profile.logoUrl, 'Logo URL'),
    website: normalizeOptionalHttpUrl(profile.website, 'Website'),
    email: normalizeOptionalEmail(profile.email),
    phone: normalizeOptionalText(profile.phone, 50, 'Phone number'),
    city: normalizeOptionalText(profile.city, 100, 'City'),
    province: normalizeOptionalText(profile.province, 100, 'Province'),
  };
}

function normalizeCatalogueKeys<T extends string>(
  values: readonly T[],
  allowed: readonly T[],
  isValid: (value: unknown) => value is T,
  label: string,
): T[] {
  const unique = Array.from(new Set(values));
  if (unique.some(value => !isValid(value))) {
    badRequest(`${label} must be selected from the approved catalogue.`);
  }
  const selected = new Set(unique);
  return allowed.filter(key => selected.has(key));
}

export async function validateCanonicalServiceAreas(
  db: any,
  rawIds: readonly string[],
): Promise<string[]> {
  const ids = Array.from(new Set(rawIds.map(id => String(id || '').trim()).filter(Boolean)));
  if (ids.some(id => !isCanonicalPlaceId(id))) {
    badRequest('Service areas must use approved canonical Place identifiers.');
  }
  if (ids.length > MAX_SERVICE_AREAS) {
    badRequest(`Choose no more than ${MAX_SERVICE_AREAS} service areas.`);
  }
  if (ids.length === 0) return [];
  const projection = await loadCanonicalPlaceSearchProjection(db, { placeIds: ids });
  if (ids.some(id => !projection.executions.has(id) || !projection.labels.has(id))) {
    badRequest('Service areas must be approved canonical places.');
  }
  return ids;
}

async function loadAgencyServiceAreaRows(db: any, agencyId: number) {
  const rows: Array<{ canonicalPlaceId: string }> = await db
    .select({ canonicalPlaceId: agencyServiceAreas.canonicalPlaceId })
    .from(agencyServiceAreas)
    .where(eq(agencyServiceAreas.agencyId, agencyId))
    .orderBy(asc(agencyServiceAreas.canonicalPlaceId));
  return rows.map(row => String(row.canonicalPlaceId));
}

async function loadAgencyServiceRows(db: any, agencyId: number) {
  const rows: Array<{ serviceKey: AgencyServiceKey }> = await db
    .select({ serviceKey: agencyServices.serviceKey })
    .from(agencyServices)
    .where(eq(agencyServices.agencyId, agencyId))
    .orderBy(asc(agencyServices.serviceKey));
  return normalizeCatalogueKeys(
    rows.map(row => row.serviceKey),
    AGENCY_SERVICE_KEYS,
    isAgencyServiceKey,
    'Services',
  );
}

async function loadAgencySpecialisationRows(db: any, agencyId: number) {
  const rows: Array<{ specialisationKey: AgencyPropertySpecialisationKey }> = await db
    .select({ specialisationKey: agencySpecialisations.specialisationKey })
    .from(agencySpecialisations)
    .where(eq(agencySpecialisations.agencyId, agencyId))
    .orderBy(asc(agencySpecialisations.specialisationKey));
  return normalizeCatalogueKeys(
    rows.map(row => row.specialisationKey),
    AGENCY_PROPERTY_SPECIALISATION_KEYS,
    isAgencyPropertySpecialisationKey,
    'Property specialisations',
  );
}

export async function getAgencyDiscoverySettings(
  db: any,
  agencyId: number,
): Promise<AgencyDiscoverySettingsDto> {
  const [agency] = await db
    .select({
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
      discoveryCoverageState: agencies.discoveryCoverageState,
    })
    .from(agencies)
    .where(eq(agencies.id, agencyId))
    .limit(1);
  if (!agency) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Agency not found' });
  }

  const entitledAgencyIds = await loadEntitledAgencyIds(db, [agencyId]);
  const serviceAreaIds = await loadAgencyServiceAreaRows(db, agencyId);
  const services = await loadAgencyServiceRows(db, agencyId);
  const propertySpecialisations = await loadAgencySpecialisationRows(db, agencyId);

  const serviceAreas = serviceAreaIds.length
    ? await resolveCanonicalAgentAreas(
        db,
        serviceAreaIds.map(canonicalPlaceId => ({
          canonicalPlaceId,
          label: 'Unavailable canonical place',
        })),
      )
    : [];

  const isVerified = Number(agency.isVerified || 0) === 1;
  const hasActivePaidEntitlement = entitledAgencyIds.has(agencyId);
  const requirements: string[] = [];
  if (!isVerified) requirements.push('Agency verification is required before public visibility.');
  if (!hasActivePaidEntitlement) {
    requirements.push('Active Agency Launch Access is required before public visibility.');
  }
  if (
    !hasPublicAgencyIdentity({
      slug: agency.slug,
      name: agency.name,
    })
  ) {
    requirements.push('A public agency name and slug are required.');
  }

  return {
    agencyId: Number(agency.id),
    slug: agency.slug,
    profile: {
      name: agency.name,
      description: agency.description ?? null,
      logoUrl: agency.logo ?? null,
      website: agency.website ?? null,
      email: agency.email ?? null,
      phone: agency.phone ?? null,
      city: agency.city ?? null,
      province: agency.province ?? null,
    },
    coverageMode: agency.discoveryCoverageState === 'configured' ? 'declared' : 'team_derived',
    serviceAreas,
    services,
    propertySpecialisations,
    publicProfile: {
      eligible: isPublicAgencyEligible(
        {
          isVerified: agency.isVerified,
          slug: agency.slug,
          name: agency.name,
        },
        hasActivePaidEntitlement,
      ),
      isVerified,
      hasActivePaidEntitlement,
      requirements,
    },
  };
}

export async function saveAgencyDiscoverySettings(
  db: any,
  agencyId: number,
  input: SaveAgencyDiscoverySettingsInput,
): Promise<{ success: true }> {
  const profile = normalizeProfileInput(input.profile);
  if (input.coverage.mode !== 'team_derived' && input.coverage.mode !== 'declared') {
    badRequest('Coverage mode must be team_derived or declared.');
  }
  if (input.coverage.mode === 'team_derived' && input.coverage.canonicalPlaceIds.length > 0) {
    badRequest('Team-derived coverage cannot include agency-declared service areas.');
  }
  const services = normalizeCatalogueKeys(
    input.services,
    AGENCY_SERVICE_KEYS,
    isAgencyServiceKey,
    'Services',
  );
  const propertySpecialisations = normalizeCatalogueKeys(
    input.propertySpecialisations,
    AGENCY_PROPERTY_SPECIALISATION_KEYS,
    isAgencyPropertySpecialisationKey,
    'Property specialisations',
  );
  const canonicalPlaceIds =
    input.coverage.mode === 'declared'
      ? await validateCanonicalServiceAreas(db, input.coverage.canonicalPlaceIds)
      : [];

  const [agency] = await db
    .select({ id: agencies.id })
    .from(agencies)
    .where(eq(agencies.id, agencyId))
    .limit(1);
  if (!agency) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Agency not found' });
  }
  if (typeof db.transaction !== 'function') {
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Agency discovery updates require a transactional database connection.',
    });
  }

  await db.transaction(async (tx: any) => {
    await tx
      .update(agencies)
      .set({
        name: profile.name,
        description: profile.description,
        logo: profile.logoUrl,
        website: profile.website,
        email: profile.email,
        phone: profile.phone,
        city: profile.city,
        province: profile.province,
        discoveryCoverageState: input.coverage.mode === 'declared' ? 'configured' : 'unconfigured',
        updatedAt: new Date(),
      })
      .where(eq(agencies.id, agencyId));

    await tx.delete(agencyServiceAreas).where(eq(agencyServiceAreas.agencyId, agencyId));
    if (canonicalPlaceIds.length > 0) {
      await tx.insert(agencyServiceAreas).values(
        canonicalPlaceIds.map(canonicalPlaceId => ({
          agencyId,
          canonicalPlaceId,
        })),
      );
    }

    await tx.delete(agencyServices).where(eq(agencyServices.agencyId, agencyId));
    if (services.length > 0) {
      await tx
        .insert(agencyServices)
        .values(services.map(serviceKey => ({ agencyId, serviceKey })));
    }

    await tx.delete(agencySpecialisations).where(eq(agencySpecialisations.agencyId, agencyId));
    if (propertySpecialisations.length > 0) {
      await tx.insert(agencySpecialisations).values(
        propertySpecialisations.map(specialisationKey => ({
          agencyId,
          specialisationKey,
        })),
      );
    }
  });

  return { success: true };
}
