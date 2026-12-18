import { useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Building2,
  Handshake,
  Home,
  KeyRound,
  MapPin,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Link } from 'wouter';
import {
  CanonicalPlaceSelector,
  type CanonicalPlaceSelection,
} from '@/components/location/CanonicalPlaceSelector';
import {
  agencyPropertySpecialisationLabel,
  agencyServiceLabel,
  type AgencyPropertySpecialisationKey,
  type AgencyServiceKey,
} from '@shared/agencyDiscoveryCatalogues';
import type {
  AgencyCatalogueFacet,
  AgencyCityFacet,
  AgencyDiscoveryClassification,
  AgencyGeographyFacets,
} from '@/lib/agencyDiscovery';
import type { AgencyDiscoveryPreviewState } from '@/lib/agencyDiscoveryPreviewFixtures';
import { AgencyDirectoryCard, type AgencyDirectoryCardData } from './AgencyDirectoryCard';
import {
  AGENCY_CLASSIFICATION_COLLECTION_TITLES,
  AgencyClassificationTabs,
  agencyClassificationLabel,
} from './AgencyClassificationTabs';

const SPECIALISATION_ENTRY_POINTS: Array<{
  key: AgencyPropertySpecialisationKey;
  image: string;
}> = [
  { key: 'residential_property', image: '/images/categories/houses-480.webp' },
  { key: 'luxury_property', image: '/properties/property-detail-preview-v1/pool-garden.webp' },
  { key: 'apartments_and_sectional_title', image: '/images/categories/apartments-320.webp' },
  { key: 'commercial_property', image: '/images/categories/offices-480.webp' },
  { key: 'new_developments', image: '/properties/40O7UI0lbxUn.jpg' },
  { key: 'land_and_plots', image: '/images/categories/plots-and-land-480.webp' },
];

const EXTRA_SPECIALISATION_IMAGES: Partial<Record<AgencyPropertySpecialisationKey, string>> = {
  industrial_property: '/properties/cb6IeI4pBCAG.jpg',
  investment_property: '/properties/OSNX9i1Pc92d.jpg',
  student_accommodation: '/images/categories/townhouses-480.webp',
  affordable_housing: '/images/categories/cluster-homes-320.webp',
};

const SERVICE_ENTRY_POINTS: Array<{
  key: string;
  label: string;
  description: string;
  service: AgencyServiceKey;
  icon: typeof Home;
}> = [
  {
    key: 'buying',
    label: 'Buying a property',
    description: 'Agencies handling property sales',
    service: 'property_sales',
    icon: Home,
  },
  {
    key: 'selling',
    label: 'Selling your property',
    description: 'Sales and pricing guidance',
    service: 'property_sales',
    icon: KeyRound,
  },
  {
    key: 'renting',
    label: 'Renting a home',
    description: 'Letting and rental agencies',
    service: 'rentals_and_letting',
    icon: Search,
  },
  {
    key: 'letting',
    label: 'Letting your property',
    description: 'Tenant sourcing and lease support',
    service: 'rentals_and_letting',
    icon: Handshake,
  },
  {
    key: 'management',
    label: 'Property management',
    description: 'Ongoing rental and tenant management',
    service: 'property_management',
    icon: Building2,
  },
  {
    key: 'valuations',
    label: 'Property valuations',
    description: 'Valuation guidance for owners',
    service: 'property_valuations',
    icon: BadgeCheck,
  },
];

