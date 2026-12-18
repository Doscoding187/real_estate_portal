import { useEffect, useMemo, useRef, useState } from 'react';
import { trpc } from '@/lib/trpc';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Building2,
  ChevronRight,
  Handshake,
  Home,
  KeyRound,
  MapPin,
  MessageCircle,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Store,
  Users,
  X,
} from 'lucide-react';
import { Link, useLocation, useSearch } from 'wouter';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { HomeLayout } from '@/layouts/HomeLayout';
import { applySeo } from '@/lib/seo';
import {
  CanonicalPlaceSelector,
  type CanonicalPlaceSelection,
} from '@/components/location/CanonicalPlaceSelector';
import { AgencyShowcaseSection } from '@/components/agency/AgencyShowcaseSection';
import { AgencyDirectoryCard } from '@/components/agency/directory/AgencyDirectoryCard';
import { AgencyDirectoryLanding } from '@/components/agency/directory/AgencyDirectoryLanding';
import {
  AgencyClassificationTabs,
  AGENCY_PREVIEW_CLASSIFICATION_ICONS,
  agencyClassificationLabel,
} from '@/components/agency/directory/AgencyClassificationTabs';
import {
  AgencyDirectoryFilters,
  containsAgencyDirectoryFilters,
} from '@/components/agency/directory/AgencyDirectoryFilters';
import { LocationBillboard } from '@/components/location/LocationBillboard';
import { useLocationBillboardState } from '@/components/location/LocationBillboardSlot';
import {
  agencyAreaSummary,
  agencyProfileHref,
  buildAgencyDiscoveryQuery,
  collectAgencyGeographyFacets,
  collectAgencyServiceFacets,
  collectAgencySpecialisationFacets,
  isNewOnPlatform,
  matchesAgencyDirectoryLocation,
  matchesAgencyProvince,
  matchesAgencySearch,
  matchesAgencyService,
  matchesAgencySpecialisation,
  parseAgencyDiscoveryQuery,
  provinceNameForPlaceId,
  provincePlaceIdForName,
  rotateAgenciesFairly,
  sortAgencyDirectoryResults,
  type AgencyCityFacet,
  type AgencyDiscoveryClassification,
  type AgencyDiscoveryLike,
  type AgencyDiscoverySort,
} from '@/lib/agencyDiscovery';
import { HOME_PROVINCE_OPTIONS } from '@/lib/homeProvinceOptions';
import {
  parseAgencyDiscoveryPreviewState,
  previewAgencyCards,
  PREVIEW_CLASSIFICATION_LABELS,
  type AgencyPreviewClassification,
} from '@/lib/agencyDiscoveryPreviewFixtures';
import {
  AGENCY_NEED_TILES,
  PREVIEW_AGENCY_STORIES,
  PROVINCE_DISCOVERY,
  PROVINCE_DISCOVERY_BY_NAME,
  type ProvinceCity,
} from '@/lib/agencyDiscoveryLandingData';
import {
  agencyPropertySpecialisationLabel,
  agencyServiceLabel,
  isAgencyPropertySpecialisationKey,
  isAgencyServiceKey,
  type AgencyPropertySpecialisationKey,
  type AgencyServiceKey,
} from '@shared/agencyDiscoveryCatalogues';

type AgencyClassification = AgencyDiscoveryClassification;

type AgencyCardData = AgencyDiscoveryLike & {
  id: number;
  name: string;
  slug: string;
  description?: string | null;
  logoUrl?: string | null;
  city?: string | null;
  province?: string | null;
  isVerified?: number | boolean | null;
  joinedAt?: string | null;
  agentCount?: number;
  coverageSource?: 'agency_declared' | 'team_derived' | null;
  services?: Array<{ key: string; label: string }> | null;
  propertySpecialisations?: Array<{ key: string; label: string }> | null;
  coverImageUrl?: string | null;
  propertyCount?: number | null;
  previewClassifications?: AgencyPreviewClassification[];
  previewRating?: { score: number; reviews: number } | null;
  previewStat?: { label: string; value: string } | null;
};

const DIRECTORY_PAGE_SIZE = 6;

type HeroVariant = 'editorial' | 'office' | 'signature';
type ShowcasePreviewVariant = 'brand' | 'portfolio' | 'fallback';

const CLASSIFICATION_RESULT_TITLES: Record<AgencyPreviewClassification, string> = {
  top_performing: 'Top performing agencies',
  top_rated: 'Top rated agencies',
  rising_star: 'Rising star agencies',
  new: 'New agencies on Property Listify',
  independent: 'Independent agencies',
  established: 'Established agencies',
};

function matchesAgencyClassification(
  agency: AgencyCardData,
  classification: AgencyClassification,
  previewMode: boolean,
): boolean {
  if (classification === 'all') return true;
  if (previewMode && agency.previewClassifications?.length) {
    return agency.previewClassifications.includes(classification);
  }
  return classification === 'new' ? isNewOnPlatform(agency.joinedAt) : false;
}

function AgencyDirectorySponsor({
  canonicalPlaceId,
  placeName,
}: {
  canonicalPlaceId: string;
  placeName: string;
}) {
  const { campaign } = useLocationBillboardState(canonicalPlaceId);
  if (!campaign) return null;
  return (
    <section
      aria-labelledby="agency-directory-sponsor-heading"
      data-testid="agency-directory-sponsor"
      data-commercial-surface="sponsored"
      className="mb-6 rounded-2xl border border-[#DCE6F0] bg-white p-4 shadow-[0_8px_24px_rgba(16,34,62,0.05)]"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#005CA8]">
            Agency Showcase
          </p>
          <h2 id="agency-directory-sponsor-heading" className="text-sm font-bold text-[#10223E]">
            Sponsored agency placement in {placeName}
          </h2>
        </div>
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
          Sponsored
        </span>
      </div>
      <LocationBillboard campaign={campaign} placeName={placeName} />
    </section>
  );
}

const HERO_POPULAR_CITIES: Array<{
  name: string;
  placeId: string;
  label: string;
  scope: 'metro_city' | 'locality';
}> = [
  {
    name: 'Johannesburg',
    placeId: 'pl-place-01-21f154cd5d0954c29ec7525f',
    label: 'Johannesburg',
    scope: 'metro_city',
  },
  {
    name: 'Pretoria',
    placeId: 'pl-place-01-d0401eba0f556a60bb02e528',
    label: 'Pretoria',
    scope: 'metro_city',
  },
  {
    name: 'Centurion',
    placeId: 'pl-place-01-1a30ae4d635ef747d6c987df',
    label: 'Centurion',
    scope: 'metro_city',
  },
  {
    name: 'Sandton',
    placeId: 'pl-place-01-dee61758ef3bda7cd1a258ad',
    label: 'Sandton',
    scope: 'locality',
  },
  {
    name: 'Cape Town',
    placeId: 'pl-place-01-13ed41eeb1c2f1c0f9dd45b3',
    label: 'Cape Town',
    scope: 'metro_city',
  },
];

function provinceForPlaceId(placeId: string | null | undefined): string | null {
  if (!placeId) return null;
  const province = PROVINCE_DISCOVERY.find(
    item => item.placeId === placeId || item.cities.some(city => city.placeId === placeId),
  );
  return province?.name ?? null;
}

function agencyInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() || '')
    .join('');
}

