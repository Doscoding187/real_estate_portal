import { useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useLocation, useSearch } from 'wouter';
import { toast } from 'sonner';
import {
  ArrowRight,
  BriefcaseBusiness,
  Building,
  Building2,
  Check,
  ChevronRight,
  Handshake,
  Home,
  KeyRound,
  MapPin,
  Search,
  Tag,
  TrendingUp,
  Warehouse,
  X,
} from 'lucide-react';
import { ListingNavbar } from '@/components/ListingNavbar';
import { SimpleHomeListingCard } from '@/components/SimpleHomeListingCard';
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from '@/components/ui/carousel';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  CanonicalPlaceSelector,
  type CanonicalPlaceSelection,
} from '@/components/location/CanonicalPlaceSelector';
import { trpc } from '@/lib/trpc';
import { developerDiscoveryHref } from '@shared/developerDiscovery';
import {
  buildDeveloperDiscoveryQuery,
  collectSpecializationFacets,
  DEVELOPER_SECTOR_OPTIONS,
  matchesDeveloperPreview,
  normalizeDeveloperFocusValue,
  parseDeveloperDiscoveryQuery,
  sectorLabel,
  type DeveloperDiscoveryState,
  type DeveloperSector,
  type DeveloperSort,
} from '@/lib/developerDiscovery';
import {
  PreviewDataBadge,
  useDevHomepagePreviewState,
} from '@/pages/home/devHomepagePreview';
import {
  DEV_PREVIEW_DIRECTORY_PUBLISHERS,
  DEV_PREVIEW_NEW_DEVELOPMENTS,
} from '@/pages/home/devHomepagePreviewData';
import { HOME_PROVINCE_OPTIONS, homeProvincePlaceId } from '@/lib/homeProvinceOptions';
import { useSavedDevelopments } from '@/lib/savedDevelopments';
import {
  developmentClassificationBadge,
  developmentFactRows,
  developmentPriceLabel,
  type DevelopmentRailProject,
} from '@/sections/home/useDevelopmentRailQuery';
import { PROPERTY_FACT_ICONS } from '@/components/icons/propertyFactIcons';
import { ResearchGuidesSection } from '@/sections/home/ResearchGuidesSection';
import { toAbsoluteUrl } from '@/lib/seo/structuredData';

const PAGE_SIZE = 24;
const NEW_TO_WINDOW_DAYS = 90;

type DirectoryProfile = {
  id: number;
  slug: string;
  brandName: string;
  logoUrl: string | null;
  headOfficeLocation?: string | null;
  about?: string | null;
  propertyFocus?: unknown;
  demonstratedSectors?: string[];
  developmentCount?: number;
  createdAt?: string | null;
};

const SECTOR_TILES: Array<{
  sector: DeveloperSector;
  label: string;
  sublabel: string;
  image: string;
}> = [
  {
    sector: 'residential',
    label: 'Residential',
    sublabel: 'Homes, apartments and estates',
    image: '/properties/property-detail-preview-v1/hero-exterior.webp',
  },
  {
    sector: 'commercial',
    label: 'Commercial',
    sublabel: 'Offices and workspaces',
    image: '/properties/OSNX9i1Pc92d.jpg',
  },
  {
    sector: 'industrial',
    label: 'Industrial',
    sublabel: 'Warehouses and logistics',
    image: '/properties/cb6IeI4pBCAG.jpg',
  },
  {
    sector: 'commercial',
    label: 'Retail',
    sublabel: 'Shopping centres and precincts',
    image: '/properties/40O7UI0lbxUn.jpg',
  },
  {
    sector: 'mixed_use',
    label: 'Mixed-use',
    sublabel: 'Integrated precincts',
    image: '/properties/ZcWGSahwTdDK.jpg',
  },
  {
    sector: 'land',
    label: 'Land development',
    sublabel: 'Serviced stands and communities',
    image: '/properties/property-detail-preview-v1/pool-garden.webp',
  },
];

function initialsOf(name: string): string {
  return name
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(word => word[0]?.toUpperCase())
    .join('');
}

function scrollToId(id: string) {
  window.setTimeout(() => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 60);
}

