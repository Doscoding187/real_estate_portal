import { Building2, MapPin, RotateCcw, SlidersHorizontal } from 'lucide-react';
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
import type { AgencyCatalogueFacet, AgencyGeographyFacets } from '@/lib/agencyDiscovery';

export function containsAgencyDirectoryFilters({
  query,
  province,
  cityPlaceId,
  suburbPlaceId,
  canonicalPlaceId,
  service,
  specialisation,
}: {
  query: string;
  province: string | null;
  cityPlaceId: string | null;
  suburbPlaceId: string | null;
  canonicalPlaceId: string | null;
  service: AgencyServiceKey | null;
  specialisation: AgencyPropertySpecialisationKey | null;
}): boolean {
  return Boolean(
    query.trim() ||
    province ||
    cityPlaceId ||
    suburbPlaceId ||
    canonicalPlaceId ||
    service ||
    specialisation,
  );
}

export function AgencyDirectoryFilters({
  idPrefix,
  placeValue,
  onPlaceChange,
  geography,
  province,
  cityPlaceId,
  suburbPlaceId,
  onProvinceChange,
  onCityChange,
  onSuburbChange,
  service,
  onServiceChange,
  serviceFacets,
  specialisation,
  onSpecialisationChange,
  specialisationFacets,
  resultCount,
  hasActiveFilters,
  onClear,
}: {
  idPrefix: string;
  placeValue: CanonicalPlaceSelection | null;
  onPlaceChange: (place: CanonicalPlaceSelection | null) => void;
  geography: AgencyGeographyFacets;
  province: string | null;
  cityPlaceId: string | null;
  suburbPlaceId: string | null;
  onProvinceChange: (province: string | null) => void;
  onCityChange: (cityPlaceId: string | null) => void;
  onSuburbChange: (suburbPlaceId: string | null) => void;
  service: AgencyServiceKey | null;
  onServiceChange: (service: AgencyServiceKey | null) => void;
  serviceFacets: Array<AgencyCatalogueFacet<AgencyServiceKey>>;
  specialisation: AgencyPropertySpecialisationKey | null;
  onSpecialisationChange: (key: AgencyPropertySpecialisationKey | null) => void;
  specialisationFacets: Array<AgencyCatalogueFacet<AgencyPropertySpecialisationKey>>;
  resultCount: number;
  hasActiveFilters: boolean;
  onClear: () => void;
}) {
  const provinceOptions = geography.provinces;
  const cityOptions = province
    ? geography.cities.filter(city => city.provinceName === province)
    : [];
  const selectedCity = cityPlaceId
    ? (geography.cities.find(city => city.canonicalPlaceId === cityPlaceId) ?? null)
    : null;
  const selectedSuburb = suburbPlaceId
    ? (geography.suburbs.find(suburb => suburb.canonicalPlaceId === suburbPlaceId) ?? null)
    : null;
  const suburbOptions = province
    ? geography.suburbs.filter(
        suburb =>
          suburb.provinceName === province && (!cityPlaceId || suburb.cityPlaceId === cityPlaceId),
      )
    : [];
  const selectedCityMissing =
    Boolean(cityPlaceId) && !cityOptions.some(city => city.canonicalPlaceId === cityPlaceId);
  const selectedSuburbMissing =
    Boolean(suburbPlaceId) &&
    !suburbOptions.some(suburb => suburb.canonicalPlaceId === suburbPlaceId);

  const selectClassName =
    'min-h-[44px] w-full rounded-xl border border-[#D6E2EF] bg-white px-3 text-sm font-medium text-[#10223E] outline-none transition focus-visible:border-[#005CA8] focus-visible:ring-2 focus-visible:ring-[#005CA8]/20 disabled:cursor-not-allowed disabled:bg-[#F4F7FA] disabled:text-[#7B8DA3]';

  return (
    <div className="space-y-5" data-testid="agency-directory-filters">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EDF5FC] text-[#005CA8]">
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          </span>
          <h2 className="text-base font-bold text-[#10223E]">Refine agencies</h2>
        </div>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-bold text-[#005CA8] hover:bg-[#F3F8FD] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Clear all
          </button>
        )}
      </div>

      <section aria-labelledby={`${idPrefix}-location-heading`} className="space-y-3">
        <div>
          <h3
            id={`${idPrefix}-location-heading`}
            className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#5B6B7F]"
          >
            Location
          </h3>
          <p className="mt-1 text-xs leading-5 text-[#64748B]">
            Coverage shows where an agency operates — not its office address.
          </p>
        </div>

        <CanonicalPlaceSelector
          value={placeValue}
          onChange={onPlaceChange}
          purpose="search"
          clearable
          compact
          inputId={`${idPrefix}-place-input`}
          label="Search city, town or suburb"
          labelClassName="text-xs font-semibold text-[#475569]"
          placeholder="City, town or suburb"
          inputClassName="min-h-[44px] rounded-xl border-[#D6E2EF] text-base md:text-sm"
          statusClassName="text-xs text-[#64748B]"
        />

        <label className="block space-y-1.5">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-[#475569]">
            <MapPin className="h-3.5 w-3.5 text-[#005CA8]" aria-hidden="true" />
            Province
          </span>
          <select
            id={`${idPrefix}-province`}
            aria-label="Filter by province"
            value={province ?? ''}
            onChange={event => onProvinceChange(event.target.value || null)}
            className={selectClassName}
          >
            <option value="">All provinces</option>
            {provinceOptions.map(option => (
              <option key={option.placeId} value={option.name}>
                {option.name}
                {option.count === 0 ? ' (no agencies yet)' : ` (${option.count})`}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1.5">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-[#475569]">
            <Building2 className="h-3.5 w-3.5 text-[#005CA8]" aria-hidden="true" />
            City or town
          </span>
          <select
            id={`${idPrefix}-city`}
            aria-label="Filter by city or town"
            value={cityPlaceId ?? ''}
            disabled={!province}
            onChange={event => onCityChange(event.target.value || null)}
            className={selectClassName}
          >
            <option value="">
              {!province
                ? 'Choose a province first'
                : cityOptions.length === 0
                  ? 'No city or town coverage listed yet'
                  : 'All cities and towns'}
            </option>
            {selectedCityMissing && cityPlaceId && (
              <option value={cityPlaceId}>{selectedCity?.name ?? 'Selected city'}</option>
            )}
            {cityOptions.map(option => (
              <option key={option.canonicalPlaceId} value={option.canonicalPlaceId}>
                {option.name} ({option.count})
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1.5">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-[#475569]">
            <MapPin className="h-3.5 w-3.5 text-[#005CA8]" aria-hidden="true" />
            Suburb or area
          </span>
          <select
            id={`${idPrefix}-suburb`}
            aria-label="Filter by suburb or area"
            value={suburbPlaceId ?? ''}
            disabled={!province}
            onChange={event => onSuburbChange(event.target.value || null)}
            className={selectClassName}
          >
            <option value="">
              {!province
                ? 'Choose a province first'
                : suburbOptions.length === 0
                  ? cityPlaceId
                    ? 'No suburb coverage listed for this city'
                    : 'No suburb coverage listed yet'
                  : 'All suburbs and areas'}
            </option>
            {selectedSuburbMissing && suburbPlaceId && (
              <option value={suburbPlaceId}>{selectedSuburb?.name ?? 'Selected suburb'}</option>
            )}
            {suburbOptions.map(option => (
              <option key={option.canonicalPlaceId} value={option.canonicalPlaceId}>
                {option.name} ({option.count})
              </option>
            ))}
          </select>
        </label>
      </section>

      {serviceFacets.length > 0 && (
        <section
          aria-labelledby={`${idPrefix}-services-heading`}
          className="space-y-2 border-t border-[#EDF2F7] pt-4"
        >
          <h3
            id={`${idPrefix}-services-heading`}
            className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#5B6B7F]"
          >
            Services
          </h3>
          <div role="group" aria-label="Filter by service" className="space-y-1.5">
            <button
              type="button"
              aria-pressed={service === null}
              onClick={() => onServiceChange(null)}
              className={`flex min-h-[38px] w-full items-center justify-between rounded-xl border px-3 text-left text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] ${
                service === null
                  ? 'border-[#005CA8] bg-[#EDF5FC] text-[#004780]'
                  : 'border-[#E4ECF4] bg-white text-[#334155] hover:border-[#B9D5EE]'
              }`}
            >
              <span>Any service</span>
            </button>
            {serviceFacets.map(facet => {
              const active = service === facet.key;
              return (
                <button
                  key={facet.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onServiceChange(active ? null : facet.key)}
                  className={`flex min-h-[38px] w-full items-center justify-between gap-2 rounded-xl border px-3 text-left text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] ${
                    active
                      ? 'border-[#005CA8] bg-[#EDF5FC] text-[#004780]'
                      : 'border-[#E4ECF4] bg-white text-[#334155] hover:border-[#B9D5EE]'
                  }`}
                >
                  <span>{facet.label || agencyServiceLabel(facet.key)}</span>
                  <span className="text-xs font-semibold text-[#7B8DA3]">{facet.count}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {specialisationFacets.length > 0 && (
        <section
          aria-labelledby={`${idPrefix}-specialisations-heading`}
          className="space-y-2 border-t border-[#EDF2F7] pt-4"
        >
          <h3
            id={`${idPrefix}-specialisations-heading`}
            className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#5B6B7F]"
          >
            Property specialisations
          </h3>
          <div role="group" aria-label="Filter by property specialisation" className="space-y-1.5">
            <button
              type="button"
              aria-pressed={specialisation === null}
              onClick={() => onSpecialisationChange(null)}
              className={`flex min-h-[38px] w-full items-center justify-between rounded-xl border px-3 text-left text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] ${
                specialisation === null
                  ? 'border-[#005CA8] bg-[#EDF5FC] text-[#004780]'
                  : 'border-[#E4ECF4] bg-white text-[#334155] hover:border-[#B9D5EE]'
              }`}
            >
              <span>Any specialisation</span>
            </button>
            {specialisationFacets.map(facet => {
              const active = specialisation === facet.key;
              return (
                <button
                  key={facet.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSpecialisationChange(active ? null : facet.key)}
                  className={`flex min-h-[38px] w-full items-center justify-between gap-2 rounded-xl border px-3 text-left text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] ${
                    active
                      ? 'border-[#005CA8] bg-[#EDF5FC] text-[#004780]'
                      : 'border-[#E4ECF4] bg-white text-[#334155] hover:border-[#B9D5EE]'
                  }`}
                >
                  <span>{facet.label || agencyPropertySpecialisationLabel(facet.key)}</span>
                  <span className="text-xs font-semibold text-[#7B8DA3]">{facet.count}</span>
                </button>
              );
            })}
          </div>
          <p className="pt-1 text-[11px] leading-4 text-[#7B8DA3]">
            Services and specialisations are declared by agencies and are not independently verified
            credentials.
          </p>
        </section>
      )}

      <div className="border-t border-[#EDF2F7] pt-4 text-xs leading-5 text-[#64748B]">
        <p className="font-semibold text-[#475569]">
          {resultCount.toLocaleString('en-ZA')} {resultCount === 1 ? 'agency' : 'agencies'} match
          this search
        </p>
        <p className="mt-1">
          Matching agencies rotate fairly each day. Listing volume, team size and subscription do
          not affect discovery order.
        </p>
      </div>
    </div>
  );
}
