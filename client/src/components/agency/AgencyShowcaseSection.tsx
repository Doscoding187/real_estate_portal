import { ArrowRight, Check, Megaphone, Star } from 'lucide-react';
import { Link } from 'wouter';
import { LocationBillboard } from '@/components/location/LocationBillboard';
import { useLocationBillboardState } from '@/components/location/LocationBillboardSlot';
import type { AgencyDiscoveryPreviewState } from '@/lib/agencyDiscoveryPreviewFixtures';

type ShowcasePreviewVariant = 'brand' | 'portfolio' | 'fallback';

const PREVIEW_OPTIONS: Array<{ value: ShowcasePreviewVariant; label: string }> = [
  { value: 'brand', label: 'Agency brand campaign' },
  { value: 'portfolio', label: 'Portfolio campaign' },
  { value: 'fallback', label: 'Acquisition fallback' },
];

function PreviewVariantControls({
  variant,
  onChange,
}: {
  variant: ShowcasePreviewVariant;
  onChange?: (variant: ShowcasePreviewVariant) => void;
}) {
  return (
    <div
      className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
      data-testid="agency-showcase-preview-controls"
    >
      <span className="font-bold uppercase tracking-[0.12em]">Showcase preview:</span>
      {PREVIEW_OPTIONS.map(option => (
        <button
          key={option.value}
          type="button"
          aria-pressed={variant === option.value}
          onClick={() => onChange?.(option.value)}
          className={`inline-flex min-h-[32px] items-center rounded-full border px-3 font-bold transition ${
            variant === option.value
              ? 'border-amber-500 bg-amber-400 text-amber-950'
              : 'border-amber-200 bg-white/70 text-amber-900 hover:bg-white'
          }`}
        >
          {option.label}
        </button>
      ))}
      <span className="text-[11px] text-amber-800">
        Paid placement previews, separate from editorial stories and earned classifications; not
        live bookings.
      </span>
    </div>
  );
}

