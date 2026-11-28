import {
  isCommercialVerticalAvailable,
  setCommercialRuntimeOverride,
} from '../../shared/commercialLaunchPolicy';
import { isLocalParityCommercialActive } from './localParityPreview';

// Importing this module registers the local-preview Commercial opt-in with the
// shared policy. Hosted, production and test runtimes never satisfy the gate.
setCommercialRuntimeOverride(() => isLocalParityCommercialActive());

/** The single server-side Commercial gate: local parity preview AND the explicit opt-in. */
export function isCommercialVerticalEnabled(): boolean {
  return isCommercialVerticalAvailable();
}
