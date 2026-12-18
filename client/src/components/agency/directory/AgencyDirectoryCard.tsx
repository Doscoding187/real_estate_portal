import {
  ArrowRight,
  Award,
  Building2,
  Compass,
  Home,
  MapPin,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import { Link } from 'wouter';
import {
  agencyAreaSummary,
  agencyProfileHref,
  agencyPropertiesHref,
  isNewOnPlatform,
  type AgencyDiscoveryLike,
} from '@/lib/agencyDiscovery';
import {
  PREVIEW_CLASSIFICATION_LABELS,
  type AgencyPreviewClassification,
} from '@/lib/agencyDiscoveryPreviewFixtures';
import { withPreviewQuery } from '@/lib/agencyMicrosite';

export type AgencyDirectoryCardData = AgencyDiscoveryLike & {
  slug: string;
  logoUrl?: string | null;
  isVerified?: number | boolean | null;
  joinedAt?: string | null;
  coverageSource?: 'agency_declared' | 'team_derived' | null;
  coverImageUrl?: string | null;
  propertyCount?: number | null;
  previewClassifications?: AgencyPreviewClassification[];
  previewRating?: { score: number; reviews: number } | null;
  previewStat?: { label: string; value: string } | null;
};

const PREVIEW_CLASSIFICATION_ICONS: Record<AgencyPreviewClassification, typeof Compass> = {
  top_performing: Trophy,
  top_rated: Star,
  rising_star: TrendingUp,
  new: Sparkles,
  independent: Award,
  established: Building2,
};

function agencyInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() || '')
    .join('');
}

