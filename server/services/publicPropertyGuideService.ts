import type { PlaceSearchScope } from '../../shared/placeAuthority';
import { getDb } from '../db';
import { loadCanonicalPlaceSearchProjection } from './canonicalPlaceSearchService';
import type { PlaceReadDatabase } from './placeDiscoveryService';
import { publicSearchService } from './publicSearchService';
import { metroCityGuideLocalityIds } from './placeLocalityRollupService';

export { metroCityGuideLocalityIds };

export type PropertyGuideMode = 'sale' | 'rent';

export type PublicPropertyGuideArea = {
  placeId: string;
  label: string;
  listingCount: number;
  href: string;
};

const INVENTORY_QUERY_BATCH_SIZE = 8;

function searchHref(mode: PropertyGuideMode, placeId: string): string {
  const route = mode === 'sale' ? '/property-for-sale' : '/property-to-rent';
  return `${route}?canonicalPlaceId=${encodeURIComponent(placeId)}`;
}

/**
 * Build a navigational guide for a broad Place. Every count is the `total`
 * returned by the canonical public search service for that exact locality and
 * transaction mode, so the guide cannot drift from public search visibility.
 */
export async function publicPropertyGuideAreas(
  canonicalPlaceId: string,
  listingType: PropertyGuideMode,
): Promise<PublicPropertyGuideArea[]> {
  const database = await getDb();
  if (!database) throw new Error('Database not available');

  const parentProjection = await loadCanonicalPlaceSearchProjection(database, {
    placeIds: [canonicalPlaceId],
  });
  const parent = parentProjection.executions.get(canonicalPlaceId);
  if (
    !parent ||
    !parentProjection.labels.has(canonicalPlaceId) ||
    !(['province', 'metro_city'] as PlaceSearchScope[]).includes(parent.scope)
  ) {
    throw new Error('Property area guides require an active, searchable province or city Place.');
  }

  let localityIds: string[];
  if (parent.scope === 'metro_city') {
    localityIds =
      (await metroCityGuideLocalityIds(database, [canonicalPlaceId])).get(canonicalPlaceId) ?? [];
  } else {
    const provinceProjection = await loadCanonicalPlaceSearchProjection(database, {
      placeIds: [canonicalPlaceId],
      includeProvinceMembers: true,
    });
    localityIds = [...provinceProjection.executions.values()]
      .filter(
        execution =>
          execution.scope === 'locality' && execution.provincePlaceId === canonicalPlaceId,
      )
      .map(execution => execution.placeId);
  }

  if (!localityIds.length) return [];

  const localityProjection = await loadCanonicalPlaceSearchProjection(database, {
    placeIds: localityIds,
  });
  const localities = [...new Set(localityIds)].flatMap(placeId => {
    const execution = localityProjection.executions.get(placeId);
    const label = localityProjection.labels.get(placeId)?.label.trim();
    return execution?.scope === 'locality' && label ? [{ placeId, label }] : [];
  });

  const areas: PublicPropertyGuideArea[] = [];
  for (let offset = 0; offset < localities.length; offset += INVENTORY_QUERY_BATCH_SIZE) {
    const batch = localities.slice(offset, offset + INVENTORY_QUERY_BATCH_SIZE);
    const counts = await Promise.all(
      batch.map(async locality => {
        const result = await publicSearchService.searchInventory({
          canonicalPlaceId: locality.placeId,
          listingType,
          // The guide href lands on the Homes results page, which requests
          // unit types; count that same universe so the number a visitor sees
          // here equals the total waiting at the destination.
          developmentResultShape: 'unit_type',
          page: 0,
          pageSize: 1,
        });
        if (result.locationState !== 'resolved') {
          throw new Error(
            `Public inventory search could not resolve locality ${locality.placeId}.`,
          );
        }
        return { ...locality, listingCount: result.total };
      }),
    );
    areas.push(
      ...counts
        .filter(area => area.listingCount > 0)
        .map(area => ({ ...area, href: searchHref(listingType, area.placeId) })),
    );
  }

  return areas.sort(
    (left, right) =>
      right.listingCount - left.listingCount || left.label.localeCompare(right.label),
  );
}
