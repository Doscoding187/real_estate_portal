/** The only commercial products approved for the paid MVP launch cohort. */
export const PAID_MVP_LAUNCH_ACCESS_PRODUCT_KEYS = [
  'agent_launch_access',
  'agency_launch_access',
  'developer_launch_access',
] as const;

/**
 * Commercial products that are NOT part of the Launch Access cohort. They are
 * kept in a separate list so enabling one can never enable Launch Access, and
 * the exact-three production check on Launch Access keys is unaffected.
 */
export const LOCATION_BILLBOARD_PRODUCT_KEY = 'location_billboard' as const;
export const NON_LAUNCH_ACCESS_COMMERCIAL_PRODUCT_KEYS = [LOCATION_BILLBOARD_PRODUCT_KEY] as const;

export function isLocationBillboardProductKey(
  value: unknown,
): value is typeof LOCATION_BILLBOARD_PRODUCT_KEY {
  return value === LOCATION_BILLBOARD_PRODUCT_KEY;
}

export type PaidMvpLaunchAccessProductKey =
  (typeof PAID_MVP_LAUNCH_ACCESS_PRODUCT_KEYS)[number];

export type CommercialActivationState = {
  mode: string;
  enabled: boolean;
  enabledProductKeys: readonly PaidMvpLaunchAccessProductKey[];
};

export function isPaidMvpLaunchAccessProductKey(
  value: unknown,
): value is PaidMvpLaunchAccessProductKey {
  return (
    typeof value === 'string' &&
    (PAID_MVP_LAUNCH_ACCESS_PRODUCT_KEYS as readonly string[]).includes(value)
  );
}

export function isPaidMvpLaunchAccessProductEnabled(
  productKey: unknown,
  state: CommercialActivationState,
): productKey is PaidMvpLaunchAccessProductKey {
  return (
    isPaidMvpLaunchAccessProductKey(productKey) &&
    state.enabled &&
    state.enabledProductKeys.includes(productKey)
  );
}

/**
 * Preparation-mode defaults and copy.
 *
 * This is NOT an availability authority: whether a commercial product can be
 * purchased is decided at runtime by the server policy
 * (`server/services/commercialActivationPolicy.ts`, exposed to the client via
 * `billing.commercialActivation`). Client surfaces must branch on that runtime
 * availability, never on a compile-time flag, so public messaging always
 * reflects actual product availability. The server policy spreads these
 * defaults and overrides mode/enabled/keys from the release configuration.
 */
export const COMMERCIAL_ACTIVATION_STATE = {
  mode: 'preparation_only',
  enabledProductKeys: [] as readonly PaidMvpLaunchAccessProductKey[],
  message:
    'Commercial activation is not available yet. Complete your profile and prepare private drafts; publishing becomes available after approved commercial activation.',
} as const;

export type CommercialActivationMode = typeof COMMERCIAL_ACTIVATION_STATE.mode;
