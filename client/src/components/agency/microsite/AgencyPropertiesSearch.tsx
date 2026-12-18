import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { trpc } from '@/lib/trpc';
import type { AgencyPublicProfileDto } from '../../../../../server/services/agencyPublicProfileService';
import type { PublicPropertyType } from '@shared/property-taxonomy';
import {
  agencyCardData,
  agencyMicrositeHref,
  agencyPropertyTypeFilters,
  parseAgencyPropertiesQuery,
  withPreviewQuery,
  type AgencyInventoryCardInput,
  type AgencyMicrositePreviewState,
} from '@/lib/agencyMicrosite';
import {
  previewAgencyInventoryLocations,
  previewAgencyInventoryPage,
} from '@/lib/agencyDiscoveryPreviewFixtures';
import { AgencyPropertyCard } from './AgencyPropertyCard';

const SEARCH_PAGE_SIZE = 12;

type AgencyPropertiesSearchProps = {
  profile: AgencyPublicProfileDto;
  preview: boolean;
  previewState: AgencyMicrositePreviewState;
  initialSearch: string;
};

export function AgencyPropertiesSearch({
  profile,
  preview,
  previewState,
  initialSearch,
}: AgencyPropertiesSearchProps) {
  const slug = profile.slug;
  const parsed = useMemo(() => parseAgencyPropertiesQuery(initialSearch), [initialSearch]);
  const [mode, setMode] = useState<'all' | 'sale' | 'rent'>(parsed.listingType);
  const [placeId, setPlaceId] = useState(parsed.canonicalPlaceId);
  const [typeFilter, setTypeFilter] = useState<PublicPropertyType | ''>(parsed.propertyType);
  const [sort, setSort] = useState<'newest' | 'oldest'>(parsed.sort);
  const [pageCursors, setPageCursors] = useState<Array<number | undefined>>([undefined]);

  const resetPaging = () => setPageCursors([undefined]);
  const cursor = pageCursors[pageCursors.length - 1];

  const locationsQuery = trpc.agency.getPublicInventoryLocationsForAgency.useQuery(
    { slug },
    { enabled: !preview && !!slug, retry: false, staleTime: 60_000 },
  );
  const liveLocations = preview
    ? previewAgencyInventoryLocations(slug)
    : (locationsQuery.data ?? []);
  const areaOptions = useMemo(() => {
    const options = liveLocations.map(location => ({
      id: location.canonicalPlaceId,
      label: location.label,
    }));
    if (placeId && !options.some(option => option.id === placeId)) {
      options.unshift({ id: placeId, label: 'Selected area' });
    }
    return options;
  }, [liveLocations, placeId]);

  const liveQuery = trpc.agency.getPublicInventoryPageForAgency.useQuery(
    {
      slug,
      limit: SEARCH_PAGE_SIZE,
      cursor,
      listingType: mode === 'all' ? undefined : mode,
      propertyType: typeFilter || undefined,
      canonicalPlaceId: placeId || undefined,
      sort,
    },
    { enabled: !preview && !!slug, retry: false },
  );

  const previewResult = useMemo(() => {
    if (!preview) return { items: [], nextCursor: null as number | null };
    return previewAgencyInventoryPage(slug, {
      limit: SEARCH_PAGE_SIZE,
      cursor,
      listingType: mode === 'all' ? undefined : mode,
      propertyType: typeFilter || undefined,
      canonicalPlaceId: placeId || undefined,
      sort,
    });
  }, [preview, slug, cursor, mode, typeFilter, placeId, sort]);

  const rawItems = preview ? previewResult.items : (liveQuery.data?.items ?? []);
  const nextCursor = preview ? previewResult.nextCursor : (liveQuery.data?.nextCursor ?? null);
  const cards = useMemo(
    () =>
      rawItems.map(item =>
        agencyCardData(
          item as AgencyInventoryCardInput,
          [profile.city, profile.province].filter(Boolean).join(', '),
        ),
      ),
    [rawItems, profile.city, profile.province],
  );

  const filters = agencyPropertyTypeFilters(profile);
  const isLoading = !preview && liveQuery.isLoading;
  const isError = !preview && liveQuery.isError;
  const hasActiveFilters = mode !== 'all' || !!placeId || !!typeFilter || sort !== 'newest';

  const clearFilters = () => {
    setMode('all');
    setPlaceId('');
    setTypeFilter('');
    setSort('newest');
    resetPaging();
  };

  return (
    <main className="ams-properties-page" id="main-content">
      <div className="ams-container">
        <Link
          href={withPreviewQuery(agencyMicrositeHref(slug), previewState)}
          className="ams-back-link"
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to {profile.name}
        </Link>

        <div className="ams-properties-head">
          <p className="ams-kicker">Property search</p>
          <h1>{profile.name} properties</h1>
          <p className="ams-lede">
            Browse current public properties represented by {profile.name}.
          </p>
        </div>

        <div className="ams-search-controls">
          <div className="ams-tabs" role="group" aria-label="Listing type">
            {(
              [
                ['all', 'All'],
                ['sale', 'For sale'],
                ['rent', 'To rent'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`ams-tab${mode === value ? ' is-active' : ''}`}
                aria-pressed={mode === value}
                onClick={() => {
                  setMode(value);
                  resetPaging();
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="ams-select-wrap">
            <span className="ams-select-label">Area</span>
            <select
              aria-label="Filter by area"
              value={placeId}
              onChange={event => {
                setPlaceId(event.target.value);
                resetPaging();
              }}
              className="ams-select"
            >
              <option value="">All areas</option>
              {areaOptions.map(option => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="ams-select-wrap">
            <span className="ams-select-label">Sort</span>
            <select
              aria-label="Sort properties"
              value={sort}
              onChange={event => {
                setSort(event.target.value === 'oldest' ? 'oldest' : 'newest');
                resetPaging();
              }}
              className="ams-select"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
        </div>

        <div className="ams-chips" role="group" aria-label="Filter by home type">
          {filters.map(filter => (
            <button
              key={filter.label}
              type="button"
              className={`ams-chip${typeFilter === filter.value ? ' is-active' : ''}`}
              aria-pressed={typeFilter === filter.value}
              onClick={() => {
                setTypeFilter(filter.value);
                resetPaging();
              }}
            >
              {filter.label}
            </button>
          ))}
        </div>

        <h2 className="ams-sr-only">Property search results</h2>
        {isLoading ? (
          <p className="ams-state" role="status">
            Loading properties…
          </p>
        ) : isError ? (
          <div className="ams-state ams-state-error" role="alert">
            <p>Properties could not be loaded right now.</p>
            <button type="button" className="ams-text-btn" onClick={() => void liveQuery.refetch()}>
              Try again
            </button>
          </div>
        ) : cards.length === 0 ? (
          <div className="ams-state ams-state-empty">
            <p>No current public properties match these filters for {profile.name}.</p>
            {hasActiveFilters && (
              <button type="button" className="ams-text-btn" onClick={clearFilters}>
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="ams-property-grid">
            {cards.map(card => (
              <AgencyPropertyCard key={card.id} card={card} />
            ))}
          </div>
        )}

        {(pageCursors.length > 1 || nextCursor != null) && (
          <div className="ams-pagination">
            <button
              type="button"
              className="ams-btn ams-btn-outline ams-btn-sm"
              disabled={pageCursors.length <= 1}
              onClick={() =>
                setPageCursors(previous => (previous.length > 1 ? previous.slice(0, -1) : previous))
              }
            >
              Previous
            </button>
            <button
              type="button"
              className="ams-btn ams-btn-primary ams-btn-sm"
              disabled={nextCursor == null}
              onClick={() => {
                if (nextCursor != null) {
                  setPageCursors(previous => [...previous, nextCursor]);
                }
              }}
            >
              Next <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
