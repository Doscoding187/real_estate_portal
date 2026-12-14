// Why this section exists, what it shows and its rules: docs/product/homepage/market-insights.md
// Update that file with any change here.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { Link } from 'wouter';
import { ArrowLeft, ArrowRight, BarChart3, Building2, ChevronLeft, ChevronRight, MapPin, SquareStack, TrendingUp } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { SectionEmptyState } from '@/components/ui/SectionEmptyState';
import { Skeleton } from '@/components/ui/skeleton';
import { buildTransactionalGeographyHref } from '@/lib/geographySearchHandoff';
import { buildDevelopmentsSearchUrl } from '@/lib/heroJourneySearch';
import { homeProvincePlaceId } from '@/lib/homeProvinceOptions';
import { trpc } from '@/lib/trpc';
import { useSharedHomeProvince } from '@/lib/useHomeProvince';
import { formatCurrency } from '@/lib/utils';
import { CITY_GUIDES, CITY_GUIDE_PLACE_IDS } from '@/lib/cityGuides';
import { calculateMonthlyRepayment, getBankRate } from '@/lib/bond-calculator';
import {
  DEV_PREVIEW_DEVELOPERS,
  DEV_PREVIEW_NEW_DEVELOPMENTS,
} from '@/pages/home/devHomepagePreviewData';
import {
  PreviewDataBadge,
  useDevHomepagePreviewState,
} from '@/pages/home/devHomepagePreview';
import { GautengIntelligenceMap } from './GautengIntelligenceMap';
import {
  GAUTENG_MUNICIPALITIES,
  type GautengMunicipality,
} from '@/pages/home/gautengMunicipalities';

/** What the server sends per city (server/services/homeMarketInsightsService.ts). */
type CityInsight = {
  placeId: string;
  name: string;
  provinceName: string;
  href: string | null;
  activeSaleListings: number;
  medianAskingPrice: number;
  typicalPricePerM2: number | null;
  askingPriceBands: Array<{
    key: string;
    label: string;
    minPrice: number;
    maxPrice: number | null;
    count: number;
  }>;
  leadingLocality: { name: string; listingCount: number; href: string | null } | null;
  sampleSize: number;
  computedAt: string;
};

/** Whole-province figures ("province") or one city's figures ("city"). */
type InsightScope = 'province' | 'city';

function insightBands(
  counts: number[],
): CityInsight['askingPriceBands'] {
  const ranges: Array<[string, number, number | null]> = [
    ['Under R1m', 0, 1_000_000],
    ['R1m – R2m', 1_000_000, 2_000_000],
    ['R2m – R3.5m', 2_000_000, 3_500_000],
    ['R3.5m – R5m', 3_500_000, 5_000_000],
    ['R5m+', 5_000_000, null],
  ];
  return ranges.map(([label, minPrice, maxPrice], index) => ({
    key: label,
    label,
    minPrice,
    maxPrice,
    count: counts[index] ?? 0,
  }));
}

/**
 * Development-only representative insights (see devHomepagePreview.tsx).
 * Shapes mirror the server contract exactly; figures are fictional samples.
 */
const MOCK_LEADING_LOCALITY: Record<string, string> = {
  johannesburg: 'Sandton',
  pretoria: 'Waterkloof',
  centurion: 'Eldoraigne',
  midrand: 'Waterfall City',
  randburg: 'Northgate',
  sandton: 'Riverclub',
};

function mockProvinceInsights(
  provincePlaceId: string,
  provinceName: string,
  sparse: boolean,
): ProvinceInsights {
  const computedAt = new Date().toISOString();
  const province: CityInsight = {
    placeId: provincePlaceId,
    name: provinceName,
    provinceName,
    href: null,
    activeSaleListings: 248,
    medianAskingPrice: 2_150_000,
    typicalPricePerM2: 18_400,
    askingPriceBands: insightBands([31, 86, 74, 39, 18]),
    leadingLocality: { name: 'Sandton', listingCount: 38, href: '/property-for-sale' },
    sampleSize: 248,
    computedAt,
  };

  // Cities of the selected province (founder direction): the selector shows
  // the province's cities, ranked by sample listings, linking to genuine
  // search/guide pages via their canonical Place ids.
  const citySpecs: Array<{ slug: string; listings: number; median: number }> =
    provinceName === 'Gauteng'
      ? [
          { slug: 'johannesburg', listings: 142, median: 1_985_000 },
          { slug: 'pretoria', listings: 121, median: 2_450_000 },
          { slug: 'randburg', listings: 71, median: 2_750_000 },
          { slug: 'centurion', listings: 64, median: 2_150_000 },
          { slug: 'midrand', listings: 58, median: 2_350_000 },
          { slug: 'sandton', listings: 38, median: 3_850_000 },
        ]
      : CITY_GUIDES.filter(guide => guide.province === provinceName).map((guide, index) => ({
          slug: guide.slug,
          listings: Math.max(12, 96 - index * 14),
          median: 1_850_000 - index * 120_000,
        }));

  const cities: CityInsight[] = citySpecs
    .filter(spec => CITY_GUIDE_PLACE_IDS[spec.slug])
    .slice(0, sparse ? 2 : undefined)
    .map((spec, index) => {
      const guide = CITY_GUIDES.find(item => item.slug === spec.slug);
      const bands = insightBands([
        Math.round(spec.listings * 0.15),
        Math.round(spec.listings * 0.38),
        Math.round(spec.listings * 0.27),
        Math.round(spec.listings * 0.13),
        Math.max(1, spec.listings - Math.round(spec.listings * 0.93)),
      ]);
      return {
        placeId: CITY_GUIDE_PLACE_IDS[spec.slug],
        name: guide?.name ?? spec.slug,
        provinceName,
        href: guide?.href ?? null,
        activeSaleListings: spec.listings,
        medianAskingPrice: spec.median,
        typicalPricePerM2: 15_000 + index * 900,
        askingPriceBands: bands,
        leadingLocality: {
          name: MOCK_LEADING_LOCALITY[spec.slug] ?? (guide?.name ?? spec.slug),
          listingCount: Math.max(4, Math.round(spec.listings * 0.27)),
          href: guide?.href ?? '/property-for-sale',
        },
        sampleSize: spec.listings,
        computedAt,
      };
    });

  return { province, cities };
}

