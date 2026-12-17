import { and, eq, inArray, sql } from 'drizzle-orm';
import { billableAccounts, plans, subscriptions } from '../../drizzle/schema';
import { isCommercialActivationAvailable } from './commercialActivationPolicy';
import { isPaidMvpLaunchAccessSubscriptionEntitled } from './planAccessService';

/**
 * Single public-agency eligibility authority shared by discovery, the public
 * storefront, sitemap, agent affiliation links and direct agency lead custody.
 */
export function hasPublicAgencyIdentity(row: { slug?: unknown; name?: unknown }): boolean {
  return Boolean(String(row.slug || '').trim()) && Boolean(String(row.name || '').trim());
}

export function hasMinimumPublicAgencyProfile(row: {
  isVerified?: unknown;
  slug?: unknown;
  name?: unknown;
}): boolean {
  return Number(row.isVerified || 0) === 1 && hasPublicAgencyIdentity(row);
}

export function isPublicAgencyEligible(
  row: { isVerified?: unknown; slug?: unknown; name?: unknown },
  hasActivePaidEntitlement: boolean,
): boolean {
  return hasActivePaidEntitlement && hasMinimumPublicAgencyProfile(row);
}

function distinctPositiveIds(values: readonly unknown[]): number[] {
  return Array.from(
    new Set(
      values
        .map(value => Number(value || 0))
        .filter(value => Number.isSafeInteger(value) && value > 0),
    ),
  );
}

/**
 * Canonical Agency Launch Access entitlement loader. Mirrors the billing
 * authority join used by public property eligibility so a retired
 * `agencies.subscriptionStatus` shadow value can never open discovery.
 * Fails closed while the Agency Launch Access product is unavailable.
 */
export async function loadEntitledAgencyIds(db: any, agencyIds: number[]): Promise<Set<number>> {
  const uniqueIds = distinctPositiveIds(agencyIds);
  if (
    uniqueIds.length === 0 ||
    !isCommercialActivationAvailable(process.env, 'agency_launch_access')
  ) {
    return new Set();
  }
  const rows = await db
    .select({ subscription: subscriptions, plan: plans })
    .from(subscriptions)
    .innerJoin(plans, eq(subscriptions.planId, plans.id))
    .where(
      and(
        eq(subscriptions.ownerType, 'agency'),
        inArray(subscriptions.ownerId, uniqueIds),
        sql`EXISTS (
          SELECT 1
          FROM ${billableAccounts} account
          WHERE account.id = ${subscriptions.billableAccountId}
            AND account.account_kind = 'agency'
            AND account.agency_id = ${subscriptions.ownerId}
        )`,
      ),
    );
  const now = new Date();
  const entitled = new Set<number>();
  for (const row of rows) {
    if (!isPaidMvpLaunchAccessSubscriptionEntitled(row.subscription, row.plan, 'agency', now)) {
      continue;
    }
    entitled.add(Number(row.subscription.ownerId));
  }
  return entitled;
}
