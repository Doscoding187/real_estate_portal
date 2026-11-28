import { useEffect, useMemo, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { trpc } from '@/lib/trpc';
import { type CanonicalPlaceSelection } from '@/components/location/CanonicalPlaceSelector';
import { isCanonicalPlaceId } from '@shared/placeAuthority';
import { finiteNumber, money, moneyRange } from '@/lib/commercialMoney';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { MetaControl } from '@/components/seo/MetaControl';
import { FilterSection, SelectionMark, SidebarFilters } from '@/components/SidebarFilters';
import { CanonicalPlaceSearchBar } from '@/components/search/CanonicalPlaceSearchBar';
import { NearbyAreaRefinement } from '@/components/search/NearbyAreaRefinement';
import { SearchResultsSponsorSlot } from '@/components/search/SearchResultsSponsorSlot';
import {
  SearchResultsEmptyState,
  SearchResultsUnavailableState,
} from '@/components/search/SearchResultsEmptyState';
import {
  Breadcrumbs,
  MobileFilterDrawer,
  MobileStickyControls,
  ResultsHeader,
  ResultsHeaderActions,
  type SortOption,
} from '@/components/search';
import {
  ListingResultCard,
  type ListingResultCardData,
} from '@/components/property-results/ListingResultCard';
import type { BreadcrumbItem } from '@/lib/urlUtils';
import {
  COMMERCIAL_AVAILABILITY_OPTIONS,
  COMMERCIAL_BUDGET_OPTIONS,
  COMMERCIAL_PARKING_OPTIONS,
  COMMERCIAL_SPACE_SIZE_OPTIONS,
} from '@shared/commercialSearchContract';

const PAGE_SIZE = 24;

const COMMERCIAL_USE_TYPES = [
  { value: 'office', label: 'Office' },
  { value: 'industrial_logistics', label: 'Industrial & logistics' },
  { value: 'retail', label: 'Retail' },
] as const;

type CommercialUseType = (typeof COMMERCIAL_USE_TYPES)[number]['value'];

// The commercial query has no server-side sort or coordinates. These sorts are computed from
// the returned rent figures only, and there is no map view.
type CommercialSort = Extract<SortOption, 'relevance' | 'price_asc' | 'price_desc'>;
const COMMERCIAL_SORT_OPTIONS: readonly CommercialSort[] = ['relevance', 'price_asc', 'price_desc'];
const NO_FILTERS = {};
const noop = () => {};

function parseUseTypes(value: string | null): CommercialUseType[] {
  const known = new Set(COMMERCIAL_USE_TYPES.map(type => type.value));
  return (value || '')
    .split(',')
    .map(item => item.trim())
    .filter((item): item is CommercialUseType => known.has(item as CommercialUseType));
}

function commercialUseTypeLabel(value: string) {
  return COMMERCIAL_USE_TYPES.find(type => type.value === value)?.label || value.replace(/_/g, ' ');
}

function primaryCommercialImage(space: any): string {
  const images = (Array.isArray(space?.media) ? space.media : []).filter(
    (item: any) =>
      item?.mediaType === 'image' && typeof item.url === 'string' && item.url.trim().length > 0,
  );
  const primary = images.find((item: any) => Number(item.isPrimary) === 1) || images[0];
  return primary?.url || '';
}

/** Monthly rent implied by the quoted rent, or undefined when it is not known. Never R0. */
function monthlyRentMinor(space: any): number | undefined {
  const quoted = space?.pricing?.quotedRent;
  if (!quoted || quoted.amountMinor == null) return undefined;
  const amount = Number(quoted.amountMinor);
  if (!Number.isFinite(amount)) return undefined;
  if (quoted.chargeBasis === 'per_m2_month') {
    const area = Number(space?.space?.rentableAreaM2);
    return Number.isFinite(area) ? amount * area : undefined;
  }
  return amount;
}

function sortSpaces(spaces: any[], sortBy: CommercialSort): any[] {
  if (sortBy === 'relevance') return spaces;
  const direction = sortBy === 'price_asc' ? 1 : -1;
  return [...spaces].sort((a, b) => {
    const left = monthlyRentMinor(a);
    const right = monthlyRentMinor(b);
    if (left === undefined && right === undefined) return 0;
    if (left === undefined) return 1; // unknown rent always last
    if (right === undefined) return -1;
    return (left - right) * direction;
  });
}

function commercialCardData(space: any): ListingResultCardData {
  const quoted = space.pricing?.quotedRent;
  const parkingSpec = (Array.isArray(space.specifications) ? space.specifications : []).find(
    (item: any) => item?.specificationCode === 'parking_bays',
  );
  const bays = parkingSpec?.numericValue != null ? Number(parkingSpec.numericValue) : undefined;
  const unresolved = space.costPassport?.unknownComponentCodes?.length
    ? ` Still unresolved: ${space.costPassport.unknownComponentCodes.join(', ').replace(/_/g, ' ')}.`
    : '';
  const confirmed = space.availability?.confirmedAt
    ? ` Availability confirmed ${String(space.availability.confirmedAt).slice(0, 10)}${
        space.availability.source ? ` by ${space.availability.source}` : ''
      }.`
    : '';
  return {
    id: String(space.availability.id),
    href: space.href,
    title: space.title || space.space.identifier,
    location: space.canonicalPlace?.label || 'Location not assigned to an admitted Place',
    price: 0,
    priceLabel:
      quoted && quoted.amountMinor != null
        ? `${money(quoted.amountMinor)} / ${
            quoted.chargeBasis === 'per_m2_month' ? 'm²' : 'month'
          } quoted`
        : 'Quoted rent to confirm',
    image: primaryCommercialImage(space),
    area: Number(space.space.rentableAreaM2) || undefined,
    facts: [
      { key: 'use', icon: 'use', label: commercialUseTypeLabel(space.space.useType) },
      { key: 'availability', icon: 'availability', label: String(space.availability.label) },
      {
        key: 'parking',
        icon: 'parking',
        label:
          bays !== undefined && Number.isFinite(bays)
            ? `${bays} ${bays === 1 ? 'bay' : 'bays'}`
            : 'Parking to confirm',
      },
    ],
    description: `Estimated occupancy: ${moneyRange(
      space.costPassport?.monthlyMinimumMinor,
      space.costPassport?.monthlyMaximumMinor,
    )} / month.${unresolved}${confirmed}`,
    // The public record carries the building, not a named advertiser, so the footer names the
    // building honestly rather than inventing a lister.
    advertiser: { name: space.asset?.name || 'Commercial space', role: 'Building' },
    ctaLabel: 'View space',
  };
}

export default function CommercialOffice() {
  const handoffParams = useMemo(() => new URLSearchParams(window.location.search), []);
  // A non-numeric number filter in the URL is ignored, never sent to the server as NaN.
  const numericParam = (key: string) =>
    finiteNumber(handoffParams.get(key)) !== undefined ? handoffParams.get(key) || '' : '';
  const retiredGeographyKeys = ['location', 'locationIds', 'city', 'province', 'suburb'];
  const hasRetiredGeography = retiredGeographyKeys.some(key => handoffParams.has(key));
  const initialPlaceId = handoffParams.get('canonicalPlaceId') || undefined;
  const initialUnsupportedLocationScope =
    hasRetiredGeography || Boolean(initialPlaceId && !isCanonicalPlaceId(initialPlaceId));
  const [unsupportedLocationScope, setUnsupportedLocationScope] = useState(
    initialUnsupportedLocationScope,
  );
  const [canonicalPlaceId, setCanonicalPlaceId] = useState(
    initialUnsupportedLocationScope ? undefined : initialPlaceId,
  );
  const [selection, setSelection] = useState<CanonicalPlaceSelection | null>(null);
  const selectedPlace = trpc.placeAuthority.resolveSearchPlace.useQuery(
    { placeId: canonicalPlaceId || '' },
    { enabled: Boolean(canonicalPlaceId), retry: false, staleTime: 300_000 },
  );
  useEffect(() => {
    const place = selectedPlace.data;
    setSelection(
      place
        ? {
            canonicalPlaceId: place.placeId,
            label: place.label,
            placeType: place.placeType,
            scope: place.searchScope,
            administrativeContext: place.administrativeContext,
            canonicalPath: place.canonicalPath,
          }
        : null,
    );
  }, [selectedPlace.data]);
  const [useTypes, setUseTypes] = useState<CommercialUseType[]>(() =>
    parseUseTypes(handoffParams.get('useTypes')),
  );
  const [minAreaM2, setMinAreaM2] = useState(numericParam('minAreaM2'));
  const [maxAreaM2, setMaxAreaM2] = useState(numericParam('maxAreaM2'));
  const [budget, setBudget] = useState(numericParam('maxMonthlyBudget'));
  const [availability, setAvailability] = useState<'now' | 'future' | ''>(
    handoffParams.get('availability') === 'now'
      ? 'now'
      : handoffParams.get('availability') === 'future'
        ? 'future'
        : '',
  );
  const [pricingMode, setPricingMode] = useState<'componentised' | 'gross_quote' | ''>(
    handoffParams.get('pricingMode') === 'componentised'
      ? 'componentised'
      : handoffParams.get('pricingMode') === 'gross_quote'
        ? 'gross_quote'
        : '',
  );
  const [minParkingBays, setMinParkingBays] = useState(numericParam('minParkingBays'));
  const [minEavesHeightM, setMinEavesHeightM] = useState(numericParam('minEavesHeightM'));
  const [minPowerCapacityKva, setMinPowerCapacityKva] = useState(
    numericParam('minPowerCapacityKva'),
  );
  const [minLoadingDocks, setMinLoadingDocks] = useState(numericParam('minLoadingDocks'));
  const [yardHardstand, setYardHardstand] = useState(handoffParams.get('yardHardstand') === '1');
  const [extractionCapability, setExtractionCapability] = useState(
    handoffParams.get('extractionCapability') === '1',
  );
  const [fitOutCondition, setFitOutCondition] = useState(
    handoffParams.get('fitOutCondition') || '',
  );
  const [backupPower, setBackupPower] = useState(handoffParams.get('backupPower') === '1');
  const [backupWater, setBackupWater] = useState(handoffParams.get('backupWater') === '1');
  const [fibreConnectivity, setFibreConnectivity] = useState(
    handoffParams.get('fibreConnectivity') === '1',
  );
  const [page, setPage] = useState(Number(handoffParams.get('page')) || 0);
  const [sortBy, setSortBy] = useState<CommercialSort>('relevance');
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);

  const numberParam = finiteNumber;
  const budgetValue = finiteNumber(budget);
  const searchInput = {
    canonicalPlaceId: canonicalPlaceId || '',
    useTypes: useTypes.length ? useTypes : undefined,
    minAreaM2: numberParam(minAreaM2),
    maxAreaM2: numberParam(maxAreaM2),
    maxMonthlyBudgetMinor: budgetValue !== undefined ? Math.round(budgetValue * 100) : undefined,
    availability: availability || undefined,
    pricingMode: pricingMode || undefined,
    fitOutCondition: fitOutCondition || undefined,
    minParkingBays: numberParam(minParkingBays),
    minEavesHeightM: numberParam(minEavesHeightM),
    minPowerCapacityKva: numberParam(minPowerCapacityKva),
    minLoadingDocks: numberParam(minLoadingDocks),
    yardHardstand: yardHardstand || undefined,
    extractionCapability: extractionCapability || undefined,
    backupPower: backupPower || undefined,
    backupWater: backupWater || undefined,
    fibreConnectivity: fibreConnectivity || undefined,
  };
  // The server requires a canonical Place; no Place chosen means no search.
  const results = trpc.commercial.search.useQuery(searchInput as any, {
    enabled: !unsupportedLocationScope && Boolean(canonicalPlaceId),
  });
  const allSpaces: any[] = useMemo(
    () => sortSpaces(results.data || [], sortBy),
    [results.data, sortBy],
  );
  const totalResults = allSpaces.length;
  const pageCount = Math.max(1, Math.ceil(totalResults / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visibleSpaces = allSpaces.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  useEffect(() => {
    const next = new URLSearchParams();
    if (canonicalPlaceId) next.set('canonicalPlaceId', canonicalPlaceId);
    if (useTypes.length) next.set('useTypes', useTypes.join(','));
    if (minAreaM2) next.set('minAreaM2', minAreaM2);
    if (maxAreaM2) next.set('maxAreaM2', maxAreaM2);
    if (budget) next.set('maxMonthlyBudget', budget);
    if (availability) next.set('availability', availability);
    if (pricingMode) next.set('pricingMode', pricingMode);
    if (fitOutCondition) next.set('fitOutCondition', fitOutCondition);
    if (minParkingBays) next.set('minParkingBays', minParkingBays);
    if (minEavesHeightM) next.set('minEavesHeightM', minEavesHeightM);
    if (minPowerCapacityKva) next.set('minPowerCapacityKva', minPowerCapacityKva);
    if (minLoadingDocks) next.set('minLoadingDocks', minLoadingDocks);
    if (yardHardstand) next.set('yardHardstand', '1');
    if (extractionCapability) next.set('extractionCapability', '1');
    if (backupPower) next.set('backupPower', '1');
    if (backupWater) next.set('backupWater', '1');
    if (fibreConnectivity) next.set('fibreConnectivity', '1');
    if (safePage > 0) next.set('page', String(safePage));
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${next.toString() ? `?${next}` : ''}`,
    );
  }, [
    availability,
    backupPower,
    backupWater,
    budget,
    extractionCapability,
    fibreConnectivity,
    fitOutCondition,
    canonicalPlaceId,
    maxAreaM2,
    minAreaM2,
    minEavesHeightM,
    minLoadingDocks,
    minParkingBays,
    minPowerCapacityKva,
    pricingMode,
    safePage,
    useTypes,
    yardHardstand,
  ]);

  const toggleUseType = (type: CommercialUseType) => {
    setUseTypes(current =>
      current.includes(type) ? current.filter(value => value !== type) : [...current, type],
    );
    setPage(0);
  };
  const changePage = (nextPage: number) => {
    setPage(Math.min(Math.max(nextPage, 0), pageCount - 1));
    window.scrollTo({ top: 0 });
  };

  const moreFilterCount = [
    maxAreaM2,
    pricingMode,
    fitOutCondition,
    minEavesHeightM,
    minPowerCapacityKva,
    minLoadingDocks,
    yardHardstand,
    extractionCapability,
    backupPower,
    backupWater,
    fibreConnectivity,
  ].filter(Boolean).length;
  const activeFilterCount =
    moreFilterCount +
    [useTypes.length ? 'use' : '', minAreaM2, budget, availability, minParkingBays].filter(Boolean)
      .length;

  const clearFilters = () => {
    setUseTypes([]);
    setMinAreaM2('');
    setMaxAreaM2('');
    setBudget('');
    setAvailability('');
    setPricingMode('');
    setMinParkingBays('');
    setMinEavesHeightM('');
    setMinPowerCapacityKva('');
    setMinLoadingDocks('');
    setYardHardstand(false);
    setExtractionCapability(false);
    setFitOutCondition('');
    setBackupPower(false);
    setBackupWater(false);
    setFibreConnectivity(false);
    setPage(0);
  };

  const chooseRelatedPlace = (placeId: string) => {
    setCanonicalPlaceId(placeId);
    setUnsupportedLocationScope(false);
    setPage(0);
  };
  const removePlace = () => {
    setSelection(null);
    setCanonicalPlaceId(undefined);
    setPage(0);
  };
  const focusPlaceSearch = () => {
    const input = document.getElementById('listing-navbar-location-input');
    if (input instanceof HTMLElement) input.focus();
  };

  const placeLabel = selection?.label || selectedPlace.data?.label || '';
  const labelFor = (options: readonly { value: string; label: string }[], value: string) =>
    options.find(option => option.value === value)?.label;
  const searchedSummary = [
    useTypes.length ? useTypes.map(commercialUseTypeLabel).join(' or ') : 'Any commercial space',
    placeLabel ? `in ${placeLabel}` : '',
    minAreaM2
      ? labelFor(COMMERCIAL_SPACE_SIZE_OPTIONS, minAreaM2) || `${minAreaM2} m² or more`
      : '',
    budget ? labelFor(COMMERCIAL_BUDGET_OPTIONS, budget) || `Up to R${budget} / month` : '',
    availability ? labelFor(COMMERCIAL_AVAILABILITY_OPTIONS, availability) : '',
    minParkingBays
      ? labelFor(COMMERCIAL_PARKING_OPTIONS, minParkingBays) || `${minParkingBays}+ bays`
      : '',
    moreFilterCount ? `${moreFilterCount} more filter${moreFilterCount === 1 ? '' : 's'}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const isLocality = selectedPlace.data?.searchScope === 'locality';
  // Some suburbs sit under a municipality that is context-only in the containment chain, so
  // the resolved Place carries no city id. Their page path still names the city page
  // (/gauteng/city-of-johannesburg/sandton), which our geography resolves.
  const pathSegments = (selectedPlace.data?.canonicalPath || '').split('/').filter(Boolean);
  const parentPath = pathSegments.length >= 3 ? `/${pathSegments.slice(0, -1).join('/')}` : null;
  const needsPathCity = isLocality && !selectedPlace.data?.cityPlaceId && Boolean(parentPath);
  const cityByPath = trpc.placeAuthority.resolveCanonicalUrl.useQuery(
    { path: (needsPathCity && parentPath) || '/' },
    { enabled: needsPathCity, retry: false, staleTime: 300_000 },
  );
  const pathCity =
    cityByPath.data && cityByPath.data.searchScope === 'metro_city' ? cityByPath.data : null;
  const cityPlaceId = selectedPlace.data?.cityPlaceId || pathCity?.placeId || undefined;
  const isSuburbSearch = isLocality && Boolean(cityPlaceId) && cityPlaceId !== canonicalPlaceId;
  const hasPlaceSearch = Boolean(canonicalPlaceId) && !unsupportedLocationScope;
  const searchedAndEmpty =
    hasPlaceSearch && !results.isLoading && !results.isError && totalResults === 0;
  const cityPlace = trpc.placeAuthority.resolveSearchPlace.useQuery(
    { placeId: (isSuburbSearch && cityPlaceId) || '' },
    {
      enabled: Boolean(isSuburbSearch && cityPlaceId && !pathCity),
      retry: false,
      staleTime: 300_000,
    },
  );
  const cityLabel = pathCity?.label || cityPlace.data?.label || 'the city';

  // Filter sections use the residential toolbar/sidebar primitives (FilterSection and the
  // same selection rows); only the commercial filter set differs.
  const choice = (label: string, selected: boolean, onClick: () => void) => (
    <button
      key={label}
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
    >
      <SelectionMark selected={selected} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
  const optionList = (
    groupLabel: string,
    anyLabel: string,
    options: readonly { value: string; label: string }[],
    value: string,
    onChange: (next: string) => void,
  ) => {
    const pick = (next: string) => {
      onChange(next);
      setPage(0);
    };
    return (
      <div role="group" aria-label={groupLabel} className="space-y-1">
        {choice(anyLabel, !value, () => pick(''))}
        {value && !options.some(option => option.value === value)
          ? choice(value, true, () => pick(value))
          : null}
        {options.map(option => choice(option.label, value === option.value, () => pick(option.value)))}
      </div>
    );
  };
  const toggleRow = (label: string, checked: boolean, onChange: (next: boolean) => void) => (
    <button
      key={label}
      type="button"
      aria-pressed={checked}
      onClick={() => {
        onChange(!checked);
        setPage(0);
      }}
      className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
    >
      <SelectionMark selected={checked} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
  const numberField = (
    ariaLabel: string,
    text: string,
    value: string,
    onChange: (next: string) => void,
  ) => (
    <label className="block space-y-1 text-xs font-semibold text-slate-700">
      <span>{text}</span>
      <Input
        aria-label={ariaLabel}
        type="number"
        min={0}
        value={value}
        className="h-10 rounded-lg border-slate-200 text-xs tabular-nums"
        onChange={event => {
          onChange(event.target.value);
          setPage(0);
        }}
      />
    </label>
  );

  const renderFilterSections = (variant: 'toolbar' | 'sidebar') => (
    <>
      <FilterSection title="Type of space" variant={variant}>
        <div role="group" aria-label="Type of space" className="space-y-1">
          {COMMERCIAL_USE_TYPES.map(type =>
            toggleRow(type.label, useTypes.includes(type.value), () => toggleUseType(type.value)),
          )}
        </div>
      </FilterSection>
      <FilterSection title="Space size" variant={variant}>
        {optionList('Space size', 'Any size', COMMERCIAL_SPACE_SIZE_OPTIONS, minAreaM2, setMinAreaM2)}
      </FilterSection>
      <FilterSection title="Monthly budget" variant={variant}>
        {optionList('Monthly budget', 'Any budget', COMMERCIAL_BUDGET_OPTIONS, budget, setBudget)}
      </FilterSection>
      <FilterSection title="Availability" variant={variant}>
        {optionList(
          'Availability',
          'Any availability',
          COMMERCIAL_AVAILABILITY_OPTIONS,
          availability,
          next => setAvailability(next as 'now' | 'future' | ''),
        )}
      </FilterSection>
      <FilterSection title="Parking" variant={variant}>
        {optionList(
          'Parking',
          'Any parking',
          COMMERCIAL_PARKING_OPTIONS,
          minParkingBays,
          setMinParkingBays,
        )}
      </FilterSection>
      <FilterSection
        title={`More filters${moreFilterCount ? ` (${moreFilterCount})` : ''}`}
        variant={variant}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {numberField('Maximum square metres', 'Largest size (m²)', maxAreaM2, setMaxAreaM2)}
            {numberField(
              'Minimum eaves height',
              'Eaves height, at least (m)',
              minEavesHeightM,
              setMinEavesHeightM,
            )}
            {numberField(
              'Minimum power capacity',
              'Power, at least (kVA)',
              minPowerCapacityKva,
              setMinPowerCapacityKva,
            )}
            {numberField(
              'Minimum loading docks',
              'Loading docks, at least',
              minLoadingDocks,
              setMinLoadingDocks,
            )}
          </div>
          <label className="block space-y-1 text-xs font-semibold text-slate-700">
            <span>Fit-out condition</span>
            <Input
              aria-label="Fit-out condition"
              value={fitOutCondition}
              placeholder="e.g. fitted"
              className="h-10 rounded-lg border-slate-200 text-xs"
              onChange={event => {
                setFitOutCondition(event.target.value);
                setPage(0);
              }}
            />
          </label>
          <div>
            <p className="mb-1 text-xs font-semibold text-slate-700">Rental basis</p>
            {optionList(
              'Rental basis',
              'Gross or componentised',
              [
                { value: 'gross_quote', label: 'Gross quote' },
                { value: 'componentised', label: 'Componentised quote' },
              ],
              pricingMode,
              next => setPricingMode(next as 'componentised' | 'gross_quote' | ''),
            )}
          </div>
          <div className="space-y-1">
            {toggleRow('Backup power', backupPower, setBackupPower)}
            {toggleRow('Backup water', backupWater, setBackupWater)}
            {toggleRow('Fibre connectivity', fibreConnectivity, setFibreConnectivity)}
            {toggleRow('Extraction capability', extractionCapability, setExtractionCapability)}
            {toggleRow('Yard / hardstand', yardHardstand, setYardHardstand)}
          </div>
          <p className="text-xs text-slate-500">
            Costs that are not known yet are never counted as R0, so a monthly budget only matches
            spaces whose recurring costs are all confirmed.
          </p>
        </div>
      </FilterSection>
    </>
  );

  const heading = placeLabel
    ? `Commercial space to let in ${placeLabel}`
    : 'Commercial space to let';
  const breadcrumbs: BreadcrumbItem[] = [
    { label: 'Home', href: '/' },
    { label: 'Commercial', href: '/commercial' },
    ...(placeLabel
      ? [{ label: placeLabel, href: `/commercial?canonicalPlaceId=${canonicalPlaceId ?? ''}` }]
      : []),
  ];
  const isSearching = hasPlaceSearch && results.isLoading;
  const hasSearchError = hasPlaceSearch && results.isError;
  const resultCount = hasPlaceSearch && !isSearching && !hasSearchError ? totalResults : undefined;
  const statusLabel = isSearching
    ? 'Finding commercial space that matches your search'
    : hasSearchError
      ? 'Commercial results are temporarily unavailable'
      : resultCount !== undefined
        ? `${resultCount} ${resultCount === 1 ? 'space' : 'spaces'} available`
        : 'Offices, industrial and logistics space, and retail space to let.';
  const showControls = hasPlaceSearch && !isSearching && !hasSearchError;
  const nearbyProps = {
    placeId: canonicalPlaceId,
    enabled: hasPlaceSearch && isLocality,
    onSelect: chooseRelatedPlace,
  };

  return (
    <div className="min-h-screen bg-[#f7f8fa]">
      <MetaControl forceNoIndex title={`${heading} | Property Listify`} />
      <CanonicalPlaceSearchBar
        commercial={{
          placeId: canonicalPlaceId,
          selection,
          onSearch: value => {
            setSelection(value);
            setCanonicalPlaceId(value.canonicalPlaceId);
            setUnsupportedLocationScope(false);
            setPage(0);
          },
        }}
      />

      <div className="sticky top-[76px] z-30 hidden lg:block">
        <SidebarFilters
          variant="toolbar"
          ariaLabel="Commercial filters"
          filters={NO_FILTERS}
          onFilterChange={noop}
          onReset={clearFilters}
          sections={renderFilterSections('toolbar')}
        />
        <div className="border-b border-slate-200 bg-[#f7f8fa]">
          <div className="mx-auto flex min-h-[56px] max-w-[1240px] items-center justify-between gap-4 px-4 py-2 sm:px-6 lg:px-8">
            <ResultsHeaderActions
              viewMode="list"
              sortBy={sortBy}
              onViewModeChange={noop}
              onSortChange={next => {
                setSortBy(next as CommercialSort);
                setPage(0);
              }}
              showViewToggle={false}
              sortOptions={COMMERCIAL_SORT_OPTIONS}
              className="lg:shrink-0"
            />
          </div>
        </div>
      </div>

      <main id="main-content" tabIndex={-1} className="outline-none">
        <div className="mx-auto w-full max-w-[1240px] px-4 pb-32 pt-6 sm:px-6 md:pt-8 lg:px-8 lg:pb-16">
          <div className="w-full">
            <div className="mb-5">
              <div className="mb-4">
                <Breadcrumbs items={breadcrumbs} />
              </div>

              <ResultsHeader
                title={heading}
                scopeLabels={[
                  'To let',
                  ...useTypes.map(commercialUseTypeLabel),
                ]}
                selectedLocation={
                  placeLabel
                    ? {
                        label: placeLabel,
                        contextLabel:
                          selection?.administrativeContext ||
                          selectedPlace.data?.administrativeContext ||
                          undefined,
                        onRemove: removePlace,
                        onChange: focusPlaceSearch,
                      }
                    : undefined
                }
                resultCount={resultCount}
                countLabel={statusLabel}
                isLoading={isSearching}
                hasError={hasSearchError}
                viewMode="list"
                sortBy={sortBy}
                onViewModeChange={noop}
                onSortChange={next => {
                  setSortBy(next as CommercialSort);
                  setPage(0);
                }}
                showViewToggle={false}
                sortOptions={COMMERCIAL_SORT_OPTIONS}
                hideDesktopActions
              />
            </div>

            {hasPlaceSearch ? (
              <div className="lg:hidden">
                <NearbyAreaRefinement commercial={nearbyProps} />
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start lg:gap-7 xl:gap-8">
              <div className="order-1 min-w-0" aria-live="polite">
                {unsupportedLocationScope ? (
                  <SearchResultsUnavailableState
                    title="Search location unavailable"
                    description="This link used a location we no longer support. Choose a city or suburb to continue."
                  />
                ) : !canonicalPlaceId ? (
                  <Empty
                    role="status"
                    data-testid="commercial-choose-place"
                    className="mx-auto max-w-2xl border border-slate-200 bg-white py-14"
                  >
                    <EmptyHeader>
                      <EmptyMedia variant="icon" className="bg-slate-100 text-slate-500">
                        <Search className="h-6 w-6" />
                      </EmptyMedia>
                      <EmptyTitle className="text-slate-900">Choose where to look</EmptyTitle>
                      <EmptyDescription className="max-w-lg text-slate-600">
                        Choose a city or suburb to see commercial spaces to let.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : isSearching ? (
                  <div className="flex items-center justify-center py-20">
                    <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
                  </div>
                ) : hasSearchError ? (
                  <div
                    role="alert"
                    className="mx-auto max-w-2xl border border-rose-200 bg-rose-50 px-6 py-14 text-center"
                  >
                    <h2 className="text-lg font-semibold text-rose-950">Search unavailable</h2>
                    <p className="mt-2 text-sm text-rose-800">
                      Commercial search is temporarily unavailable. Please try again.
                    </p>
                    <Button className="mt-5" onClick={() => window.location.reload()}>
                      Try again
                    </Button>
                  </div>
                ) : searchedAndEmpty ? (
                  <SearchResultsEmptyState
                    filters={NO_FILTERS}
                    transactionType="to-rent"
                    title="No commercial space to let matches this search yet"
                    searchDescription={`You searched: ${searchedSummary}`}
                    clearAllLabel="Clear filters"
                    showClearAll={activeFilterCount > 0}
                    onClearAllFilters={clearFilters}
                    onClearFilterKeys={noop}
                    onSwitchToSource={noop}
                    onChangeLocations={focusPlaceSearch}
                    extraActions={
                      isSuburbSearch && cityPlaceId
                        ? [
                            {
                              key: 'city',
                              label: `See all of ${cityLabel}`,
                              onClick: () => chooseRelatedPlace(cityPlaceId),
                            },
                          ]
                        : []
                    }
                  />
                ) : (
                  <>
                    <div className="flex flex-col gap-4 sm:gap-5 lg:gap-6">
                      {visibleSpaces.map((space: any) => (
                        <ListingResultCard
                          key={space.availability.id}
                          data={commercialCardData(space)}
                        />
                      ))}
                    </div>

                    {totalResults > PAGE_SIZE ? (
                      <nav
                        aria-label="Result pages"
                        className="mt-8 flex flex-col items-center justify-center gap-3"
                      >
                        <div className="flex items-center justify-center gap-4">
                          <Button
                            variant="outline"
                            disabled={safePage === 0}
                            onClick={() => changePage(safePage - 1)}
                          >
                            Previous
                          </Button>
                          <span className="text-sm text-muted-foreground">
                            Page {safePage + 1} of {pageCount}
                          </span>
                          <Button
                            variant="outline"
                            disabled={safePage >= pageCount - 1}
                            onClick={() => changePage(safePage + 1)}
                          >
                            Next
                          </Button>
                        </div>
                      </nav>
                    ) : null}
                  </>
                )}
              </div>

              <aside
                className="order-2 hidden self-start flex-col gap-6 lg:sticky lg:top-[188px] lg:flex"
                aria-label="Nearby areas and sponsored content"
              >
                {hasPlaceSearch ? <NearbyAreaRefinement commercial={nearbyProps} /> : null}
                <SearchResultsSponsorSlot sponsor={undefined} />
              </aside>
            </div>
          </div>
        </div>
      </main>

      {showControls ? (
        <MobileStickyControls
          onOpenFilters={() => setIsMobileFilterOpen(true)}
          currentView="list"
          onViewChange={noop}
          onSortChange={next => {
            setSortBy(next as CommercialSort);
            setPage(0);
          }}
          currentSort={sortBy}
          resultCount={resultCount}
          showViewToggle={false}
          sortOptions={COMMERCIAL_SORT_OPTIONS}
          countSuffix="available"
        />
      ) : null}

      <MobileFilterDrawer
        isOpen={isMobileFilterOpen}
        onClose={() => setIsMobileFilterOpen(false)}
        filters={NO_FILTERS}
        onFilterChange={noop}
        title="Filter commercial space"
        ariaLabel="Commercial filters"
        onReset={clearFilters}
        sections={renderFilterSections('sidebar')}
      />
    </div>
  );
}
