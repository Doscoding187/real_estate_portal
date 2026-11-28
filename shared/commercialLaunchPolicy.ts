/**
 * Launch disposition for the specialist Commercial leasing vertical.
 *
 * Commercial stays held for the public and pilot launch (see
 * shared/launchHeldJourneys.ts). The committed constant below is false. A
 * runtime override can only ADD availability in a non-committed runtime: the
 * server registers the local-preview opt-in, and the client is primed from the
 * server's effective state. Unregistered (hosted, tests): no override.
 */
export const COMMERCIAL_VERTICAL_LAUNCH_STATE = {
  mode: 'held_first_cohort',
  enabled: false,
  message:
    'Commercial leasing is held from the first launch cohort while its specialist path is completed.',
} as const;

let commercialRuntimeOverride: () => boolean = () => false;

export function setCommercialRuntimeOverride(resolver: () => boolean): void {
  commercialRuntimeOverride = resolver;
}

export function isCommercialVerticalAvailable(): boolean {
  return COMMERCIAL_VERTICAL_LAUNCH_STATE.enabled || commercialRuntimeOverride() === true;
}

/** Fail closed before an authoring, review, lifecycle or enquiry transition. */
export function requireCommercialVerticalAvailable(operation: string): void {
  if (isCommercialVerticalAvailable()) return;
  throw new Error(
    `${operation} is unavailable while Commercial is held from the first launch cohort. ${COMMERCIAL_VERTICAL_LAUNCH_STATE.message}`,
  );
}