export function AgencyDirectoryLanding({
  geography,
  serviceFacets,
  specialisationFacets,
  activeProvince,
  onProvinceChange,
  onCitySelect,
  onViewProvince,
  nameQuery,
  onNameQueryChange,
  placeDraft,
  onPlaceDraftChange,
  onSearchSubmit,
  onSpecialisationSelect,
  onServiceSelect,
  landingClassification,
  onLandingClassificationChange,
  collection,
  collectionTotalCount,
  totalAgencyCount,
  hasNewOnPlatform,
  previewMode,
  previewState,
  onViewAllCollection,
  onBackToDiscovery,
  isLoading,
  isError,
  onRetry,
  emptyCollectionFallback,
}: {
  geography: AgencyGeographyFacets;
  serviceFacets: Array<AgencyCatalogueFacet<AgencyServiceKey>>;
  specialisationFacets: Array<AgencyCatalogueFacet<AgencyPropertySpecialisationKey>>;
  activeProvince: string;
  onProvinceChange: (province: string) => void;
  onCitySelect: (provinceName: string, city: AgencyCityFacet) => void;
  onViewProvince: (provinceName: string) => void;
  nameQuery: string;
  onNameQueryChange: (value: string) => void;
  placeDraft: CanonicalPlaceSelection | null;
  onPlaceDraftChange: (place: CanonicalPlaceSelection | null) => void;
  onSearchSubmit: () => void;
  onSpecialisationSelect: (key: AgencyPropertySpecialisationKey) => void;
  onServiceSelect: (key: AgencyServiceKey) => void;
  landingClassification: AgencyDiscoveryClassification;
  onLandingClassificationChange: (value: AgencyDiscoveryClassification) => void;
  collection: AgencyDirectoryCardData[];
  collectionTotalCount: number;
  totalAgencyCount: number;
  hasNewOnPlatform: boolean;
  previewMode: boolean;
  previewState: AgencyDiscoveryPreviewState;
  onViewAllCollection: (classification: AgencyDiscoveryClassification) => void;
  onBackToDiscovery: () => void;
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
  emptyCollectionFallback?: ReactNode;
}) {
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeValidationError, setPlaceValidationError] = useState<string | null>(null);
  const unconfirmedPlace = Boolean(placeQuery.trim() && !placeDraft);
  const handlePlaceDraftChange = (place: CanonicalPlaceSelection | null) => {
    setPlaceValidationError(null);
    onPlaceDraftChange(place);
    setPlaceQuery(place?.label ?? '');
  };
  const handlePlaceQueryChange = (value: string) => {
    setPlaceQuery(value);
    setPlaceValidationError(null);
  };

  const provinceData =
    geography.provinces.find(province => province.name === activeProvince) ??
    geography.provinces[0];
  const provinceName = provinceData?.name ?? activeProvince;
  const provinceCities = geography.cities.filter(city => city.provinceName === provinceName);
  const serviceCounts = new Map(serviceFacets.map(facet => [facet.key, facet.count]));
  const specialisationCounts = new Map(specialisationFacets.map(facet => [facet.key, facet.count]));
  const serviceEntryPoints = SERVICE_ENTRY_POINTS.flatMap(entry => {
    const count = serviceCounts.get(entry.service) ?? 0;
    return count > 0 ? [{ ...entry, count }] : [];
  });
  const representedServices = new Set(serviceEntryPoints.map(entry => entry.service));
  const extraServiceFacets = serviceFacets.filter(facet => !representedServices.has(facet.key));
  const primarySpecialisations = SPECIALISATION_ENTRY_POINTS.flatMap(entry => {
    const count = specialisationCounts.get(entry.key) ?? 0;
    return count > 0 ? [{ ...entry, count }] : [];
  });
  const primaryKeys = new Set(primarySpecialisations.map(entry => entry.key));
  const extraSpecialisations = specialisationFacets.filter(
    facet => !primaryKeys.has(facet.key) && Boolean(EXTRA_SPECIALISATION_IMAGES[facet.key]),
  );
  const showAllButtonLabel =
    landingClassification === 'all'
      ? 'View all agencies'
      : `View all ${collectionTotalCount.toLocaleString('en-ZA')} ${agencyClassificationLabel(
          landingClassification,
        )} agencies`;

  return (
    <main className="flex-1 bg-white" data-testid="agency-directory-landing">
      <section className="border-b border-[#DCE6F0] bg-[linear-gradient(180deg,#EAF3FA_0%,#F8FBFE_100%)]">
        <div className="mx-auto max-w-[1280px] px-5 py-6 md:px-8 md:py-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onBackToDiscovery}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#DCE6F0] bg-white px-4 text-sm font-bold text-[#005CA8] transition hover:border-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Agency Discovery
            </button>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#5B6B7F]">
              Agency Directory
            </p>
          </div>

          <div className="mt-4 max-w-[780px]">
            <h1 className="text-[28px] font-bold leading-[1.12] tracking-[-0.025em] text-[#10223E] sm:text-[34px] md:text-[38px]">
              Find an agency by area, specialisation or service.
            </h1>
            <p className="mt-2.5 max-w-[660px] text-sm leading-6 text-[#475569] md:text-base">
              Search by agency name or location, explore your province, or start with what you need.
              You can refine by city, suburb, service and specialisation once you see results.
            </p>
          </div>

          <form
            className="mt-5 rounded-2xl border border-[#DCE6F0] bg-white p-4 shadow-[0_12px_34px_rgba(16,34,62,0.08)] md:p-5"
            onSubmit={event => {
              event.preventDefault();
              if (unconfirmedPlace) {
                setPlaceValidationError(
                  'Select a location from the list, or clear the location field to search all areas.',
                );
                return;
              }
              setPlaceValidationError(null);
              onSearchSubmit();
            }}
          >
            <div className="grid gap-3 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)_auto] md:items-start">
              <label className="flex min-w-0 flex-col gap-1">
                <span className="block min-h-[18px] text-xs font-bold uppercase leading-[18px] tracking-[0.1em] text-[#475569]">
                  Agency name
                </span>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7B8DA3]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={nameQuery}
                    onChange={event => onNameQueryChange(event.target.value)}
                    placeholder="Search by agency name"
                    aria-label="Agency name"
                    className="h-[46px] min-h-[46px] w-full rounded-xl border border-[#D6E2EF] bg-white pl-9 pr-3 text-base text-[#10223E] outline-none transition placeholder:text-[#7B8DA3] focus-visible:border-[#005CA8] focus-visible:ring-2 focus-visible:ring-[#005CA8]/20 md:text-sm"
                  />
                </div>
              </label>
              <div className="min-w-0">
                <CanonicalPlaceSelector
                  value={placeDraft}
                  onChange={handlePlaceDraftChange}
                  onQueryChange={handlePlaceQueryChange}
                  purpose="search"
                  clearable
                  compact
                  inputId="agency-directory-landing-place"
                  label="Location"
                  labelClassName="block min-h-[18px] text-xs font-bold uppercase leading-[18px] tracking-[0.1em] text-[#475569]"
                  placeholder="City, town or suburb"
                  inputClassName="h-[46px] min-h-[46px] rounded-xl border-[#D6E2EF] text-base md:text-sm"
                  statusClassName="text-xs text-[#64748B]"
                />
              </div>
              <div className="flex flex-col gap-1">
                <span aria-hidden="true" className="hidden min-h-[18px] leading-[18px] md:block" />
                <button
                  type="submit"
                  className="inline-flex h-[46px] min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#005CA8] px-6 text-sm font-bold text-white shadow-sm transition hover:bg-[#004780] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005CA8] md:w-auto"
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                  Search agencies
                </button>
              </div>
            </div>
            <div aria-live="polite" className="mt-2 min-h-[16px] text-xs font-medium leading-4">
              {placeValidationError ? (
                <p role="alert" className="text-red-700">
                  {placeValidationError}
                </p>
              ) : unconfirmedPlace ? (
                <p role="status" className="text-amber-800">
                  Location not applied yet — choose a suggestion from the list or clear the field.
                </p>
              ) : null}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-3">
              <p className="inline-flex items-start gap-1.5 text-xs leading-5 text-[#64748B]">
                <ShieldCheck
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0D7A43]"
                  aria-hidden="true"
                />
                Verified agencies with active public profiles. Coverage is where an agency operates,
                not its office address.
              </p>
              <button
                type="button"
                onClick={() => onViewAllCollection('all')}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-2 text-sm font-bold text-[#005CA8] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
              >
                View all agencies
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>
        </div>
      </section>

      {isLoading ? (
        <section className="mx-auto max-w-[1280px] px-5 py-12 md:px-8" role="status">
          <p className="text-sm text-[#475569]">Loading agencies…</p>
        </section>
      ) : isError ? (
        <section className="mx-auto max-w-[1280px] px-5 py-10 md:px-8">
          <div
            className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800"
            role="alert"
          >
            <p>Agencies could not be loaded right now. Please try again in a moment.</p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="mt-3 inline-flex min-h-[40px] items-center rounded-lg border border-red-300 bg-white px-4 text-sm font-semibold text-red-800 hover:border-red-500"
              >
                Try again
              </button>
            )}
          </div>
        </section>
      ) : (
        <>
          <section
            className="mx-auto max-w-[1280px] px-5 py-8 md:px-8 md:py-9"
            aria-labelledby="directory-provinces-heading"
          >
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#005CA8]">
                  By province
                </p>
                <h2
                  id="directory-provinces-heading"
                  className="mt-1 text-2xl font-bold tracking-[-0.02em] text-[#10223E] md:text-[28px]"
                >
                  Start with a province
                </h2>
                <p className="mt-1 max-w-[680px] text-sm leading-6 text-[#5B6B7F]">
                  Choose a province to see cities and towns where agencies operate, then open a
                  local search or view all agencies in that province.
                </p>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Choose a province"
              className="scrollbar-hide -mx-1 mt-5 flex max-w-full gap-2 overflow-x-auto overscroll-x-contain px-1 py-0.5 md:flex-wrap"
            >
              {geography.provinces.map(province => {
                const active = province.name === provinceName;
                return (
                  <button
                    key={province.placeId}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onProvinceChange(province.name)}
                    className={`inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] ${
                      active
                        ? 'border-[#005CA8] bg-[#005CA8] text-white shadow-sm'
                        : 'border-[#DCE6F0] bg-white text-[#10223E] hover:border-[#005CA8] hover:text-[#005CA8]'
                    }`}
                  >
                    {province.name}
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        active ? 'bg-white/20 text-white' : 'bg-[#EDF5FC] text-[#005CA8]'
                      }`}
                    >
                      {province.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 grid gap-5 rounded-2xl border border-[#DCE6F0] bg-white p-5 shadow-[0_8px_24px_rgba(16,34,62,0.05)] md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xl font-bold text-[#10223E]">{provinceName}</h3>
                  <span className="rounded-full bg-[#EDF5FC] px-2.5 py-1 text-xs font-semibold text-[#005CA8]">
                    {provinceData?.count ?? 0}{' '}
                    {(provinceData?.count ?? 0) === 1 ? 'agency' : 'agencies'}
                  </span>
                </div>
                {provinceCities.length > 0 ? (
                  <>
                    <p className="mt-1 text-sm text-[#5B6B7F]">
                      Cities and towns with agency coverage in {provinceName}:
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {provinceCities.map(city => (
                        <button
                          key={city.canonicalPlaceId}
                          type="button"
                          onClick={() => onCitySelect(provinceName, city)}
                          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#DCE6F0] bg-[#F8FBFE] px-3.5 text-sm font-semibold text-[#10223E] transition hover:border-[#005CA8] hover:bg-white hover:text-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                        >
                          <MapPin className="h-4 w-4 text-[#005CA8]" aria-hidden="true" />
                          {city.name}
                          <span className="text-xs font-medium text-[#7B8DA3]">{city.count}</span>
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="mt-1 text-sm leading-6 text-[#5B6B7F]">
                    {provinceData?.count
                      ? `Agencies list coverage across ${provinceName}, but no city or town coverage is listed separately yet.`
                      : `No agencies currently list coverage in ${provinceName} yet.`}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onViewProvince(provinceName)}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#DCE6F0] bg-white px-4 text-sm font-bold text-[#005CA8] transition hover:border-[#005CA8] hover:bg-[#F7FAFD] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
              >
                View all agencies in {provinceName}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </section>

          {primarySpecialisations.length > 0 && (
            <section
              className="border-y border-[#E4ECF4] bg-[#F7FAFD] py-8 md:py-9"
              aria-labelledby="directory-specialisations-heading"
            >
              <div className="mx-auto max-w-[1280px] px-5 md:px-8">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#005CA8]">
                  Property specialisations
                </p>
                <h2
                  id="directory-specialisations-heading"
                  className="mt-1 text-2xl font-bold tracking-[-0.02em] text-[#10223E] md:text-[28px]"
                >
                  Find agencies by property specialisation
                </h2>
                <p className="mt-1 max-w-[700px] text-sm leading-6 text-[#5B6B7F]">
                  Explore agencies that declare expertise in the property type you have in mind.
                  Declarations are self-reported and not independently verified credentials.
                </p>
                <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
                  {primarySpecialisations.map(tile => (
                    <button
                      key={tile.key}
                      type="button"
                      onClick={() => onSpecialisationSelect(tile.key)}
                      className="group relative aspect-[4/3] overflow-hidden rounded-2xl border border-[#DCE6F0] text-left shadow-sm transition hover:-translate-y-0.5 hover:border-[#005CA8] hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                    >
                      <img
                        src={tile.image}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      />
                      <span className="absolute inset-0 bg-gradient-to-t from-[#071F38]/90 via-[#071F38]/20 to-transparent" />
                      <span className="absolute inset-x-0 bottom-0 p-3 text-white">
                        <span className="block text-sm font-bold leading-5">
                          {agencyPropertySpecialisationLabel(tile.key)}
                        </span>
                        <span className="mt-1 flex items-center gap-1 text-[11px] font-medium text-white/80">
                          {tile.count} {tile.count === 1 ? 'agency' : 'agencies'}
                          <ArrowUpRight
                            className="h-3.5 w-3.5 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                            aria-hidden="true"
                          />
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
                {extraSpecialisations.length > 0 && (
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-[#5B6B7F]">Also declared:</span>
                    {extraSpecialisations.map(facet => (
                      <button
                        key={facet.key}
                        type="button"
                        onClick={() => onSpecialisationSelect(facet.key)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#DCE6F0] bg-white px-3.5 text-xs font-semibold text-[#10223E] transition hover:border-[#005CA8] hover:text-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                      >
                        {agencyPropertySpecialisationLabel(facet.key)}
                        <span className="font-medium text-[#7B8DA3]">{facet.count}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {serviceEntryPoints.length > 0 && (
            <section
              className="mx-auto max-w-[1280px] px-5 py-8 md:px-8 md:py-9"
              aria-labelledby="directory-services-heading"
            >
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#005CA8]">
                By customer need
              </p>
              <h2
                id="directory-services-heading"
                className="mt-1 text-2xl font-bold tracking-[-0.02em] text-[#10223E] md:text-[28px]"
              >
                Find an agency by what you need
              </h2>
              <p className="mt-1 max-w-[700px] text-sm leading-6 text-[#5B6B7F]">
                Choose the service that matches your next step and explore agencies that declare it.
              </p>
              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {serviceEntryPoints.map(entry => {
                  const Icon = entry.icon;
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      onClick={() => onServiceSelect(entry.service)}
                      className="group flex min-h-[128px] flex-col rounded-2xl border border-[#DCE6F0] bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-[#005CA8] hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                    >
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EDF5FC] text-[#005CA8]">
                        <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                      </span>
                      <span className="mt-3 block text-sm font-bold leading-5 text-[#10223E]">
                        {entry.label}
                      </span>
                      <span className="mt-1 block text-xs leading-5 text-[#64748B]">
                        {entry.description}
                      </span>
                      <span className="mt-auto flex items-center justify-between pt-2 text-[11px] font-semibold text-[#005CA8]">
                        {entry.count} {entry.count === 1 ? 'agency' : 'agencies'}
                        <ArrowRight
                          className="h-3.5 w-3.5 transition group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
              {extraServiceFacets.length > 0 && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-[#5B6B7F]">Also declared:</span>
                  {extraServiceFacets.map(facet => (
                    <button
                      key={facet.key}
                      type="button"
                      onClick={() => onServiceSelect(facet.key)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#DCE6F0] bg-white px-3.5 text-xs font-semibold text-[#10223E] transition hover:border-[#005CA8] hover:text-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                    >
                      {agencyServiceLabel(facet.key)}
                      <span className="font-medium text-[#7B8DA3]">{facet.count}</span>
                    </button>
                  ))}
                </div>
              )}
              <p className="mt-4 text-[11px] leading-4 text-[#7B8DA3]">
                Services are declared by agencies and are not independently verified credentials.
              </p>
            </section>
          )}

          <section
            className="border-t border-[#E4ECF4] bg-[#F7FAFD] py-8 md:py-9"
            aria-labelledby="directory-collection-heading"
          >
            <div className="mx-auto max-w-[1280px] px-5 md:px-8">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#005CA8]">
                    Agency discovery
                  </p>
                  <h2
                    id="directory-collection-heading"
                    className="mt-1 text-2xl font-bold tracking-[-0.02em] text-[#10223E] md:text-[28px]"
                  >
                    {AGENCY_CLASSIFICATION_COLLECTION_TITLES[landingClassification]}
                  </h2>
                  <p className="mt-1 max-w-[720px] text-sm leading-6 text-[#5B6B7F]">
                    A bounded, fairly rotated selection of verified agencies. Choose a supported
                    classification or view all agencies when you are ready.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onViewAllCollection(landingClassification)}
                  disabled={collectionTotalCount === 0 && landingClassification !== 'all'}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#005CA8] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-[#004780] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005CA8] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {showAllButtonLabel}
                  <span className="font-medium text-white/80">
                    ({landingClassification === 'all' ? totalAgencyCount : collectionTotalCount})
                  </span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="mt-4">
                <AgencyClassificationTabs
                  classification={landingClassification}
                  onChange={onLandingClassificationChange}
                  hasNewOnPlatform={hasNewOnPlatform}
                  previewMode={previewMode}
                />
              </div>
              {collection.length > 0 ? (
                <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2">
                  {collection.map(agency => (
                    <AgencyDirectoryCard
                      key={agency.id}
                      agency={agency}
                      previewState={previewState}
                    />
                  ))}
                </div>
              ) : (
                (emptyCollectionFallback ?? (
                  <div className="mt-5 rounded-2xl border border-[#DCE6F0] bg-white p-8 text-center">
                    <Building2 className="mx-auto h-9 w-9 text-[#005CA8]" aria-hidden="true" />
                    <p className="mt-3 text-sm font-semibold text-[#10223E]">
                      No verified agencies match this classification right now.
                    </p>
                    {landingClassification !== 'all' && (
                      <button
                        type="button"
                        onClick={() => onLandingClassificationChange('all')}
                        className="mt-4 inline-flex min-h-[42px] items-center rounded-xl border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8] hover:border-[#005CA8]"
                      >
                        Show all agencies
                      </button>
                    )}
                  </div>
                ))
              )}
              {collection.length > 0 && (
                <p className="mt-4 text-xs text-[#64748B]">
                  Matching agencies rotate fairly each day. Listing volume, team size and
                  subscription do not affect discovery order.
                </p>
              )}
            </div>
          </section>

          <section
            className="mx-auto max-w-[1280px] px-5 py-8 md:px-8"
            aria-label="Agency directory guidance"
          >
            <div className="grid gap-3 md:grid-cols-3">
              {[
                {
                  icon: MapPin,
                  title: 'Coverage, not office address',
                  text: 'Geographical results reflect the areas agencies declare they operate in, or areas listed by their current agents.',
                },
                {
                  icon: Users,
                  title: 'Built for fair discovery',
                  text: 'Matching agencies rotate fairly. Larger teams, listing volume and subscription do not automatically rank higher.',
                },
                {
                  icon: ShieldCheck,
                  title: 'Explore before you enquire',
                  text: 'Open an agency microsite to see its team, services, coverage and current public properties.',
                },
              ].map(item => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="flex items-start gap-3 rounded-2xl border border-[#E4ECF4] bg-[#F8FBFE] p-4"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#005CA8] text-white">
                      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                    </span>
                    <span>
                      <span className="block text-sm font-bold text-[#10223E]">{item.title}</span>
                      <span className="mt-0.5 block text-xs leading-5 text-[#5B6B7F]">
                        {item.text}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="mt-5 text-center text-xs text-[#64748B]">
              Looking for the Agency Discovery overview?{' '}
              <Link href="/agencies" className="font-semibold text-[#005CA8] hover:underline">
                Return to Agency Discovery
              </Link>
            </p>
          </section>
        </>
      )}
    </main>
  );
}
