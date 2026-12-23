import { createHash } from 'node:crypto';
import type { ResolvedDatabaseContext } from './types';

// Identifies the reviewed private Compose endpoint only. It is never an approval.
// Connection authority still checks the operation, role, fingerprint and TLS.
export const PORTABLE_TARGET = 'mysql://mysql:3306/listify_property_sa';
const fingerprint = createHash('sha256').update(PORTABLE_TARGET).digest('hex');

export function isPortableProductionTarget(context: ResolvedDatabaseContext): boolean {
  return context.targetClass === 'production' && context.runtimeMode === 'production' &&
    context.provider === 'mysql' && !context.local && context.targetFingerprint === PORTABLE_TARGET &&
    context.targetFingerprintHash === fingerprint && context.tls.required &&
    context.tls.certificateVerificationRequired;
}
