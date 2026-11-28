import { OWNER_BASE_PATH, type AdvertisingOwnerKind } from './advertisingUtils';

export type AdvertisingNavItem = { label: 'Advertising'; href: string };

const ROLE_TO_KIND: Record<string, AdvertisingOwnerKind> = {
  agent: 'agent',
  agency_admin: 'agency',
  property_developer: 'developer',
};

/** The "Advertising" nav item for a role, or null for roles that cannot advertise (e.g. a buyer). */
export function advertisingNavItemForRole(
  role: string | null | undefined,
): AdvertisingNavItem | null {
  const kind = role ? ROLE_TO_KIND[role] : undefined;
  return kind ? { label: 'Advertising', href: OWNER_BASE_PATH[kind] } : null;
}

export const AGENT_ADVERTISING_HREF = OWNER_BASE_PATH.agent;
export const AGENCY_ADVERTISING_HREF = OWNER_BASE_PATH.agency;
export const DEVELOPER_ADVERTISING_HREF = OWNER_BASE_PATH.developer;