function AcquisitionFallbackCard({
  provinceName,
  availabilityNote,
  preview,
}: {
  provinceName: string;
  availabilityNote: string;
  preview?: boolean;
}) {
  return (
    <div
      className="relative overflow-hidden rounded-[28px] bg-[#082A4D] text-white shadow-[0_18px_50px_rgba(8,42,77,0.22)]"
      data-testid="agency-showcase-fallback"
    >
      <div className="absolute inset-0 bg-[linear-gradient(118deg,#071F3A_0%,#0B3B6B_48%,rgba(11,59,107,0.15)_100%)]" />
      <img
        src="/properties/property-detail-preview-v1/arrival-exterior.webp"
        alt=""
        width={1600}
        height={900}
        loading="lazy"
        decoding="async"
        className="absolute inset-y-0 right-0 hidden h-full w-[58%] object-cover opacity-75 lg:block"
      />
      <div className="absolute inset-y-0 right-0 hidden w-[62%] bg-gradient-to-r from-[#082A4D] via-[#082A4D]/35 to-transparent lg:block" />
      <div className="relative grid gap-8 p-7 sm:p-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.72fr)] lg:p-12">
        <div className="max-w-[640px]">
          <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-sky-200">
            <Megaphone className="h-4 w-4" aria-hidden="true" />
            Agency Showcase · Premium advertising
          </p>
          <h2
            id="agency-showcase-heading"
            className="mt-3 text-3xl font-bold leading-tight tracking-[-0.025em] sm:text-4xl"
          >
            Put your agency in the spotlight.
          </h2>
          <p className="mt-4 max-w-[560px] text-sm leading-7 text-sky-50/90 sm:text-base">
            Promote your agency brand, property portfolio or local campaign with a premium Agency
            Showcase placement on Property Listify.
          </p>
          <ul className="mt-5 grid gap-2 text-sm text-sky-50/90 sm:grid-cols-2">
            {[
              'Premium placement on Agency Discovery',
              'Managed through Property Listify advertising',
              'Clearly labelled sponsored placement',
            ].map(item => (
              <li key={item} className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link
              href="/advertise"
              className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-white px-5 text-sm font-bold text-[#0B3B6B] shadow-sm transition hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Advertise your agency
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/advertise/sell/agencies"
              className="inline-flex min-h-[46px] items-center rounded-xl border border-white/35 px-5 text-sm font-semibold text-white transition hover:bg-white/10"
            >
              Explore agency options
            </Link>
          </div>
          <p className="mt-4 text-xs leading-5 text-sky-100/70">
            {preview
              ? `Development preview — advertising-acquisition fallback for ${provinceName}. No live campaign is booked.`
              : availabilityNote}
          </p>
        </div>
        <div className="hidden" aria-hidden="true" />
      </div>
    </div>
  );
}

function BrandCampaignPreview({ provinceName }: { provinceName: string }) {
  return (
    <div
      className="relative overflow-hidden rounded-[28px] bg-[#071F38] text-white shadow-[0_22px_58px_rgba(7,31,56,0.24)]"
      data-testid="agency-showcase-brand-preview"
      data-commercial-surface="sponsored-preview"
    >
      <div className="grid lg:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)]">
        <div className="relative z-10 p-7 sm:p-10 lg:p-11">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#D6B36A] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#10223E]">
              <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
              Sponsored · Agency Showcase
            </span>
            <span className="rounded-full border border-amber-300/50 bg-amber-100/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-100">
              Development preview — illustrative campaign
            </span>
          </div>
          <div className="mt-6 flex items-center gap-3">
            <img
              src="/preview/agency-discovery/brands/northpoint.svg"
              alt="Northpoint Realty fictional logo"
              className="h-12 w-12 rounded-xl shadow-md"
            />
            <div>
              <p className="text-sm font-bold text-white">Northpoint Realty</p>
              <p className="text-xs text-sky-100/75">Gauteng · Fictional preview agency</p>
            </div>
          </div>
          <h2
            id="agency-showcase-heading"
            className="mt-5 max-w-[520px] text-3xl font-bold leading-tight tracking-[-0.025em] sm:text-4xl"
          >
            Your next chapter starts in Sandton.
          </h2>
          <p className="mt-3 max-w-[500px] text-sm leading-7 text-sky-50/85 sm:text-base">
            Meet a local team who knows every street, school and estate — and can guide your move
            from first viewing to final keys.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-5 text-xs text-sky-100/80">
            <span className="inline-flex items-center gap-1.5">
              <Star className="h-4 w-4 fill-amber-300 text-amber-300" aria-hidden="true" />
              <strong className="text-white">4.9</strong> (128 reviews)
            </span>
            <span>
              <strong className="text-white">312</strong> homes sold
            </span>
            <span>
              <strong className="text-white">6</strong> local agents
            </span>
          </div>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <span className="inline-flex min-h-[46px] cursor-default items-center gap-2 rounded-xl bg-white px-5 text-sm font-bold text-[#0B3B6B] shadow-sm">
              Explore Northpoint Realty
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-[11px] text-sky-100/65">
              Inert preview CTA — not a live booking or link
            </span>
          </div>
          <p className="mt-4 text-[11px] leading-5 text-sky-100/55">
            Paid placement preview for {provinceName} — fictional agency brand campaign, separate
            from independent editorial stories and earned performance classifications. All ratings,
            statistics and branding are fictional development-preview data.
          </p>
        </div>
        <div className="relative min-h-[280px] overflow-hidden">
          <img
            src="/preview/agency-discovery/showcase/brand-campaign.webp"
            alt="Fictional Northpoint Realty team collaborating in a contemporary office"
            className="absolute inset-0 h-full w-full object-cover"
            loading="lazy"
            decoding="async"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#071F38] via-[#071F38]/25 to-transparent lg:via-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#071F38]/50 via-transparent to-transparent" />
          <div className="absolute bottom-5 left-5 right-5 flex items-center justify-between gap-3 rounded-xl border border-white/20 bg-[#071F38]/65 px-4 py-3 backdrop-blur">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-amber-200">
                Premium agency brand placement
              </p>
              <p className="mt-0.5 text-xs text-white/80">
                Brand story, team credibility and a direct call to action.
              </p>
            </div>
            <img
              src="/preview/agency-discovery/brands/northpoint.svg"
              alt=""
              className="h-9 w-9 shrink-0 rounded-lg"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function PortfolioCampaignPreview({ provinceName }: { provinceName: string }) {
  return (
    <div
      className="overflow-hidden rounded-[28px] border border-[#DCE6F0] bg-white shadow-[0_20px_52px_rgba(16,34,62,0.12)]"
      data-testid="agency-showcase-portfolio-preview"
      data-commercial-surface="sponsored-preview"
    >
      <div className="grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] lg:items-center lg:p-8">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EAF4FA] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#0B4C5A]">
              <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
              Sponsored · Property portfolio
            </span>
            <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-900">
              Preview campaign
            </span>
          </div>
          <div className="mt-5 flex items-center gap-3">
            <img
              src="/preview/agency-discovery/brands/coastal-haven.svg"
              alt="Coastal Haven Properties fictional logo"
              className="h-12 w-12 rounded-xl shadow-sm"
            />
            <div>
              <p className="text-sm font-bold text-[#10223E]">Coastal Haven Properties</p>
              <p className="text-xs text-[#64748B]">Durban & Ballito · Fictional preview agency</p>
            </div>
          </div>
          <h2
            id="agency-showcase-heading"
            className="mt-4 text-3xl font-bold leading-tight tracking-[-0.025em] text-[#10223E] sm:text-[34px]"
          >
            Explore our coastal portfolio.
          </h2>
          <p className="mt-3 max-w-[460px] text-sm leading-7 text-[#5B6B7F]">
            A curated selection of beachfront apartments, family homes and lifestyle estates —
            presented as a premium property portfolio campaign.
          </p>
          <div className="mt-5 flex flex-wrap gap-2 text-xs font-semibold text-[#0B4C5A]">
            <span className="rounded-full bg-[#EAF4FA] px-3 py-1.5">3 featured homes</span>
            <span className="rounded-full bg-[#EAF4FA] px-3 py-1.5">Durban · Ballito</span>
            <span className="rounded-full bg-[#EAF4FA] px-3 py-1.5">Private viewings</span>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <span className="inline-flex min-h-[44px] cursor-default items-center gap-2 rounded-xl bg-[#0B4C5A] px-5 text-sm font-bold text-white shadow-sm">
              View portfolio
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-[11px] text-[#64748B]">Inert preview CTA — not a live link</span>
          </div>
          <p className="mt-3 text-[11px] leading-5 text-[#64748B]">
            Paid placement preview for {provinceName} — fictional property portfolio campaign,
            separate from independent editorial stories and earned classifications.
          </p>
        </div>
        <div>
          <div className="relative h-[270px] overflow-hidden rounded-2xl sm:h-[310px]">
            <img
              src="/preview/agency-discovery/showcase/portfolio-main.webp"
              alt="Fictional white coastal villa with pool for portfolio campaign preview"
              className="h-full w-full object-cover"
              loading="lazy"
              decoding="async"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#071F38]/55 via-transparent to-transparent" />
            <div className="absolute bottom-4 left-4 rounded-xl bg-white/95 px-4 py-2.5 shadow-lg backdrop-blur">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#0B4C5A]">
                Featured listing
              </p>
              <p className="mt-0.5 text-sm font-bold text-[#10223E]">Clifton coastal residence</p>
              <p className="text-xs text-[#64748B]">Illustrative preview property</p>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-3">
            {[
              ['/preview/agency-discovery/showcase/portfolio-1.webp', 'Modern villa preview'],
              ['/preview/agency-discovery/showcase/portfolio-2.webp', 'Contemporary home preview'],
              ['/preview/agency-discovery/showcase/portfolio-3.webp', 'Pool garden preview'],
            ].map(([src, alt]) => (
              <div key={src} className="h-20 overflow-hidden rounded-xl border border-[#DCE6F0]">
                <img
                  src={src}
                  alt={alt}
                  className="h-full w-full object-cover"
                  loading="lazy"
                  decoding="async"
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Agency Showcase is a revenue surface backed by the existing location
 * billboard authority. Live pages use the server-owned billboard and an honest
 * advertising-acquisition fallback. Development previews additionally show
 * clearly labelled illustrative brand/portfolio campaign compositions without
 * creating any live campaign, booking or click authority.
 */
export function AgencyShowcaseSection({
  provincePlaceId,
  provinceName,
  previewState = 'live',
  previewVariant = 'fallback',
  onPreviewVariantChange,
}: {
  provincePlaceId: string;
  provinceName: string;
  previewState?: AgencyDiscoveryPreviewState;
  previewVariant?: ShowcasePreviewVariant;
  onPreviewVariantChange?: (variant: ShowcasePreviewVariant) => void;
}) {
  const { campaign, isLoading, isError } = useLocationBillboardState(provincePlaceId);
  const isPreview = previewState !== 'live';
  const availabilityNote = isLoading
    ? `Checking Agency Showcase availability for ${provinceName}…`
    : isError
      ? `Agency Showcase availability for ${provinceName} could not be checked right now. Contact the advertising team to confirm placement availability.`
      : `No active campaign is currently booked for ${provinceName}. Placement availability and pricing are confirmed through the existing advertising journey.`;

  if (!isPreview && campaign) {
    return (
      <section
        aria-labelledby="agency-showcase-heading"
        className="bg-white py-10"
        data-testid="agency-showcase"
        data-commercial-surface="sponsored"
      >
        <div className="mx-auto max-w-[1280px] px-5 md:px-8">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#005CA8]">
                Agency Showcase
              </p>
              <h2 id="agency-showcase-heading" className="mt-1 text-2xl font-bold text-[#10223E]">
                Sponsored agency placement in {provinceName}
              </h2>
            </div>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Sponsored
            </span>
          </div>
          <LocationBillboard campaign={campaign} placeName={provinceName} />
        </div>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="agency-showcase-heading"
      className="bg-white py-10"
      data-testid="agency-showcase"
      data-preview={isPreview ? 'true' : undefined}
    >
      <div className="mx-auto max-w-[1280px] px-5 md:px-8">
        {isPreview ? (
          <PreviewVariantControls variant={previewVariant} onChange={onPreviewVariantChange} />
        ) : (
          <div className="mb-4">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#005CA8]">
              Agency Showcase
            </p>
            <h2 id="agency-showcase-heading" className="mt-1 text-2xl font-bold text-[#10223E]">
              Premium local agency advertising
            </h2>
          </div>
        )}
        {isPreview && previewVariant === 'brand' ? (
          <BrandCampaignPreview provinceName={provinceName} />
        ) : isPreview && previewVariant === 'portfolio' ? (
          <PortfolioCampaignPreview provinceName={provinceName} />
        ) : (
          <AcquisitionFallbackCard
            provinceName={provinceName}
            availabilityNote={availabilityNote}
            preview={isPreview}
          />
        )}
      </div>
    </section>
  );
}
