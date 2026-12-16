import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { Building2, MapPin, Search, ArrowRight, X } from 'lucide-react';
import { ListingNavbar } from '@/components/ListingNavbar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent } from '@/components/ui/card';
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
  type DeveloperTier,
} from '@/lib/developerDiscovery';
import {
  PreviewDataBadge,
  useDevHomepagePreviewState,
} from '@/pages/home/devHomepagePreview';
import {
  DEV_PREVIEW_DIRECTORY_PUBLISHERS,
  type DevPreviewDirectoryPublisher,
} from '@/pages/home/devHomepagePreviewData';

const PAGE_SIZE = 24;

type DirectoryProfile = {
  id: number;
  slug: string;
  brandName: string;
  logoUrl: string | null;
  brandTier?: 'national' | 'regional' | 'boutique' | null;
  headOfficeLocation?: string | null;
  about?: string | null;
  propertyFocus?: unknown;
  demonstratedSectors?: string[];
  developmentCount?: number;
};

export default function DeveloperDirectoryPage() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const parsed = useMemo(() => parseDeveloperDiscoveryQuery(search), [search]);
  const previewState = useDevHomepagePreviewState();
  const isPreview = previewState === 'populated' || previewState === 'sparse';

  const [placeSelection, setPlaceSelection] = useState<CanonicalPlaceSelection | null>(null);
  const [searchInput, setSearchInput] = useState(parsed.search);
  const lastWrittenSearch = useRef(parsed.search);

  const updateState = (partial: Partial<DeveloperDiscoveryState>) => {
    const next: DeveloperDiscoveryState = { ...parsed, ...partial, page: partial.page ?? 0 };
    setLocation(`/developers${buildDeveloperDiscoveryQuery(next)}`, { replace: true });
  };

  useEffect(() => {
    if (!parsed.canonicalPlaceId) setPlaceSelection(null);
  }, [parsed.canonicalPlaceId]);

  // URL is the state authority: external changes (back/forward, pasted
  // links) re-apply without fighting our own write-back.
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

  const query = trpc.cataloguePublisher.listPublishers.useQuery(
    {
      search: parsed.search || undefined,
      brandTier: parsed.tier,
      canonicalPlaceId: parsed.canonicalPlaceId,
      sector: parsed.sector,
      specialization: parsed.specialization,
      sort: parsed.sort,
      limit: PAGE_SIZE + 1,
      offset: parsed.page * PAGE_SIZE,
    },
    { enabled: !parsed.invalidPlace && previewState === 'live', retry: false },
  );
  const facetsQuery = trpc.cataloguePublisher.listPublishers.useQuery(
    {
      canonicalPlaceId: parsed.canonicalPlaceId,
      sort: 'recent',
      limit: 100,
    },
    {
      enabled: !parsed.invalidPlace && previewState === 'live',
      retry: false,
      staleTime: 300_000,
    },
  );
  const facets = useMemo(
    () => collectSpecializationFacets(facetsQuery.data ?? []),
    [facetsQuery.data],
  );

  const previewProfiles: DirectoryProfile[] = useMemo(() => {
    if (!isPreview) return [];
    const all = DEV_PREVIEW_DIRECTORY_PUBLISHERS.filter(publisher =>
      matchesDeveloperPreview(publisher, parsed),
    ).filter(publisher => !parsed.tier || publisher.brandTier === parsed.tier);
    return previewState === 'sparse' ? all.slice(0, 2) : all;
  }, [isPreview, parsed, previewState]);

  const pending =
    !isPreview &&
    (query.isLoading || query.isFetching || searchInput.trim() !== parsed.search);
  const profiles: DirectoryProfile[] = isPreview
    ? previewProfiles
    : ((query.data?.slice(0, PAGE_SIZE) ?? []) as DirectoryProfile[]);
  const hasMore = isPreview ? false : (query.data?.length ?? 0) > PAGE_SIZE;
  const hasActiveFilters = Boolean(
    parsed.search || parsed.sector || parsed.specialization || parsed.tier,
  );
  const isFiltered = hasActiveFilters;

  const clearSearch = () =>
    updateState({
      search: '',
      sector: undefined,
      specialization: undefined,
      tier: undefined,
      sort: 'relevant',
      page: 0,
    });

  const changePlace = (selection: CanonicalPlaceSelection | null) => {
    setPlaceSelection(selection);
    updateState({ canonicalPlaceId: selection?.canonicalPlaceId, page: 0 });
  };
  const clearPlace = () => {
    setPlaceSelection(null);
    updateState({ canonicalPlaceId: undefined, page: 0 });
  };
  const retry = () => void query.refetch();

  const renderProfileCard = (profile: DirectoryProfile) => {
    const href = developerDiscoveryHref(`/developer/${profile.slug}`, parsed.canonicalPlaceId);
    // Declared focus chips, minus sectors already proven by demonstrated
    // projects (shown as sector badges above) to avoid repeating the same fact.
    const demonstrated = new Set(
      (profile.demonstratedSectors ?? []).map(sector => normalizeDeveloperFocusValue(sector)),
    );
    const focusValues = (
      Array.isArray(profile.propertyFocus) ? profile.propertyFocus : []
    )
      .filter((value): value is string => typeof value === 'string')
      .filter(value => !demonstrated.has(normalizeDeveloperFocusValue(value)));
    return (
      <Card
        key={profile.id}
        className="h-full rounded-xl border-slate-200 bg-white transition-colors hover:border-indigo-300 hover:shadow-md"
      >
        <CardContent className="flex h-full flex-col p-5">
          <div className="mb-4 flex items-start gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              {profile.logoUrl ? (
                <img
                  src={profile.logoUrl}
                  alt={`${profile.brandName} logo`}
                  className="h-full w-full object-contain p-1"
                />
              ) : (
                <Building2 className="h-6 w-6 text-indigo-600" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold leading-snug text-slate-900">
                <Link href={href} className="hover:text-indigo-700 hover:underline">
                  {profile.brandName}
                </Link>
              </h2>
              {profile.brandTier && (
                <Badge className="mt-2 border-0 bg-indigo-50 text-xs capitalize text-indigo-700">
                  {profile.brandTier}
                </Badge>
              )}
            </div>
          </div>
          {profile.headOfficeLocation && (
            <p className="mb-3 flex items-start gap-1.5 text-sm text-slate-600">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Head office: {profile.headOfficeLocation}</span>
            </p>
          )}
          {profile.about && (
            <p className="mb-4 line-clamp-3 text-sm leading-relaxed text-slate-600">
              {profile.about}
            </p>
          )}
          {profile.demonstratedSectors && profile.demonstratedSectors.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-1.5" aria-label="Demonstrated sectors">
              {profile.demonstratedSectors.map(sector => (
                <Badge
                  key={sector}
                  className="border-0 bg-indigo-600 text-xs text-white hover:bg-indigo-600"
                >
                  {sectorLabel(sector)}
                </Badge>
              ))}
            </div>
          )}
          {focusValues.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-1.5">
              {focusValues.slice(0, 3).map(focus => (
                <Badge
                  key={focus}
                  variant="secondary"
                  className="border-0 bg-slate-100 text-xs capitalize text-slate-600"
                >
                  {focus.replace(/_/g, ' ')}
                </Badge>
              ))}
            </div>
          )}
          {(profile.developmentCount ?? 0) > 0 && (
            <p className="mb-4 text-xs font-medium text-slate-500">
              {profile.developmentCount} published{' '}
              {profile.developmentCount === 1 ? 'project' : 'projects'}
            </p>
          )}
          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <Link
              href={developerDiscoveryHref(`/developer/${profile.slug}`, parsed.canonicalPlaceId, true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md text-sm font-semibold text-[#2774AE] hover:underline"
            >
              View projects
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href={href}
              className="inline-flex min-h-[44px] items-center rounded-md text-sm text-slate-600 hover:underline"
            >
              Developer profile
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <ListingNavbar />
      <div className="bg-gradient-to-b from-indigo-900 to-indigo-800 pb-8 pt-24 text-white">
        <div className="container">
          <div className="mx-auto max-w-4xl text-center">
            <h1 className="mb-3 text-3xl font-bold md:text-4xl">Developer directory</h1>
            <p className="mb-6 text-base leading-relaxed text-indigo-100">
              {parsed.canonicalPlaceId
                ? 'Discover developers with published projects in this area.'
                : 'Explore developer profiles and their published projects across South Africa.'}
            </p>
            <div className="grid gap-3 text-left sm:grid-cols-2 xl:grid-cols-[1.3fr_1fr_0.9fr_0.9fr_0.9fr]">
              <div>
                <label htmlFor="developer-name-search" className="mb-1.5 block text-xs font-semibold">
                  Developer name
                </label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500"
                    aria-hidden="true"
                  />
                  <Input
                    id="developer-name-search"
                    placeholder="Search developers"
                    maxLength={200}
                    value={searchInput}
                    onChange={event => setSearchInput(event.target.value)}
                    className="min-h-[44px] border-slate-300 bg-white pl-9 text-slate-900 placeholder:text-slate-500"
                  />
                </div>
              </div>
              <div>
                <CanonicalPlaceSelector
                  value={placeSelection}
                  onChange={changePlace}
                  purpose="search"
                  label="Area"
                  placeholder="Search areas"
                  hint="Only projects in this area match."
                />
                {parsed.canonicalPlaceId && !placeSelection && !parsed.invalidPlace ? (
                  <Button type="button" variant="ghost" size="sm" onClick={clearPlace}>
                    Clear selected Place
                  </Button>
                ) : null}
              </div>
              <div>
                <label htmlFor="developer-sector" className="mb-1.5 block text-xs font-semibold">
                  Sector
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
                <label htmlFor="developer-brand-tier" className="mb-1.5 block text-xs font-semibold">
                  Developer reach
                </label>
                <select
                  id="developer-brand-tier"
                  value={parsed.tier ?? ''}
                  onChange={event =>
                    updateState({
                      tier: (event.target.value || undefined) as DeveloperTier | undefined,
                      page: 0,
                    })
                  }
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800"
                >
                  <option value="">All developers</option>
                  <option value="national">National</option>
                  <option value="regional">Regional</option>
                  <option value="boutique">Boutique</option>
                </select>
              </div>
              <div>
                <label htmlFor="developer-sort" className="mb-1.5 block text-xs font-semibold">
                  Sort by
                </label>
                <select
                  id="developer-sort"
                  value={parsed.sort}
                  onChange={event =>
                    updateState({ sort: event.target.value as DeveloperSort, page: 0 })
                  }
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800"
                >
                  <option value="relevant">Relevant</option>
                  <option value="name">Name A–Z</option>
                  <option value="recent">Most recent</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="container py-8">
        {!isPreview && facets.length > 0 && (
          <div className="mb-5 flex flex-wrap items-center gap-2" aria-label="Specialisations">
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
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 ${
                  parsed.specialization === facet.value
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:border-indigo-400'
                }`}
              >
                {facet.label}
                <span aria-label={`${facet.count} developers`}>({facet.count})</span>
              </button>
            ))}
          </div>
        )}
        {hasActiveFilters && (
          <div className="mb-5 flex flex-wrap items-center gap-2" aria-label="Active filters">
            <span className="text-sm font-semibold text-slate-700">Filters:</span>
            {parsed.sector && (
              <button
                type="button"
                onClick={() => updateState({ sector: undefined, page: 0 })}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-indigo-50 px-3 text-xs font-semibold text-indigo-800"
                aria-label={`Remove ${sectorLabel(parsed.sector)} sector filter`}
              >
                {sectorLabel(parsed.sector)} <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            {parsed.specialization && (
              <button
                type="button"
                onClick={() => updateState({ specialization: undefined, page: 0 })}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-indigo-50 px-3 text-xs font-semibold text-indigo-800"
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
                className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-indigo-50 px-3 text-xs font-semibold text-indigo-800"
                aria-label="Remove name search filter"
              >
                “{parsed.search}” <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={clearSearch}
              className="inline-flex min-h-[36px] items-center rounded-full text-xs font-bold text-[#2774AE] hover:underline"
            >
              Clear search
            </button>
          </div>
        )}
        {parsed.invalidPlace ? (
          <div
            role="alert"
            className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center"
          >
            <h2 className="font-semibold text-slate-900">Choose an area</h2>
            <p className="mt-2 text-sm text-slate-600">
              This location link is not valid. Select an area above to continue.
            </p>
          </div>
        ) : query.isError && !isPreview ? (
          <div
            role="alert"
            className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center"
          >
            <h2 className="font-semibold text-slate-900">
              Developer directory could not be loaded
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Your filters are still here. Please try again.
            </p>
            <Button
              variant="outline"
              disabled={query.isFetching}
              onClick={retry}
              className="mt-4 min-h-[44px] bg-white"
            >
              {query.isFetching ? 'Trying again…' : 'Try again'}
            </Button>
          </div>
        ) : pending ? (
          <div role="status" aria-label="Loading developer profiles">
            <p className="mb-4 text-sm text-slate-600">Finding developers…</p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map(index => (
                <Skeleton key={index} className="h-64 rounded-xl" />
              ))}
            </div>
          </div>
        ) : profiles.length ? (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <p className="text-sm text-slate-600" aria-live="polite">
                Showing {parsed.page * PAGE_SIZE + 1}–{parsed.page * PAGE_SIZE + profiles.length}{' '}
                developers
                {parsed.canonicalPlaceId ? ' with projects in the selected area' : ''}
              </p>
              <PreviewDataBadge />
              {!isFiltered && !parsed.canonicalPlaceId && parsed.sort === 'relevant' && (
                <p className="text-xs text-slate-500">
                  Order rotates daily so every developer gets a fair chance to be discovered.
                </p>
              )}
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {profiles.map(renderProfileCard)}
            </div>
          </>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white px-5 py-10 text-center">
            <Building2 className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
            <h2 className="mt-3 text-lg font-semibold text-slate-900">
              {parsed.page ? 'No more developer profiles' : 'No matching developers found'}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
              {parsed.canonicalPlaceId
                ? 'There are no matching developer profiles with projects in this area. You can choose another area or clear the name, sector and reach filters.'
                : 'Try another developer name, sector or specialisation, or clear the filters.'}
            </p>
            <Button variant="outline" onClick={clearSearch} className="mt-4 min-h-[44px]">
              Clear search
            </Button>
          </div>
        )}
        {!isPreview &&
          !parsed.invalidPlace &&
          !query.isError &&
          !pending &&
          (parsed.page > 0 || hasMore) && (
            <nav
              aria-label="Developer directory pages"
              className="mt-6 flex flex-wrap items-center justify-between gap-3"
            >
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
                disabled={!hasMore}
                onClick={() => updateState({ page: parsed.page + 1 })}
                className="min-h-[44px]"
              >
                Next developers
              </Button>
            </nav>
          )}
      </div>
      <div className="bg-slate-100 py-6">
        <p className="container text-center text-xs leading-relaxed text-slate-600">
          Developer names and logos identify the publisher. Individual verification information is
          shown on the developer profile.
        </p>
      </div>
    </div>
  );
}
