// Why this module exists, what it shows and its rules: docs/product/homepage/new-developments-module.md
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Building2, ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import { Link } from 'wouter';

import { buildDevelopmentsSearchUrl } from '@/lib/heroJourneySearch';
import { homeProvincePlaceId } from '@/lib/homeProvinceOptions';
import { trpc } from '@/lib/trpc';
import { formatCurrency } from '@/lib/utils';
import {
  PreviewDataBadge,
  useDevHomepagePreviewState,
} from '@/pages/home/devHomepagePreview';
import {
  DEV_PREVIEW_NEW_DEVELOPMENTS,
  type DevPreviewNewDevelopment,
} from '@/pages/home/devHomepagePreviewData';

/**
 * Compact newly-launched developments module (Mandate C): a tinted panel with
 * small horizontal project cards, breaking up the larger discovery sections.
 * Live items come from the same public developments search as
 * /new-developments; development-only preview states swap in labelled sample
 * projects so the populated composition can be reviewed.
 */

type ModuleCard = {
  key: string;
  name: string;
  locationLabel: string;
  priceFrom: number | null;
  configLabel: string;
  image: string | null;
  href: string;
  ribbon: string;
};

function bedroomRangeLabel(min: number | null, max: number | null): string {
  if (min !== null && max !== null && min !== max) return `${min}–${max} bed homes`;
  if (min !== null) return `${min} bed homes`;
  return 'New homes';
}

