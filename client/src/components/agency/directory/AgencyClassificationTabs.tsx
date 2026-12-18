import { Award, Building2, Compass, Sparkles, Star, TrendingUp, Trophy } from 'lucide-react';
import type { AgencyDiscoveryClassification } from '@/lib/agencyDiscovery';
import {
  PREVIEW_CLASSIFICATION_LABELS,
  type AgencyPreviewClassification,
} from '@/lib/agencyDiscoveryPreviewFixtures';

export const AGENCY_PREVIEW_CLASSIFICATION_ICONS: Record<
  AgencyPreviewClassification,
  typeof Compass
> = {
  top_performing: Trophy,
  top_rated: Star,
  rising_star: TrendingUp,
  new: Sparkles,
  independent: Award,
  established: Building2,
};

export function AgencyClassificationTabs({
  classification,
  onChange,
  hasNewOnPlatform,
  previewMode = false,
}: {
  classification: AgencyDiscoveryClassification;
  onChange: (value: AgencyDiscoveryClassification) => void;
  hasNewOnPlatform: boolean;
  previewMode?: boolean;
}) {
  const tabs: Array<{
    value: AgencyDiscoveryClassification;
    label: string;
    icon: typeof Compass;
  }> = [{ value: 'all', label: 'All agencies', icon: Compass }];
  if (previewMode) {
    for (const key of [
      'top_performing',
      'top_rated',
      'rising_star',
      'new',
      'independent',
      'established',
    ] as const) {
      tabs.push({
        value: key,
        label: PREVIEW_CLASSIFICATION_LABELS[key],
        icon: AGENCY_PREVIEW_CLASSIFICATION_ICONS[key],
      });
    }
  } else if (hasNewOnPlatform) {
    tabs.push({ value: 'new', label: 'New on Property Listify', icon: Sparkles });
  }
  return (
    <div className="flex max-w-full flex-wrap items-center gap-2">
      <div
        role="tablist"
        aria-label="Agency discovery classification"
        className="-mx-1 flex max-w-full gap-2 overflow-x-auto scroll-smooth px-1 py-0.5 [scrollbar-width:none] md:flex-wrap md:overflow-visible md:py-0 [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map(tab => {
          const Icon = tab.icon;
          const active = classification === tab.value;
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(tab.value)}
              className={`inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] ${
                active
                  ? 'border-[#005CA8] bg-[#005CA8] text-white shadow-sm'
                  : 'border-[#DCE6F0] bg-white text-[#10223E] hover:border-[#005CA8] hover:text-[#005CA8]'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </div>
      {previewMode && (
        <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-900">
          Preview classifications
        </span>
      )}
    </div>
  );
}

export function agencyClassificationLabel(classification: AgencyDiscoveryClassification): string {
  if (classification === 'all') return 'All agencies';
  if (classification === 'new') return 'New on Property Listify';
  return PREVIEW_CLASSIFICATION_LABELS[classification];
}

export const AGENCY_CLASSIFICATION_COLLECTION_TITLES: Record<
  AgencyDiscoveryClassification,
  string
> = {
  all: 'Discover agencies',
  top_performing: 'Top performing agencies',
  top_rated: 'Top rated agencies',
  rising_star: 'Rising star agencies',
  new: 'New agencies on Property Listify',
  independent: 'Independent agencies',
  established: 'Established agencies',
};
