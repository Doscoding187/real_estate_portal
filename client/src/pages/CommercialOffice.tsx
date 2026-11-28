import { Link } from 'wouter';
import { useEffect, useMemo, useState } from 'react';
import { trpc } from '@/lib/trpc';
import {
  CanonicalPlaceSelector,
  type CanonicalPlaceSelection,
} from '@/components/location/CanonicalPlaceSelector';
import { isCanonicalPlaceId } from '@shared/placeAuthority';
import { finiteNumber, money, moneyRange } from '@/lib/commercialMoney';
import { ListingNavbar } from '@/components/ListingNavbar';
import { Footer } from '@/components/Footer';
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

function primaryCommercialImage(space: any): string | null {
  const images = (Array.isArray(space?.media) ? space.media : []).filter(
    (item: any) =>
      item?.mediaType === 'image' && typeof item.url === 'string' && item.url.trim().length > 0,
  );
  const primary = images.find((item: any) => Number(item.isPrimary) === 1) || images[0];
  return primary?.url || null;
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
  const allSpaces: any[] = results.data || [];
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
  const [moreOpen, setMoreOpen] = useState(false);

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
  const searchedAndEmpty =
    Boolean(canonicalPlaceId) &&
    !unsupportedLocationScope &&
    !results.isLoading &&
    !results.isError &&
    totalResults === 0;
  const cityPlace = trpc.placeAuthority.resolveSearchPlace.useQuery(
    { placeId: (isSuburbSearch && cityPlaceId) || '' },
    {
      enabled: Boolean(isSuburbSearch && cityPlaceId && !pathCity),
      retry: false,
      staleTime: 300_000,
    },
  );
  const nearby = trpc.placeAuthority.getNearbyPlaces.useQuery(
    { canonicalPlaceIds: [canonicalPlaceId || ''] },
    {
      enabled: searchedAndEmpty && selectedPlace.data?.searchScope === 'locality',
      retry: false,
      staleTime: 300_000,
    },
  );
  const nearbyAreas = (nearby.data ?? []).slice(0, 5);

  const selectClass = 'h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm';
  const optionSelect = (
    ariaLabel: string,
    anyLabel: string,
    options: readonly { value: string; label: string }[],
    value: string,
    onChange: (next: string) => void,
  ) => (
    <select
      aria-label={ariaLabel}
      className={selectClass}
      value={value}
      onChange={event => {
        onChange(event.target.value);
        setPage(0);
      }}
    >
      <option value="">{anyLabel}</option>
      {value && !options.some(option => option.value === value) ? (
        <option value={value}>{value}</option>
      ) : null}
      {options.map(option => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
  const numberField = (
    ariaLabel: string,
    text: string,
    value: string,
    onChange: (next: string) => void,
  ) => (
    <label className="grid gap-1 text-sm">
      <span>{text}</span>
      <input
        aria-label={ariaLabel}
        className="h-10 rounded-lg border border-slate-300 px-3"
        type="number"
        min="0"
        value={value}
        onChange={event => {
          onChange(event.target.value);
          setPage(0);
        }}
      />
    </label>
  );
  const checkField = (
    ariaLabel: string,
    text: string,
    checked: boolean,
    onChange: (next: boolean) => void,
  ) => (
    <label className="flex items-center gap-2 text-sm">
      <input
        aria-label={ariaLabel}
        type="checkbox"
        checked={checked}
        onChange={event => {
          onChange(event.target.checked);
          setPage(0);
        }}
      />
      {text}
    </label>
  );

  const heading = placeLabel
    ? `Commercial space to let in ${placeLabel}`
    : 'Commercial space to let';

  return (
    <div className="min-h-screen bg-slate-50 pt-16">
      <ListingNavbar neutralSearch />
      <main id="main-content" className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm text-slate-600">
          <Link href="/" className="underline-offset-4 hover:underline">
            Home
          </Link>
          <span aria-hidden="true">›</span>
          {placeLabel ? (
            <>
              <Link href="/commercial" className="underline-offset-4 hover:underline">
                Commercial
              </Link>
              <span aria-hidden="true">›</span>
              <span aria-current="page" className="text-slate-900">
                {placeLabel}
              </span>
            </>
          ) : (
            <span aria-current="page" className="text-slate-900">
              Commercial
            </span>
          )}
        </nav>

        <section>
          <h1 className="text-2xl font-semibold text-slate-900 sm:text-3xl">{heading}</h1>
          <p className="mt-1 text-slate-600">
            {canonicalPlaceId && !unsupportedLocationScope && !results.isLoading && !results.isError
              ? `${totalResults} ${totalResults === 1 ? 'space' : 'spaces'} available`
              : 'Offices, industrial and logistics space, and retail space to let.'}
          </p>
        </section>

        {unsupportedLocationScope ? (
          <p
            role="alert"
            className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
          >
            This link used a location we no longer support. Choose a city or suburb to continue.
          </p>
        ) : null}

        <section
          className="space-y-4 rounded-xl border bg-white p-4 shadow-sm"
          aria-label="Commercial filters"
        >
          <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] md:items-end">
            <CanonicalPlaceSelector
              value={selection}
              onChange={value => {
                setSelection(value);
                setCanonicalPlaceId(value?.canonicalPlaceId);
                setUnsupportedLocationScope(false);
                setPage(0);
              }}
              purpose="search"
              label="Location"
              placeholder="Search a city or suburb"
            />
            {optionSelect(
              'Space size',
              'Any size',
              COMMERCIAL_SPACE_SIZE_OPTIONS,
              minAreaM2,
              setMinAreaM2,
            )}
            {optionSelect(
              'Monthly budget',
              'Any budget',
              COMMERCIAL_BUDGET_OPTIONS,
              budget,
              setBudget,
            )}
            {optionSelect(
              'Availability',
              'Any availability',
              COMMERCIAL_AVAILABILITY_OPTIONS,
              availability,
              next => setAvailability(next as 'now' | 'future' | ''),
            )}
            {optionSelect(
              'Parking',
              'Any parking',
              COMMERCIAL_PARKING_OPTIONS,
              minParkingBays,
              setMinParkingBays,
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-slate-700">Type of space</span>
            {COMMERCIAL_USE_TYPES.map(type => (
              <label
                key={type.value}
                className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${
                  useTypes.includes(type.value)
                    ? 'border-sky-600 bg-sky-50 text-sky-800'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  aria-label={type.label}
                  checked={useTypes.includes(type.value)}
                  onChange={() => toggleUseType(type.value)}
                />
                {type.label}
              </label>
            ))}
            <button
              type="button"
              className="ml-auto rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium"
              aria-expanded={moreOpen}
              aria-controls="commercial-more-filters"
              onClick={() => setMoreOpen(open => !open)}
            >
              More filters{moreFilterCount ? ` (${moreFilterCount})` : ''}
            </button>
            {activeFilterCount > 0 ? (
              <button
                type="button"
                className="text-sm font-medium text-sky-700 underline-offset-4 hover:underline"
                onClick={clearFilters}
              >
                Clear filters
              </button>
            ) : null}
          </div>

          {moreOpen ? (
            <div id="commercial-more-filters" className="space-y-4 border-t pt-4">
              <div className="grid gap-3 md:grid-cols-4">
                {numberField('Maximum square metres', 'Largest size (m²)', maxAreaM2, setMaxAreaM2)}
                <label className="grid gap-1 text-sm">
                  <span>Rental basis</span>
                  <select
                    aria-label="Rental basis"
                    className={selectClass}
                    value={pricingMode}
                    onChange={event => {
                      setPricingMode(event.target.value as 'componentised' | 'gross_quote' | '');
                      setPage(0);
                    }}
                  >
                    <option value="">Gross or componentised</option>
                    <option value="gross_quote">Gross quote</option>
                    <option value="componentised">Componentised quote</option>
                  </select>
                </label>
                <label className="grid gap-1 text-sm">
                  <span>Fit-out condition</span>
                  <input
                    aria-label="Fit-out condition"
                    className="h-10 rounded-lg border border-slate-300 px-3"
                    value={fitOutCondition}
                    onChange={event => {
                      setFitOutCondition(event.target.value);
                      setPage(0);
                    }}
                    placeholder="e.g. fitted"
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-4">
                {checkField('Backup power', 'Backup power', backupPower, setBackupPower)}
                {checkField('Backup water', 'Backup water', backupWater, setBackupWater)}
                {checkField('Fibre', 'Fibre connectivity', fibreConnectivity, setFibreConnectivity)}
                {checkField(
                  'Extraction capability',
                  'Extraction capability',
                  extractionCapability,
                  setExtractionCapability,
                )}
              </div>
              {
                <div className="grid gap-3 md:grid-cols-4">
                  {numberField(
                    'Minimum eaves height',
                    'Eaves height, at least (m)',
                    minEavesHeightM,
                    setMinEavesHeightM,
                  )}
                  {numberField(
                    'Minimum power capacity',
                    'Power capacity, at least (kVA)',
                    minPowerCapacityKva,
                    setMinPowerCapacityKva,
                  )}
                  {numberField(
                    'Minimum loading docks',
                    'Loading docks, at least',
                    minLoadingDocks,
                    setMinLoadingDocks,
                  )}
                  <div className="self-end pb-2">
                    {checkField(
                      'Yard or hardstand',
                      'Yard / hardstand',
                      yardHardstand,
                      setYardHardstand,
                    )}
                  </div>
                </div>
              }
            </div>
          ) : null}
          <p className="text-xs text-slate-500">
            Costs that are not known yet are never counted as R0, so a monthly budget only matches
            spaces whose recurring costs are all confirmed.
          </p>
        </section>

        <section className="grid gap-4 md:grid-cols-2" aria-live="polite">
          {visibleSpaces.map((space: any) => {
            const image = primaryCommercialImage(space);
            return (
              <Link
                key={space.availability.id}
                href={space.href}
                className="overflow-hidden rounded border hover:border-sky-500"
              >
                {image ? (
                  <img
                    src={image}
                    alt={`${space.asset.name} — ${space.space.identifier}`}
                    className="aspect-[16/7] w-full object-cover"
                    loading="lazy"
                  />
                ) : null}
                <div className="p-5">
                  <p className="font-semibold">{space.title || space.space.identifier}</p>
                  <p className="text-sm text-slate-600">
                    {space.asset.name} —{' '}
                    {space.canonicalPlace?.label || 'Location not assigned to an admitted Place'}
                  </p>
                  <p>
                    {space.space.identifier} · {Number(space.space.rentableAreaM2).toLocaleString()}{' '}
                    m² · {commercialUseTypeLabel(space.space.useType)}
                  </p>
                  <p className="mt-2">
                    {space.pricing.quotedRent
                      ? `${money(space.pricing.quotedRent.amountMinor)} / ${
                          space.pricing.quotedRent.chargeBasis === 'per_m2_month' ? 'm²' : 'month'
                        } quoted`
                      : 'Quoted rent to confirm'}
                  </p>
                  <p className="font-medium">
                    Estimated occupancy:{' '}
                    {moneyRange(
                      space.costPassport.monthlyMinimumMinor,
                      space.costPassport.monthlyMaximumMinor,
                    )}{' '}
                    / month
                  </p>
                  {space.costPassport.unknownComponentCodes.length ? (
                    <p className="text-sm text-amber-700">
                      Still unresolved:{' '}
                      {space.costPassport.unknownComponentCodes.join(', ').replace(/_/g, ' ')}
                    </p>
                  ) : null}
                  <p className="mt-2 text-sm text-slate-700">
                    {space.availability.label}
                    {space.availability.confirmedAt
                      ? ` · confirmed ${String(space.availability.confirmedAt).slice(0, 10)}`
                      : ''}
                    {space.availability.source ? ` by ${space.availability.source}` : ''}
                  </p>
                </div>
              </Link>
            );
          })}
        </section>

        {results.isError ? (
          <p role="alert" className="rounded border border-rose-200 bg-rose-50 p-3 text-rose-900">
            Commercial search is temporarily unavailable. Please try again.
          </p>
        ) : null}

        {!canonicalPlaceId && !unsupportedLocationScope ? (
          <p className="rounded-xl border bg-white p-5 text-slate-700">
            Choose a city or suburb to see commercial spaces to let.
          </p>
        ) : null}

        {searchedAndEmpty ? (
          <section
            aria-label="No matching spaces"
            className="space-y-4 rounded-xl border bg-white p-5"
          >
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                No commercial space to let matches this search yet
              </h2>
              <p className="mt-1 text-sm text-slate-600">You searched: {searchedSummary}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeFilterCount > 0 ? (
                <button
                  type="button"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium"
                  onClick={clearFilters}
                >
                  Clear filters
                </button>
              ) : null}
              {isSuburbSearch && cityPlaceId ? (
                <button
                  type="button"
                  className="rounded-lg border border-sky-600 px-3 py-2 text-sm font-medium text-sky-800"
                  onClick={() => chooseRelatedPlace(cityPlaceId)}
                >
                  See all of {pathCity?.label || cityPlace.data?.label || 'the city'}
                </button>
              ) : null}
            </div>
            {nearbyAreas.length ? (
              <div>
                <h3 className="text-sm font-medium text-slate-700">Nearby suburbs</h3>
                <div className="mt-2 flex flex-wrap gap-2">
                  {nearbyAreas.map(area => (
                    <button
                      key={area.placeId}
                      type="button"
                      className="rounded-full border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm"
                      onClick={() => chooseRelatedPlace(area.placeId)}
                    >
                      {area.name}
                      <span className="ml-1 text-slate-500">{area.distanceKm.toFixed(1)} km</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        {totalResults > PAGE_SIZE ? (
          <nav
            aria-label="Result pages"
            className="flex items-center justify-between rounded border bg-white p-4"
          >
            <button
              className="rounded border px-3 py-2 disabled:opacity-40"
              disabled={safePage === 0}
              onClick={() => changePage(safePage - 1)}
            >
              Previous
            </button>
            <p className="text-sm text-slate-600">
              Page {safePage + 1} of {pageCount} · {totalResults} spaces
            </p>
            <button
              className="rounded border px-3 py-2 disabled:opacity-40"
              disabled={safePage >= pageCount - 1}
              onClick={() => changePage(safePage + 1)}
            >
              Next
            </button>
          </nav>
        ) : null}
      </main>
      <Footer />
    </div>
  );
}