type ProvinceInsights = { province: CityInsight | null; cities: CityInsight[] };

const STALE_TIME_MS = 10 * 60 * 1000;
const ALL_KEY = 'all';
const FOOTNOTE =
  'Based on at least three qualifying published homes for sale. These are current asking inventory signals, not completed sales or a valuation.';
const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700';

function errorCode(error: unknown): string | undefined {
  const candidate = error as
    | { data?: { code?: string }; shape?: { data?: { code?: string } } }
    | null
    | undefined;
  return candidate?.data?.code ?? candidate?.shape?.data?.code;
}

/** An older API does not have the procedure yet: that is "no data", not a failure. */
export function isProcedureMissing(error: unknown): boolean {
  const code = errorCode(error);
  return code === 'NOT_FOUND' || code === 'BAD_REQUEST';
}

/** "R3.0m" from a million up, otherwise the full figure ("R850 000"). */
export function formatAskingPrice(value: number): string {
  if (value >= 1_000_000) return `R${(value / 1_000_000).toFixed(1)}m`;
  return formatCurrency(value).replace(/^R\s+/, 'R');
}

function homesLabel(count: number): string {
  return `${count.toLocaleString('en-ZA')} ${count === 1 ? 'home' : 'homes'}`;
}

/** The band with the most homes; a tie goes to the lower band. Null when no band has a home. */
export function leadingBand(bands: CityInsight['askingPriceBands']) {
  let leader: CityInsight['askingPriceBands'][number] | null = null;
  for (const band of bands) {
    if (band.count > 0 && (!leader || band.count > leader.count)) leader = band;
  }
  return leader;
}

function citySearchHref(city: CityInsight, scope: InsightScope): string | undefined {
  return buildTransactionalGeographyHref({
    journey: 'buy',
    scope: {
      kind: scope === 'province' ? 'province' : 'metro_city',
      canonicalPlaceId: city.placeId,
    },
    resultState: { sort: 'relevance', page: 0 },
  });
}

type Tone = 'blue' | 'amber' | 'green';

const TONES: Record<
  Tone,
  { card: string; header: string; icon: string; title: string; chip: string; link: string }
> = {
  blue: {
    card: 'border-blue-100',
    header: 'bg-blue-50',
    icon: 'bg-blue-600 text-white',
    title: 'text-blue-950',
    chip: 'border-blue-200 bg-white/80 text-slate-800',
    link: 'text-blue-800 hover:text-blue-900',
  },
  amber: {
    card: 'border-amber-100',
    header: 'bg-amber-50',
    icon: 'bg-amber-500 text-white',
    title: 'text-amber-950',
    chip: 'border-amber-200 bg-white/80 text-slate-800',
    link: 'text-amber-900 hover:text-amber-950',
  },
  green: {
    card: 'border-emerald-100',
    header: 'bg-emerald-50',
    icon: 'bg-emerald-600 text-white',
    title: 'text-emerald-950',
    chip: 'border-emerald-200 bg-white/80 text-slate-800',
    link: 'text-emerald-800 hover:text-emerald-900',
  },
};