export function NewDevelopmentsModule({ selectedProvince }: { selectedProvince?: string } = {}) {
  const previewState = useDevHomepagePreviewState();
  const isPreviewMock = previewState === 'populated' || previewState === 'sparse';
  const provincePlaceId = selectedProvince ? homeProvincePlaceId(selectedProvince) : undefined;

  const query = trpc.properties.searchDevelopments.useQuery(
    {
      canonicalPlaceId: provincePlaceId,
      transactionType: 'for_sale',
      sortOption: 'date_desc',
      page: 0,
      pageSize: 6,
    },
    { enabled: previewState === 'live', staleTime: 300_000, retry: false },
  );

  const liveCards: ModuleCard[] = (query.data?.items ?? []).slice(0, 6).map(item => ({
    key: String(item.id),
    name: item.name,
    locationLabel: item.locationLabels.join(', '),
    priceFrom: item.priceFrom,
    configLabel: bedroomRangeLabel(item.bedroomRange?.min ?? null, item.bedroomRange?.max ?? null),
    image: item.images?.[0] ?? null,
    href: item.canonicalRoute,
    ribbon: item.status === 'selling' ? 'Selling now' : 'New development',
  }));

  const mockCards: ModuleCard[] = (
    previewState === 'sparse'
      ? DEV_PREVIEW_NEW_DEVELOPMENTS.slice(0, 2)
      : DEV_PREVIEW_NEW_DEVELOPMENTS
  ).map((item: DevPreviewNewDevelopment) => ({
    key: item.id,
    name: item.name,
    locationLabel: item.locationLabel,
    priceFrom: item.priceFrom,
    configLabel: item.configLabel,
    image: item.image,
    href: '/new-developments',
    ribbon: 'New development',
  }));

  const cards = isPreviewMock ? mockCards : liveCards;
  const viewAllHref = buildDevelopmentsSearchUrl({ canonicalPlaceId: provincePlaceId });

  const railRef = useRef<HTMLUListElement>(null);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);
  const updateScrollState = () => {
    const rail = railRef.current;
    if (!rail) return;
    setCanScrollPrev(rail.scrollLeft > 4);
    setCanScrollNext(rail.scrollLeft + rail.clientWidth < rail.scrollWidth - 4);
  };
  useEffect(() => {
    updateScrollState();
    window.addEventListener('resize', updateScrollState);
    return () => window.removeEventListener('resize', updateScrollState);
  }, [cards.length]);
  const scrollRail = (direction: 1 | -1) => {
    const rail = railRef.current;
    if (!rail) return;
    rail.scrollBy?.({ left: direction * rail.clientWidth * 0.8, behavior: 'smooth' });
  };

  return (
    <section
      aria-labelledby="home-new-developments-heading"
      className="relative overflow-hidden rounded-3xl border border-blue-100 bg-gradient-to-br from-[#e8f2fa] via-white to-[#eef7fd] p-5 shadow-[0_1px_3px_rgba(15,23,42,0.05)] sm:p-7"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2774AE] text-white">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </span>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#2774AE]">
              Newly launched
            </p>
            <PreviewDataBadge />
          </div>
          <h2
            id="home-new-developments-heading"
            className="mt-2 text-[1.35rem] font-bold leading-tight text-slate-900 sm:text-2xl"
          >
            Newly launched developments
          </h2>
          <p className="mt-1.5 text-[13px] leading-5 text-slate-600 md:text-sm md:leading-6">
            Fresh projects{selectedProvince ? ` in ${selectedProvince}` : ''} from developers —
            explore homes straight from the source.
          </p>
        </div>
        <Link
          href={viewAllHref}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg bg-[#2774AE] px-4 py-2 text-sm font-bold text-white hover:bg-[#1e5d8c] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
        >
          View all developments <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      {cards.length > 0 ? (
        <div className="relative">
        <ul
          ref={railRef}
          onScroll={updateScrollState}
          className="scrollbar-hide -mx-1 mt-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-1"
          data-testid="home-new-developments-row"
        >
          {cards.map(card => (
            <li key={card.key} className="w-[19rem] max-w-[85vw] shrink-0 snap-start">
              <Link
                href={card.href}
                className="group flex h-full gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm transition hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2774AE] focus-visible:ring-offset-2"
              >
                <span className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                  {card.image ? (
                    <img src={card.image} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-[#2774AE]">
                      <Building2 className="h-8 w-8" aria-hidden="true" />
                    </span>
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="inline-flex w-fit rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-900">
                    {card.ribbon}
                  </span>
                  <span className="mt-1.5 line-clamp-1 text-[15px] font-bold text-slate-900 group-hover:text-[#2774AE]">
                    {card.name}
                  </span>
                  <span className="line-clamp-1 text-xs text-slate-500">{card.locationLabel}</span>
                  <span className="mt-1 text-sm font-bold text-slate-900">
                    {card.priceFrom !== null ? `From ${formatCurrency(card.priceFrom)}` : 'Price on enquiry'}
                    <span className="ml-2 text-xs font-medium text-slate-500">{card.configLabel}</span>
                  </span>
                  <span className="mt-auto inline-flex items-center gap-1 pt-2 text-sm font-semibold text-[#2774AE] group-hover:underline">
                    Explore project <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <button
          type="button"
          aria-label="Previous developments"
          disabled={!canScrollPrev}
          onClick={() => scrollRail(-1)}
          className="absolute left-1 top-1/2 z-10 flex size-[44px] -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-700 shadow-md transition hover:text-[#2774AE] focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 disabled:pointer-events-none disabled:opacity-40"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Next developments"
          disabled={!canScrollNext}
          onClick={() => scrollRail(1)}
          className="absolute right-1 top-1/2 z-10 flex size-[44px] -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-700 shadow-md transition hover:text-[#2774AE] focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 disabled:pointer-events-none disabled:opacity-40"
        >
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </button>
        </div>
      ) : (
        <p className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-dashed border-blue-200 bg-white/70 px-4 py-4 text-sm text-slate-600">
          <span>
            New projects{selectedProvince ? ` in ${selectedProvince}` : ''} will appear here as
            developers launch them.
          </span>
          <Link
            href={viewAllHref}
            className="inline-flex min-h-[44px] items-center gap-1.5 font-bold text-[#2774AE] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700"
          >
            Browse developments <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </p>
      )}
    </section>
  );
}
