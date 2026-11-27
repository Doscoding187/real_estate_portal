import { trpc } from '@/lib/trpc';
import { LocationBillboard } from './LocationBillboard';

/**
 * Fetches the single deliverable billboard for exactly this canonical place.
 * Renders nothing while loading, on error, or when there is no campaign, so a
 * billboard problem can never affect the surrounding page.
 */
export function LocationBillboardSlot({
  canonicalPlaceId,
  placeName,
  className,
}: {
  canonicalPlaceId: string;
  placeName: string;
  /** Wrapper class; the suburb guide passes its rail so the card matches the content column. */
  className?: string;
}) {
  const query = trpc.locationBillboard.public.getForPlace.useQuery(
    { canonicalPlaceId },
    { enabled: Boolean(canonicalPlaceId), retry: false, staleTime: 60_000 },
  );
  if (query.isLoading || query.isError || !query.data) return null;
  return (
    <div className={className} data-testid="location-billboard-slot">
      <LocationBillboard campaign={query.data} placeName={placeName} />
    </div>
  );
}