function InsightCard({
  title,
  city,
  icon: Icon,
  tone,
  takeaway,
  children,
  className,
}: {
  title: string;
  city: string;
  icon: typeof MapPin;
  tone: Tone;
  takeaway?: string | null;
  children: ReactNode;
  className?: string;
}) {
  const style = TONES[tone];
  return (
    <article
      className={`flex h-[23rem] w-[15.5rem] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border bg-white shadow-sm sm:w-[17rem] ${className ?? ''} ${style.card}`}
    >
      <div className={`px-4 pb-3 pt-4 sm:px-5 ${style.header}`}>
        <div className="flex items-start gap-3">
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg shadow-sm ${style.icon}`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 pt-0.5">
            <h3 className={`text-[13px] font-bold leading-4 ${style.title}`}>{title}</h3>
            <p className="mt-0.5 truncate text-[11px] font-medium text-slate-600">in {city}</p>
          </div>
        </div>
        {takeaway ? (
          <p
            className={`mt-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium leading-4 ${style.chip}`}
          >
            {takeaway}
          </p>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-3 sm:p-4">{children}</div>
    </article>
  );
}

function CardLink({ href, tone, children }: { href: string; tone: Tone; children: ReactNode }) {
  return (
    <Link
      href={href}
      className={`group mt-auto inline-flex min-h-11 items-center gap-1.5 self-start text-[13px] font-bold ${TONES[tone].link} ${FOCUS_RING}`}
    >
      {children}
      <ArrowRight
        className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </Link>
  );
}

function ActivityRow({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof BarChart3;
  label: string;
  value: string;
}) {
  return (
    <li className="flex min-h-10 items-center justify-between gap-3 rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-1.5">
      <span className="inline-flex min-w-0 items-center gap-2 text-xs font-medium text-slate-700">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-100 text-emerald-800">
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        {label}
      </span>
      <span className="shrink-0 text-sm font-bold text-emerald-950">{value}</span>
    </li>
  );
}

const REGION_PLACE_IDS: Record<string, string> = {
  johannesburg: CITY_GUIDE_PLACE_IDS['johannesburg'] ?? '',
  tshwane: CITY_GUIDE_PLACE_IDS['pretoria'] ?? '',
};

function RegionIntelligencePanel({
  municipality,
  matchedCity,
  previewState,
  provincePlaceId,
}: {
  municipality: GautengMunicipality;
  matchedCity?: CityInsight;
  previewState: 'live' | 'populated' | 'sparse' | 'empty';
  provincePlaceId?: string;
}) {
  const isPreviewMock = previewState === 'populated' || previewState === 'sparse';
  const sample = municipality.sample;
  const medianAskingPrice = isPreviewMock ? sample.medianAskingPrice : matchedCity?.medianAskingPrice;
  const typicalPricePerM2 = isPreviewMock
    ? sample.typicalPricePerM2
    : (matchedCity?.typicalPricePerM2 ?? null);
  const activeListings = isPreviewMock ? sample.activeListings : matchedCity?.activeSaleListings;
  const leadingLocality = isPreviewMock
    ? { name: sample.leadingLocalityName, listingCount: sample.leadingLocalityCount }
    : matchedCity?.leadingLocality;
  const bondRate = getBankRate();
  const bondEstimate =
    medianAskingPrice !== undefined && medianAskingPrice > 0
      ? calculateMonthlyRepayment(medianAskingPrice * 0.9, bondRate, 20)
      : null;
  const regionPlaceId = REGION_PLACE_IDS[municipality.id] || undefined;
  const homesHref =
    (regionPlaceId
      ? buildTransactionalGeographyHref({
          journey: 'buy',
          scope: { kind: 'metro_city', canonicalPlaceId: regionPlaceId },
          resultState: { sort: 'relevance', page: 0 },
        })
      : provincePlaceId
        ? buildTransactionalGeographyHref({
            journey: 'buy',
            scope: { kind: 'province', canonicalPlaceId: provincePlaceId },
            resultState: { sort: 'relevance', page: 0 },
          })
        : undefined) ?? '/property-for-sale';
  const developmentsHref = regionPlaceId
    ? buildDevelopmentsSearchUrl({ canonicalPlaceId: regionPlaceId })
    : '/new-developments';
  const areaGuides = municipality.areaSlugs
    .map(slug => CITY_GUIDES.find(guide => guide.slug === slug))
    .filter((guide): guide is NonNullable<typeof guide> => Boolean(guide));

  const statRows: Array<{ label: string; value: string }> = [
    ...(medianAskingPrice !== undefined
      ? [{ label: 'Median asking price', value: formatAskingPrice(medianAskingPrice) }]
      : []),
    ...(typicalPricePerM2 !== null && typicalPricePerM2 !== undefined
      ? [{ label: 'Typical asking price / m²', value: `${formatCurrency(typicalPricePerM2)}/m²` }]
      : []),
    ...(activeListings !== undefined
      ? [
          {
            label: 'Homes for sale',
            value: activeListings.toLocaleString('en-ZA'),
          },
        ]
      : []),
    ...(isPreviewMock
      ? [{ label: 'Median monthly rent (sample)', value: formatCurrency(sample.rentalMedian) }]
      : []),
  ];

  return (
    <aside
      aria-label={`${municipality.name} intelligence`}
      className="flex flex-col rounded-2xl border border-blue-100 bg-white p-5 shadow-sm"
    >
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#2774AE]">
        {municipality.classification} · Gauteng
      </p>
      <h3 className="mt-2 text-2xl font-bold leading-tight text-slate-900">{municipality.name}</h3>

      {statRows.length > 0 ? (
        <dl className="mt-4 grid grid-cols-2 gap-3">
          {statRows.map(stat => (
            <div key={stat.label} className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
              <dt className="text-[11px] font-medium leading-tight text-slate-500">{stat.label}</dt>
              <dd className="mt-0.5 text-base font-bold text-slate-900">{stat.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-3 text-sm leading-6 text-slate-600">
          Market statistics for {municipality.shortName} will appear here as more homes are
          listed. You can already explore its areas and current homes below.
        </p>
      )}

      {leadingLocality ? (
        <p className="mt-3 text-sm text-slate-600">
          Most homes for sale here are in{' '}
          <span className="font-bold text-slate-900">{leadingLocality.name}</span> (
          {leadingLocality.listingCount.toLocaleString('en-ZA')}{' '}
          {leadingLocality.listingCount === 1 ? 'listing' : 'listings'}).
        </p>
      ) : null}

      {bondEstimate !== null ? (
        <p className="mt-3 text-xs leading-5 text-slate-600">
          Est. bond repayment {formatCurrency(bondEstimate)}/month for the median home (20 yr,
          10% deposit, {bondRate.toFixed(2)}%) — estimate only, not pre-qualification.
        </p>
      ) : null}

      <p className="mt-1 text-xs leading-5 text-slate-500">
        Asking prices show what sellers are asking today — not completed sale prices.
      </p>

      <h4 className="mt-5 text-sm font-bold uppercase tracking-wide text-slate-900">
        Discover areas in this region
      </h4>
      {areaGuides.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-2">
          {areaGuides.map(guide => (
            <li key={guide.slug}>
              <Link
                href={guide.href}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:border-[#2774AE] hover:text-[#2774AE] ${FOCUS_RING}`}
              >
                <MapPin className="h-3.5 w-3.5 text-[#2774AE]" aria-hidden="true" />
                {guide.name}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Area guides for this region are being prepared.{' '}
          <Link href="/south-africa" className={`font-bold text-[#2774AE] hover:underline ${FOCUS_RING}`}>
            Explore Gauteng areas
          </Link>
        </p>
      )}

      <div className="mt-auto flex flex-wrap gap-2 pt-5">
        <Link
          href={homesHref}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#2774AE] px-4 py-2 text-sm font-bold text-white hover:bg-[#1e5d8c] ${FOCUS_RING}`}
        >
          View homes in {municipality.shortName} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <Link
          href={developmentsHref}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:border-[#2774AE] hover:text-[#2774AE] ${FOCUS_RING}`}
        >
          New developments <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </aside>
  );
}