export default function DeveloperDirectoryPage() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const parsed = useMemo(() => parseDeveloperDiscoveryQuery(search), [search]);
  const previewState = useDevHomepagePreviewState();
  const isPreview = previewState === 'populated' || previewState === 'sparse';
  const savedDevelopments = useSavedDevelopments();

  const [placeSelection, setPlaceSelection] = useState<CanonicalPlaceSelection | null>(null);
  const [searchInput, setSearchInput] = useState(parsed.search);
  const [expandedIntent, setExpandedIntent] = useState<string | null>(null);
  const [showcaseIndex, setShowcaseIndex] = useState(0);
  const [showcaseHovered, setShowcaseHovered] = useState(false);

  // Showcase auto-rotation (preview fixtures): advances every 5s, pauses on
  // hover/focus and restarts its timer after manual navigation.
  useEffect(() => {
    if (!isPreview || showcaseHovered) return;
    const timer = window.setInterval(() => {
      setShowcaseIndex(current => (current + 1) % 3);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isPreview, showcaseHovered, showcaseIndex]);
  const [showFullFinder, setShowFullFinder] = useState(false);
  const [selectedProvince, setSelectedProvince] = useState('Gauteng');
  const lastWrittenSearch = useRef(parsed.search);

  const updateState = (partial: Partial<DeveloperDiscoveryState>) => {
    const next: DeveloperDiscoveryState = { ...parsed, ...partial, page: partial.page ?? 0 };
    setLocation(`/developers${buildDeveloperDiscoveryQuery(next)}`, { replace: true });
  };

  useEffect(() => {
    if (!parsed.canonicalPlaceId) setPlaceSelection(null);
  }, [parsed.canonicalPlaceId]);

  // URL is the authority: external changes re-apply without fighting write-back.
  useEffect(() => {
    if (parsed.search !== lastWrittenSearch.current) {
      setSearchInput(parsed.search);
      lastWrittenSearch.current = parsed.search;
    }
  }, [parsed.search]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      const trimmed = searchInput.trim();
      if (trimmed !== parsed.search) {
        lastWrittenSearch.current = trimmed;
        updateState({ search: trimmed, page: 0 });
      }
    }, 300);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  const resultsMode = parsed.resultsMode;
  const landingQuery = trpc.cataloguePublisher.listPublishers.useQuery(
    {
      search: parsed.search || undefined,
      canonicalPlaceId: parsed.canonicalPlaceId,
      sector: parsed.sector,
      specialization: parsed.specialization,
      sort: parsed.sort,
      limit: 5,
    },
    { enabled: !resultsMode && !parsed.invalidPlace && previewState === 'live', retry: false },
  );
  const resultsQuery = trpc.cataloguePublisher.listPublishers.useQuery(
    {
      search: parsed.search || undefined,
      canonicalPlaceId: parsed.canonicalPlaceId,
      sector: parsed.sector,
      specialization: parsed.specialization,
      sort: parsed.sort,
      limit: PAGE_SIZE + 1,
      offset: parsed.page * PAGE_SIZE,
    },
    { enabled: resultsMode && !parsed.invalidPlace && previewState === 'live', retry: false },
  );
  const facetsQuery = trpc.cataloguePublisher.listPublishers.useQuery(
    { canonicalPlaceId: parsed.canonicalPlaceId, sort: 'recent', limit: 100 },
    {
      enabled: !parsed.invalidPlace && previewState === 'live',
      retry: false,
      staleTime: 300_000,
    },
  );
  const projectsQuery = trpc.properties.searchDevelopments.useQuery(
    {
      canonicalPlaceId: homeProvincePlaceId(selectedProvince),
      developmentType: 'residential',
      transactionType: 'for_sale',
      sortOption: 'date_desc',
      includeUnitSize: true,
      page: 0,
      pageSize: 10,
    },
    { enabled: !resultsMode && previewState === 'live', retry: false },
  );
  const mixedProjectsQuery = trpc.properties.searchDevelopments.useQuery(
    {
      canonicalPlaceId: homeProvincePlaceId(selectedProvince),
      developmentType: 'mixed_use',
      transactionType: 'for_sale',
      sortOption: 'date_desc',
      includeUnitSize: true,
      page: 0,
      pageSize: 10,
    },
    { enabled: !resultsMode && previewState === 'live', retry: false },
  );

  const facets = useMemo(
    () => collectSpecializationFacets(facetsQuery.data ?? []),
    [facetsQuery.data],
  );

  const previewProfiles = useMemo<DirectoryProfile[]>(() => {
    if (!isPreview) return [];
    const all = DEV_PREVIEW_DIRECTORY_PUBLISHERS.filter(publisher =>
      matchesDeveloperPreview(publisher, parsed),
    );
    return previewState === 'sparse' ? all.slice(0, 2) : all;
  }, [isPreview, parsed, previewState]);

  const previewProjects = useMemo<DevelopmentRailProject[]>(() => {
    if (!isPreview) return [];
    const samples = previewState === 'sparse' ? DEV_PREVIEW_NEW_DEVELOPMENTS.slice(0, 2) : DEV_PREVIEW_NEW_DEVELOPMENTS;
    const residentialImages = [
      '/properties/property-detail-preview-v1/hero-exterior.webp',
      '/properties/property-detail-preview-v1/pool-garden.webp',
      '/properties/ZcWGSahwTdDK.jpg',
    ];
    return samples.map((sample, index) => ({
      id: -(index + 1),
      name: sample.name,
      canonicalRoute: '/new-developments',
      // Residential-only curated imagery: preview samples must never show
      // office/commercial towers as residential developments.
      images: [residentialImages[index % residentialImages.length]],
      locationLabels: [sample.locationLabel],
      priceFrom: sample.priceFrom,
      priceTo: sample.priceFrom,
      bedroomRange: { min: null, max: null },
      highlights: [],
      unitTypes: [],
    }));
  }, [isPreview, previewState]);

  const previewMixedProjects = useMemo<DevelopmentRailProject[]>(() => {
    if (!isPreview) return [];
    const sample: DevelopmentRailProject[] = [
      {
        id: -201,
        name: 'Sample Junction Precinct',
        canonicalRoute: '/new-developments',
        images: ['/properties/ZcWGSahwTdDK.jpg'],
        locationLabels: ['Johannesburg'],
        priceFrom: 1_150_000,
        priceTo: 2_600_000,
        bedroomRange: { min: 1, max: 3 },
        highlights: [],
        unitTypes: [
          { structuralType: 'apartment', bedrooms: 1, priceFrom: 1_150_000, availabilityState: 'available' },
          { structuralType: 'townhouse', bedrooms: 3, priceFrom: 2_600_000, availabilityState: 'available' },
        ],
      },
      {
        id: -202,
        name: 'Sample Rivers Edge Quarter',
        canonicalRoute: '/new-developments',
        images: ['/properties/property-detail-preview-v1/arrival-exterior.webp'],
        locationLabels: ['Cape Town'],
        priceFrom: 1_400_000,
        priceTo: 3_100_000,
        bedroomRange: { min: 2, max: 4 },
        highlights: [],
        unitTypes: [
          { structuralType: 'freestanding-house', bedrooms: 4, priceFrom: 3_100_000, availabilityState: 'available' },
          { structuralType: 'apartment', bedrooms: 2, priceFrom: 1_400_000, availabilityState: 'available' },
        ],
      },
    ];
    return previewState === 'sparse' ? sample.slice(0, 1) : sample;
  }, [isPreview, previewState]);

  const mixedProjectCards: DevelopmentRailProject[] = isPreview
    ? previewMixedProjects
    : ((mixedProjectsQuery.data?.items ?? []) as DevelopmentRailProject[]);

  const newToProfiles = useMemo<DirectoryProfile[]>(() => {
    const source: DirectoryProfile[] = isPreview
      ? DEV_PREVIEW_DIRECTORY_PUBLISHERS
      : ((facetsQuery.data ?? []) as DirectoryProfile[]);
    const cutoff = Date.now() - NEW_TO_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    return source
      .filter(profile => {
        const created = profile.createdAt ? Date.parse(profile.createdAt) : NaN;
        return Number.isFinite(created) && created >= cutoff;
      })
      .slice(0, 4);
  }, [facetsQuery.data, isPreview]);

  const hasActiveFilters = Boolean(parsed.search || parsed.sector || parsed.specialization);

  const clearSearch = () => {
    setSearchInput('');
    lastWrittenSearch.current = '';
    updateState({
      search: '',
      sector: undefined,
      specialization: undefined,
      sort: 'relevant',
      page: 0,
    });
  };

  const changePlace = (selection: CanonicalPlaceSelection | null) => {
    setPlaceSelection(selection);
    updateState({ canonicalPlaceId: selection?.canonicalPlaceId, page: 0 });
  };
  const clearPlace = () => {
    setPlaceSelection(null);
    updateState({ canonicalPlaceId: undefined, page: 0 });
  };
  const applyAndScroll = (partial: Partial<DeveloperDiscoveryState>) => {
    updateState({ ...partial, page: 0 });
    scrollToId('discover');
  };

  const finderForm = (
    <div className="flex flex-col rounded-2xl border border-[#DCE6F0] bg-white shadow-sm xl:flex-row xl:items-stretch xl:divide-x xl:divide-slate-200">
      <div className="min-w-0 flex-[1.35] px-4 py-2.5 [&>div>label]:mb-1 [&>div>label]:text-xs [&>div>label]:font-semibold [&>div>label]:text-slate-700 [&_input]:min-h-[44px] [&_input]:border-0 [&_input]:bg-transparent [&_input]:px-0 [&_input]:shadow-none [&_p]:hidden">
        <CanonicalPlaceSelector
          value={placeSelection}
          onChange={changePlace}
          purpose="search"
          label="Where are you looking?"
          placeholder="All operating areas"
        />
        {parsed.canonicalPlaceId && !placeSelection && !parsed.invalidPlace ? (
          <Button type="button" variant="ghost" size="sm" onClick={clearPlace}>
            Clear selected Place
          </Button>
        ) : null}
      </div>
      <div className="border-t border-slate-200 px-4 py-2.5 xl:flex-[1.05] xl:border-t-0">
        <label htmlFor="developer-sector" className="mb-1 block text-xs font-semibold text-slate-700">
          Development sector
        </label>
        <select
          id="developer-sector"
          value={parsed.sector ?? ''}
          onChange={event =>
            updateState({
              sector: (event.target.value || undefined) as DeveloperSector | undefined,
              page: 0,
            })
          }
          className="min-h-[44px] w-full rounded-md border-0 bg-transparent px-1 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-[#005CA8]/40"
        >
          <option value="">All sectors</option>
          {DEVELOPER_SECTOR_OPTIONS.map(option => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <div className="border-t border-slate-200 px-4 py-2.5 xl:flex-[1.15] xl:border-t-0">
        <label htmlFor="developer-specialization" className="mb-1 block text-xs font-semibold text-slate-700">
          Specialisation (optional)
        </label>
        <select
          id="developer-specialization"
          value={parsed.specialization ?? ''}
          onChange={event =>
            updateState({ specialization: event.target.value || undefined, page: 0 })
          }
          className="min-h-[44px] w-full rounded-md border-0 bg-transparent px-1 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-[#005CA8]/40"
        >
          <option value="">Any specialisation</option>
          {parsed.specialization &&
          !facets.some(facet => facet.value === parsed.specialization) ? (
            <option value={parsed.specialization}>{parsed.specialization}</option>
          ) : null}
          {facets.map(facet => (
            <option key={facet.value} value={facet.value}>
              {facet.label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-center border-t border-slate-200 p-2 xl:border-t-0">
        <Button
          type="button"
          className="min-h-[48px] w-full bg-[#005CA8] px-6 hover:bg-[#004e8f] xl:w-auto"
          onClick={() => scrollToId('discover')}
        >
          <Search className="mr-2 h-4 w-4" aria-hidden="true" />
          Find developers
        </Button>
      </div>
    </div>
  );

  const finderStacked = (
    <div className="space-y-4">
      <div className="[&_input]:min-h-[44px] [&_input]:rounded-lg [&_input]:border [&_input]:border-slate-300 [&_input]:shadow-sm [&_input]:bg-white [&_p]:hidden">
        <CanonicalPlaceSelector
          value={placeSelection}
          onChange={changePlace}
          purpose="search"
          label="Where are you looking?"
          placeholder="All operating areas"
        />
        {parsed.canonicalPlaceId && !placeSelection && !parsed.invalidPlace ? (
          <Button type="button" variant="ghost" size="sm" onClick={clearPlace}>
            Clear selected Place
          </Button>
        ) : null}
      </div>
      <div>
        <label htmlFor="developer-sector" className="mb-1.5 block text-xs font-semibold text-slate-700">
          Development sector
        </label>
        <select
          id="developer-sector"
          value={parsed.sector ?? ''}
          onChange={event =>
            updateState({
              sector: (event.target.value || undefined) as DeveloperSector | undefined,
              page: 0,
            })
          }
          className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800"
        >
          <option value="">All sectors</option>
          {DEVELOPER_SECTOR_OPTIONS.map(option => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="developer-specialization" className="mb-1.5 block text-xs font-semibold text-slate-700">
          Specialisation (optional)
        </label>
        <select
          id="developer-specialization"
          value={parsed.specialization ?? ''}
          onChange={event =>
            updateState({ specialization: event.target.value || undefined, page: 0 })
          }
          className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800"
        >
          <option value="">Any specialisation</option>
          {parsed.specialization &&
          !facets.some(facet => facet.value === parsed.specialization) ? (
            <option value={parsed.specialization}>{parsed.specialization}</option>
          ) : null}
          {facets.map(facet => (
            <option key={facet.value} value={facet.value}>
              {facet.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="developer-name-search" className="mb-1.5 block text-xs font-semibold text-slate-700">
          Developer name
        </label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500"
            aria-hidden="true"
          />
          <Input
            id="developer-name-search"
            placeholder="Search by name"
            maxLength={200}
            value={searchInput}
            onChange={event => setSearchInput(event.target.value)}
            className="min-h-[44px] border-slate-300 bg-white pl-9 text-slate-900 placeholder:text-slate-500"
          />
        </div>
      </div>
      <div>
        <label htmlFor="developer-sort" className="mb-1.5 block text-xs font-semibold text-slate-700">
          Sort by
        </label>
        <select
          id="developer-sort"
          value={parsed.sort}
          onChange={event => updateState({ sort: event.target.value as DeveloperSort, page: 0 })}
          className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800"
        >
          <option value="relevant">Relevant</option>
          <option value="name">Name A–Z</option>
          <option value="recent">Most recent</option>
        </select>
      </div>
    </div>
  );

  const renderCompanyCard = (profile: DirectoryProfile) => {
    const href = developerDiscoveryHref(`/developer/${profile.slug}`, parsed.canonicalPlaceId);
    const demonstrated = profile.demonstratedSectors ?? [];
    const demonstratedSet = new Set(demonstrated.map(sector => normalizeDeveloperFocusValue(sector)));
    const declaredSectors = (
      Array.isArray(profile.propertyFocus) ? profile.propertyFocus : []
    ).filter(
      (value): value is string =>
        typeof value === 'string' &&
        DEVELOPER_SECTOR_OPTIONS.some(option => option.value === normalizeDeveloperFocusValue(value)) &&
        !demonstratedSet.has(normalizeDeveloperFocusValue(value)),
    );
    const specialisations = (
      Array.isArray(profile.propertyFocus) ? profile.propertyFocus : []
    ).filter(
      (value): value is string =>
        typeof value === 'string' &&
        !DEVELOPER_SECTOR_OPTIONS.some(option => option.value === normalizeDeveloperFocusValue(value)),
    );
    const count = profile.developmentCount ?? 0;
    return (
      <div
        key={profile.id}
        className="flex h-full flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-[#005CA8]/40 hover:shadow-md"
        data-testid="developer-company-card"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
            {profile.logoUrl ? (
              <img
                src={profile.logoUrl}
                alt={`${profile.brandName} logo`}
                className="h-full w-full object-contain p-1"
              />
            ) : (
              <span className="text-base font-bold text-[#005CA8]" aria-hidden="true">
                {initialsOf(profile.brandName) || '?'}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <h3 className="line-clamp-2 text-[15px] font-bold leading-snug text-slate-900">
              <Link href={href} className="hover:text-[#005CA8] hover:underline">
                {profile.brandName}
              </Link>
            </h3>
            <p className="text-xs text-slate-500">Property developer</p>
          </div>
        </div>
        {(demonstrated.length > 0 || declaredSectors.length > 0) && (
          <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Development sectors">
            {demonstrated.map(sector => (
              <Badge key={sector} className="border-0 bg-[#005CA8] text-[11px] text-white hover:bg-[#005CA8]">
                {sectorLabel(sector)}
              </Badge>
            ))}
            {declaredSectors.map(sector => (
              <Badge
                key={sector}
                variant="outline"
                className="border-slate-300 text-[11px] text-slate-600"
              >
                {sectorLabel(normalizeDeveloperFocusValue(sector))}
              </Badge>
            ))}
          </div>
        )}
        {specialisations.length > 0 && (
          <p className="mt-2 text-xs capitalize text-slate-600">
            {specialisations.slice(0, 3).join(' · ')}
          </p>
        )}
        <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-600">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          <span>
            {profile.headOfficeLocation ? `Head office: ${profile.headOfficeLocation}` : 'South Africa'}
            {parsed.canonicalPlaceId && count > 0 ? ' · projects in selected area' : ''}
          </span>
        </p>
        <p className="mt-2 text-xs font-medium text-slate-500">
          {count > 0
            ? `${count} published ${count === 1 ? 'project' : 'projects'} on Property Listify`
            : 'No published projects yet'}
        </p>
        <div className="mt-auto pt-4">
          <Link
            href={href}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md text-sm font-semibold text-[#005CA8] hover:underline"
          >
            View developer <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    );
  };

  const facetChips = facets.length > 0 && (
    <div className="flex flex-wrap items-center gap-2" aria-label="Specialisations">
      <span className="text-sm font-semibold text-slate-700">Specialisations:</span>
      {facets.map(facet => (
        <button
          key={facet.value}
          type="button"
          aria-pressed={parsed.specialization === facet.value}
          onClick={() =>
            updateState({
              specialization: parsed.specialization === facet.value ? undefined : facet.value,
              page: 0,
            })
          }
          className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] ${
            parsed.specialization === facet.value
              ? 'border-[#005CA8] bg-[#005CA8] text-white'
              : 'border-slate-300 bg-white text-slate-700 hover:border-[#005CA8]/50'
          }`}
        >
                {facet.label}
        </button>
      ))}
    </div>
  );

  const appliedChips = hasActiveFilters && (
    <div className="flex flex-wrap items-center gap-2" aria-label="Active filters">
      <span className="text-sm font-semibold text-slate-700">Filters:</span>
      {parsed.sector && (
        <button
          type="button"
          onClick={() => updateState({ sector: undefined, page: 0 })}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#EAF3FA] px-3 text-xs font-semibold text-[#005CA8]"
          aria-label={`Remove ${sectorLabel(parsed.sector)} sector filter`}
        >
          {sectorLabel(parsed.sector)} <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      {parsed.specialization && (
        <button
          type="button"
          onClick={() => updateState({ specialization: undefined, page: 0 })}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#EAF3FA] px-3 text-xs font-semibold text-[#005CA8]"
          aria-label={`Remove ${parsed.specialization} specialisation filter`}
        >
          {parsed.specialization} <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      {parsed.search && (
        <button
          type="button"
          onClick={() => {
            setSearchInput('');
            lastWrittenSearch.current = '';
            updateState({ search: '', page: 0 });
          }}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#EAF3FA] px-3 text-xs font-semibold text-[#005CA8]"
          aria-label="Remove name search filter"
        >
          “{parsed.search}” <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        onClick={clearSearch}
        className="inline-flex min-h-[36px] items-center rounded-full text-xs font-bold text-[#005CA8] hover:underline"
      >
        Clear search
      </button>
    </div>
  );

  const resultsHeading = parsed.sector
    ? `${sectorLabel(parsed.sector)} developers${parsed.canonicalPlaceId ? ' in the selected area' : ''}`
    : parsed.canonicalPlaceId
      ? 'Developers in the selected area'
      : 'Discover property developers';

  const renderStateBlock = (opts: {
    isError: boolean;
    isPending: boolean;
    profiles: DirectoryProfile[];
    onRetry: () => void;
  }) => {
    if (parsed.invalidPlace) {
      return (
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center">
          <h3 className="font-semibold text-slate-900">Choose an area</h3>
          <p className="mt-2 text-sm text-slate-600">
            This location link is not valid. Select an area above to continue.
          </p>
        </div>
      );
    }
    if (opts.isError && !isPreview) {
      return (
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center">
          <h3 className="font-semibold text-slate-900">Developer directory could not be loaded</h3>
          <p className="mt-2 text-sm text-slate-600">Your filters are still here. Please try again.</p>
          <Button variant="outline" onClick={opts.onRetry} className="mt-4 min-h-[44px] bg-white">
            Try again
          </Button>
        </div>
      );
    }
    if (opts.isPending) {
      return (
        <div role="status" aria-label="Loading developer profiles">
          <p className="mb-4 text-sm text-slate-600">Finding developers…</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map(index => (
              <Skeleton key={index} className="h-56 rounded-xl" />
            ))}
          </div>
        </div>
      );
    }
    if (!opts.profiles.length) {
      return (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white px-5 py-10 text-center">
          <Building2 className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
          <h3 className="mt-3 text-lg font-semibold text-slate-900">No matching developers found</h3>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
            {parsed.canonicalPlaceId
              ? 'There are no matching developer profiles with projects in this area. You can choose another area or clear your filters.'
              : 'Try another name, sector or specialisation, or clear the filters.'}
          </p>
          <Button variant="outline" onClick={clearSearch} className="mt-4 min-h-[44px]">
            Clear search
          </Button>
        </div>
      );
    }
    return (
      <div
        className={
          resultsMode
            ? 'grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-3'
            : 'grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-4'
        }
      >
        {opts.profiles.map(renderCompanyCard)}
      </div>
    );
  };

  const landingProfiles: DirectoryProfile[] = isPreview
    ? previewProfiles.slice(0, 4)
    : ((landingQuery.data?.slice(0, 4) ?? []) as DirectoryProfile[]);
  const landingHasMore = isPreview
    ? previewProfiles.length > 4
    : (landingQuery.data?.length ?? 0) > 4;
  const resultsProfiles: DirectoryProfile[] = isPreview
    ? previewProfiles
    : ((resultsQuery.data?.slice(0, PAGE_SIZE) ?? []) as DirectoryProfile[]);
  const resultsHasMore = isPreview ? false : (resultsQuery.data?.length ?? 0) > PAGE_SIZE;

  const projectCards: DevelopmentRailProject[] = isPreview
    ? previewProjects
    : ((projectsQuery.data?.items ?? []) as DevelopmentRailProject[]);

  const renderProjectCard = (item: DevelopmentRailProject) => {
    const badge = developmentClassificationBadge(item);
    const previewConfig = isPreview
      ? DEV_PREVIEW_NEW_DEVELOPMENTS.find(s => s.name === item.name)?.configLabel
      : undefined;
    const factRows =
      isPreview && !(item.unitTypes?.length ?? 0)
        ? [[], previewConfig ? [{ key: 'preview-config', icon: PROPERTY_FACT_ICONS.bedrooms, label: previewConfig }] : []]
        : developmentFactRows(item);
    return (
      <div className="relative h-full">
        <SimpleHomeListingCard
          id={String(item.id)}
          title={item.name}
          city=""
          locationLabel={item.locationLabels.join(', ')}
          image={item.images[0] ?? ''}
          href={item.canonicalRoute}
          price={item.priceFrom}
          priceRangeLabel={developmentPriceLabel(item)}
          titleFirst
          factRows={factRows}
          listingType="sale"
          badgeLabel={badge?.label ?? 'New development'}
          badgeIcon={badge?.icon}
          isSaved={savedDevelopments.isSaved(String(item.id))}
          favoriteLabel={{
            save: `Save ${item.name}`,
            remove: `Remove ${item.name} from saved`,
          }}
          onFavoriteClick={() => {
            if (isPreview) {
              toast.info('Preview data: saving is disabled in preview.');
              return;
            }
            const { saved: nowSaved, persisted } = savedDevelopments.toggle({
              developmentId: String(item.id),
              href: item.canonicalRoute,
              title: item.name,
              location: item.locationLabels.join(', '),
              image: item.images[0] ?? '',
            });
            if (!persisted) {
              toast.error('Could not save this on your device. Your browser blocked storage.');
              return;
            }
            toast.success(
              nowSaved ? 'Development saved on this device.' : 'Development removed from saved.',
            );
          }}
        />
      </div>
    );
  };

  const renderLaunchesCarousel = (items: DevelopmentRailProject[], label: string) => (
    <div className="group/rail relative mt-4 w-full" data-testid="directory-projects-carousel">
      <Carousel
        opts={{ align: 'start', loop: items.length > 4 }}
        className="w-full"
        aria-label={label}
      >
        <CarouselContent className="-ml-3.5 justify-start pb-2">
          {items.map(item => (
            <CarouselItem
              key={item.id}
              className="basis-[77%] pl-3.5 sm:basis-[64%] md:basis-1/2 lg:basis-1/4"
            >
              {renderProjectCard(item)}
            </CarouselItem>
          ))}
        </CarouselContent>
        <CarouselPrevious className="hidden size-10 border-slate-200 bg-white opacity-0 shadow-md transition-opacity duration-200 focus-visible:opacity-100 group-focus-within/rail:opacity-100 group-hover/rail:opacity-100 disabled:invisible lg:-left-12 lg:inline-flex" />
        <CarouselNext className="hidden size-10 border-slate-200 bg-white opacity-0 shadow-md transition-opacity duration-200 focus-visible:opacity-100 group-focus-within/rail:opacity-100 group-hover/rail:opacity-100 disabled:invisible lg:-right-12 lg:inline-flex" />
      </Carousel>
    </div>
  );

  const intentions: Array<{
    icon: typeof Home;
    title: string;
    sublabel: string;
    onSelect?: () => void;
    href?: string;
  }> = [
    {
      icon: KeyRound,
      title: 'Buy my first home',
      sublabel: 'Affordable new homes and guidance',
      onSelect: () => applyAndScroll({ sector: 'residential' }),
    },
    { icon: Home, title: 'Find my next home', sublabel: 'Latest residential launches', href: '#latest-projects' },
    { icon: TrendingUp, title: 'Explore investments', sublabel: 'New residential opportunities', href: '#latest-projects' },
    {
      icon: BriefcaseBusiness,
      title: 'Find business space',
      sublabel: 'Commercial and industrial developers',
      onSelect: () => applyAndScroll({ sector: 'commercial' }),
    },
    { icon: MapPin, title: 'Explore growth areas', sublabel: 'Find developers by province', href: '#locations' },
    {
      icon: Handshake,
      title: 'Find a development partner',
      sublabel: 'Browse companies across sectors',
      onSelect: () => applyAndScroll({ sector: undefined, specialization: undefined }),
    },
  ];

  return (
    <div className="min-h-screen overflow-x-clip bg-white">
      <Helmet>
        <title>Property Developers in South Africa | Property Listify</title>
        <meta
          name="description"
          content="Meet the companies building South Africa. Discover property developers by location, sector and specialisation, across residential, commercial, industrial, retail, mixed-use and land development."
        />
        <link rel="canonical" href={toAbsoluteUrl('/developers')} />
      </Helmet>
      <ListingNavbar />
      {resultsMode ? (
        <main className="bg-white">
          <div className="border-b border-slate-200 bg-[#F4F9FD]">
            <div className="container pb-8 pt-24 lg:pt-20">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => updateState({ resultsMode: false })}
                  className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#005CA8] hover:underline"
                >
                  ← Back to Discovery
                </button>
                <button
                  type="button"
                  aria-expanded={showFullFinder}
                  onClick={() => setShowFullFinder(open => !open)}
                  className="inline-flex min-h-[44px] items-center rounded-md border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8] lg:hidden"
                >
                  <Search className="mr-2 h-4 w-4" aria-hidden="true" />
                  {showFullFinder ? 'Hide search' : 'Edit search'}
                </button>
              </div>
              <h1 className="mt-2 text-2xl font-bold text-[#10223E] md:text-3xl">{resultsHeading}</h1>
              <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm leading-6 text-[#475569]">
                <span>
                  Eligible developer companies{parsed.sector ? ` with ${sectorLabel(parsed.sector).toLowerCase()} expertise` : ''}
                  {parsed.canonicalPlaceId ? ' with published projects in the selected area' : ''}.
                </span>
                <PreviewDataBadge />
              </p>
            </div>
          </div>
          <div className="container py-8">
            <div className="grid gap-8 lg:grid-cols-[280px_minmax(0,1fr)]">
              <aside
                aria-label="Developer search filters"
                className={`${showFullFinder ? 'block' : 'hidden'} lg:block`}
              >
                <div className="space-y-5 rounded-2xl border border-[#DCE6F0] bg-[#F7FBFE] p-4 lg:sticky lg:top-24">
                  <h2 className="text-base font-bold text-[#10223E]">Refine search</h2>
                  {finderStacked}
                  {facetChips}
                </div>
              </aside>
              <div className="min-w-0 space-y-5">
            {appliedChips}
            {renderStateBlock({
              isError: resultsQuery.isError,
              isPending:
                resultsQuery.isLoading ||
                resultsQuery.isFetching ||
                searchInput.trim() !== parsed.search,
              profiles: resultsProfiles,
              onRetry: () => void resultsQuery.refetch(),
            })}
            {!parsed.invalidPlace && !resultsQuery.isError && (parsed.page > 0 || resultsHasMore) && (
              <nav aria-label="Developer directory pages" className="flex flex-wrap items-center justify-between gap-3">
                <Button
                  variant="outline"
                  disabled={parsed.page === 0}
                  onClick={() => updateState({ page: Math.max(0, parsed.page - 1) })}
                  className="min-h-[44px]"
                >
                  Previous developers
                </Button>
                <span className="text-sm text-slate-600">Page {parsed.page + 1}</span>
                <Button
                  variant="outline"
                  disabled={!resultsHasMore}
                  onClick={() => updateState({ page: parsed.page + 1 })}
                  className="min-h-[44px]"
                >
                  Next developers
                </Button>
              </nav>
            )}
              </div>
            </div>
          </div>
        </main>
      ) : (
        <main>
          {/* Section 1: Hero + finder */}
          <section className="overflow-hidden bg-[linear-gradient(180deg,#EAF3FA_0%,#F7FBFE_100%)] pt-24 lg:pt-20">
            <div className="container">
              <div className="grid items-center gap-8 pb-8 pt-2 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:pb-10 lg:pt-6">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#005CA8] md:text-[13px]">
                    Property professionals / Developers
                  </p>
                  <h1 className="mt-3 text-[28px] font-bold leading-[1.12] tracking-[-0.025em] text-[#10223E] sm:text-[32px] md:text-[36px] lg:text-[clamp(1.875rem,3vw,2.6rem)]">
                    Meet the companies building South Africa.
                  </h1>
                  <p className="mt-3 max-w-[560px] text-sm leading-[1.6] text-[#475569] md:text-base">
                    Discover the companies, projects and places shaping South Africa's built
                    environment, property developers by where they operate and what they build,
                    from residential communities to business and industrial spaces.
                  </p>
                </div>
                <div className="grid h-48 grid-cols-3 gap-2 sm:h-56 lg:h-[380px]" aria-hidden="true">
                  <figure className="relative overflow-hidden rounded-xl">
                    <img
                      src="/properties/property-detail-preview-v1/hero-exterior.webp"
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                    <figcaption className="absolute bottom-2 left-2 rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-bold text-[#10223E]">
                      Residential
                    </figcaption>
                  </figure>
                  <figure className="relative overflow-hidden rounded-xl">
                    <img
                      src="/properties/OSNX9i1Pc92d.jpg"
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                    <figcaption className="absolute bottom-2 left-2 rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-bold text-[#10223E]">
                      Commercial
                    </figcaption>
                  </figure>
                  <figure className="relative overflow-hidden rounded-xl">
                    <img
                      src="/properties/cb6IeI4pBCAG.jpg"
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                    <figcaption className="absolute bottom-2 left-2 rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-bold text-[#10223E]">
                      Industrial
                    </figcaption>
                  </figure>
                </div>
              </div>
              {finderForm}
              <div className="mt-3 flex flex-wrap items-center gap-2" aria-label="Quick discoveries">
                <span className="text-xs font-semibold text-[#475569]">Quick discoveries:</span>
                {[
                  { label: 'Gauteng', place: 'Gauteng' },
                  { label: 'Western Cape', place: 'Western Cape' },
                  { label: 'KwaZulu-Natal', place: 'KwaZulu-Natal' },
                ].map(chip => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => applyAndScroll({ canonicalPlaceId: homeProvincePlaceId(chip.place) })}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#DCE6F0] bg-white px-3 text-xs font-semibold text-[#10223E] transition hover:border-[#005CA8]/60"
                  >
                    <MapPin className="h-3.5 w-3.5 text-[#005CA8]" aria-hidden="true" />
                    {chip.label}
                  </button>
                ))}
                {[
                  { label: 'Residential', sector: 'residential' as DeveloperSector },
                  { label: 'Commercial', sector: 'commercial' as DeveloperSector },
                ].map(chip => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => applyAndScroll({ sector: chip.sector })}
                    className="inline-flex min-h-[36px] items-center rounded-full border border-[#DCE6F0] bg-white px-3 text-xs font-semibold text-[#10223E] transition hover:border-[#005CA8]/60"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <div className="pb-8" />
            </div>
          </section>

          {/* Section 2: Intentions */}
          <section className="container py-10" aria-labelledby="intentions-heading">
            <h2 id="intentions-heading" className="text-2xl font-bold text-[#10223E] md:text-3xl">
              What are you looking for?
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#475569]">
              Start with your goal, no industry knowledge needed. Each pathway connects to real
              developers, projects or guidance on Property Listify.
            </p>
            <div className="scrollbar-hide mt-6 flex snap-x gap-3 overflow-x-auto pb-2 lg:grid lg:grid-cols-6 lg:overflow-visible">
              {intentions.map(tile => {
                const tileClass =
                  'group flex min-h-[104px] basis-[68%] shrink-0 snap-start flex-col items-start gap-2.5 rounded-xl border border-[#DCE6F0] bg-white p-3.5 text-left shadow-sm transition hover:border-[#005CA8]/50 hover:shadow sm:basis-[42%] lg:basis-auto';
                const isExpanded = expandedIntent === tile.title;
                const content = (
                  <>
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#EAF3FA] text-[#005CA8]">
                      <tile.icon className="h-[18px] w-[18px]" aria-hidden="true" />
                    </span>
                    <span>
                      <span className="block text-sm font-bold leading-snug text-[#10223E]">{tile.title}</span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-[#475569]">{tile.sublabel}</span>
                    </span>
                  </>
                );
                const handleSelect = () => {
                  setExpandedIntent(current => (current === tile.title ? null : tile.title));
                  tile.onSelect?.();
                };
                return tile.href ? (
                  <a key={tile.title} href={tile.href} onClick={() => setExpandedIntent(tile.title)} className={tileClass} aria-expanded={isExpanded}>
                    {content}
                  </a>
                ) : (
                  <button key={tile.title} type="button" aria-expanded={isExpanded} onClick={handleSelect} className={tileClass}>
                    {content}
                  </button>
                );
              })}
            </div>
            {expandedIntent && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#DCE6F0] bg-[#F7FBFE] p-4" aria-live="polite">
                <span className="text-sm font-bold text-[#10223E]">Start here:</span>
                {expandedIntent === 'Buy my first home' && (
                  <>
                    <button type="button" onClick={() => applyAndScroll({ sector: 'residential' })} className="inline-flex min-h-[44px] items-center rounded-full bg-[#005CA8] px-4 text-sm font-semibold text-white">
                      Residential developers
                    </button>
                    <a href="#latest-projects" className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8]">Latest launches</a>
                    <a href="#guides" className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8]">First-home guidance</a>
                  </>
                )}
                {expandedIntent === 'Find my next home' && (
                  <>
                    <a href="#latest-projects" className="inline-flex min-h-[44px] items-center rounded-full bg-[#005CA8] px-4 text-sm font-semibold text-white">Latest launches</a>
                    <button type="button" onClick={() => applyAndScroll({ sector: 'residential' })} className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8]">Residential developers</button>
                    <a href="#guides" className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8]">Area guides</a>
                  </>
                )}
                {expandedIntent === 'Explore investments' && (
                  <>
                    <a href="#latest-projects" className="inline-flex min-h-[44px] items-center rounded-full bg-[#005CA8] px-4 text-sm font-semibold text-white">New residential opportunities</a>
                    <button type="button" onClick={() => applyAndScroll({ sector: 'residential' })} className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8]">Residential developers</button>
                    <a href="#locations" className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8]">Growth areas by province</a>
                  </>
                )}
                {expandedIntent === 'Find business space' && (
                  <>
                    <button type="button" onClick={() => applyAndScroll({ sector: 'commercial' })} className="inline-flex min-h-[44px] items-center rounded-full bg-[#005CA8] px-4 text-sm font-semibold text-white">Commercial developers</button>
                    <button type="button" onClick={() => applyAndScroll({ sector: 'industrial' })} className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8]">Industrial developers</button>
                    <a href="#locations" className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8]">By province</a>
                  </>
                )}
                {expandedIntent === 'Explore growth areas' && (
                  <>
                    <a href="#locations" className="inline-flex min-h-[44px] items-center rounded-full bg-[#005CA8] px-4 text-sm font-semibold text-white">Browse provinces</a>
                    <a href="#latest-projects" className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8]">Latest launches</a>
                  </>
                )}
                {expandedIntent === 'Find a development partner' && (
                  <>
                    <button type="button" onClick={() => applyAndScroll({ sector: undefined, specialization: undefined })} className="inline-flex min-h-[44px] items-center rounded-full bg-[#005CA8] px-4 text-sm font-semibold text-white">All developers</button>
                    <button type="button" onClick={() => applyAndScroll({ sector: 'mixed_use' })} className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8]">Mixed-use developers</button>
                    <a href="#locations" className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8]">By province</a>
                  </>
                )}
              </div>
            )}
          </section>

          {/* Section 3: Discovery collection */}
          <section id="discover" className="scroll-mt-24 bg-[#F7FBFE] py-10" aria-labelledby="discover-heading">
            <div className="container">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h2 id="discover-heading" className="text-2xl font-bold text-[#10223E] md:text-3xl">
                    {hasActiveFilters ? 'Matching developers' : 'Discover property developers'}
                  </h2>
                  <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-[#475569]">
                    <span>
                      {hasActiveFilters
                        ? 'Relevant companies matching your search, fairly rotated among equals.'
                        : 'A fairly rotated collection of eligible companies building across South Africa.'}
                    </span>
                    <PreviewDataBadge />
                  </p>
                </div>
                {(landingHasMore || parsed.page > 0) && (
                  <button
                    type="button"
                    onClick={() => updateState({ resultsMode: true })}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#005CA8] px-4 text-sm font-semibold text-white hover:bg-[#004e8f]"
                  >
                    {hasActiveFilters ? 'View all matching developers' : 'View all developers'}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="mt-5 space-y-4">
                {facetChips}
                {appliedChips}
              </div>
              <div className="mt-5">
                {renderStateBlock({
                  isError: landingQuery.isError,
                  isPending:
                    landingQuery.isLoading ||
                    landingQuery.isFetching ||
                    searchInput.trim() !== parsed.search,
                  profiles: landingProfiles,
                  onRetry: () => void landingQuery.refetch(),
                })}
              </div>
            </div>
          </section>

          {/* Section 4: Sectors */}
          <section className="container py-10" aria-labelledby="sectors-heading">
            <h2 id="sectors-heading" className="text-2xl font-bold text-[#10223E] md:text-3xl">
              Explore developers by sector
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#475569]">
              Choose a sector to update the developer collection above.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
              {SECTOR_TILES.map(tile => (
                <button
                  key={tile.label}
                  type="button"
                  aria-pressed={tile.label === 'Retail' ? false : parsed.sector === tile.sector}
                  onClick={() => applyAndScroll({ sector: tile.sector })}
                  className={`group relative block overflow-hidden rounded-xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] ${
                    tile.label !== 'Retail' && parsed.sector === tile.sector
                      ? 'ring-2 ring-[#005CA8] ring-offset-2'
                      : ''
                  }`}
                >
                  <img
                    src={tile.image}
                    alt=""
                    loading="lazy"
                    className="aspect-[4/3] w-full object-cover transition duration-300 group-hover:scale-105"
                  />
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#10223E]/85 to-transparent px-3 pb-2.5 pt-8">
                    <span className="block text-sm font-bold text-white">{tile.label}</span>
                    <span className="block text-[11px] leading-snug text-white/85">{tile.sublabel}</span>
                  </span>
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs text-slate-500">
              Retail developers are currently matched through declared Commercial expertise until
              commercial portfolio linkage is available.
            </p>
          </section>

          {/* Section 5: Showcase split billboard (preview only: the billboard
              engine is location-targeted today; no directory placement authority
              exists yet, so production renders nothing here) */}
          {isPreview &&
            (() => {
              const campaigns = [
                {
                  headline: 'Building places to call home.',
                  company: 'Sample Amberfield Homes',
                  location: 'Midrand, Gauteng',
                  sector: 'Residential',
                  description:
                    'A new generation of residential communities in the heart of Midrand, apartments and family homes designed around security, green streets and everyday convenience, now launching in phases.',
                  facts: ['Apartments', '1–3 bedrooms', 'From R895 000'],
                  features: ['Secure estate living', 'Close to schools & highways', 'Phased launches'],
                  image: '/properties/ZcWGSahwTdDK.jpg',
                  href: '/new-developments',
                  cta: 'Explore development',
                },
                {
                  headline: 'Workspace built for growing businesses.',
                  company: 'Sample Harbour Workspace',
                  location: 'Umhlanga, KwaZulu-Natal',
                  sector: 'Commercial',
                  blurb: '',
                  description:
                    'Office suites and business-park space in a connected coastal node, flexible floorplates for growing teams, with fibre, backup power and direct highway access.',
                  facts: ['Office park', 'Suites from 180 m²', 'Business premises'],
                  features: ['Fibre-ready buildings', 'Backup power', 'Visitor parking'],
                  image: '/properties/OSNX9i1Pc92d.jpg',
                  href: '/commercial',
                  cta: 'Explore workspace',
                },
                {
                  headline: 'Logistics space, ready to scale.',
                  company: 'Sample Summit Logistics',
                  location: 'Gauteng',
                  sector: 'Industrial',
                  blurb: '',
                  description:
                    'Warehouse and distribution facilities near major freight routes, designed for operations that need height, truck access and room to grow.',
                  facts: ['Warehouse', 'Logistics park', 'Yielding for space on enquiry'],
                  features: ['High-clearance warehousing', 'Truck courts', '24-hour access options'],
                  image: '/properties/cb6IeI4pBCAG.jpg',
                  href: '/commercial',
                  cta: 'Explore industrial space',
                },
              ];
              const activeIndex = showcaseIndex % campaigns.length;
              const active = campaigns[activeIndex];
              const step = (direction: 1 | -1) =>
                setShowcaseIndex(current => (current + direction + campaigns.length) % campaigns.length);
              const factIcon = (label: string) => {
                const lower = label.toLowerCase();
                if (lower.includes('bedroom')) return PROPERTY_FACT_ICONS.bedrooms;
                if (lower.includes('warehouse') || lower.includes('logistics')) return Warehouse;
                if (lower.includes('office') || lower.includes('suites') || lower.includes('business')) return Building2;
                if (lower.includes('apartment')) return Building;
                if (label.includes('R')) return Tag;
                return Check;
              };
              return (
                <section
                  className="container pb-10"
                  aria-labelledby="showcase-heading"
                  onMouseEnter={() => setShowcaseHovered(true)}
                  onMouseLeave={() => setShowcaseHovered(false)}
                  onFocus={() => setShowcaseHovered(true)}
                  onBlur={() => setShowcaseHovered(false)}
                >
                  <div
                    className="grid overflow-hidden rounded-2xl border border-[#DCE6F0] bg-white shadow-sm lg:grid-cols-2"
                    data-testid="developer-showcase"
                  >
                    <div className="flex flex-col justify-center p-6 sm:p-8" data-testid="showcase-panel">
                      <p className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#005CA8]">
                        Developer showcase <PreviewDataBadge />
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                          Paid placement preview
                        </span>
                      </p>
                      <h2 id="showcase-heading" className="mt-3 text-2xl font-bold text-[#10223E] md:text-3xl">
                        {active.headline}
                      </h2>
                      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-slate-700">
                        <span>{active.company}</span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-[#005CA8]" aria-hidden="true" />
                          {active.location}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span>{active.sector}</span>
                      </p>
                      <p className="mt-3 text-sm leading-6 text-[#475569]">{active.description}</p>
                      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                        {active.facts.map(fact => {
                          const FactIcon = factIcon(fact);
                          return (
                            <span key={fact} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#10223E]">
                              <FactIcon className="h-4 w-4 text-[#005CA8]" aria-hidden="true" />
                              {fact}
                            </span>
                          );
                        })}
                      </div>
                      <div className="mt-4 flex flex-wrap gap-1.5">
                        {active.features.map(feature => (
                          <span key={feature} className="inline-flex items-center gap-1 rounded-full bg-[#EAF3FA] px-2.5 py-1 text-[11px] font-semibold text-[#005CA8]">
                            <Check className="h-3 w-3" aria-hidden="true" />
                            {feature}
                          </span>
                        ))}
                      </div>
                      <div className="mt-6 flex flex-wrap items-center gap-3">
                        <Link
                          href={active.href}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#005CA8] px-4 text-sm font-semibold text-white hover:bg-[#004e8f]"
                        >
                          {active.cta} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                        <div className="flex items-center gap-1.5" aria-label="Showcase campaigns">
                          {campaigns.map((campaign, index) => (
                            <button
                              key={campaign.company}
                              type="button"
                              aria-label={`Show campaign ${index + 1}: ${campaign.company}`}
                              aria-current={index === activeIndex}
                              onClick={() => setShowcaseIndex(index)}
                              className={`h-2.5 rounded-full transition-all ${
                                index === activeIndex ? 'w-6 bg-[#005CA8]' : 'w-2.5 bg-slate-300 hover:bg-slate-400'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="p-4 pt-0 sm:p-5 sm:pt-0 lg:py-5 lg:pl-0 lg:pr-5">
                      <div className="relative h-64 overflow-hidden rounded-2xl sm:h-72 lg:h-full lg:min-h-[440px]">
                        <img
                          key={active.image}
                          src={active.image}
                          alt=""
                          className="absolute inset-0 h-full w-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => step(-1)}
                          aria-label="Previous showcase campaign"
                          className="absolute left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-[#10223E] shadow-md hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                        >
                          <ChevronRight className="h-5 w-5 rotate-180" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => step(1)}
                          aria-label="Next showcase campaign"
                          className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-[#10223E] shadow-md hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                        >
                          <ChevronRight className="h-5 w-5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-slate-500">
                    Illustrative preview campaigns only. Production placements will use the
                    existing billboard campaign, eligibility and disclosure authorities.
                  </p>
                </section>
              );
            })()}

          {/* Section 6: Latest residential launches */}
          <section id="latest-projects" className="scroll-mt-24 bg-[#F7FBFE] py-10" aria-labelledby="projects-heading">
            <div className="container">
              <h2 id="projects-heading" className="text-2xl font-bold text-[#10223E] md:text-3xl">
                Latest residential launches
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-[#475569]">
                Recently published residential developments from eligible developers. Commercial
                and industrial portfolios connect in a later phase.
              </p>
              <PreviewDataBadge />
              <div className="mt-5 flex gap-2 overflow-x-auto pb-2" role="group" aria-label="Project province">
                {HOME_PROVINCE_OPTIONS.map(province => (
                  <button
                    key={province}
                    type="button"
                    aria-pressed={selectedProvince === province}
                    onClick={() => setSelectedProvince(province)}
                    className={`min-h-[44px] shrink-0 rounded-full border px-4 text-sm font-semibold transition ${
                      selectedProvince === province
                        ? 'border-[#005CA8] bg-[#005CA8] text-white'
                        : 'border-[#DCE6F0] bg-white text-[#10223E] hover:border-[#005CA8]/50'
                    }`}
                  >
                    {province}
                  </button>
                ))}
              </div>
              {projectsQuery.isLoading && !isPreview ? (
                <div className="mt-4 flex gap-3.5" role="status" aria-label="Loading developments">
                  {[0, 1, 2, 3].map(index => (
                    <Skeleton key={index} className="h-64 min-w-0 flex-[0_0_77%] rounded-xl sm:flex-[0_0_48%] lg:flex-1" />
                  ))}
                </div>
              ) : projectsQuery.isError && !isPreview ? (
                <div role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-5 text-center">
                  <p className="text-sm font-semibold text-slate-900">Latest launches could not be loaded</p>
                  <Button variant="outline" onClick={() => void projectsQuery.refetch()} className="mt-3 min-h-[44px] bg-white">
                    Try again
                  </Button>
                </div>
              ) : projectCards.length ? (
                renderLaunchesCarousel(projectCards, 'Latest residential launches')
                            ) : (
                <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-white px-5 py-8 text-center">
                  <p className="text-sm font-semibold text-slate-900">
                    No residential launches published in {selectedProvince} yet
                  </p>
                  <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
                    Try another province while more developments are launching.
                  </p>
                </div>
              )}
              <Link
                href={developerDiscoveryHref('/new-developments', homeProvincePlaceId(selectedProvince))}
                className="mt-4 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-[#005CA8] hover:underline"
              >
                Explore all developments in {selectedProvince}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </section>

          {/* Latest mixed-use developments (real inventory via the same
              project authority; province pills above apply) */}
          <section className="container scroll-mt-24 py-10" aria-labelledby="mixed-projects-heading">
            <h2 id="mixed-projects-heading" className="text-2xl font-bold text-[#10223E] md:text-3xl">
              Latest mixed-use developments
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#475569]">
              Integrated residential and commercial precincts published in {selectedProvince}.
            </p>
            <PreviewDataBadge />
            {mixedProjectsQuery.isLoading && !isPreview ? (
              <div className="mt-4 flex gap-3.5" role="status" aria-label="Loading mixed-use developments">
                {[0, 1, 2, 3].map(index => (
                  <Skeleton key={index} className="h-64 min-w-0 flex-[0_0_77%] rounded-xl sm:flex-[0_0_48%] lg:flex-1" />
                ))}
              </div>
            ) : mixedProjectsQuery.isError && !isPreview ? (
              <div role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-5 text-center">
                <p className="text-sm font-semibold text-slate-900">Mixed-use developments could not be loaded</p>
                <Button variant="outline" onClick={() => void mixedProjectsQuery.refetch()} className="mt-3 min-h-[44px] bg-white">
                  Try again
                </Button>
              </div>
            ) : mixedProjectCards.length ? (
              renderLaunchesCarousel(mixedProjectCards, 'Latest mixed-use developments')
            ) : (
              <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-white px-5 py-8 text-center">
                <p className="text-sm font-semibold text-slate-900">
                  No mixed-use developments published in {selectedProvince} yet
                </p>
                <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
                  Try another province while more precincts are launching.
                </p>
              </div>
            )}
          </section>

          {/* Commercial launches (preview only: commercial assets have no
              publisher linkage yet, so no truthful portfolio can be shown) */}
          {isPreview && (
            <section className="container pb-10" aria-labelledby="commercial-launches-heading">
              <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#005CA8]">
                Commercial launches <PreviewDataBadge />
              </p>
              <h2 id="commercial-launches-heading" className="mt-2 text-2xl font-bold text-[#10223E] md:text-3xl">
                Latest commercial developments
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-[#475569]">
                Preview concepts only, commercial portfolios connect to publisher profiles in a
                later phase. Developers are discoverable today through declared Commercial expertise.
              </p>
              <div className="group/rail relative mt-5 w-full" data-testid="directory-commercial-carousel">
                <Carousel opts={{ align: 'start', loop: true }} className="w-full" aria-label="Latest commercial developments (preview)">
                  <CarouselContent className="-ml-3.5 justify-start pb-2">
                    {[
                      { name: 'Sample Harbour Office Park', company: 'Sample Harbour Workspace', location: 'Umhlanga, KwaZulu-Natal', facts: ['Office park', 'Suites available'], image: '/properties/OSNX9i1Pc92d.jpg' },
                      { name: 'Sample Junction Business Park', company: 'Sample Cedar Mixed Developments', location: 'Cape Town, Western Cape', facts: ['Business premises', 'Mixed-use precinct'], image: '/properties/40O7UI0lbxUn.jpg' },
                      { name: 'Sample Northgate Workspace', company: 'Sample Harbour Workspace', location: 'Johannesburg, Gauteng', facts: ['Office suites', 'Business premises'], image: '/properties/35t5znQJ1v9V.jpg' },
                    ].map(item => (
                      <CarouselItem key={item.name} className="basis-[77%] pl-3.5 sm:basis-[64%] md:basis-1/2 lg:basis-1/4">
                        <article className="flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                          <img src={item.image} alt="" loading="lazy" className="aspect-[16/10] w-full object-cover" />
                          <div className="flex flex-1 flex-col p-4">
                            <h3 className="truncate text-sm font-bold text-[#10223E]">{item.name}</h3>
                            <p className="mt-1 truncate text-xs text-slate-500">{item.company} · {item.location}</p>
                            <div className="mt-3 flex flex-wrap gap-1.5">
                              {item.facts.map(fact => (
                                <span key={fact} className="rounded-full bg-[#EAF3FA] px-2.5 py-1 text-[11px] font-semibold text-[#005CA8]">{fact}</span>
                              ))}
                            </div>
                          </div>
                        </article>
                      </CarouselItem>
                    ))}
                  </CarouselContent>
                  <CarouselPrevious className="hidden size-10 border-slate-200 bg-white opacity-0 shadow-md transition-opacity duration-200 focus-visible:opacity-100 group-focus-within/rail:opacity-100 group-hover/rail:opacity-100 disabled:invisible lg:-left-12 lg:inline-flex" />
                  <CarouselNext className="hidden size-10 border-slate-200 bg-white opacity-0 shadow-md transition-opacity duration-200 focus-visible:opacity-100 group-focus-within/rail:opacity-100 group-hover/rail:opacity-100 disabled:invisible lg:-right-12 lg:inline-flex" />
                </Carousel>
              </div>
            </section>
          )}

          {/* Industrial launches (preview only: same linkage limitation, no
              residential facts are shown for industrial developments) */}
          {isPreview && (
            <section className="container pb-10" aria-labelledby="industrial-launches-heading">
              <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#005CA8]">
                Industrial launches <PreviewDataBadge />
              </p>
              <h2 id="industrial-launches-heading" className="mt-2 text-2xl font-bold text-[#10223E] md:text-3xl">
                Latest industrial developments
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-[#475569]">
                Preview concepts only, logistics and industrial portfolios connect in a later
                phase. Industrial capability is matched from declared expertise today.
              </p>
              <div className="group/rail relative mt-5 w-full" data-testid="directory-industrial-carousel">
                <Carousel opts={{ align: 'start', loop: true }} className="w-full" aria-label="Latest industrial developments (preview)">
                  <CarouselContent className="-ml-3.5 justify-start pb-2">
                    {[
                      { name: 'Sample Summit Logistics Park', company: 'Sample Summit Logistics', location: 'Gauteng', facts: ['Warehouse', 'Logistics park'], image: '/properties/cb6IeI4pBCAG.jpg' },
                      { name: 'Sample Highveld Distribution Hub', company: 'Sample Highveld Estates', location: 'Pretoria, Gauteng', facts: ['Distribution centre', 'Space on enquiry'], image: '/properties/35t5znQJ1v9V.jpg' },
                      { name: 'Sample Apex Manufacturing Park', company: 'Sample Summit Logistics', location: 'Durban, KwaZulu-Natal', facts: ['Manufacturing', 'Industrial premises'], image: '/properties/40O7UI0lbxUn.jpg' },
                    ].map(item => (
                      <CarouselItem key={item.name} className="basis-[77%] pl-3.5 sm:basis-[64%] md:basis-1/2 lg:basis-1/4">
                        <article className="flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                          <img src={item.image} alt="" loading="lazy" className="aspect-[16/10] w-full object-cover" />
                          <div className="flex flex-1 flex-col p-4">
                            <h3 className="truncate text-sm font-bold text-[#10223E]">{item.name}</h3>
                            <p className="mt-1 truncate text-xs text-slate-500">{item.company} · {item.location}</p>
                            <div className="mt-3 flex flex-wrap gap-1.5">
                              {item.facts.map(fact => (
                                <span key={fact} className="rounded-full bg-[#EAF3FA] px-2.5 py-1 text-[11px] font-semibold text-[#005CA8]">{fact}</span>
                              ))}
                            </div>
                          </div>
                        </article>
                      </CarouselItem>
                    ))}
                  </CarouselContent>
                  <CarouselPrevious className="hidden size-10 border-slate-200 bg-white opacity-0 shadow-md transition-opacity duration-200 focus-visible:opacity-100 group-focus-within/rail:opacity-100 group-hover/rail:opacity-100 disabled:invisible lg:-left-12 lg:inline-flex" />
                  <CarouselNext className="hidden size-10 border-slate-200 bg-white opacity-0 shadow-md transition-opacity duration-200 focus-visible:opacity-100 group-focus-within/rail:opacity-100 group-hover/rail:opacity-100 disabled:invisible lg:-right-12 lg:inline-flex" />
                </Carousel>
              </div>
            </section>
          )}


          {/* Behind the development spotlight (real first residential launch
              with a developer-authored description, or a labelled sample) */}
          {(() => {
            const spotlightItem = isPreview
              ? {
                  name: 'Sample Amberfield Heights',
                  company: 'Sample Amberfield Homes',
                  developerHref: undefined as string | undefined,
                  description:
                    'Built in phases around landscaped streets and secure access, Amberfield Heights brings apartments and family homes together in one Midrand community, close to schools, highways and everyday amenities.',
                  image: '/properties/property-detail-preview-v1/hero-exterior.webp',
                  href: '/new-developments',
                  location: 'Midrand',
                }
              : (() => {
                  const first = ((projectsQuery.data?.items ?? []) as DevelopmentRailProject[]).find(
                    item => typeof item.description === 'string' && item.description.trim().length > 0,
                  );
                  if (!first) return null;
                  return {
                    name: first.name,
                    company: first.publisher?.name ?? 'The developer',
                    developerHref: first.publisher?.slug ? `/developer/${first.publisher.slug}` : undefined,
                    description: first.description!.trim(),
                    image: first.images[0] ?? '',
                    href: first.canonicalRoute,
                    location: first.locationLabels.join(', '),
                  };
                })();
            if (!spotlightItem) return null;
            return (
              <section className="container pb-10" aria-labelledby="spotlight-heading">
                <div className="grid overflow-hidden rounded-2xl border border-[#DCE6F0] bg-white shadow-sm lg:grid-cols-2">
                  <div className="p-4 sm:p-5 lg:py-5 lg:pl-5 lg:pr-0">
                    <div className="relative h-64 overflow-hidden rounded-2xl sm:h-72 lg:h-full lg:min-h-[360px]">
                      <img src={spotlightItem.image} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                    </div>
                  </div>
                  <div className="flex flex-col justify-center p-6 sm:p-8">
                    <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#005CA8]">
                      Behind the development <PreviewDataBadge />
                    </p>
                    <h2 id="spotlight-heading" className="mt-3 text-2xl font-bold text-[#10223E] md:text-3xl">
                      {spotlightItem.name}
                    </h2>
                    <p className="mt-2 text-sm font-semibold text-slate-700">
                      {spotlightItem.company} · {spotlightItem.location}
                    </p>
                    <p className="mt-3 line-clamp-5 text-sm leading-6 text-[#475569]">{spotlightItem.description}</p>
                    <div className="mt-5 flex flex-wrap gap-3">
                      <Link
                        href={spotlightItem.href}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#005CA8] px-4 text-sm font-semibold text-white hover:bg-[#004e8f]"
                      >
                        Explore development <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                      {spotlightItem.developerHref && (
                        <Link
                          href={spotlightItem.developerHref}
                          className="inline-flex min-h-[44px] items-center rounded-lg border border-[#DCE6F0] px-4 text-sm font-semibold text-[#005CA8] hover:border-[#005CA8]/50"
                        >
                          Meet the developer
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            );
          })()}

          {/* Section 7: Building next (preview only: no editorial authority yet) */}
          {isPreview && (
            <section className="container py-10" aria-labelledby="building-next-heading">
              <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#005CA8]">
                Development intelligence <PreviewDataBadge />
              </p>
              <h2 id="building-next-heading" className="mt-2 text-2xl font-bold text-[#10223E] md:text-3xl">
                Where South Africa is building next
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-[#475569]">
                Illustrative concepts only: not published projects or forecasts. This section will
                use genuine, dated and attributable information when an editorial authority exists.
              </p>
              <div className="mt-6 grid gap-4 md:grid-cols-3">
                {[
                  { title: 'Industrial corridors & logistics hubs', text: 'How transport infrastructure, industrial parks and logistics facilities are shaping opportunities.' },
                  { title: 'Emerging economic precincts', text: 'New business districts, integrated urban communities and commercial centres.' },
                  { title: 'Infrastructure & regional development', text: 'How infrastructure, land development and regional planning influence future opportunities.' },
                ].map(card => (
                  <div key={card.title} className="rounded-xl border border-[#DCE6F0] bg-white p-5 shadow-sm">
                    <h3 className="text-base font-bold text-[#10223E]">{card.title}</h3>
                    <p className="mt-2 text-sm leading-6 text-[#475569]">{card.text}</p>
                    <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Concept preview</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Section 8: Locations */}
          <section id="locations" className="scroll-mt-24 bg-[#F7FBFE] py-10" aria-labelledby="locations-heading">
            <div className="container">
              <h2 id="locations-heading" className="text-2xl font-bold text-[#10223E] md:text-3xl">
                Discover developers by location
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-[#475569]">
                Companies with published projects in each province. Select a province to update
                the developer collection above.
              </p>
              <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {HOME_PROVINCE_OPTIONS.map(province => {
                  const placeId = homeProvincePlaceId(province);
                  const active = parsed.canonicalPlaceId === placeId;
                  return (
                    <button
                      key={province}
                      type="button"
                      aria-pressed={active}
                      onClick={() => applyAndScroll({ canonicalPlaceId: placeId })}
                      className={`flex min-h-[72px] flex-col justify-between rounded-xl border p-4 text-left shadow-sm transition ${
                        active
                          ? 'border-[#005CA8] bg-[#005CA8] text-white'
                          : 'border-[#DCE6F0] bg-white text-[#10223E] hover:border-[#005CA8]/50'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-sm font-bold">
                        <MapPin className={`h-4 w-4 ${active ? 'text-white' : 'text-[#005CA8]'}`} aria-hidden="true" />
                        {province}
                      </span>
                      <span className={`text-xs ${active ? 'text-white/85' : 'text-slate-500'}`}>
                        Find developers
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Trending in South African development (preview only: no editorial
              authority yet, genuine dated content will replace these concepts) */}
          {isPreview && (
            <section className="container py-10" aria-labelledby="trending-heading">
              <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#005CA8]">
                Development intelligence <PreviewDataBadge />
              </p>
              <h2 id="trending-heading" className="mt-2 text-2xl font-bold text-[#10223E] md:text-3xl">
                Trending in South African development
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-[#475569]">
                Illustrative editorial concepts: not published projects, statistics or forecasts.
              </p>
              <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  { category: 'Mega developments', title: 'Large-scale communities taking shape', image: '/properties/property-detail-preview-v1/hero-exterior.webp' },
                  { category: 'Industrial corridors', title: 'Logistics hubs along freight routes', image: '/properties/cb6IeI4pBCAG.jpg' },
                  { category: 'Economic precincts', title: 'New business districts and integrated centres', image: '/properties/OSNX9i1Pc92d.jpg' },
                  { category: 'Infrastructure', title: 'Transport and regional development activity', image: '/properties/property-detail-preview-v1/arrival-exterior.webp' },
                  { category: 'Development facts', title: 'Interesting numbers behind new places', image: '/properties/property-detail-preview-v1/living-kitchen.webp' },
                  { category: 'Innovation', title: 'Architectural and construction innovation', image: '/properties/property-detail-preview-v1/pool-garden.webp' },
                ].map(card => (
                  <article key={card.title} className="overflow-hidden rounded-xl border border-[#DCE6F0] bg-white shadow-sm">
                    <img src={card.image} alt="" loading="lazy" className="h-36 w-full object-cover" />
                    <div className="p-4">
                      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#005CA8]">{card.category}</p>
                      <h3 className="mt-1.5 text-[15px] font-bold leading-snug text-[#10223E]">{card.title}</h3>
                      <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Concept preview</p>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* Section 9: New to Property Listify */}
          {newToProfiles.length > 0 && (
            <section className="container py-10" aria-labelledby="new-to-heading">
              <h2 id="new-to-heading" className="text-2xl font-bold text-[#10223E] md:text-3xl">
                Meet developers new to Property Listify
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-[#475569]">
                Companies that recently joined the platform. New to Property Listify does not mean
                new to property development. Explore their profiles and published work.
              </p>
              <div className="mt-6 grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {newToProfiles.map(renderCompanyCard)}
              </div>
            </section>
          )}

          {/* Section 10: Stories (preview only) */}
          {isPreview && (
            <section className="container py-10" aria-labelledby="stories-heading">
              <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#005CA8]">
                Developer stories & insights <PreviewDataBadge />
              </p>
              <h2 id="stories-heading" className="mt-2 text-2xl font-bold text-[#10223E] md:text-3xl">
                Stories from the people building South Africa
              </h2>
              <div className="mt-6 grid gap-4 md:grid-cols-3">
                {[
                  { kicker: 'Developer story', title: 'From vision to neighbourhood', text: 'Meet the people behind the developments and the thinking that shapes the places we live.' },
                  { kicker: 'Industry insight', title: 'Building sustainable communities', text: 'How developers are approaching energy, water and sustainable design.' },
                  { kicker: 'Project story', title: 'The future of integrated precincts', text: 'Connecting homes, workplaces, retail and everyday life.' },
                ].map(card => (
                  <div key={card.title} className="rounded-xl border border-[#DCE6F0] bg-white p-5 shadow-sm">
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#005CA8]">{card.kicker}</p>
                    <h3 className="mt-2 text-base font-bold text-[#10223E]">{card.title}</h3>
                    <p className="mt-2 text-sm leading-6 text-[#475569]">{card.text}</p>
                    <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Illustrative preview</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Section 11: Guides (genuine published content, aligned to the
              common container instead of the homepage full-bleed section) */}
          <div id="guides" className="container scroll-mt-24">
            <ResearchGuidesSection />
          </div>

          {/* Section 12: Acquisition */}
          <section className="container pb-12" aria-labelledby="acquire-heading">
            <div className="rounded-2xl bg-[#10223E] px-6 py-10 text-white sm:px-10">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/70">
                For development companies
              </p>
              <h2 id="acquire-heading" className="mt-2 max-w-2xl text-2xl font-bold md:text-3xl">
                Build your company's presence on Property Listify.
              </h2>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-white/85">
                Establish a professional company profile, showcase your developments, reach
                relevant customers and grow your business, even before your first listing.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href="/advertise/sell/developers"
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-[#005CA8] px-6 text-sm font-bold text-white hover:bg-[#3282B8]"
                >
                  Join Property Listify <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <a
                  href="#discover"
                  className="inline-flex min-h-[48px] items-center rounded-lg border border-white/40 px-6 text-sm font-semibold text-white hover:bg-white/10"
                >
                  Explore developer profiles
                </a>
              </div>
            </div>
          </section>
        </main>
      )}
      <div className="bg-slate-100 py-6">
        <p className="container text-center text-xs leading-relaxed text-slate-600">
          Developer names and logos identify the publisher. Declared expertise is company-stated;
          demonstrated sectors come from published projects on Property Listify.
        </p>
      </div>
    </div>
  );
}
