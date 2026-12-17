import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockGetDb,
  mockGetAgencyDiscoverySettings,
  mockSaveAgencyDiscoverySettings,
  mockLogAudit,
} = vi.hoisted(() => ({
  mockGetDb: vi.fn(),
  mockGetAgencyDiscoverySettings: vi.fn(),
  mockSaveAgencyDiscoverySettings: vi.fn(),
  mockLogAudit: vi.fn(),
}));

vi.mock('../db', () => ({ getDb: mockGetDb }));
vi.mock('../_core/auditLog', () => ({ logAudit: mockLogAudit }));
vi.mock('../services/agencyDiscoveryManagementService', () => ({
  getAgencyDiscoverySettings: mockGetAgencyDiscoverySettings,
  saveAgencyDiscoverySettings: mockSaveAgencyDiscoverySettings,
}));

import { agencyRouter } from '../agencyRouter';

function caller(user: Record<string, unknown> | null) {
  return agencyRouter.createCaller({
    user,
    req: {} as never,
    res: {} as never,
    requestId: 'agency-discovery-management-contract',
  } as never);
}

const validInput = {
  profile: {
    name: 'Northline Realty',
    description: 'Boutique agency',
    logoUrl: null,
    website: 'https://northline.example.test',
    email: 'hello@northline.example.test',
    phone: '+27110000000',
    city: 'Johannesburg',
    province: 'Gauteng',
  },
  coverage: {
    mode: 'declared' as const,
    canonicalPlaceIds: ['pl-place-01-aaaaaaaaaaaaaaaaaaaaaaaa'],
  },
  services: ['property_sales'] as const,
  propertySpecialisations: ['residential_property'] as const,
};

describe('agency discovery management router authority', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetDb.mockResolvedValue({});
    mockGetAgencyDiscoverySettings.mockResolvedValue({ agencyId: 601 });
    mockSaveAgencyDiscoverySettings.mockResolvedValue({ success: true });
  });

  it('uses the authenticated agency administrator own agency without a client-selected id', async () => {
    const result = await caller({ id: 7, role: 'agency_admin', agencyId: 601 }).getDiscoverySettings();
    expect(result).toEqual({ agencyId: 601 });
    expect(mockGetAgencyDiscoverySettings).toHaveBeenCalledWith({}, 601);
  });

  it('rejects cross-agency reads and writes before touching the service', async () => {
    const admin = { id: 7, role: 'agency_admin', agencyId: 601 };
    await expect(
      caller(admin).getDiscoverySettings({ agencyId: 602 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      caller(admin).saveDiscoverySettings({ ...validInput, agencyId: 602 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mockGetAgencyDiscoverySettings).not.toHaveBeenCalled();
    expect(mockSaveAgencyDiscoverySettings).not.toHaveBeenCalled();
  });

  it('denies agents and unauthenticated callers', async () => {
    await expect(caller(null).getDiscoverySettings()).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    await expect(
      caller({ id: 8, role: 'agent', agencyId: 601 }).saveDiscoverySettings(validInput),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mockSaveAgencyDiscoverySettings).not.toHaveBeenCalled();
  });

  it('requires super_admin to identify the target agency explicitly', async () => {
    const superAdmin = { id: 1, role: 'super_admin' };
    await expect(caller(superAdmin).getDiscoverySettings()).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(
      caller(superAdmin).saveDiscoverySettings({ ...validInput, agencyId: 601 }),
    ).resolves.toEqual({ success: true });
    expect(mockSaveAgencyDiscoverySettings).toHaveBeenCalledWith({}, 601, {
      profile: validInput.profile,
      coverage: validInput.coverage,
      services: validInput.services,
      propertySpecialisations: validInput.propertySpecialisations,
    });
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 1,
        action: 'agency.discovery_settings.update',
        targetType: 'agency',
        targetId: 601,
      }),
    );
  });

  it('rejects unknown catalogue values and duplicate services at the router boundary', async () => {
    const admin = { id: 7, role: 'agency_admin', agencyId: 601 };
    await expect(
      caller(admin).saveDiscoverySettings({ ...validInput, services: ['unknown'] as any }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      caller(admin).saveDiscoverySettings({
        ...validInput,
        services: ['property_sales', 'property_sales'] as any,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(mockSaveAgencyDiscoverySettings).not.toHaveBeenCalled();
  });
});