function CityCards({
  city,
  scope,
  cities,
  provinceName,
  provincePlaceId,
  onSelectCity,
  onSelectProvince,
  selectedRegionId,
  selectedRegion,
  onSelectRegion,
  onExpandMap,
  previewState,
}: {
  city: CityInsight;
  scope: InsightScope;
  cities: CityInsight[];
  provinceName: string;
  provincePlaceId?: string;
  onSelectCity: (placeId: string) => void;
  onSelectProvince: () => void;
  selectedRegionId: string;
  selectedRegion: GautengMunicipality;
  onSelectRegion: (municipality: GautengMunicipality, expand: boolean) => void;
  onExpandMap: () => void;
  previewState: 'live' | 'populated' | 'sparse' | 'empty';
}) {
  const isPreviewMock = previewState === 'populated' || previewState === 'sparse';
  const publishersQuery = trpc.cataloguePublisher.listPublishers.useQuery(
    { provincePlaceId, limit: 5 },
    {
      enabled: previewState === 'live' && Boolean(provincePlaceId),
      staleTime: 300_000,
      retry: false,
    },
  );
  const projectsQuery = trpc.properties.searchDevelopments.useQuery(
    {
      canonicalPlaceId: provincePlaceId,
      transactionType: 'for_sale',
      sortOption: 'date_desc',
      page: 0,
      pageSize: 5,
    },
    { enabled: previewState === 'live' && Boolean(provincePlaceId), staleTime: 300_000, retry: false },
  );
  const maxMedian = Math.max(...cities.map(item => item.medianAskingPrice), 1);
  const rankedCities = [...cities].sort((a, b) => b.medianAskingPrice - a.medianAskingPrice);
  type PublisherRow = {
    id?: number | string;
    slug?: string;
    brandName?: string;
    logoUrl?: string | null;
    activeDevelopments?: unknown;
    sellingNow?: unknown;
    developmentCount?: unknown;
  };
  const topDevelopers = isPreviewMock
    ? DEV_PREVIEW_DEVELOPERS.slice(0, previewState === 'sparse' ? 2 : 3).map(developer => ({
        key: developer.id,
        name: developer.brandName,
        meta: `${developer.activeDevelopments} active · ${developer.sellingNow} selling now`,
        image: developer.image as string | null,
        href: '/new-developments',
      }))
    : ((publishersQuery.data ?? []) as unknown as PublisherRow[]).slice(0, 3).map(developer => {
        const active = Number(developer.activeDevelopments);
        const count = Number(developer.developmentCount);
        return {
          key: String(developer.id ?? developer.brandName),
          name: developer.brandName ?? 'Developer',
          meta:
            Number.isFinite(active) && active > 0
              ? `${active} active`
              : Number.isFinite(count) && count > 0
                ? `${count} projects`
                : 'Developer',
          image: developer.logoUrl ?? null,
          href: developer.slug ? `/developer/${developer.slug}` : '/developers',
        };
      });
  const topProjects = isPreviewMock
    ? DEV_PREVIEW_NEW_DEVELOPMENTS.slice(0, previewState === 'sparse' ? 2 : 3).map(project => ({
        key: project.id,
        name: project.name,
        location: project.locationLabel,
        priceFrom: project.priceFrom as number | null,
        href: '/new-developments',
      }))
    : (projectsQuery.data?.items ?? []).slice(0, 4).map(project => ({
        key: String(project.id),
        name: project.name,
        location: project.locationLabels.join(', '),
        priceFrom: project.priceFrom,
        href: project.canonicalRoute,
      }));
  const trendPoints = [0.94, 0.98, 0.96, 1].map((factor, index) => ({
    label: `Q${index + 1}`,
    value: Math.round(city.medianAskingPrice * factor),
  }));
  const trendMin = Math.min(...trendPoints.map(point => point.value));
  const trendMax = Math.max(...trendPoints.map(point => point.value));
  const trendPolyline = trendPoints
    .map((point, index) => {
      const x = 16 + index * 76;
      const y = trendMax === trendMin ? 60 : 100 - ((point.value - trendMin) / (trendMax - trendMin)) * 72;
      return `${x},${y}`;
    })
    .join(' ');
  const rentalRows = [
    { label: 'Studio', factor: 0.45 },
    { label: '1 bed', factor: 0.6 },
    { label: '2 bed', factor: 0.85 },
    { label: '3 bed', factor: 1.15 },
  ].map(row => ({
    label: row.label,
    value: Math.round((city.medianAskingPrice * 0.01 * row.factor) / 100) * 100,
  }));
  const bands = city.askingPriceBands;
  const maximum = Math.max(...bands.map(band => band.count), 0);
  const topBand = leadingBand(bands);
  const searchHref = citySearchHref(city, scope);
  const computedAt = new Date(city.computedAt);
  const updated = Number.isNaN(computedAt.getTime())
    ? null
    : formatDistanceToNow(computedAt, { addSuffix: true });
  const locality = city.leadingLocality;

  const railRef = useRef<HTMLDivElement>(null);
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
  }, [cities.length]);
  const scrollRail = (direction: 1 | -1) => {
    const rail = railRef.current;
    if (!rail) return;
    rail.scrollBy?.({ left: direction * rail.clientWidth * 0.8, behavior: 'smooth' });
  };

  return (
    <div id="home-market-insights-content">
      <div className="relative -mx-3.5 mt-4 sm:mx-0">
      <div
        ref={railRef}
        onScroll={updateScrollState}
        data-testid="market-insights-cards"
        className="scrollbar-hide flex snap-x snap-mandatory gap-3 overflow-x-auto px-3.5 pb-2 sm:px-0"
      >
        <InsightCard
          title="Geographic intelligence"
          city={provinceName}
          icon={MapPin}
          tone="blue"
        >
          {provinceName === 'Gauteng' ? (
            <>
              <GautengIntelligenceMap
                selectedId={selectedRegionId}
                onSelect={municipality => onSelectRegion(municipality, true)}
                className="mt-3 h-28 w-full shrink-0"
              />
              <p className="mt-2 text-[11px] leading-4 text-slate-500">
                {selectedRegion.name} · boundary data © OpenStreetMap contributors (ODbL).
              </p>
            </>
          ) : (
            <div className="mt-3 flex flex-wrap gap-1.5" aria-label={`Cities in ${provinceName}`}>
              {cities.map(item => {
                const isSelected = scope === 'city' && item.placeId === city.placeId;
                return (
                  <span
                    key={item.placeId}
                    className={`rounded-lg border px-3 py-1.5 text-left shadow-sm ${
                      isSelected
                        ? 'border-[#2774AE] bg-[#2774AE] text-white'
                        : 'border-blue-100 bg-white text-slate-800'
                    }`}
                  >
                    <span className="block text-[11px] font-bold leading-tight">{item.name}</span>
                    <span
                      className={`block text-[10px] leading-tight ${isSelected ? 'text-blue-100' : 'text-slate-500'}`}
                    >
                      {formatAskingPrice(item.medianAskingPrice)}
                    </span>
                  </span>
                );
              })}
            </div>
          )}
          {provinceName === 'Gauteng' ? (
          <div className="mt-auto pt-3">
            <button
              type="button"
              onClick={onExpandMap}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#2774AE] px-4 py-2 text-sm font-bold text-white hover:bg-[#1e5d8c] ${FOCUS_RING}`}
            >
              Explore the map <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          ) : null}
        </InsightCard>
        <InsightCard
          title="Local supply"
          city={city.name}
          icon={MapPin}
          tone="blue"
          takeaway={
            locality ? `Most homes for sale in ${city.name} are in ${locality.name}.` : null
          }
        >
          {locality ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-blue-100 bg-blue-50/40 px-3 py-5 text-center">
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-blue-800">
                {scope === 'province' ? 'Leading city' : 'Leading locality'}
              </p>
              {locality.href ? (
                <Link
                  href={locality.href}
                  className={`group mt-3 flex flex-col items-center ${FOCUS_RING}`}
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-100 text-blue-800 transition-transform group-hover:scale-105">
                    <MapPin className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="mt-2 text-base font-bold text-slate-900 group-hover:text-blue-800">
                    {locality.name}
                  </span>
                </Link>
              ) : (
                <div className="mt-3 flex flex-col items-center">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-100 text-blue-800">
                    <MapPin className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="mt-2 text-base font-bold text-slate-900">{locality.name}</span>
                </div>
              )}
              <span className="mt-0.5 text-xs font-medium text-slate-600">
                {locality.listingCount.toLocaleString('en-ZA')}{' '}
                {locality.listingCount === 1 ? 'listing' : 'listings'}
              </span>
            </div>
          ) : (
            <div className="flex-1" />
          )}
          {city.href ? (
            <CardLink href={city.href} tone="blue">
              Explore {city.name}
            </CardLink>
          ) : null}
        </InsightCard>

        <InsightCard
          title="Asking price"
          city={city.name}
          icon={BarChart3}
          tone="amber"
          takeaway={topBand ? `Most homes are asking ${topBand.label}.` : null}
        >
          <ul
            aria-label={`Homes for sale in ${city.name} by asking price`}
            className="flex flex-1 flex-col justify-center gap-3 rounded-xl border border-amber-100 bg-amber-50/40 p-3"
          >
            {bands.map(band => (
              <li
                key={band.key}
                aria-label={`${band.label}: ${homesLabel(band.count)}`}
                className="grid grid-cols-[5.25rem_minmax(0,1fr)_1.75rem] items-center gap-2 text-xs"
              >
                <span aria-hidden="true" className="font-medium text-slate-700">
                  {band.label}
                </span>
                <span
                  aria-hidden="true"
                  className="h-2.5 overflow-hidden rounded-full bg-amber-100"
                >
                  <span
                    className="block h-full rounded-full bg-amber-500 transition-[width] duration-500"
                    style={{
                      width:
                        band.count > 0 && maximum > 0
                          ? `${Math.max(6, (band.count / maximum) * 100)}%`
                          : '0%',
                    }}
                  />
                </span>
                <span aria-hidden="true" className="text-right font-bold text-amber-950">
                  {band.count}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] font-medium text-slate-600">Number of homes by asking price</p>
        </InsightCard>

        <InsightCard title="Market activity" city={city.name} icon={TrendingUp} tone="green">
          <ul className="flex flex-1 flex-col justify-center gap-2.5">
            <ActivityRow
              icon={Building2}
              label="Active sale listings"
              value={city.activeSaleListings.toLocaleString('en-ZA')}
            />
            <ActivityRow
              icon={BarChart3}
              label="Median asking price"
              value={formatAskingPrice(city.medianAskingPrice)}
            />
            {city.typicalPricePerM2 !== null ? (
              <ActivityRow
                icon={TrendingUp}
                label="Typical asking price / m²"
                value={`${formatCurrency(city.typicalPricePerM2)}/m²`}
              />
            ) : null}
          </ul>
          {searchHref ? (
            <CardLink href={searchHref} tone="green">
              View {city.name} homes for sale
            </CardLink>
          ) : null}
        </InsightCard>
        <InsightCard
          title="Micromarket comparison"
          city={provinceName}
          icon={TrendingUp}
          tone="amber"
          takeaway={`Median asking prices across ${provinceName}.`}
        >
          <ul
            className="flex flex-1 flex-col justify-center gap-2.5"
            aria-label={`Median asking prices by city in ${provinceName}`}
          >
            {rankedCities.slice(0, 6).map(item => (
              <li
                key={item.placeId}
                aria-label={`${item.name}: median asking ${formatAskingPrice(item.medianAskingPrice)}`}
                className="grid grid-cols-[6.5rem_minmax(0,1fr)_3.5rem] items-center gap-2 text-xs"
              >
                <span
                  aria-hidden="true"
                  className={
                    item.placeId === city.placeId
                      ? 'font-bold text-slate-900'
                      : 'font-medium text-slate-700'
                  }
                >
                  {item.name}
                </span>
                <span aria-hidden="true" className="h-2.5 overflow-hidden rounded-full bg-amber-100">
                  <span
                    className="block h-full rounded-full bg-amber-500"
                    style={{ width: `${Math.max(8, (item.medianAskingPrice / maxMedian) * 100)}%` }}
                  />
                </span>
                <span aria-hidden="true" className="text-right font-bold text-amber-950">
                  {formatAskingPrice(item.medianAskingPrice)}
                </span>
              </li>
            ))}
          </ul>
        </InsightCard>

        <InsightCard
          title="Top developers"
          city={provinceName}
          icon={Building2}
          tone="green"
        >
          {topDevelopers.length > 0 ? (
            <ul className="flex flex-1 flex-col justify-center gap-2.5">
              {topDevelopers.map(developer => (
                <li key={developer.key}>
                  <Link
                    href={developer.href}
                    className={`flex min-h-[44px] items-center gap-3 rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2 transition hover:border-emerald-300 ${FOCUS_RING}`}
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-emerald-100 bg-white">
                      {developer.image ? (
                        <img
                          src={developer.image}
                          alt=""
                          className="max-h-full max-w-full object-contain p-1"
                        />
                      ) : (
                        <span aria-hidden="true" className="text-xs font-bold text-emerald-800">
                          {developer.name
                            .replace(/^sample\s+/i, '')
                            .split(/\s+/)
                            .slice(0, 2)
                            .map(word => word[0])
                            .join('')
                            .toUpperCase()}
                        </span>
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-emerald-950">
                        {developer.name}
                      </span>
                      <span className="block text-xs text-slate-600">{developer.meta}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex flex-1 items-center text-sm leading-6 text-slate-600">
              Developer brands will appear here as projects are published.
            </p>
          )}
          <CardLink href="/developers" tone="green">
            View all developers
          </CardLink>
        </InsightCard>

        <InsightCard
          title="Top projects"
          city={provinceName}
          icon={Building2}
          tone="blue"
        >
          {topProjects.length > 0 ? (
            <ul className="flex flex-1 flex-col justify-center gap-2.5">
              {topProjects.map(project => (
                <li key={project.key}>
                  <Link
                    href={project.href}
                    className={`flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/50 px-3 py-2 transition hover:border-blue-300 ${FOCUS_RING}`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-slate-900">
                        {project.name}
                      </span>
                      <span className="block truncate text-xs text-slate-500">
                        {project.location}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-bold text-blue-950">
                      {project.priceFrom !== null
                        ? `From ${formatAskingPrice(project.priceFrom)}`
                        : 'Price on enquiry'}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex flex-1 items-center text-sm leading-6 text-slate-600">
              Projects will appear here as developers publish them.
            </p>
          )}
          <CardLink href="/new-developments" tone="blue">
            View developments
          </CardLink>
        </InsightCard>

        {isPreviewMock ? (
          <>
            <InsightCard
              title="Price trend"
              city={city.name}
              icon={TrendingUp}
              tone="amber"
              takeaway="Sample trend for preview — live trend data is not yet available."
            >
              <div className="flex flex-1 flex-col justify-center">
                <svg
                  viewBox="0 0 260 130"
                  className="w-full"
                  role="img"
                  aria-label={`Sample median asking price trend for ${city.name}`}
                >
                  <polyline
                    points={trendPolyline}
                    fill="none"
                    stroke="#d97706"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {trendPoints.map((point, index) => {
                    const cy =
                      trendMax === trendMin
                        ? 60
                        : 100 - ((point.value - trendMin) / (trendMax - trendMin)) * 72;
                    return (
                      <circle
                        key={point.label}
                        cx={16 + index * 76}
                        cy={cy}
                        r="4"
                        fill="#d97706"
                      />
                    );
                  })}
                </svg>
                <div className="flex justify-between text-[11px] font-medium text-slate-500">
                  {trendPoints.map(point => (
                    <span key={point.label}>{point.label}</span>
                  ))}
                </div>
                <p className="mt-2 text-center text-xs font-bold text-amber-950">
                  Median {formatAskingPrice(city.medianAskingPrice)}
                </p>
              </div>
            </InsightCard>

            <InsightCard
              title="Rental supply"
              city={city.name}
              icon={Building2}
              tone="green"
              takeaway="Sample rents for preview — live rental insights are not yet available."
            >
              <ul className="flex flex-1 flex-col justify-center gap-2.5">
                {rentalRows.map(row => (
                  <li
                    key={row.label}
                    className="flex min-h-12 items-center justify-between rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2 text-sm"
                  >
                    <span className="font-medium text-slate-700">{row.label}</span>
                    <span className="font-bold text-emerald-950">
                      {formatCurrency(row.value)}/mo
                    </span>
                  </li>
                ))}
              </ul>
            </InsightCard>
          </>
        ) : null}
      </div>
      <button
        type="button"
        aria-label="Previous insight cards"
        disabled={!canScrollPrev}
        onClick={() => scrollRail(-1)}
        className="absolute -left-1 top-1/2 z-10 flex size-[44px] -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-700 shadow-md transition hover:text-[#2774AE] focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 disabled:pointer-events-none disabled:opacity-40 sm:-left-3"
      >
        <ChevronLeft className="h-5 w-5" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Next insight cards"
        disabled={!canScrollNext}
        onClick={() => scrollRail(1)}
        className="absolute -right-1 top-1/2 z-10 flex size-[44px] -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-700 shadow-md transition hover:text-[#2774AE] focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 disabled:pointer-events-none disabled:opacity-40 sm:-right-3"
      >
        <ChevronRight className="h-5 w-5" aria-hidden="true" />
      </button>
      </div>

      <p className="mt-4 flex max-w-3xl items-start gap-2 text-xs leading-5 text-slate-600">
        <SquareStack className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          {FOOTNOTE}
          {updated ? ` Updated ${updated}.` : ''}
        </span>
      </p>
    </div>
  );
}

function CardSkeletons() {
  return (
    <div role="status" aria-label="Loading property price insights">
      <Skeleton className="h-11 w-full max-w-xl rounded-xl" />
      <div className="-mx-3.5 mt-4 flex gap-3 overflow-hidden px-3.5 sm:mx-0 sm:px-0">
        {[0, 1, 2].map(index => (
          <Skeleton
            key={index}
            className="h-[23rem] w-[15.5rem] shrink-0 rounded-2xl sm:w-[17rem]"
          />
        ))}
      </div>
    </div>
  );
}


export function HomeMarketInsightsSection({
  selectedProvince,
  onProvinceChange,
}: {
  /** The page's shared province. Without it the section keeps its own. */
  selectedProvince?: string;
  onProvinceChange?: (province: string) => void;
} = {}) {
  const [province] = useSharedHomeProvince(selectedProvince, onProvinceChange);
  const provincePlaceId = homeProvincePlaceId(province);
  const { data, isLoading, isError, error, refetch } =
    trpc.homeMarketInsights.getProvinceInsights.useQuery(
      { provincePlaceId: provincePlaceId ?? '' },
      {
        enabled: Boolean(provincePlaceId),
        staleTime: STALE_TIME_MS,
        retry: (failureCount: number, failure: unknown) =>
          isProcedureMissing(failure) ? false : failureCount < 2,
      },
    );
  const previewState = useDevHomepagePreviewState();
  const [selectedRegionId, setSelectedRegionId] = useState('johannesburg');
  const [mapExpanded, setMapExpanded] = useState(false);
  const selectedRegion =
    GAUTENG_MUNICIPALITIES.find(municipality => municipality.id === selectedRegionId) ??
    GAUTENG_MUNICIPALITIES[0];
  const insights =
    previewState === 'populated' || previewState === 'sparse'
      ? mockProvinceInsights(provincePlaceId ?? '', province, previewState === 'sparse')
      : previewState === 'empty'
        ? undefined
        : (data as ProvinceInsights | undefined);
  const cities = useMemo(() => insights?.cities ?? [], [insights]);
  const provinceFigures = insights?.province ?? null;

  // The chip is remembered with its province, so changing province goes back to "All of ...".
  const [choice, setChoice] = useState<{ province: string; key: string } | null>(null);
  const chosenKey = choice && choice.province === province ? choice.key : null;
  const chosenCity = cities.find(city => city.placeId === chosenKey);
  const selected: { city: CityInsight; scope: InsightScope } | undefined = chosenCity
    ? { city: chosenCity, scope: 'city' }
    : provinceFigures
      ? { city: provinceFigures, scope: 'province' }
      : cities[0]
        ? { city: cities[0], scope: 'city' }
        : undefined;
  const missing = isError && isProcedureMissing(error);
  const selectedKey = selected?.scope === 'province' ? ALL_KEY : selected?.city.placeId;



  return (
    <section className="home-section bg-white" aria-labelledby="home-insights-heading">
      <div className="home-section-header max-w-3xl">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#2774AE]">
            Property price insights
          </p>
          <PreviewDataBadge />
        </div>
        <h2
          id="home-insights-heading"
          className="home-section-title mt-2 text-[1.125rem] font-bold text-slate-900 sm:text-xl md:text-[26px]"
        >
          Make smarter property decisions
        </h2>
        <p className="max-w-3xl text-[13px] leading-5 text-slate-600 md:text-sm md:leading-6">
          Compare what homes for sale are asking in {province}, by city, and see where the most
          homes are listed.
        </p>
      </div>


      {selected && cities.length > 0 ? (
        <div className="scrollbar-hide -mx-4 flex justify-start overflow-x-auto px-4 pb-1 pt-1 sm:mx-0 sm:px-0">
          <div role="group" aria-label="City" className="flex flex-nowrap justify-start gap-2">
            {provinceFigures ? (
              <button
                type="button"
                aria-pressed={selected.scope === 'province'}
                aria-label={`All of ${province}`}
                onClick={() => setChoice({ province, key: ALL_KEY })}
                className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-4 py-2 text-[13px] font-semibold transition-colors md:text-sm ${FOCUS_RING} ${
                  selected.scope === 'province'
                    ? 'border-[#2774AE] bg-[#EEF5FB] text-[#1d5a8e]'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-[#2774AE]'
                }`}
              >
                All of {province}
              </button>
            ) : null}
            {cities.map(city => {
              const isSelected = selected.scope === 'city' && selected.city.placeId === city.placeId;
              return (
                <button
                  key={city.placeId}
                  type="button"
                  aria-label={city.name}
                  aria-pressed={isSelected}
                  onClick={() => {
                    setChoice({ province, key: city.placeId });
                    setSelectedRegionId(
                      city.placeId === CITY_GUIDE_PLACE_IDS['pretoria'] ? 'tshwane' : 'johannesburg',
                    );
                  }}
                  className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-4 py-2 text-[13px] font-semibold transition-colors md:text-sm ${FOCUS_RING} ${
                    isSelected
                      ? 'border-[#2774AE] bg-[#EEF5FB] text-[#1d5a8e]'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-[#2774AE]'
                  }`}
                >
                  {city.name}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {mapExpanded ? (
        <div>
          <button
            type="button"
            onClick={() => setMapExpanded(false)}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:border-[#2774AE] hover:text-[#2774AE] ${FOCUS_RING}`}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to insights
          </button>
          <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <div className="rounded-2xl border border-blue-100 bg-blue-50/40 p-4">
              <GautengIntelligenceMap
                selectedId={selectedRegionId}
                onSelect={municipality => {
                  setSelectedRegionId(municipality.id);
                  const placeId = REGION_PLACE_IDS[municipality.id];
                  if (placeId && cities.some(city => city.placeId === placeId)) {
                    setChoice({ province, key: placeId });
                  }
                }}
                className="h-[32rem] w-full sm:h-[36rem]"
                labelledBy="home-insights-heading"
              />
              <p className="mt-3 text-[11px] leading-4 text-slate-500">
                Municipal boundaries: OpenStreetMap contributors, licensed under ODbL 1.0,
                simplified for display. Tap a region to explore it.
              </p>
            </div>
            <RegionIntelligencePanel
              municipality={selectedRegion}
              matchedCity={
                REGION_PLACE_IDS[selectedRegionId]
                  ? cities.find(city => city.placeId === REGION_PLACE_IDS[selectedRegionId])
                  : undefined
              }
              previewState={previewState}
              provincePlaceId={provincePlaceId}
            />
          </div>
        </div>
      ) : isLoading && previewState === 'live' ? (
        <CardSkeletons />
      ) : isError && !missing && previewState === 'live' ? (
        <div
          className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-7 text-center"
          role="alert"
        >
          <p className="font-semibold text-slate-900">
            Property price insights could not be loaded.
          </p>
          <Button className="mt-3" variant="outline" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : !selected ? (
        <SectionEmptyState
          icon={BarChart3}
          message={`Market insights for ${province} will appear here as more homes are listed.`}
          action={{ label: 'Explore areas', href: '/south-africa' }}
        />
      ) : (
        <div>
          <CityCards
            city={selected.city}
            scope={selected.scope}
            cities={cities}
            provinceName={province}
            provincePlaceId={provincePlaceId}
            onSelectCity={placeId => setChoice({ province, key: placeId })}
            onSelectProvince={() => setChoice({ province, key: ALL_KEY })}
            selectedRegionId={selectedRegionId}
            selectedRegion={selectedRegion}
            onSelectRegion={(municipality, expand) => {
              setSelectedRegionId(municipality.id);
              const placeId = REGION_PLACE_IDS[municipality.id];
              if (placeId && cities.some(city => city.placeId === placeId)) {
                setChoice({ province, key: placeId });
              }
              if (expand) setMapExpanded(true);
            }}
            onExpandMap={() => setMapExpanded(true)}
            previewState={previewState}
          />
        </div>
      )}
    </section>
  );
}