function AgencyCard({
  agency,
  preservePreview,
}: {
  agency: AgencyCardData;
  preservePreview?: string | null;
}) {
  const profileHref = preservePreview
    ? `${agencyProfileHref(agency.slug)}?preview=${encodeURIComponent(preservePreview)}`
    : agencyProfileHref(agency.slug);
  const officeLocation = [agency.city, agency.province].filter(Boolean).join(', ');
  const coverageSummary = agencyAreaSummary(agency);
  const location =
    (officeLocation ? `Office: ${officeLocation}` : coverageSummary) || 'Coverage not listed yet';
  const services = (agency.services ?? []).slice(0, 3);
  const specialisations = (agency.propertySpecialisations ?? []).slice(0, 2);
  const isNew = isNewOnPlatform(agency.joinedAt);
  const previewClassifications = agency.previewClassifications ?? [];
  const isPreviewCard = Boolean(
    agency.coverImageUrl ||
    previewClassifications.length ||
    agency.previewRating ||
    agency.previewStat,
  );
  const primaryPreviewClassification =
    previewClassifications.find(item => item !== 'new') ?? previewClassifications[0] ?? null;
  const PreviewIcon = primaryPreviewClassification
    ? AGENCY_PREVIEW_CLASSIFICATION_ICONS[primaryPreviewClassification]
    : null;

  return (
    <article
      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-[#DCE6F0] bg-white shadow-[0_10px_30px_rgba(16,34,62,0.07)] transition duration-200 hover:-translate-y-0.5 hover:border-[#A9C8E8] hover:shadow-[0_18px_42px_rgba(16,34,62,0.13)]"
      data-testid="agency-card"
      data-preview-card={isPreviewCard ? 'true' : undefined}
    >
      <div className="relative h-44 overflow-hidden bg-[radial-gradient(circle_at_20%_20%,#1B6DB5_0%,#0A3F73_48%,#072A4D_100%)]">
        {agency.coverImageUrl ? (
          <>
            <img
              src={agency.coverImageUrl}
              alt={`${agency.name} illustrative cover for development preview`}
              className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]"
              loading="lazy"
              decoding="async"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#071F38]/75 via-[#071F38]/10 to-[#071F38]/25" />
          </>
        ) : (
          <>
            <div
              aria-hidden="true"
              className="absolute inset-0 opacity-25"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 82% 18%, rgba(255,255,255,.28) 0 2px, transparent 3px), radial-gradient(circle at 65% 72%, rgba(255,255,255,.18) 0 3px, transparent 4px), linear-gradient(135deg, transparent 55%, rgba(255,255,255,.12) 55%)',
                backgroundSize: '42px 42px, 70px 70px, 100% 100%',
              }}
            />
            <Building2
              className="absolute -bottom-5 -right-3 h-32 w-32 rotate-[-8deg] text-white/10"
              aria-hidden="true"
            />
          </>
        )}
        <div className="absolute left-4 top-4 flex max-w-[72%] flex-wrap items-center gap-1.5">
          {Number(agency.isVerified) === 1 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#0D7A43] px-2.5 py-1 text-[11px] font-bold text-white shadow-sm">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Verified
            </span>
          )}
          {isPreviewCard && primaryPreviewClassification && PreviewIcon ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-[#10223E] shadow-sm">
              <PreviewIcon className="h-3.5 w-3.5 text-[#005CA8]" aria-hidden="true" />
              {PREVIEW_CLASSIFICATION_LABELS[primaryPreviewClassification]}
            </span>
          ) : (
            isNew && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900 shadow-sm">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                New on Property Listify
              </span>
            )
          )}
          {isPreviewCard &&
            previewClassifications.includes('new') &&
            primaryPreviewClassification !== 'new' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900 shadow-sm">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                New
              </span>
            )}
        </div>
        {(agency.previewRating || isPreviewCard) && (
          <div className="absolute right-4 top-4 flex flex-col items-end gap-1.5">
            {agency.previewRating && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#071F38]/80 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-sm">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                {agency.previewRating.score.toFixed(1)}
                <span className="font-medium text-white/75">({agency.previewRating.reviews})</span>
              </span>
            )}
            {isPreviewCard && (
              <span className="rounded-full bg-white/90 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-[#475569] shadow-sm">
                Preview data
              </span>
            )}
          </div>
        )}
        <div className="absolute bottom-0 left-5 flex h-[74px] w-[74px] translate-y-1/2 items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-white shadow-lg">
          {agency.logoUrl ? (
            <img
              src={agency.logoUrl}
              alt={`${agency.name} logo`}
              className="h-full w-full object-contain bg-white p-1.5"
              loading="lazy"
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center bg-[#EDF5FC] text-xl font-extrabold text-[#005CA8]">
              {agencyInitials(agency.name) || <Building2 className="h-7 w-7" aria-hidden="true" />}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-1 flex-col px-5 pb-5 pt-12">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link
              href={profileHref}
              className="block truncate text-[19px] font-bold leading-snug text-[#10223E] hover:text-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
            >
              {agency.name}
            </Link>
            <p className="mt-1 flex items-center gap-1.5 truncate text-sm text-[#5B6B7F]">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#005CA8]" aria-hidden="true" />
              {location}
            </p>
            {officeLocation && coverageSummary && (
              <p className="mt-1 truncate text-xs text-[#64748B]">Coverage: {coverageSummary}</p>
            )}
          </div>
          <Link
            href={profileHref}
            aria-label={`View ${agency.name}`}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#DCE6F0] text-[#005CA8] transition group-hover:border-[#005CA8] group-hover:bg-[#EDF5FC] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
          >
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <p className="mt-3 line-clamp-2 min-h-[48px] text-sm leading-6 text-slate-600">
          {agency.description ?? ''}
        </p>

        <div
          className="mt-4 flex min-h-[26px] flex-wrap gap-1.5"
          aria-label={services.length > 0 ? 'Declared services' : undefined}
        >
          {services.map(service => (
            <span
              key={service.key}
              className="rounded-full bg-[#EDF5FC] px-2.5 py-1 text-[11px] font-semibold text-[#005CA8]"
            >
              {service.label}
            </span>
          ))}
        </div>

        <p className="mt-2 min-h-[20px] text-xs leading-5 text-[#64748B]">
          {specialisations.length > 0 ? (
            <>
              {specialisations.map(item => item.label).join(' · ')}
              {(agency.propertySpecialisations?.length ?? 0) > 2
                ? ` +${(agency.propertySpecialisations?.length ?? 0) - 2} more`
                : ''}
            </>
          ) : (
            ''
          )}
        </p>

        {agency.previewStat && (
          <p className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-lg border border-[#E4ECF4] bg-[#F8FBFE] px-2.5 py-1.5 text-xs text-[#475569]">
            <span>{agency.previewStat.label}</span>
            <strong className="text-[#10223E]">{agency.previewStat.value}</strong>
          </p>
        )}

        <div className="mt-auto flex min-h-[56px] items-center justify-between gap-3 border-t border-[#EDF2F7] pt-4">
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-xs font-medium text-[#5B6B7F]">
            <Users className="h-3.5 w-3.5 shrink-0 text-[#005CA8]" aria-hidden="true" />
            <span className="truncate">
              {agency.agentCount && agency.agentCount > 0
                ? `${agency.agentCount.toLocaleString('en-ZA')} listed ${
                    agency.agentCount === 1 ? 'agent' : 'agents'
                  }`
                : 'No listed agents yet'}
            </span>
          </span>
          <Link
            href={profileHref}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1 text-sm font-bold text-[#005CA8] hover:text-[#003E73] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
          >
            View agency
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  );
}

function AgencyCardGrid({
  agencies,
  preservePreview,
}: {
  agencies: AgencyCardData[];
  preservePreview?: string | null;
}) {
  const balancedFour = agencies.length === 4;
  return (
    <div
      className={
        balancedFour
          ? 'mx-auto grid max-w-[920px] grid-cols-1 gap-6 sm:grid-cols-2'
          : 'grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3'
      }
      data-balanced={balancedFour ? 'four' : undefined}
    >
      {agencies.map(agency => (
        <AgencyCard key={agency.id} agency={agency} preservePreview={preservePreview} />
      ))}
    </div>
  );
}

function TrustStrip() {
  const items = [
    {
      icon: ShieldCheck,
      title: 'Verified agency profiles',
      copy: 'Public agencies with an active profile on Property Listify.',
    },
    {
      icon: MapPin,
      title: 'Local area expertise',
      copy: 'Coverage from agency declarations or current listed agents.',
    },
    {
      icon: Building2,
      title: 'Explore properties and teams',
      copy: 'See the people, specialisations and public listings behind an agency.',
    },
    {
      icon: MessageCircle,
      title: 'Direct agency contact',
      copy: 'Send an enquiry directly to the agency workspace.',
    },
  ];
  return (
    <section aria-label="Why use Agency Discovery" className="border-b border-[#E4ECF4] bg-white">
      <div className="mx-auto grid max-w-[1280px] grid-cols-2 gap-x-4 gap-y-6 px-5 py-6 md:grid-cols-4 md:px-8 md:py-7">
        {items.map(item => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EDF5FC] text-[#005CA8]">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold leading-5 text-[#10223E]">{item.title}</p>
                <p className="mt-0.5 text-xs leading-5 text-[#5B6B7F]">{item.copy}</p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function Agencies() {
  const rawSearch = useSearch();
  const [, navigate] = useLocation();
  const previewState = useMemo(() => parseAgencyDiscoveryPreviewState(rawSearch), [rawSearch]);
  const isPreview = previewState !== 'live';
  const previewParams = useMemo(
    () => new URLSearchParams(rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch),
    [rawSearch],
  );
  const previewHero: HeroVariant = useMemo(() => {
    if (!isPreview) return 'signature';
    const value = previewParams.get('hero');
    return value === 'office' || value === 'signature' ? value : 'editorial';
  }, [isPreview, previewParams]);
  const previewShowcaseVariant: ShowcasePreviewVariant = useMemo(() => {
    if (!isPreview) return 'fallback';
    const value = previewParams.get('showcase');
    if (value === 'portfolio' || value === 'fallback') return value;
    return previewState === 'empty' ? 'fallback' : 'brand';
  }, [isPreview, previewParams, previewState]);
  const [initialQuery] = useState(() => parseAgencyDiscoveryQuery(rawSearch));
  const [searchQuery, setSearchQuery] = useState(initialQuery.query);
  const [selectedService, setSelectedService] = useState<AgencyServiceKey | null>(
    initialQuery.service,
  );
  const [selectedSpecialisation, setSelectedSpecialisation] =
    useState<AgencyPropertySpecialisationKey | null>(initialQuery.specialisation);
  const [provinceFilter, setProvinceFilter] = useState<string | null>(initialQuery.province);
  const [cityFilter, setCityFilter] = useState<string | null>(initialQuery.cityPlaceId);
  const [suburbFilter, setSuburbFilter] = useState<string | null>(initialQuery.suburbPlaceId);
  const [canonicalFilter, setCanonicalFilter] = useState<string | null>(
    initialQuery.canonicalPlaceId,
  );
  const [activeProvince, setActiveProvince] = useState(
    initialQuery.province || provinceForPlaceId(initialQuery.canonicalPlaceId) || 'Gauteng',
  );
  const [classification, setClassification] = useState<AgencyClassification>(
    initialQuery.classification,
  );
  const [sort, setSort] = useState<AgencyDiscoverySort>(initialQuery.sort);
  const [selectedIntentLabel, setSelectedIntentLabel] = useState<string | null>(null);
  const [selectedNeedKey, setSelectedNeedKey] = useState<string | null>(null);
  const [previewApplied, setPreviewApplied] = useState(initialQuery.isFocused);
  const [viewAll, setViewAll] = useState(initialQuery.isFullResults);
  const [showAllResults, setShowAllResults] = useState(initialQuery.showAllResults);
  const [landingClassification, setLandingClassification] =
    useState<AgencyDiscoveryClassification>('all');
  const [directoryNameDraft, setDirectoryNameDraft] = useState('');
  const [directoryPlaceDraft, setDirectoryPlaceDraft] = useState<CanonicalPlaceSelection | null>(
    null,
  );
  const [selectedPlace, setSelectedPlace] = useState<CanonicalPlaceSelection | null>(null);
  const [placeCleared, setPlaceCleared] = useState(false);
  const [heroLocationQuery, setHeroLocationQuery] = useState('');
  const [heroLocationError, setHeroLocationError] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(DIRECTORY_PAGE_SIZE);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const discoveryRef = useRef<HTMLElement | null>(null);
  const mobileDrawerRef = useRef<HTMLDivElement | null>(null);
  const lastUrlRef = useRef(rawSearch);
  const previousResultsModeRef = useRef<boolean | null>(null);

  const agenciesQuery = trpc.agency.listPublic.useQuery(undefined, {
    retry: false,
    enabled: previewState === 'live',
  });
  const agencies = useMemo<AgencyCardData[]>(() => {
    if (previewState !== 'live') {
      return previewAgencyCards(previewState) as unknown as AgencyCardData[];
    }
    return (agenciesQuery.data ?? []) as unknown as AgencyCardData[];
  }, [agenciesQuery.data, previewState]);
  const isLoading = previewState === 'live' && agenciesQuery.isLoading;
  const isError = previewState === 'live' && agenciesQuery.isError;

  useEffect(() => {
    applySeo({
      title: 'Find an Estate Agency in South Africa | Property Listify',
      description:
        'Discover verified estate agencies by area, services and property specialisations. Explore agency teams, public listings and contact agencies directly.',
      canonicalPath: '/agencies',
    });
  }, []);

  useEffect(() => {
    if (!mobileFiltersOpen) return;
    const drawer = mobileDrawerRef.current;
    const focusable = drawer?.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    focusable?.[0]?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileFiltersOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileFiltersOpen]);

  const geographyFacets = useMemo(() => collectAgencyGeographyFacets(agencies), [agencies]);

  const effectivePlace = useMemo<CanonicalPlaceSelection | null>(() => {
    if (selectedPlace) return selectedPlace;
    if (canonicalFilter && !placeCleared) {
      const covered = agencies.find(agency =>
        (agency.coverageAreas ?? []).some(area => area.canonicalPlaceId === canonicalFilter),
      );
      const label =
        covered?.coverageAreas
          ?.find(area => area.canonicalPlaceId === canonicalFilter)
          ?.label.split(',')[0]
          ?.trim() || 'Selected area';
      return {
        canonicalPlaceId: canonicalFilter,
        label,
        placeType: 'locality',
        scope: 'locality',
        administrativeContext: null,
      };
    }
    if (suburbFilter) {
      const area = agencies
        .flatMap(agency => agency.coverageAreas ?? [])
        .find(candidate => candidate.canonicalPlaceId === suburbFilter);
      const facet = geographyFacets.suburbs.find(
        candidate => candidate.canonicalPlaceId === suburbFilter,
      );
      return {
        canonicalPlaceId: suburbFilter,
        label: facet?.name || area?.label.split(',')[0]?.trim() || 'Selected suburb',
        placeType: 'suburb',
        scope: 'locality',
        administrativeContext: provinceFilter,
        cityPlaceId: area?.cityPlaceId ?? cityFilter ?? null,
        provincePlaceId: provincePlaceIdForName(provinceFilter),
      };
    }
    if (cityFilter) {
      const facet = geographyFacets.cities.find(
        candidate => candidate.canonicalPlaceId === cityFilter,
      );
      return {
        canonicalPlaceId: cityFilter,
        label: facet?.name || 'Selected city',
        placeType: 'city',
        scope: 'metro_city',
        administrativeContext: provinceFilter,
        cityPlaceId: cityFilter,
        provincePlaceId: provincePlaceIdForName(provinceFilter),
      };
    }
    return null;
  }, [
    selectedPlace,
    canonicalFilter,
    placeCleared,
    suburbFilter,
    cityFilter,
    provinceFilter,
    agencies,
    geographyFacets,
  ]);

  const serviceFacets = useMemo(() => collectAgencyServiceFacets(agencies), [agencies]);
  const specialisationFacets = useMemo(
    () => collectAgencySpecialisationFacets(agencies),
    [agencies],
  );
  const hasNewOnPlatform = useMemo(
    () => agencies.some(agency => isNewOnPlatform(agency.joinedAt)),
    [agencies],
  );
  const effectiveClassification: AgencyClassification = isPreview
    ? classification
    : classification === 'new' && hasNewOnPlatform
      ? 'new'
      : 'all';

  const hasActiveFilters = containsAgencyDirectoryFilters({
    query: searchQuery,
    province: provinceFilter,
    cityPlaceId: cityFilter,
    suburbPlaceId: suburbFilter,
    canonicalPlaceId: canonicalFilter,
    service: selectedService,
    specialisation: selectedSpecialisation,
  });
  const hasResultCriteria = Boolean(
    searchQuery.trim() ||
    provinceFilter ||
    cityFilter ||
    suburbFilter ||
    canonicalFilter ||
    selectedService ||
    selectedSpecialisation ||
    effectiveClassification !== 'all',
  );
  const hasNonClassificationCriteria = Boolean(
    searchQuery.trim() ||
    provinceFilter ||
    cityFilter ||
    suburbFilter ||
    canonicalFilter ||
    selectedService ||
    selectedSpecialisation,
  );
  const hasUnconfirmedHeroLocation = Boolean(heroLocationQuery.trim() && !effectivePlace);
  const isContextual = previewApplied && hasActiveFilters && !hasUnconfirmedHeroLocation;
  const directoryMode = viewAll;
  const resultsMode = directoryMode && (hasResultCriteria || showAllResults);

  useEffect(() => {
    // Removing the last result filter keeps the customer in the all-agencies
    // results state they were already using, rather than unexpectedly
    // ejecting them back to the directory landing state.
    if (directoryMode && previousResultsModeRef.current === true && !resultsMode) {
      setShowAllResults(true);
    }
    previousResultsModeRef.current = resultsMode;
  }, [directoryMode, resultsMode]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const activeService = previewApplied || directoryMode ? selectedService : null;
      const activeSpecialisation = previewApplied || directoryMode ? selectedSpecialisation : null;
      const activeProvinceFilter = provinceFilter;
      const urlClassification =
        directoryMode || previewApplied || effectiveClassification === 'new'
          ? effectiveClassification
          : 'all';
      const target = buildAgencyDiscoveryQuery({
        canonicalPlaceId: canonicalFilter,
        province: activeProvinceFilter,
        cityPlaceId: cityFilter,
        suburbPlaceId: suburbFilter,
        query: previewApplied || directoryMode ? searchQuery : '',
        service: activeService,
        specialisation: activeSpecialisation,
        classification: urlClassification,
        sort,
        isFocused: directoryMode,
        showAllResults,
      });
      const currentParsed = parseAgencyDiscoveryQuery(rawSearch);
      const current = buildAgencyDiscoveryQuery({
        canonicalPlaceId: currentParsed.canonicalPlaceId,
        province: currentParsed.province,
        cityPlaceId: currentParsed.cityPlaceId,
        suburbPlaceId: currentParsed.suburbPlaceId,
        query: previewApplied || directoryMode ? currentParsed.query : '',
        service: previewApplied || directoryMode ? currentParsed.service : null,
        specialisation: previewApplied || directoryMode ? currentParsed.specialisation : null,
        classification: currentParsed.classification,
        sort: currentParsed.sort,
        isFocused: currentParsed.isFullResults,
        showAllResults: currentParsed.showAllResults,
      });
      if (target !== current) {
        const targetParams = new URLSearchParams(target);
        if (previewState !== 'live') {
          targetParams.set('preview', previewState);
          const heroParam = previewParams.get('hero');
          if (heroParam === 'editorial' || heroParam === 'office' || heroParam === 'signature') {
            targetParams.set('hero', heroParam);
          }
          const showcaseParam = previewParams.get('showcase');
          if (
            showcaseParam === 'brand' ||
            showcaseParam === 'portfolio' ||
            showcaseParam === 'fallback'
          ) {
            targetParams.set('showcase', showcaseParam);
          }
        }
        const targetQuery = targetParams.toString();
        lastUrlRef.current = targetQuery ? `?${targetQuery}` : '';
        navigate(`/agencies${targetQuery ? `?${targetQuery}` : ''}`, { replace: true });
      }
    }, 300);
    return () => clearTimeout(timer);
    // rawSearch intentionally read for normalisation on each write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    canonicalFilter,
    provinceFilter,
    cityFilter,
    suburbFilter,
    searchQuery,
    previewApplied,
    directoryMode,
    showAllResults,
    selectedService,
    selectedSpecialisation,
    effectiveClassification,
    sort,
    previewState,
    navigate,
  ]);

  useEffect(() => {
    const normalize = (value: string) => (value.startsWith('?') ? value.slice(1) : value);
    if (normalize(rawSearch) === normalize(lastUrlRef.current)) return;
    lastUrlRef.current = rawSearch;
    const parsed = parseAgencyDiscoveryQuery(rawSearch);
    setSearchQuery(parsed.query);
    setSelectedService(parsed.service);
    setSelectedSpecialisation(parsed.specialisation);
    setProvinceFilter(parsed.province);
    setCityFilter(parsed.cityPlaceId);
    setSuburbFilter(parsed.suburbPlaceId);
    setCanonicalFilter(parsed.canonicalPlaceId);
    setClassification(parsed.classification);
    setSort(parsed.sort);
    const provinceFromUrl = parsed.province || provinceForPlaceId(parsed.canonicalPlaceId);
    if (provinceFromUrl) setActiveProvince(provinceFromUrl);
    setPreviewApplied(parsed.isFocused);
    setViewAll(parsed.isFullResults);
    setShowAllResults(parsed.showAllResults);
    setDirectoryNameDraft('');
    setDirectoryPlaceDraft(null);
    setLandingClassification('all');
    setSelectedPlace(null);
    setPlaceCleared(false);
    setHeroLocationQuery('');
    setHeroLocationError(null);
  }, [rawSearch]);

  useEffect(() => {
    setVisibleCount(DIRECTORY_PAGE_SIZE);
  }, [
    searchQuery,
    provinceFilter,
    cityFilter,
    suburbFilter,
    canonicalFilter,
    selectedService,
    selectedSpecialisation,
    effectiveClassification,
    sort,
    resultsMode,
    previewState,
  ]);

  const filteredAgencies = useMemo(() => {
    const query = searchQuery.trim();
    return agencies.filter(
      agency =>
        (!query || matchesAgencySearch(agency, query)) &&
        matchesAgencyDirectoryLocation(agency, {
          province: provinceFilter,
          cityPlaceId: cityFilter,
          suburbPlaceId: suburbFilter,
          canonicalPlaceId: canonicalFilter,
        }) &&
        matchesAgencyService(agency, selectedService) &&
        matchesAgencySpecialisation(agency, selectedSpecialisation) &&
        matchesAgencyClassification(agency, effectiveClassification, isPreview),
    );
  }, [
    agencies,
    searchQuery,
    provinceFilter,
    cityFilter,
    suburbFilter,
    canonicalFilter,
    selectedService,
    selectedSpecialisation,
    effectiveClassification,
    isPreview,
  ]);

  const rotatedFilteredAgencies = useMemo(
    () => rotateAgenciesFairly(filteredAgencies),
    [filteredAgencies],
  );
  const directoryResults = useMemo(
    () => sortAgencyDirectoryResults(filteredAgencies, sort),
    [filteredAgencies, sort],
  );
  const displayedResults = resultsMode ? directoryResults : rotatedFilteredAgencies;
  const visibleDirectoryResults = directoryResults.slice(0, visibleCount);
  const hasMoreDirectoryResults = directoryResults.length > visibleCount;
  const classificationPool = useMemo(
    () =>
      agencies.filter(agency =>
        matchesAgencyClassification(agency, effectiveClassification, isPreview),
      ),
    [agencies, effectiveClassification, isPreview],
  );
  const featuredAgencies = useMemo(
    () => rotateAgenciesFairly(classificationPool).slice(0, 6),
    [classificationPool],
  );
  const landingClassificationPool = useMemo(
    () =>
      agencies.filter(agency =>
        matchesAgencyClassification(agency, landingClassification, isPreview),
      ),
    [agencies, landingClassification, isPreview],
  );
  const landingCollection = useMemo(
    () => rotateAgenciesFairly(landingClassificationPool).slice(0, 4),
    [landingClassificationPool],
  );

  const scrollToDiscovery = () => {
    try {
      discoveryRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    } catch {
      // Non-browser/test environments: mode change is enough.
    }
  };

  const scrollToTop = () => {
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      // Non-browser/test environments: mode change is enough.
    }
  };

  const setPreviewParam = (key: 'hero' | 'showcase', value: string) => {
    if (!isPreview) return;
    const params = new URLSearchParams(rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch);
    params.set('preview', previewState);
    params.set(key, value);
    navigate(`/agencies?${params.toString()}`, { replace: true });
  };

  const heroBackgroundSrc = isPreview
    ? previewHero === 'editorial'
      ? '/preview/agency-discovery/heroes/agency-team-editorial.webp'
      : previewHero === 'office'
        ? '/preview/agency-discovery/heroes/agency-office-portrait.webp'
        : '/preview/agency-discovery/heroes/agency-advisor-signature.webp'
    : '/properties/property-detail-preview-v1/hero-exterior.webp';

  const handleHeroLocationQueryChange = (value: string) => {
    setHeroLocationQuery(value);
    setHeroLocationError(null);
  };

  const handlePlaceChange = (place: CanonicalPlaceSelection | null) => {
    setSelectedPlace(place);
    setPlaceCleared(place === null);
    setCanonicalFilter(null);
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    setHeroLocationError(null);
    if (place) setHeroLocationQuery(place.label);
    if (!place) {
      setProvinceFilter(null);
      setCityFilter(null);
      setSuburbFilter(null);
      return;
    }
    const inferredProvinceName =
      provinceNameForPlaceId(place.provincePlaceId) ||
      (place.scope === 'province'
        ? provinceNameForPlaceId(place.canonicalPlaceId) || place.label
        : provinceForPlaceId(place.canonicalPlaceId));
    const validProvince =
      inferredProvinceName && HOME_PROVINCE_OPTIONS.includes(inferredProvinceName)
        ? inferredProvinceName
        : null;
    if (place.scope === 'province') {
      setProvinceFilter(validProvince);
      setCityFilter(null);
      setSuburbFilter(null);
    } else if (place.scope === 'metro_city') {
      setProvinceFilter(validProvince);
      setCityFilter(place.canonicalPlaceId);
      setSuburbFilter(null);
    } else {
      setProvinceFilter(validProvince);
      setCityFilter(place.cityPlaceId ?? null);
      setSuburbFilter(place.canonicalPlaceId);
    }
    setPreviewApplied(true);
    if (validProvince) setActiveProvince(validProvince);
  };

  const handleProvinceChange = (province: string | null) => {
    setProvinceFilter(province);
    setCityFilter(null);
    setSuburbFilter(null);
    setCanonicalFilter(null);
    setSelectedPlace(null);
    setPlaceCleared(true);
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    if (province) {
      setActiveProvince(province);
      setPreviewApplied(true);
    }
  };

  const handleCityChange = (cityPlaceId: string | null) => {
    setCityFilter(cityPlaceId);
    setSuburbFilter(null);
    setCanonicalFilter(null);
    setSelectedPlace(null);
    setPlaceCleared(true);
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    if (cityPlaceId) setPreviewApplied(true);
  };

  const handleSuburbChange = (suburbPlaceId: string | null) => {
    setSuburbFilter(suburbPlaceId);
    setCanonicalFilter(null);
    setSelectedPlace(null);
    setPlaceCleared(true);
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    if (suburbPlaceId) setPreviewApplied(true);
  };

  const clearCanonicalArea = () => {
    setCanonicalFilter(null);
    setSelectedPlace(null);
    setPlaceCleared(true);
  };

  const selectHeroCity = (city: (typeof HERO_POPULAR_CITIES)[number]) => {
    const cityProvince = provinceForPlaceId(city.placeId);
    setSelectedPlace(null);
    setPlaceCleared(true);
    setCanonicalFilter(null);
    setSuburbFilter(null);
    setCityFilter(null);
    if (cityProvince) setProvinceFilter(cityProvince);
    if (city.scope === 'locality') {
      setSuburbFilter(city.placeId);
    } else {
      setCityFilter(city.placeId);
    }
    setSearchQuery('');
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    setViewAll(false);
    setPreviewApplied(true);
    if (cityProvince) setActiveProvince(cityProvince);
    scrollToDiscovery();
  };

  const selectProvinceCity = (provinceName: string, city: ProvinceCity) => {
    setActiveProvince(provinceName);
    setSelectedPlace(null);
    setPlaceCleared(true);
    setCanonicalFilter(null);
    setProvinceFilter(provinceName);
    setCityFilter(null);
    setSuburbFilter(null);
    if (city.scope === 'locality') {
      setSuburbFilter(city.placeId);
    } else {
      setCityFilter(city.placeId);
    }
    setSearchQuery('');
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    setViewAll(false);
    setPreviewApplied(true);
    scrollToDiscovery();
  };

  const openProvinceDirectory = (provinceName: string) => {
    setActiveProvince(provinceName);
    setProvinceFilter(provinceName);
    setCityFilter(null);
    setSuburbFilter(null);
    setCanonicalFilter(null);
    setSelectedPlace(null);
    setPlaceCleared(true);
    setSearchQuery('');
    setSelectedService(null);
    setSelectedSpecialisation(null);
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    setPreviewApplied(true);
    setShowAllResults(false);
    setViewAll(true);
    scrollToTop();
  };

  const openFullResults = () => {
    setShowAllResults(false);
    setViewAll(true);
    setPreviewApplied(true);
    scrollToTop();
  };

  const backToDiscovery = () => {
    const returnToContextual = previewApplied && hasActiveFilters;
    setViewAll(false);
    setShowAllResults(false);
    setTimeout(() => (returnToContextual ? scrollToDiscovery() : scrollToTop()), 60);
  };

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedService(null);
    setSelectedSpecialisation(null);
    setProvinceFilter(null);
    setCityFilter(null);
    setSuburbFilter(null);
    setCanonicalFilter(null);
    setClassification('all');
    setSort('relevant');
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    setSelectedPlace(null);
    setPlaceCleared(true);
    setPreviewApplied(false);
    setShowAllResults(false);
    setLandingClassification('all');
    setDirectoryNameDraft('');
    setDirectoryPlaceDraft(null);
    setViewAll(false);
    setMobileFiltersOpen(false);
    navigate(previewState === 'live' ? '/agencies' : `/agencies?preview=${previewState}`, {
      replace: true,
    });
  };

  const clearDirectoryFilters = () => {
    setSearchQuery('');
    setSelectedService(null);
    setSelectedSpecialisation(null);
    setProvinceFilter(null);
    setCityFilter(null);
    setSuburbFilter(null);
    setCanonicalFilter(null);
    setClassification('all');
    setSort('relevant');
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    setSelectedPlace(null);
    setPlaceCleared(true);
    setPreviewApplied(true);
    setLandingClassification('all');
    setDirectoryNameDraft('');
    setDirectoryPlaceDraft(null);
    setMobileFiltersOpen(false);
  };

  const selectService = (service: AgencyServiceKey | null) => {
    setSelectedService(service);
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    setPreviewApplied(true);
  };

  const selectSpecialisation = (specialisation: AgencyPropertySpecialisationKey | null) => {
    setSelectedSpecialisation(specialisation);
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    setPreviewApplied(true);
  };

  const selectNeedTile = (tile: (typeof AGENCY_NEED_TILES)[number]) => {
    setSelectedService(tile.service ?? null);
    setSelectedSpecialisation(tile.specialisation ?? null);
    setSelectedIntentLabel(tile.intentLabel);
    setSelectedNeedKey(tile.key);
    setSelectedPlace(null);
    setPlaceCleared(true);
    setProvinceFilter(null);
    setCityFilter(null);
    setSuburbFilter(null);
    setCanonicalFilter(null);
    setSearchQuery('');
    setViewAll(false);
    setPreviewApplied(true);
    scrollToDiscovery();
  };

  const handleDirectoryProvinceChange = (province: string) => {
    setActiveProvince(province);
  };

  const handleDirectoryCitySelect = (provinceName: string, city: AgencyCityFacet) => {
    setActiveProvince(provinceName);
    setProvinceFilter(provinceName);
    setCityFilter(city.canonicalPlaceId);
    setSuburbFilter(null);
    setCanonicalFilter(null);
    setSelectedPlace(null);
    setPlaceCleared(true);
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    setShowAllResults(false);
    setPreviewApplied(true);
    scrollToTop();
  };

  const handleDirectoryViewProvince = (provinceName: string) => {
    handleProvinceChange(provinceName);
    setShowAllResults(false);
    scrollToTop();
  };

  const handleDirectorySearchSubmit = () => {
    const trimmed = directoryNameDraft.trim();
    if (!trimmed && !directoryPlaceDraft) return;
    setShowAllResults(false);
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    setSearchQuery(trimmed);
    if (directoryPlaceDraft) handlePlaceChange(directoryPlaceDraft);
    setPreviewApplied(true);
    scrollToTop();
  };

  const handleDirectorySpecialisationSelect = (specialisation: AgencyPropertySpecialisationKey) => {
    setSelectedSpecialisation(specialisation);
    setSelectedService(null);
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    setShowAllResults(false);
    setPreviewApplied(true);
    scrollToTop();
  };

  const handleDirectoryServiceSelect = (service: AgencyServiceKey) => {
    setSelectedService(service);
    setSelectedSpecialisation(null);
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    setShowAllResults(false);
    setPreviewApplied(true);
    scrollToTop();
  };

  const handleLandingCollectionViewAll = (value: AgencyDiscoveryClassification) => {
    setLandingClassification(value);
    setClassification(value);
    setSelectedIntentLabel(null);
    setSelectedNeedKey(null);
    setShowAllResults(true);
    setPreviewApplied(true);
    scrollToTop();
  };

  const handleResultsClassificationChange = (value: AgencyDiscoveryClassification) => {
    setClassification(value);
    if (value === 'all' && !hasNonClassificationCriteria) {
      setShowAllResults(true);
    }
  };

  const cityLabel = cityFilter
    ? (geographyFacets.cities.find(city => city.canonicalPlaceId === cityFilter)?.name ??
      effectivePlace?.label ??
      'Selected city')
    : null;
  const suburbLabel = suburbFilter
    ? (geographyFacets.suburbs.find(suburb => suburb.canonicalPlaceId === suburbFilter)?.name ??
      effectivePlace?.label ??
      'Selected suburb')
    : null;

  const resultsTitle = useMemo(() => {
    if (
      selectedIntentLabel &&
      !provinceFilter &&
      !cityFilter &&
      !suburbFilter &&
      !canonicalFilter &&
      !searchQuery.trim()
    ) {
      return `Agencies for ${selectedIntentLabel.toLowerCase()}`;
    }
    if (provinceFilter && !cityFilter && !suburbFilter && !canonicalFilter && !searchQuery.trim()) {
      return `Agencies in ${provinceFilter}`;
    }
    if (
      selectedService &&
      !provinceFilter &&
      !cityFilter &&
      !suburbFilter &&
      !canonicalFilter &&
      !searchQuery.trim()
    ) {
      return `Agencies offering ${agencyServiceLabel(selectedService)}`;
    }
    if (
      selectedSpecialisation &&
      !provinceFilter &&
      !cityFilter &&
      !suburbFilter &&
      !canonicalFilter &&
      !searchQuery.trim() &&
      !selectedService
    ) {
      return `Agencies specialising in ${agencyPropertySpecialisationLabel(selectedSpecialisation)}`;
    }
    if (canonicalFilter || cityFilter || suburbFilter) {
      return `Agencies serving ${effectivePlace?.label ?? cityLabel ?? suburbLabel ?? 'this area'}`;
    }
    if (searchQuery.trim()) return `Agencies matching “${searchQuery.trim()}”`;
    if (
      effectiveClassification !== 'all' &&
      !provinceFilter &&
      !selectedService &&
      !selectedSpecialisation &&
      !selectedIntentLabel
    ) {
      return (
        CLASSIFICATION_RESULT_TITLES[effectiveClassification] ?? 'Agencies across South Africa'
      );
    }
    return 'Agencies across South Africa';
  }, [
    effectiveClassification,
    effectivePlace,
    cityLabel,
    suburbLabel,
    cityFilter,
    suburbFilter,
    canonicalFilter,
    provinceFilter,
    searchQuery,
    selectedService,
    selectedSpecialisation,
    selectedIntentLabel,
  ]);

  const resultsSubtitle = useMemo(() => {
    if (suburbFilter || cityFilter || canonicalFilter)
      return 'Verified agencies with coverage in this area.';
    if (provinceFilter)
      return `Verified agencies with coverage in ${provinceFilter}. Refine by city, town, suburb, service or specialisation.`;
    if (searchQuery.trim()) return 'Verified agencies matching your search by name.';
    if (selectedService || selectedSpecialisation)
      return 'Verified agencies matching your selected service or specialisation.';
    return 'Explore verified agencies and find the team behind your next property move.';
  }, [
    cityFilter,
    suburbFilter,
    canonicalFilter,
    searchQuery,
    selectedService,
    selectedSpecialisation,
    provinceFilter,
  ]);

  const activeFilterChips: Array<{ key: string; label: string; onRemove: () => void }> = [];
  if (searchQuery.trim()) {
    activeFilterChips.push({
      key: 'search',
      label: `Search: “${searchQuery.trim()}”`,
      onRemove: () => setSearchQuery(''),
    });
  }
  if (canonicalFilter) {
    activeFilterChips.push({
      key: 'place',
      label: `Area: ${effectivePlace?.label ?? 'Selected area'}`,
      onRemove: clearCanonicalArea,
    });
  }
  if (provinceFilter) {
    activeFilterChips.push({
      key: 'province',
      label: `Province: ${provinceFilter}`,
      onRemove: () => handleProvinceChange(null),
    });
  }
  if (cityFilter) {
    activeFilterChips.push({
      key: 'city',
      label: `City or town: ${cityLabel ?? 'Selected city'}`,
      onRemove: () => handleCityChange(null),
    });
  }
  if (suburbFilter) {
    activeFilterChips.push({
      key: 'suburb',
      label: `Suburb or area: ${suburbLabel ?? 'Selected suburb'}`,
      onRemove: () => handleSuburbChange(null),
    });
  }
  if (selectedService) {
    activeFilterChips.push({
      key: 'service',
      label: `Service: ${agencyServiceLabel(selectedService)}`,
      onRemove: () => selectService(null),
    });
  }
  if (selectedSpecialisation) {
    activeFilterChips.push({
      key: 'specialisation',
      label: `Specialisation: ${agencyPropertySpecialisationLabel(selectedSpecialisation)}`,
      onRemove: () => selectSpecialisation(null),
    });
  }
  if (effectiveClassification !== 'all') {
    activeFilterChips.push({
      key: 'classification',
      label: agencyClassificationLabel(effectiveClassification),
      onRemove: () => setClassification('all'),
    });
  }
  const appliedFiltersBar =
    activeFilterChips.length > 0 ? (
      <div
        className="mt-4 flex flex-wrap items-center gap-2"
        data-testid="agency-applied-filters"
        aria-label="Applied search filters"
      >
        <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#5B6B7F]">
          Applied filters
        </span>
        {activeFilterChips.map(chip => (
          <button
            key={chip.key}
            type="button"
            onClick={chip.onRemove}
            aria-label={`Remove ${chip.label} filter`}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#B9D5EE] bg-[#EDF5FC] px-3 text-xs font-semibold text-[#005CA8] transition hover:border-[#005CA8] hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
          >
            {chip.label}
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ))}
        <button
          type="button"
          onClick={resultsMode ? clearDirectoryFilters : clearFilters}
          className="min-h-[34px] px-2 text-xs font-semibold text-[#475569] underline-offset-2 hover:text-[#005CA8] hover:underline"
        >
          Clear all
        </button>
      </div>
    ) : null;

  const finderForm = (
    <form
      className="w-full rounded-2xl border border-white/60 bg-white p-4 text-[#10223E] shadow-[0_16px_42px_rgba(3,24,48,0.24)] sm:p-5"
      onSubmit={event => {
        event.preventDefault();
        if (hasUnconfirmedHeroLocation) {
          setHeroLocationError(
            'Select a location from the list, or clear the location field to search all areas.',
          );
          return;
        }
        setHeroLocationError(null);
        setPreviewApplied(true);
        if (resultsMode) scrollToTop();
        else scrollToDiscovery();
      }}
    >
      <div className="grid gap-3 md:grid-cols-[minmax(0,1.15fr)_minmax(0,0.78fr)_auto] md:items-start">
        <div className="min-w-0">
          <CanonicalPlaceSelector
            value={effectivePlace}
            onChange={handlePlaceChange}
            onQueryChange={handleHeroLocationQueryChange}
            purpose="search"
            clearable
            compact
            inputId="agencies-place-input"
            label="Where are you looking?"
            labelClassName="block min-h-[18px] text-xs font-bold uppercase leading-[18px] tracking-[0.1em] text-[#475569]"
            placeholder="City, town or suburb"
            inputClassName="h-[46px] min-h-[46px] rounded-xl border-[#D6E2EF] text-base md:text-sm"
            statusClassName="text-xs text-[#64748B]"
          />
        </div>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="block min-h-[18px] text-xs font-bold uppercase leading-[18px] tracking-[0.1em] text-[#475569]">
            What do you need?
          </span>
          {serviceFacets.length > 0 ? (
            <select
              id="agencies-service"
              aria-label="Filter by service"
              value={selectedService ?? ''}
              onChange={event =>
                selectService(isAgencyServiceKey(event.target.value) ? event.target.value : null)
              }
              className="h-[46px] min-h-[46px] rounded-xl border border-[#D6E2EF] bg-white px-3 text-sm font-medium normal-case tracking-normal text-[#10223E] outline-none focus-visible:border-[#005CA8] focus-visible:ring-2 focus-visible:ring-[#005CA8]/20"
            >
              <option value="">Any service</option>
              {serviceFacets.map(facet => (
                <option key={facet.key} value={facet.key}>
                  {facet.label} ({facet.count})
                </option>
              ))}
            </select>
          ) : (
            <select
              id="agencies-service"
              aria-label="Customer need or service"
              disabled
              className="h-[46px] min-h-[46px] rounded-xl border border-[#D6E2EF] bg-slate-50 px-3 text-sm font-medium normal-case tracking-normal text-slate-500"
            >
              <option>Any service</option>
            </select>
          )}
        </label>
        <div className="flex flex-col gap-1">
          <span aria-hidden="true" className="hidden min-h-[18px] leading-[18px] md:block" />
          <Button
            type="submit"
            className="h-[46px] min-h-[46px] w-full rounded-xl bg-[#005CA8] px-6 text-sm font-bold text-white shadow-sm hover:bg-[#004780] md:w-auto"
          >
            <Search className="mr-2 h-4 w-4" aria-hidden="true" />
            Find agencies
          </Button>
        </div>
      </div>
      <div aria-live="polite" className="mt-2 min-h-[16px] text-xs font-medium leading-4">
        {heroLocationError ? (
          <p role="alert" className="text-red-700">
            {heroLocationError}
          </p>
        ) : hasUnconfirmedHeroLocation ? (
          <p role="status" className="text-amber-800">
            Location not applied yet — choose a suggestion from the list or clear the field.
          </p>
        ) : null}
      </div>
      <div className="mt-2 flex flex-col gap-2 border-t border-[#EDF2F7] pt-3 sm:flex-row sm:items-center sm:gap-4">
        <label htmlFor="agencies-search" className="sr-only">
          Search agencies
        </label>
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7B8DA3]"
            aria-hidden="true"
          />
          <Input
            id="agencies-search"
            type="search"
            value={searchQuery}
            onChange={event => setSearchQuery(event.target.value)}
            placeholder="Looking for a specific agency? Search by name"
            aria-label="Search agencies"
            className="min-h-[40px] rounded-lg border-[#DCE6F0] bg-[#F8FAFC] pl-9 text-sm"
          />
        </div>
      </div>
    </form>
  );

  const filterSelect = specialisationFacets.length > 0 && (
    <label className="flex items-center gap-2 text-sm text-[#5B6B7F]">
      <span className="hidden sm:inline">Specialisation</span>
      <select
        aria-label="Filter by property specialisation"
        value={selectedSpecialisation ?? ''}
        onChange={event =>
          selectSpecialisation(
            isAgencyPropertySpecialisationKey(event.target.value) ? event.target.value : null,
          )
        }
        className="min-h-[42px] rounded-xl border border-[#DCE6F0] bg-white px-3 text-sm font-medium text-[#10223E] outline-none focus-visible:border-[#005CA8] focus-visible:ring-2 focus-visible:ring-[#005CA8]/20"
      >
        <option value="">Any specialisation</option>
        {specialisationFacets.map(facet => (
          <option key={facet.key} value={facet.key}>
            {facet.label} ({facet.count})
          </option>
        ))}
      </select>
    </label>
  );

  const previewBanner =
    previewState !== 'live' ? (
      <div
        role="status"
        data-testid="agency-preview-banner"
        className="mx-auto mt-3 flex max-w-[1280px] flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900"
      >
        <strong>
          Development preview — fictional sample agency profiles and temporary imagery.
        </strong>
        <span>
          Design-review fixtures only; not live agency records, listings or paid bookings.
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-1">
          {(
            [
              ['live', 'Live'],
              ['populated', 'Populated'],
              ['sparse', 'Sparse'],
              ['empty', 'Empty'],
            ] as const
          ).map(([state, label]) => (
            <a
              key={state}
              href={state === 'live' ? '/agencies' : `/agencies?preview=${state}`}
              aria-current={previewState === state ? 'true' : undefined}
              className={`inline-flex min-h-[32px] items-center rounded-full px-2.5 font-bold ${
                previewState === state
                  ? 'bg-amber-400 text-amber-950'
                  : 'text-amber-900 hover:bg-amber-100'
              }`}
            >
              {label}
            </a>
          ))}
        </span>
      </div>
    ) : null;

  const activeProvinceData =
    PROVINCE_DISCOVERY_BY_NAME.get(activeProvince) || PROVINCE_DISCOVERY[0];
  const activeProvinceAgencyCount = agencies.filter(agency =>
    matchesAgencyProvince(agency, activeProvinceData.name),
  ).length;

  const emptyState = (
    <div className="rounded-2xl border border-[#DCE6F0] bg-[#F7FAFD] p-8 text-center">
      <Building2 className="mx-auto h-10 w-10 text-[#005CA8]" aria-hidden="true" />
      <h2 id="agency-results-heading" className="mt-3 text-xl font-bold text-[#10223E]">
        Agency profiles are opening up
      </h2>
      <p className="mx-auto mt-2 max-w-[560px] text-sm leading-6 text-[#475569]">
        Verified agencies with an active public profile will appear here. If you run an agency, you
        can set up your public presence and team profile.
      </p>
      <Link
        href="/advertise/sell/agencies"
        className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#005CA8] px-5 text-sm font-semibold text-white hover:bg-[#004780]"
      >
        Explore agency options
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </div>
  );

  const loadingState = (
    <div className="py-12 text-center" role="status">
      <p className="text-sm text-[#475569]">Loading agencies…</p>
    </div>
  );

  const errorState = (
    <div
      className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800"
      role="alert"
    >
      <p>Agencies could not be loaded right now. Please try again in a moment.</p>
      {previewState === 'live' && (
        <button
          type="button"
          onClick={() => void agenciesQuery.refetch?.()}
          className="mt-3 inline-flex min-h-[40px] items-center rounded-lg border border-red-300 bg-white px-4 text-sm font-semibold text-red-800 hover:border-red-500"
        >
          Try again
        </button>
      )}
    </div>
  );

  const resultCards = (
    <AgencyCardGrid
      agencies={displayedResults.slice(0, resultsMode ? displayedResults.length : 6)}
      preservePreview={previewState !== 'live' ? previewState : null}
    />
  );

  const contextualResultsSection = (
    <section ref={discoveryRef} className="bg-white py-10" aria-labelledby="agency-results-heading">
      <div className="mx-auto max-w-[1280px] px-5 md:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#005CA8]">
              Matching agencies
            </p>
            <h2
              id="agency-results-heading"
              className="mt-1.5 text-2xl font-bold tracking-[-0.02em] text-[#10223E] md:text-3xl"
            >
              {resultsTitle}
            </h2>
            <p className="mt-2 max-w-[760px] text-sm leading-6 text-[#5B6B7F]">{resultsSubtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {filterSelect}
            {displayedResults.length > 0 && (
              <button
                type="button"
                onClick={openFullResults}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#005CA8] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-[#004780] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005CA8]"
              >
                View all matching agencies
                <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-semibold text-white">
                  {displayedResults.length.toLocaleString('en-ZA')}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        <div className="mt-5">
          <AgencyClassificationTabs
            classification={effectiveClassification}
            onChange={handleResultsClassificationChange}
            hasNewOnPlatform={hasNewOnPlatform}
            previewMode={isPreview}
          />
        </div>
        {appliedFiltersBar}
        <div className="mt-6">
          {displayedResults.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE6F0] bg-[#F7FAFD] p-8 text-center">
              <p className="text-sm text-[#475569]">
                No verified agencies match this search right now.
              </p>
              <button
                type="button"
                onClick={clearFilters}
                className="mt-4 inline-flex min-h-[44px] items-center rounded-lg border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8] hover:border-[#005CA8]"
              >
                Clear search
              </button>
            </div>
          ) : (
            resultCards
          )}
        </div>
      </div>
    </section>
  );

  const discoverSection = (
    <section
      ref={discoveryRef}
      className="bg-white py-10 md:py-12"
      aria-labelledby="agency-results-heading"
    >
      <div className="mx-auto max-w-[1280px] px-5 md:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2
              id="agency-results-heading"
              className="text-2xl font-bold tracking-[-0.02em] text-[#10223E] md:text-3xl"
            >
              Discover estate agencies
            </h2>
            <p className="mt-1 max-w-[700px] text-sm leading-6 text-[#5B6B7F]">
              Explore verified agencies by the areas they cover, their teams and the property
              services they declare.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {filterSelect}
            <button
              type="button"
              onClick={openFullResults}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#DCE6F0] bg-white px-4 text-sm font-bold text-[#005CA8] transition hover:border-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
            >
              Explore all {classificationPool.length.toLocaleString('en-ZA')}{' '}
              {classificationPool.length === 1 ? 'agency' : 'agencies'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="mt-5">
          <AgencyClassificationTabs
            classification={effectiveClassification}
            onChange={setClassification}
            hasNewOnPlatform={hasNewOnPlatform}
            previewMode={isPreview}
          />
        </div>
        <div className="mt-6">
          {featuredAgencies.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE6F0] bg-[#F7FAFD] p-8 text-center text-sm text-[#475569]">
              No verified agencies match this classification right now.
            </div>
          ) : (
            <AgencyCardGrid
              agencies={featuredAgencies}
              preservePreview={previewState !== 'live' ? previewState : null}
            />
          )}
        </div>
      </div>
    </section>
  );

  const provincesSection = (
    <section
      className="border-y border-[#E4ECF4] bg-[#F7FAFD] py-10"
      aria-labelledby="agency-provinces-heading"
    >
      <div className="mx-auto max-w-[1280px] px-5 md:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2
              id="agency-provinces-heading"
              className="text-2xl font-bold tracking-[-0.02em] text-[#10223E] md:text-3xl"
            >
              Find agencies by province
            </h2>
            <p className="mt-1 max-w-[680px] text-sm leading-6 text-[#5B6B7F]">
              Start with a province, then explore its key cities, towns and metropolitan areas.
            </p>
          </div>
          <div
            role="tablist"
            aria-label="Choose a province"
            className="scrollbar-hide -mx-1 flex max-w-full gap-2 overflow-x-auto overscroll-x-contain px-1 py-0.5 md:flex-wrap md:justify-end"
          >
            {PROVINCE_DISCOVERY.map(province => {
              const active = province.name === activeProvinceData.name;
              return (
                <button
                  key={province.name}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveProvince(province.name)}
                  className={`inline-flex min-h-[40px] shrink-0 items-center rounded-full border px-4 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] ${
                    active
                      ? 'border-[#005CA8] bg-[#005CA8] text-white shadow-sm'
                      : 'border-[#DCE6F0] bg-white text-[#10223E] hover:border-[#005CA8] hover:text-[#005CA8]'
                  }`}
                >
                  {province.name}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-6 grid gap-5 overflow-hidden rounded-2xl border border-[#DCE6F0] bg-white p-4 shadow-[0_10px_30px_rgba(16,34,62,0.06)] md:grid-cols-[280px_minmax(0,1fr)] md:p-5">
          <div className="relative h-44 overflow-hidden rounded-xl bg-[#0B3B6B] md:h-full md:min-h-[190px]">
            <img
              src={activeProvinceData.image}
              alt={`${activeProvinceData.name} landscape`}
              width={480}
              height={270}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#071F38]/60 via-transparent to-transparent" />
            <p className="absolute bottom-3 left-3 rounded-full bg-white/90 px-3 py-1 text-xs font-bold text-[#10223E] backdrop-blur">
              {activeProvinceAgencyCount > 0
                ? `${activeProvinceAgencyCount.toLocaleString('en-ZA')} verified ${
                    activeProvinceAgencyCount === 1 ? 'agency' : 'agencies'
                  }`
                : 'No agencies listed yet'}
            </p>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h3 className="text-xl font-bold text-[#10223E]">{activeProvinceData.name}</h3>
                <p className="mt-1 max-w-[640px] text-sm leading-6 text-[#5B6B7F]">
                  {activeProvinceData.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => openProvinceDirectory(activeProvinceData.name)}
                className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl border border-[#DCE6F0] bg-white px-4 text-sm font-bold text-[#005CA8] transition hover:border-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
              >
                View all agencies in {activeProvinceData.name}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {activeProvinceData.cities.map(city => (
                <button
                  key={city.placeId}
                  type="button"
                  onClick={() => selectProvinceCity(activeProvinceData.name, city)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#DCE6F0] bg-[#F7FAFD] px-3.5 text-sm font-medium text-[#10223E] transition hover:border-[#005CA8] hover:bg-white hover:text-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                >
                  <MapPin className="h-3.5 w-3.5 text-[#005CA8]" aria-hidden="true" />
                  {city.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );

  const directoryFilters = (idPrefix: string) => (
    <AgencyDirectoryFilters
      idPrefix={idPrefix}
      placeValue={effectivePlace}
      onPlaceChange={handlePlaceChange}
      geography={geographyFacets}
      province={provinceFilter}
      cityPlaceId={cityFilter}
      suburbPlaceId={suburbFilter}
      onProvinceChange={handleProvinceChange}
      onCityChange={handleCityChange}
      onSuburbChange={handleSuburbChange}
      service={selectedService}
      onServiceChange={selectService}
      serviceFacets={serviceFacets}
      specialisation={selectedSpecialisation}
      onSpecialisationChange={selectSpecialisation}
      specialisationFacets={specialisationFacets}
      resultCount={filteredAgencies.length}
      hasActiveFilters={hasActiveFilters}
      onClear={clearDirectoryFilters}
    />
  );

  const directorySponsorPlaceId = resultsMode
    ? suburbFilter ||
      cityFilter ||
      canonicalFilter ||
      (provinceFilter ? provincePlaceIdForName(provinceFilter) : null)
    : null;
  const directorySponsorPlaceName = directorySponsorPlaceId
    ? suburbFilter || cityFilter || canonicalFilter
      ? (effectivePlace?.label ?? provinceFilter ?? activeProvinceData.name)
      : (provinceFilter ?? activeProvinceData.name)
    : activeProvinceData.name;
  const activeFilterCount = activeFilterChips.length;

  const directoryNoResults = (
    <div
      className="rounded-2xl border border-[#DCE6F0] bg-[#F7FAFD] p-8 text-center"
      data-testid="agency-directory-empty"
    >
      <Building2 className="mx-auto h-10 w-10 text-[#005CA8]" aria-hidden="true" />
      <h2 className="mt-3 text-lg font-bold text-[#10223E]">No agencies match these filters</h2>
      <p className="mx-auto mt-2 max-w-[520px] text-sm leading-6 text-[#475569]">
        No verified agencies match these search filters right now.
      </p>
      <p className="mx-auto mt-1 max-w-[520px] text-xs leading-5 text-[#64748B]">
        Coverage is matched to the selected province, city or suburb and is never silently widened.
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={clearDirectoryFilters}
          className="inline-flex min-h-[44px] items-center rounded-xl bg-[#005CA8] px-4 text-sm font-semibold text-white hover:bg-[#004780]"
        >
          Clear filters
        </button>
        <button
          type="button"
          onClick={backToDiscovery}
          className="inline-flex min-h-[44px] items-center rounded-xl border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8] hover:border-[#005CA8]"
        >
          Back to Agency Discovery
        </button>
      </div>
    </div>
  );

  return (
    <HomeLayout>
      {previewBanner}
      <main className="flex-1 bg-white">
        {resultsMode ? (
          <>
            <section className="border-b border-[#DCE6F0] bg-[#F3F8FD] py-5">
              <div className="mx-auto max-w-[1280px] px-5 md:px-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={backToDiscovery}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#DCE6F0] bg-white px-4 text-sm font-bold text-[#005CA8] transition hover:border-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Back to Discovery
                  </button>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#5B6B7F]">
                    Agency Directory
                  </p>
                </div>
                <div className="mt-3">
                  <h1 className="text-2xl font-bold leading-tight tracking-[-0.02em] text-[#10223E] md:text-[32px]">
                    {resultsTitle}
                  </h1>
                  <p className="mt-1.5 max-w-[820px] text-sm leading-6 text-[#5B6B7F]">
                    {resultsSubtitle}
                  </p>
                </div>

                <div className="mt-4 rounded-2xl border border-[#DCE6F0] bg-white p-3 shadow-[0_2px_12px_rgba(16,34,62,0.05)]">
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                    <label htmlFor="agency-directory-search" className="sr-only">
                      Search agencies
                    </label>
                    <div className="relative min-w-0 flex-1">
                      <Search
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7B8DA3]"
                        aria-hidden="true"
                      />
                      <Input
                        id="agency-directory-search"
                        type="search"
                        value={searchQuery}
                        onChange={event => setSearchQuery(event.target.value)}
                        placeholder="Search by agency name"
                        aria-label="Search agencies"
                        className="min-h-[44px] rounded-xl border-[#D6E2EF] bg-[#F8FAFC] pl-9 text-base md:text-sm"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setMobileFiltersOpen(true)}
                      aria-haspopup="dialog"
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#D6E2EF] bg-white px-4 text-sm font-bold text-[#005CA8] transition hover:border-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] lg:hidden"
                    >
                      <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                      Filters
                      {activeFilterCount > 0 && (
                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#005CA8] px-1.5 text-[11px] font-bold text-white">
                          {activeFilterCount}
                        </span>
                      )}
                    </button>
                    <label className="flex items-center gap-2 text-sm text-[#5B6B7F]">
                      <span className="font-semibold">Sort</span>
                      <select
                        aria-label="Sort agencies"
                        value={sort}
                        onChange={event => setSort(event.target.value as AgencyDiscoverySort)}
                        className="min-h-[44px] rounded-xl border border-[#D6E2EF] bg-white px-3 text-sm font-medium text-[#10223E] outline-none focus-visible:border-[#005CA8] focus-visible:ring-2 focus-visible:ring-[#005CA8]/20"
                      >
                        <option value="relevant">Relevant · rotated daily</option>
                        <option value="name">Name A–Z</option>
                        <option value="newest">Newest on Property Listify</option>
                      </select>
                    </label>
                  </div>
                </div>

                {(isPreview || hasNewOnPlatform) && (
                  <div className="mt-5">
                    <AgencyClassificationTabs
                      classification={effectiveClassification}
                      onChange={handleResultsClassificationChange}
                      hasNewOnPlatform={hasNewOnPlatform}
                      previewMode={isPreview}
                    />
                  </div>
                )}
                {appliedFiltersBar}
              </div>
            </section>

            <section className="mx-auto max-w-[1280px] px-5 py-8 md:px-8 md:py-10">
              {isLoading ? (
                loadingState
              ) : isError ? (
                errorState
              ) : agencies.length === 0 ? (
                emptyState
              ) : (
                <div className="grid items-start gap-8 lg:grid-cols-[280px_minmax(0,1fr)]">
                  <aside
                    aria-label="Refine agency directory"
                    className="hidden rounded-2xl border border-[#DCE6F0] bg-white p-5 shadow-[0_8px_24px_rgba(16,34,62,0.05)] lg:sticky lg:top-24 lg:block"
                  >
                    {directoryFilters('desktop')}
                  </aside>

                  <div className="min-w-0">
                    {directorySponsorPlaceId && (
                      <AgencyDirectorySponsor
                        canonicalPlaceId={directorySponsorPlaceId}
                        placeName={directorySponsorPlaceName}
                      />
                    )}

                    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                      <p
                        className="text-sm font-semibold text-[#475569]"
                        data-testid="agency-result-count"
                        aria-live="polite"
                      >
                        {filteredAgencies.length.toLocaleString('en-ZA')}{' '}
                        {filteredAgencies.length === 1 ? 'agency' : 'agencies'}
                      </p>
                      {appliedFiltersBar && (
                        <p className="text-xs text-[#7B8DA3]">
                          Showing {visibleDirectoryResults.length} of{' '}
                          {filteredAgencies.length.toLocaleString('en-ZA')}
                        </p>
                      )}
                    </div>

                    {filteredAgencies.length === 0 ? (
                      directoryNoResults
                    ) : (
                      <>
                        <div
                          className="grid grid-cols-1 gap-5 xl:grid-cols-2"
                          data-testid="agency-directory-grid"
                        >
                          {visibleDirectoryResults.map(agency => (
                            <AgencyDirectoryCard
                              key={agency.id}
                              agency={agency}
                              previewState={previewState}
                            />
                          ))}
                        </div>
                        {hasMoreDirectoryResults && (
                          <div className="mt-8 text-center">
                            <button
                              type="button"
                              onClick={() => setVisibleCount(count => count + DIRECTORY_PAGE_SIZE)}
                              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#DCE6F0] bg-white px-5 text-sm font-bold text-[#005CA8] shadow-sm transition hover:border-[#005CA8] hover:bg-[#F7FAFD] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                            >
                              Show more agencies
                              <span className="font-medium text-[#5B6B7F]">
                                ({directoryResults.length - visibleCount} remaining)
                              </span>
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}
            </section>

            {mobileFiltersOpen && (
              <div
                className="fixed inset-0 z-[70] lg:hidden"
                role="dialog"
                aria-modal="true"
                aria-labelledby="agency-mobile-filters-title"
              >
                <button
                  type="button"
                  aria-label="Close filters panel"
                  onClick={() => setMobileFiltersOpen(false)}
                  className="absolute inset-0 h-full w-full cursor-default bg-[#071F38]/55"
                />
                <div
                  ref={mobileDrawerRef}
                  className="absolute inset-y-0 right-0 flex w-full max-w-sm flex-col bg-white shadow-2xl"
                >
                  <div className="flex items-center justify-between border-b border-[#EDF2F7] px-4 py-3">
                    <h2
                      id="agency-mobile-filters-title"
                      className="text-base font-bold text-[#10223E]"
                    >
                      Filter agencies
                    </h2>
                    <button
                      type="button"
                      aria-label="Close filters"
                      onClick={() => setMobileFiltersOpen(false)}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#DCE6F0] text-[#10223E] transition hover:border-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex-1 overflow-y-auto px-4 py-4">
                    {directoryFilters('mobile')}
                  </div>
                  <div className="border-t border-[#EDF2F7] bg-white p-4">
                    <button
                      type="button"
                      onClick={() => setMobileFiltersOpen(false)}
                      className="inline-flex min-h-[46px] w-full items-center justify-center rounded-xl bg-[#005CA8] px-5 text-sm font-bold text-white shadow-sm transition hover:bg-[#004780] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                    >
                      Show {filteredAgencies.length.toLocaleString('en-ZA')}{' '}
                      {filteredAgencies.length === 1 ? 'agency' : 'agencies'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : directoryMode ? (
          <AgencyDirectoryLanding
            geography={geographyFacets}
            serviceFacets={serviceFacets}
            specialisationFacets={specialisationFacets}
            activeProvince={activeProvince}
            onProvinceChange={handleDirectoryProvinceChange}
            onCitySelect={handleDirectoryCitySelect}
            onViewProvince={handleDirectoryViewProvince}
            nameQuery={directoryNameDraft}
            onNameQueryChange={setDirectoryNameDraft}
            placeDraft={directoryPlaceDraft}
            onPlaceDraftChange={setDirectoryPlaceDraft}
            onSearchSubmit={handleDirectorySearchSubmit}
            onSpecialisationSelect={handleDirectorySpecialisationSelect}
            onServiceSelect={handleDirectoryServiceSelect}
            landingClassification={landingClassification}
            onLandingClassificationChange={setLandingClassification}
            collection={landingCollection}
            collectionTotalCount={landingClassificationPool.length}
            totalAgencyCount={agencies.length}
            hasNewOnPlatform={hasNewOnPlatform}
            previewMode={isPreview}
            previewState={previewState}
            onViewAllCollection={handleLandingCollectionViewAll}
            onBackToDiscovery={backToDiscovery}
            isLoading={isLoading}
            isError={isError}
            onRetry={() => void agenciesQuery.refetch?.()}
            emptyCollectionFallback={agencies.length === 0 ? emptyState : undefined}
          />
        ) : (
          <>
            <section className="relative isolate overflow-hidden bg-[#071F38] text-white">
              {isPreview ? (
                <>
                  <img
                    src="/preview/agency-discovery/heroes/agency-mobile-property.webp"
                    alt=""
                    width={900}
                    height={1200}
                    fetchPriority="high"
                    className="absolute inset-0 h-full w-full object-cover object-center opacity-90 md:hidden"
                  />
                  <img
                    src={heroBackgroundSrc}
                    alt={
                      previewHero === 'editorial'
                        ? 'Diverse fictional estate agency team for development preview'
                        : previewHero === 'office'
                          ? 'Fictional property professional in a contemporary office for development preview'
                          : 'Fictional property advisor outside a contemporary home for development preview'
                    }
                    width={1600}
                    height={900}
                    fetchPriority="high"
                    className={`absolute inset-0 hidden h-full w-full object-cover opacity-100 md:block ${
                      previewHero === 'office'
                        ? 'md:object-center'
                        : previewHero === 'editorial'
                          ? 'md:object-top'
                          : 'md:object-center'
                    }`}
                  />
                </>
              ) : (
                <img
                  src={heroBackgroundSrc}
                  alt=""
                  width={1440}
                  height={960}
                  fetchPriority="high"
                  className="absolute inset-0 h-full w-full object-cover object-center opacity-70"
                />
              )}
              <div
                className={`absolute inset-0 ${
                  isPreview
                    ? 'bg-[linear-gradient(180deg,rgba(4,24,45,0.86)_0%,rgba(4,24,45,0.68)_48%,rgba(4,24,45,0.58)_100%)] md:bg-[linear-gradient(92deg,rgba(4,24,45,0.35)_0%,rgba(6,39,72,0.16)_42%,rgba(6,39,72,0.02)_75%,rgba(6,39,72,0)_100%)]'
                    : 'bg-[linear-gradient(92deg,rgba(4,24,45,0.94)_0%,rgba(6,39,72,0.84)_44%,rgba(6,39,72,0.38)_75%,rgba(6,39,72,0.18)_100%)]'
                }`}
              />
              <div
                className={`relative mx-auto grid min-h-[520px] max-w-[1280px] items-center gap-8 px-5 py-12 md:min-h-[580px] md:px-8 lg:py-14 ${
                  isPreview
                    ? 'lg:grid-cols-[minmax(0,760px)_minmax(0,1fr)]'
                    : 'lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.78fr)]'
                }`}
              >
                <div className="max-w-[720px]">
                  <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-sky-200 sm:text-xs">
                    Agency Discovery
                  </p>
                  <h1 className="mt-3 max-w-[680px] text-[34px] font-bold leading-[1.08] tracking-[-0.03em] sm:text-[44px] lg:text-[52px]">
                    Find the right estate agency for your next move.
                  </h1>
                  <p className="mt-4 max-w-[600px] text-base leading-7 text-sky-50/95 sm:text-lg">
                    Connect with property professionals who understand your area and your property
                    goals.
                  </p>
                  <div className="mt-7">{finderForm}</div>
                  <div className="mt-5 flex flex-wrap items-center gap-2.5 text-sm">
                    <span className="font-semibold text-sky-100">Popular:</span>
                    {HERO_POPULAR_CITIES.map(city => (
                      <button
                        key={city.placeId}
                        type="button"
                        onClick={() => selectHeroCity(city)}
                        className="inline-flex min-h-[36px] items-center rounded-full border border-white/25 bg-white/10 px-3.5 text-xs font-semibold text-white backdrop-blur transition hover:border-white/50 hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                      >
                        {city.label}
                      </button>
                    ))}
                  </div>
                  {isPreview && (
                    <div
                      className="mt-4 flex flex-wrap items-center gap-2 text-[11px]"
                      data-testid="agency-hero-preview-controls"
                    >
                      <span className="font-bold uppercase tracking-[0.12em] text-sky-100/80">
                        Preview hero:
                      </span>
                      {(
                        [
                          ['editorial', 'Team editorial'],
                          ['office', 'Office portrait'],
                          ['signature', 'Signature advisor'],
                        ] as const
                      ).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={previewHero === value}
                          onClick={() => setPreviewParam('hero', value)}
                          className={`inline-flex min-h-[30px] items-center rounded-full border px-2.5 font-semibold transition ${
                            previewHero === value
                              ? 'border-white bg-white text-[#0B3B6B]'
                              : 'border-white/30 bg-white/10 text-white hover:bg-white/20'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {!isPreview && (
                  <div className="hidden justify-end lg:flex" aria-hidden="true">
                    <div className="relative w-[330px]">
                      <div className="overflow-hidden rounded-[32px] border border-white/25 bg-white/10 p-2 shadow-[0_28px_70px_rgba(0,0,0,0.35)] backdrop-blur">
                        <img
                          src="/assets/agent-discovery-hero.webp"
                          alt=""
                          width={777}
                          height={875}
                          className="h-[390px] w-full rounded-[24px] object-cover object-top"
                        />
                      </div>
                      <div className="absolute -bottom-5 -left-8 rounded-2xl border border-white/60 bg-white px-4 py-3 text-[#10223E] shadow-xl">
                        <p className="flex items-center gap-2 text-sm font-bold">
                          <ShieldCheck className="h-4 w-4 text-[#005CA8]" />
                          Verified agency profiles
                        </p>
                        <p className="mt-0.5 text-xs text-[#5B6B7F]">
                          People, properties and local coverage
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>

            <TrustStrip />

            {isLoading ? (
              <section className="mx-auto max-w-[1280px] px-5 py-10 md:px-8">
                {loadingState}
              </section>
            ) : isError ? (
              <section className="mx-auto max-w-[1280px] px-5 py-10 md:px-8">{errorState}</section>
            ) : agencies.length === 0 ? (
              <section className="mx-auto max-w-[1280px] px-5 py-10 md:px-8">{emptyState}</section>
            ) : isContextual ? (
              contextualResultsSection
            ) : (
              <>
                {provincesSection}
                {discoverSection}
              </>
            )}

            {(isLoading || isError || agencies.length === 0 || isContextual) && provincesSection}

            <AgencyShowcaseSection
              provincePlaceId={activeProvinceData.placeId}
              provinceName={activeProvinceData.name}
              previewState={previewState}
              previewVariant={previewShowcaseVariant}
              onPreviewVariantChange={variant => setPreviewParam('showcase', variant)}
            />

            <section className="bg-white py-10" aria-labelledby="agency-needs-heading">
              <div className="mx-auto max-w-[1280px] px-5 md:px-8">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h2
                      id="agency-needs-heading"
                      className="text-2xl font-bold tracking-[-0.02em] text-[#10223E] md:text-3xl"
                    >
                      Find an agency by your needs
                    </h2>
                    <p className="mt-1 max-w-[760px] text-sm leading-6 text-[#5B6B7F]">
                      Whether you are buying, selling, renting or investing, connect with agencies
                      that specialise in your next move.
                    </p>
                  </div>
                </div>
                <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  {AGENCY_NEED_TILES.map(tile => {
                    const active = selectedNeedKey === tile.key;
                    return (
                      <button
                        key={tile.key}
                        type="button"
                        onClick={() => selectNeedTile(tile)}
                        aria-pressed={active}
                        className={`group relative h-40 overflow-hidden rounded-2xl border text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] sm:h-44 ${
                          active
                            ? 'border-[#005CA8] ring-2 ring-[#005CA8]/25'
                            : 'border-[#DCE6F0] hover:border-[#005CA8]'
                        }`}
                      >
                        <img
                          src={isPreview ? tile.previewImage : tile.image}
                          alt=""
                          width={800}
                          height={560}
                          loading="lazy"
                          decoding="async"
                          className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#071F38]/95 via-[#071F38]/35 to-transparent" />
                        <div className="absolute inset-x-0 bottom-0 p-3 text-white">
                          <span className="mb-2 inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/15 backdrop-blur">
                            {tile.key === 'buying' ? (
                              <Home className="h-4 w-4" aria-hidden="true" />
                            ) : tile.key === 'selling' ? (
                              <KeyRound className="h-4 w-4" aria-hidden="true" />
                            ) : tile.key === 'finding-rental' ? (
                              <Search className="h-4 w-4" aria-hidden="true" />
                            ) : tile.key === 'letting' ? (
                              <Handshake className="h-4 w-4" aria-hidden="true" />
                            ) : tile.key === 'commercial' ? (
                              <Store className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Building2 className="h-4 w-4" aria-hidden="true" />
                            )}
                          </span>
                          <span className="block text-sm font-bold leading-5">{tile.label}</span>
                          <span className="mt-1 hidden text-[11px] leading-4 text-white/80 sm:block">
                            {tile.description}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {previewState !== 'live' && previewState !== 'empty' && (
              <section
                className="border-y border-[#E4ECF4] bg-[#F7FAFD] py-10"
                aria-labelledby="agency-stories-heading"
              >
                <div className="mx-auto max-w-[1280px] px-5 md:px-8">
                  <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2
                          id="agency-stories-heading"
                          className="text-2xl font-bold tracking-[-0.02em] text-[#10223E] md:text-3xl"
                        >
                          Agency stories &amp; insights
                        </h2>
                        <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-900">
                          Preview data
                        </span>
                      </div>
                      <p className="mt-1 max-w-[760px] text-sm leading-6 text-[#5B6B7F]">
                        Independent editorial preview — fictional agency spotlights, founder
                        interviews, independent agency stories and local market expertise. Separate
                        from paid placements.
                      </p>
                    </div>
                    <Link
                      href="/insights/blog"
                      className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-bold text-[#005CA8] hover:underline"
                    >
                      View all stories
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </div>
                  <div className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
                    {PREVIEW_AGENCY_STORIES.map(story => (
                      <Link
                        key={story.id}
                        href={story.href}
                        className="group flex h-full flex-col overflow-hidden rounded-2xl border border-[#DCE6F0] bg-white shadow-[0_8px_24px_rgba(16,34,62,0.05)] transition hover:-translate-y-0.5 hover:shadow-[0_14px_34px_rgba(16,34,62,0.1)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                      >
                        <div className="relative h-40 shrink-0 overflow-hidden">
                          <img
                            src={story.image}
                            alt={story.imageAlt}
                            width={480}
                            height={320}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover object-center transition duration-500 group-hover:scale-105"
                          />
                          <span className="absolute left-3 top-3 rounded-full bg-[#005CA8] px-2.5 py-1 text-[10px] font-bold text-white shadow-sm">
                            {story.category}
                          </span>
                          <span className="absolute right-3 top-3 rounded-full bg-white/90 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-[#475569] shadow-sm">
                            Editorial · preview
                          </span>
                        </div>
                        <div className="flex flex-1 flex-col p-4">
                          <h3 className="line-clamp-2 min-h-[48px] text-base font-bold leading-6 text-[#10223E] group-hover:text-[#005CA8]">
                            {story.title}
                          </h3>
                          <p className="mt-2 line-clamp-2 min-h-[48px] text-sm leading-6 text-[#5B6B7F]">
                            {story.excerpt}
                          </p>
                          <span className="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-bold text-[#005CA8]">
                            Read story
                            <ArrowRight className="h-4 w-4" aria-hidden="true" />
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              </section>
            )}

            <section className="bg-white py-10" aria-labelledby="agency-why-heading">
              <div className="mx-auto max-w-[1280px] px-5 md:px-8">
                <h2
                  id="agency-why-heading"
                  className="text-2xl font-bold tracking-[-0.02em] text-[#10223E] md:text-3xl"
                >
                  Why find an agency through Property Listify?
                </h2>
                <div className="mt-6 grid gap-5 md:grid-cols-3">
                  {[
                    {
                      icon: MapPin,
                      title: 'Local expertise',
                      copy: 'Find agencies operating in the areas that matter to you.',
                    },
                    {
                      icon: Users,
                      title: 'Know who you work with',
                      copy: 'Explore agency profiles, professional teams and their public properties.',
                    },
                    {
                      icon: MessageCircle,
                      title: 'Connect directly',
                      copy: 'Send an enquiry and speak to the right agency for your needs.',
                    },
                  ].map(item => {
                    const Icon = item.icon;
                    return (
                      <div
                        key={item.title}
                        className="flex items-start gap-4 rounded-2xl border border-[#E4ECF4] bg-[#F8FBFE] p-5"
                      >
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#005CA8] text-white">
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <div>
                          <h3 className="font-bold text-[#10223E]">{item.title}</h3>
                          <p className="mt-1 text-sm leading-6 text-[#5B6B7F]">{item.copy}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            <section className="bg-white pb-12" aria-labelledby="agency-grow-heading">
              <div className="mx-auto max-w-[1280px] px-5 md:px-8">
                <div className="grid overflow-hidden rounded-3xl border border-[#DCE6F0] bg-[linear-gradient(115deg,#EDF6FF_0%,#FFFFFF_55%,#E5F1FC_100%)] shadow-[0_14px_40px_rgba(16,34,62,0.08)] md:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] md:items-stretch">
                  <div className="relative order-2 h-[210px] overflow-hidden md:order-1 md:h-auto md:min-h-[236px]">
                    <img
                      src={
                        isPreview
                          ? '/preview/agency-discovery/grow/agency-growth.webp'
                          : '/properties/property-detail-preview-v1/arrival-exterior.webp'
                      }
                      alt={
                        isPreview
                          ? 'Fictional property team collaborating in a contemporary office for development preview'
                          : ''
                      }
                      width={1200}
                      height={420}
                      loading="lazy"
                      decoding="async"
                      className="absolute inset-0 h-full w-full object-cover object-center"
                    />
                    <div className="absolute inset-0 bg-gradient-to-l from-[#F4F9FF]/55 via-transparent to-[#071F38]/15" />
                    {isPreview && (
                      <span className="absolute left-3 top-3 rounded-full bg-[#071F38]/75 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.1em] text-white backdrop-blur">
                        Preview imagery
                      </span>
                    )}
                  </div>
                  <div className="order-1 flex flex-col justify-center p-6 sm:p-8 md:order-2 md:py-8">
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#005CA8]">
                      Property Listify for agencies
                    </p>
                    <h2
                      id="agency-grow-heading"
                      className="mt-1.5 text-2xl font-bold leading-tight tracking-[-0.025em] text-[#10223E] sm:text-3xl"
                    >
                      Grow your agency on Property Listify.
                    </h2>
                    <p className="mt-2 max-w-[520px] text-sm leading-6 text-[#5B6B7F]">
                      Build your digital presence, showcase your properties, promote your team and
                      connect with potential customers.
                    </p>
                    <div className="mt-5 flex flex-wrap gap-2.5">
                      <Link
                        href="/advertise/sell/agencies"
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#005CA8] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-[#004780] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005CA8]"
                      >
                        List your agency
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                      <Link
                        href="/advertise/sell/agencies"
                        className="inline-flex min-h-[42px] items-center rounded-xl border border-[#005CA8] bg-white px-4 text-sm font-bold text-[#005CA8] transition hover:bg-[#F0F7FF]"
                      >
                        Learn more
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}
      </main>
    </HomeLayout>
  );
}
