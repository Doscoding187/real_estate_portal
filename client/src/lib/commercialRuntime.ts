import { setCommercialRuntimeOverride } from '@shared/commercialLaunchPolicy';

// Effective Commercial state as reported by the server. Defaults to off (hosted
// builds stay held) and is primed once before the app renders.
let serverReportedCommercial = false;
setCommercialRuntimeOverride(() => serverReportedCommercial);

export function setServerReportedCommercialEnabled(enabled: boolean): void {
  serverReportedCommercial = enabled === true;
}

export async function primeCommercialAvailability(
  fetchStatus: () => Promise<{ enabled: boolean }>,
  timeoutMs = 3000,
): Promise<void> {
  try {
    const result = await Promise.race([
      fetchStatus(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs)),
    ]);
    setServerReportedCommercialEnabled(result?.enabled === true);
  } catch {
    setServerReportedCommercialEnabled(false);
  }
}