export function AgencyDirectoryCard({
  agency,
  previewState = 'live',
}: {
  agency: AgencyDirectoryCardData;
  previewState?: 'live' | 'populated' | 'sparse' | 'empty';
}) {
  const profileHref = withPreviewQuery(agencyProfileHref(agency.slug), previewState);
  const propertiesHref = withPreviewQuery(agencyPropertiesHref(agency.slug), previewState);
  const officeLocation = [agency.city, agency.province].filter(Boolean).join(', ');
  const coverageSummary = agencyAreaSummary(agency);
  const services = (agency.services ?? []).slice(0, 3);
  const hiddenServiceCount = Math.max((agency.services?.length ?? 0) - services.length, 0);
  const specialisations = (agency.propertySpecialisations ?? []).slice(0, 2);
  const hiddenSpecialisationCount = Math.max(
    (agency.propertySpecialisations?.length ?? 0) - specialisations.length,
    0,
  );
  const isNew = isNewOnPlatform(agency.joinedAt);
  const previewClassifications = agency.previewClassifications ?? [];
  const isPreviewCard = Boolean(
    agency.coverImageUrl ||
    previewClassifications.length ||
    agency.previewRating ||
    agency.previewStat ||
    typeof agency.propertyCount === 'number',
  );
  const primaryPreviewClassification =
    previewClassifications.find(item => item !== 'new') ?? previewClassifications[0] ?? null;
  const PreviewIcon = primaryPreviewClassification
    ? PREVIEW_CLASSIFICATION_ICONS[primaryPreviewClassification]
    : null;
  const agentCount = agency.agentCount ?? 0;
  const propertyCount =
    typeof agency.propertyCount === 'number' && agency.propertyCount > 0
      ? agency.propertyCount
      : null;

  return (
    <article
      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-[#DCE6F0] bg-white shadow-[0_10px_30px_rgba(16,34,62,0.07)] transition duration-200 hover:-translate-y-0.5 hover:border-[#A9C8E8] hover:shadow-[0_18px_42px_rgba(16,34,62,0.13)]"
      data-testid="agency-card"
      data-preview-card={isPreviewCard ? 'true' : undefined}
    >
      <div className="relative h-40 overflow-hidden bg-[radial-gradient(circle_at_20%_20%,#1B6DB5_0%,#0A3F73_48%,#072A4D_100%)]">
        {agency.coverImageUrl ? (
          <>
            <img
              src={agency.coverImageUrl}
              alt={`${agency.name} illustrative cover for development preview`}
              className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]"
              loading="lazy"
              decoding="async"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#071F38]/80 via-[#071F38]/10 to-[#071F38]/30" />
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
        <div className="absolute bottom-0 left-5 flex h-[68px] w-[68px] translate-y-1/2 items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-white shadow-lg">
          {agency.logoUrl ? (
            <img
              src={agency.logoUrl}
              alt={`${agency.name} logo`}
              className="h-full w-full object-contain bg-white p-1.5"
              loading="lazy"
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center bg-[#EDF5FC] text-lg font-extrabold text-[#005CA8]">
              {agencyInitials(agency.name) || <Building2 className="h-7 w-7" aria-hidden="true" />}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-1 flex-col px-5 pb-5 pt-11">
        <div className="min-w-0">
          <Link
            href={profileHref}
            className="block truncate text-[19px] font-bold leading-snug text-[#10223E] hover:text-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
          >
            {agency.name}
          </Link>
          <p className="mt-1 flex items-start gap-1.5 text-sm leading-5 text-[#5B6B7F]">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#005CA8]" aria-hidden="true" />
            <span className="min-w-0">
              {coverageSummary ? (
                <>
                  <span className="font-medium text-[#10223E]">Covers </span>
                  {coverageSummary}
                </>
              ) : (
                'Coverage not listed yet'
              )}
            </span>
          </p>
          {officeLocation && (
            <p className="mt-1 flex items-start gap-1.5 text-xs leading-5 text-[#64748B]">
              <Building2
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#7B8DA3]"
                aria-hidden="true"
              />
              <span className="min-w-0 truncate">Office: {officeLocation}</span>
            </p>
          )}
        </div>

        <p className="mt-3 line-clamp-2 min-h-[48px] text-sm leading-6 text-slate-600">
          {agency.description ?? ''}
        </p>

        <div className="mt-3 flex min-h-[26px] flex-wrap gap-1.5" aria-label="Declared services">
          {services.map(service => (
            <span
              key={service.key}
              className="rounded-full bg-[#EDF5FC] px-2.5 py-1 text-[11px] font-semibold text-[#005CA8]"
            >
              {service.label}
            </span>
          ))}
          {hiddenServiceCount > 0 && (
            <span className="rounded-full bg-[#F4F7FA] px-2.5 py-1 text-[11px] font-semibold text-[#5B6B7F]">
              +{hiddenServiceCount} more
            </span>
          )}
        </div>

        <p className="mt-2 min-h-[20px] text-xs leading-5 text-[#64748B]">
          {specialisations.length > 0 ? (
            <>
              <span className="font-medium text-[#475569]">Specialises in </span>
              {specialisations.map(item => item.label).join(' · ')}
              {hiddenSpecialisationCount > 0 ? ` +${hiddenSpecialisationCount} more` : ''}
            </>
          ) : (
            ''
          )}
        </p>

        {agency.previewStat && (
          <p className="mt-2 inline-flex w-fit items-center gap-1.5 rounded-lg border border-[#E4ECF4] bg-[#F8FBFE] px-2.5 py-1.5 text-xs text-[#475569]">
            <span>{agency.previewStat.label}</span>
            <strong className="text-[#10223E]">{agency.previewStat.value}</strong>
          </p>
        )}

        {(agentCount > 0 || propertyCount !== null) && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-[#5B6B7F]">
            {agentCount > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-[#005CA8]" aria-hidden="true" />
                {agentCount.toLocaleString('en-ZA')} listed {agentCount === 1 ? 'agent' : 'agents'}
              </span>
            )}
            {propertyCount !== null && (
              <span className="inline-flex items-center gap-1.5">
                <Home className="h-3.5 w-3.5 text-[#005CA8]" aria-hidden="true" />
                {propertyCount.toLocaleString('en-ZA')} published{' '}
                {propertyCount === 1 ? 'property' : 'properties'}
              </span>
            )}
          </div>
        )}

        <div className="mt-auto flex flex-col gap-2 border-t border-[#EDF2F7] pt-4 sm:flex-row sm:items-center">
          <Link
            href={profileHref}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#005CA8] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-[#004780] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005CA8]"
          >
            Explore agency<span className="sr-only"> {agency.name}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            href={propertiesHref}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#DCE6F0] bg-white px-4 text-sm font-bold text-[#005CA8] transition hover:border-[#005CA8] hover:bg-[#F7FAFD] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
          >
            View properties<span className="sr-only"> from {agency.name}</span>
          </Link>
        </div>
      </div>
    </article>
  );
}
