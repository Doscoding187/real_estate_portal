import type { ReactNode } from 'react';
import { isCommercialVerticalAvailable } from '@shared/commercialLaunchPolicy';
import JourneyComingSoonPage from '@/pages/JourneyComingSoonPage';

/**
 * The public Commercial routes open only when the server reports Commercial on
 * (local preview). Otherwise they show the same held-journey page a hosted
 * build shows.
 */
export function CommercialJourneyGate({
  children,
  detail = false,
}: {
  children: ReactNode;
  detail?: boolean;
}) {
  if (isCommercialVerticalAvailable()) return <>{children}</>;
  return <JourneyComingSoonPage journey="commercial" detail={detail} />;
}
