import { trpc } from '@/lib/trpc';
import { LocationBillboard, type LocationBillboardCampaign } from './LocationBillboard';

export interface LocationBillboardState {
  campaign: LocationBillboardCampaign | null;
  isLoading: boolean;
  isError: boolean;
}

/**
 * Billboard query state for surfaces that must describe loading/failure
 * honestly instead of implying that no campaign exists.
 */
export function useLocationBillboardState(canonicalPlaceId: string): LocationBillboardState {
  const query = trpc.locationBillboard.public.getForPlace.useQuery(
    { canonicalPlaceId },
    { enabled: Boolean(canonicalPlaceId), retry: false, staleTime: 60_000 },
  );
  const unavailable = query.isLoading || query.isError || !query.data;
  return {
    campaign: unavailable ? null : (query.data as LocationBillboardCampaign),
    isLoading: Boolean(canonicalPlaceId) && query.isLoading === true,
    isError: Boolean(canonicalPlaceId) && query.isError === true,
  };
}

/**
 * The single deliverable billboard for exactly this canonical place, or null while
 * loading, on error or when there is none (a billboard problem never breaks a page).
 */
export function useLocationBillboard(canonicalPlaceId: string): LocationBillboardCampaign | null {
  return useLocationBillboardState(canonicalPlaceId).campaign;
}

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
  const campaign = useLocationBillboard(canonicalPlaceId);
  if (!campaign) return null;
  return (
    <div className={className} data-testid="location-billboard-slot">
      <LocationBillboard campaign={campaign} placeName={placeName} />
    </div>
  );
}
