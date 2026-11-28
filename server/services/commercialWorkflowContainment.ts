import { sql, type SQL } from 'drizzle-orm';

import { listings } from '../../drizzle/schema';
import { isCommercialVerticalAvailable } from '../../shared/commercialLaunchPolicy';
import '../_core/commercialRuntime';

/**
 * While Commercial is on (local preview), its listings have their own review
 * queue and must not also appear in the generic Listing Approvals list or its
 * count. While Commercial is off the generic workflow is unchanged.
 */
export function excludeCommercialFromGenericListingWorkflow(): SQL {
  if (!isCommercialVerticalAvailable()) return sql`1 = 1`;
  return sql`${listings.propertyType} <> 'commercial'`;
}
