import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useRoute, useSearch } from 'wouter';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Copy,
  Mail,
  MapPin,
  Phone,
  Send,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { HomeLayout } from '@/layouts/HomeLayout';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { SimpleHomeListingCard } from '@/components/SimpleHomeListingCard';
import type { PublicPropertyDetailPresentation } from '@shared/public-property-detail-presentation';
import { normalizePublicPropertyCard } from '@/lib/property';
import { applySeo } from '@/lib/seo';
import { trpc } from '@/lib/trpc';
import { AgencyProfileEnquiryDialog } from '@/components/agency/AgencyProfileEnquiryDialog';
import {
  parseAgencyDiscoveryPreviewState,
  previewAgencyInventory,
  previewAgencyInventoryLocations,
  previewAgencyProfile,
} from '@/lib/agencyDiscoveryPreviewFixtures';

const ROLE_LABELS: Record<string, string> = {
  agent: 'Property Practitioner',
  principal_agent: 'Principal Property Practitioner',
  broker: 'Property Broker',
};

interface InventoryCard extends Record<string, unknown> {
  id: number;
  title: string;
  detailPresentation?: PublicPropertyDetailPresentation;
  images?: Array<{ url: string; isPrimary?: number; displayOrder?: number }>;
}

function toAbsoluteUrl(value?: string | null): string | undefined {
  if (!value) return undefined;
  if (/^https?:\/\//i.test(value)) return value;
  if (typeof window === 'undefined') return undefined;
  return `${window.location.origin}${value.startsWith('/') ? '' : '/'}${value}`;
}

function publicInventoryCardData(card: InventoryCard) {
  const normalized = normalizePublicPropertyCard({
    ...card,
    ...(card.listingType === 'rent' ? { monthlyRent: card.price } : { askingPrice: card.price }),
  });
  const detail = card.detailPresentation;
  return {
    id: normalized.id,
    href: normalized.href,
    title: normalized.title,
    city: normalized.city,
    suburb: normalized.suburb,
    locationLabel: detail?.location?.label || normalized.location,
    price: normalized.price,
    image: normalized.image,
    area: normalized.area,
    yardSize: normalized.yardSize,
    bedrooms: normalized.bedrooms,
    bathrooms: normalized.bathrooms,
    propertyType: normalized.propertyType,
    listingType: normalized.listingType === 'rent' ? ('rent' as const) : ('sale' as const),
    badgeLabel: normalized.listingType === 'rent' ? 'To rent' : 'For sale',
  };
}

export default function AgencyProfile() {
  const [, params] = useRoute('/agencies/:slug');
  const slug = params?.slug || '';
  const rawSearch = useSearch();
  const previewState = useMemo(() => parseAgencyDiscoveryPreviewState(rawSearch), [rawSearch]);
  const previewPreviewProfile = previewState !== 'live' ? previewAgencyProfile(slug) : null;
  const [intent, setIntent] = useState<'all' | 'sale' | 'rent'>('all');
  const [inventoryPlaceId, setInventoryPlaceId] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [pageCursors, setPageCursors] = useState<Array<number | undefined>>([undefined]);
  const [isEnquiryOpen, setIsEnquiryOpen] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const contactAutoOpenedRef = useRef(false);

  const profileQuery = trpc.agency.getPublicProfileBySlug.useQuery(
    { slug },
    { enabled: !!slug && previewState === 'live', retry: false },
  );
  const profile = previewPreviewProfile ?? profileQuery.data;

  const inventoryQuery = trpc.agency.getPublicInventoryPageForAgency.useQuery(
    {
      slug,
      limit: 6,
      cursor: pageCursors[pageCursors.length - 1],
      listingType: intent === 'all' ? undefined : intent,
      canonicalPlaceId: inventoryPlaceId || undefined,
      sort,
    },
    { enabled: !!slug && !!profile && previewState === 'live', retry: false },
  );
  const inventoryLocationsQuery = trpc.agency.getPublicInventoryLocationsForAgency.useQuery(
    { slug },
    { enabled: !!slug && !!profile && previewState === 'live', retry: false },
  );

  const resetPaging = () => setPageCursors([undefined]);

  useEffect(() => {
    setIntent('all');
    setInventoryPlaceId('');
    setSort('newest');
    setPageCursors([undefined]);
    setIsEnquiryOpen(false);
    setShareFeedback(null);
    contactAutoOpenedRef.current = false;
  }, [slug]);

  useEffect(() => {
    if (!profile) return;
    const params = new URLSearchParams(rawSearch);
    if (params.get('contact') === '1' && !contactAutoOpenedRef.current) {
      contactAutoOpenedRef.current = true;
      setIsEnquiryOpen(true);
    }
  }, [profile, rawSearch]);

  useEffect(() => {
    if (!profile) return;
    const description =
      profile.description?.trim() ||
      `${profile.name} is a verified agency on Property Listify. Meet the team, browse public listings and send a direct agency enquiry.`;
    applySeo({
      title: `${profile.name} | Property Listify`,
      description: description.slice(0, 180),
      canonicalPath: `/agencies/${profile.slug}`,
      image: toAbsoluteUrl(profile.logoUrl),
      twitterCard: profile.logoUrl ? 'summary_large_image' : 'summary',
    });
  }, [profile]);

  const inventory = useMemo(
    () =>
      (previewState !== 'live'
        ? previewAgencyInventory(slug).items
        : (inventoryQuery.data?.items ?? [])) as unknown as InventoryCard[],
    [inventoryQuery.data, previewState, slug],
  );
  const inventoryLocations =
    previewState !== 'live'
      ? previewAgencyInventoryLocations(slug)
      : (inventoryLocationsQuery.data ?? []);
  const enquiryAvailable = profile?.acceptingEnquiries !== false;

  const handleShare = async () => {
    if (!profile) return;
    const url = `${window.location.origin}/agencies/${profile.slug}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: profile.name, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareFeedback('Link copied');
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError'))
        setShareFeedback('Copy the profile URL from your address bar to share.');
    }
  };

  if (previewState === 'live' && profileQuery.isLoading) {
    return (
      <HomeLayout>
        <main className="mx-auto min-h-[50vh] w-full max-w-[1280px] px-5 py-12 md:px-8">
          <p className="text-sm text-[#475569]" role="status">
            Loading agency profile…
          </p>
        </main>
      </HomeLayout>
    );
  }

  if (previewState === 'live' && profileQuery.isError) {
    return (
      <HomeLayout>
        <main className="mx-auto min-h-[50vh] w-full max-w-[720px] px-5 py-16 text-center md:px-8">
          <Building2 className="mx-auto h-12 w-12 text-[#005CA8]" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-bold text-[#10223E]">
            Agency profile could not be loaded
          </h1>
          <div role="alert" className="mx-auto mt-3 max-w-[480px] text-sm leading-6 text-[#475569]">
            This agency profile could not be loaded right now. Please try again in a moment.
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void profileQuery.refetch?.()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#005CA8] px-5 text-sm font-semibold text-white hover:bg-[#004780]"
            >
              Try again
            </button>
            <Link
              href="/agencies"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#DCE6F0] bg-white px-5 text-sm font-semibold text-[#005CA8] hover:border-[#005CA8]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Browse agencies
            </Link>
          </div>
        </main>
      </HomeLayout>
    );
  }

  if (!profile) {
    return (
      <HomeLayout>
        <main className="mx-auto min-h-[50vh] w-full max-w-[720px] px-5 py-16 text-center md:px-8">
          <Building2 className="mx-auto h-12 w-12 text-[#005CA8]" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-bold text-[#10223E]">Agency profile not available</h1>
          <p className="mx-auto mt-2 max-w-[480px] text-sm leading-6 text-[#475569]">
            This agency profile is not publicly available right now. You can explore other verified
            agencies on Property Listify.
          </p>
          <Link
            href="/agencies"
            className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#005CA8] px-5 text-sm font-semibold text-white hover:bg-[#004780]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Browse agencies
          </Link>
        </main>
      </HomeLayout>
    );
  }

  const locationLabel = [profile.city, profile.province].filter(Boolean).join(', ');
  const safeWebsite =
    profile.website && /^https?:\/\//i.test(profile.website.trim()) ? profile.website.trim() : null;
  const team = profile.team ?? [];
  const coverageAreas = profile.coverageAreas ?? [];
  const coverageSource =
    profile.coverageSource === 'agency_declared' ? 'agency_declared' : 'team_derived';
  const services = profile.services ?? [];
  const propertySpecialisations = profile.propertySpecialisations ?? [];
  const nextCursor = inventoryQuery.data?.nextCursor ?? null;

  return (
    <HomeLayout>
      <main className="flex-1 bg-white pb-20">
        {previewState !== 'live' && (
          <div
            role="status"
            data-testid="agency-profile-preview-banner"
            className="mx-auto mt-4 flex max-w-[1280px] flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
          >
            <strong>Development preview — fictional sample agency profile.</strong>
            <span>
              This agency, team and inventory are design-review fixtures, not live records.
            </span>
          </div>
        )}
        <section className="border-b border-[#DCE6F0] bg-[#EDF5FC] py-8 md:py-10">
          <div className="mx-auto max-w-[1280px] px-5 md:px-8">
            <Link
              href="/agencies"
              className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#005CA8] hover:underline"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to agency discovery
            </Link>
            <div className="mt-2 grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
              <div>
                <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                  <span className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#DCE6F0] bg-white shadow-sm">
                    {profile.logoUrl ? (
                      <img
                        src={profile.logoUrl}
                        alt={`${profile.name} logo`}
                        className="h-full w-full object-contain p-2"
                      />
                    ) : (
                      <Building2 className="h-10 w-10 text-[#005CA8]" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#005CA8]">
                      Verified agency
                    </p>
                    <h1 className="mt-1 text-3xl font-bold leading-tight tracking-[-0.02em] text-[#10223E] md:text-4xl">
                      {profile.name}
                    </h1>
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-[#475569]">
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#005CA8]">
                        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                        Verified agency
                      </span>
                      {locationLabel && (
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="h-4 w-4" aria-hidden="true" />
                          Office location: {locationLabel}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="h-4 w-4" aria-hidden="true" />
                        {team.length.toLocaleString('en-ZA')} listed{' '}
                        {team.length === 1 ? 'agent' : 'agents'}
                      </span>
                    </div>
                    {profile.description && (
                      <p className="mt-4 max-w-[720px] text-[15px] leading-7 text-slate-600">
                        {profile.description}
                      </p>
                    )}
                    <div className="mt-5 flex flex-wrap gap-3">
                      {enquiryAvailable && (
                        <Button
                          type="button"
                          onClick={() => setIsEnquiryOpen(true)}
                          className="min-h-[46px] rounded-lg bg-[#005CA8] px-5 font-semibold hover:bg-[#004780]"
                        >
                          <Send className="mr-2 h-4 w-4" aria-hidden="true" />
                          Send an enquiry
                        </Button>
                      )}
                      <button
                        type="button"
                        onClick={handleShare}
                        className="inline-flex min-h-[46px] items-center gap-2 rounded-lg border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#10223E] transition hover:border-[#005CA8] hover:text-[#005CA8]"
                      >
                        <Copy className="h-4 w-4" aria-hidden="true" />
                        Share agency
                      </button>
                    </div>
                    {shareFeedback && (
                      <p className="mt-2 text-xs text-slate-500" role="status">
                        {shareFeedback}
                      </p>
                    )}
                  </div>
                </div>
              </div>
              <Card className="border-[#DCE6F0]">
                <CardContent className="space-y-3 p-5">
                  <h2 className="text-base font-bold text-[#10223E]">Contact {profile.name}</h2>
                  {profile.phone && (
                    <a
                      href={`tel:${profile.phone}`}
                      className="flex min-h-[40px] items-center gap-2.5 text-sm text-slate-700 hover:text-[#005CA8]"
                    >
                      <Phone className="h-4 w-4 text-[#005CA8]" aria-hidden="true" />
                      {profile.phone}
                    </a>
                  )}
                  {profile.email && (
                    <a
                      href={`mailto:${profile.email}`}
                      className="flex min-h-[40px] items-center gap-2.5 break-all text-sm text-slate-700 hover:text-[#005CA8]"
                    >
                      <Mail className="h-4 w-4 text-[#005CA8]" aria-hidden="true" />
                      {profile.email}
                    </a>
                  )}
                  {safeWebsite && (
                    <a
                      href={safeWebsite}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="flex min-h-[40px] items-center gap-2.5 break-all text-sm text-slate-700 hover:text-[#005CA8]"
                    >
                      <ArrowRight className="h-4 w-4 text-[#005CA8]" aria-hidden="true" />
                      Visit website
                    </a>
                  )}
                  {enquiryAvailable && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setIsEnquiryOpen(true)}
                      className="min-h-[44px] w-full rounded-lg border-[#005CA8] font-semibold text-[#005CA8]"
                    >
                      Send an enquiry
                    </Button>
                  )}
                  <p className="text-xs leading-5 text-slate-500">
                    Enquiries are routed to the agency&rsquo;s Property Listify workspace.
                  </p>
                </CardContent>
              </Card>
            </div>
          </div>
        </section>

        <section
          className="mx-auto max-w-[1280px] px-5 pt-9 md:px-8"
          aria-labelledby="agency-areas-heading"
        >
          <h2 id="agency-areas-heading" className="text-xl font-bold text-[#10223E]">
            {coverageSource === 'agency_declared'
              ? 'Agency-declared service areas'
              : 'Areas covered by listed agents'}
          </h2>
          <p className="mt-1 max-w-[760px] text-sm leading-6 text-[#475569]">
            {coverageSource === 'agency_declared'
              ? `These service areas are declared by ${profile.name}. They are self-declared coverage and not independently verified branches or credentials.`
              : `Based on the areas listed by agents who currently belong to ${profile.name}. This is a team-derived fallback because the agency has not configured declared service areas.`}
          </p>
          {coverageAreas.length === 0 ? (
            <p className="mt-4 rounded-xl border border-[#DCE6F0] bg-[#F7FAFD] p-4 text-sm text-[#475569]">
              {coverageSource === 'agency_declared'
                ? 'This agency has declared no service areas. Team-derived coverage is not used while agency-declared coverage is configured.'
                : `No current listed agents have public service areas for ${profile.name} yet.`}
            </p>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2">
              {coverageAreas.map(area =>
                area.url ? (
                  <Link
                    key={area.canonicalPlaceId}
                    href={area.url}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#DCE6F0] bg-white px-3.5 text-sm font-medium text-[#10223E] hover:border-[#005CA8] hover:text-[#005CA8]"
                  >
                    <MapPin className="h-3.5 w-3.5 text-[#005CA8]" aria-hidden="true" />
                    {area.name}
                  </Link>
                ) : (
                  <span
                    key={area.canonicalPlaceId}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#DCE6F0] bg-[#F7FAFD] px-3.5 text-sm font-medium text-[#10223E]"
                  >
                    <MapPin className="h-3.5 w-3.5 text-[#005CA8]" aria-hidden="true" />
                    {area.name}
                  </span>
                ),
              )}
            </div>
          )}
        </section>

        {(services.length > 0 || propertySpecialisations.length > 0) && (
          <section
            className="mx-auto max-w-[1280px] px-5 pt-9 md:px-8"
            aria-labelledby="agency-services-heading"
          >
            <h2 id="agency-services-heading" className="text-xl font-bold text-[#10223E]">
              Services and specialisations
            </h2>
            <p className="mt-1 max-w-[760px] text-sm leading-6 text-[#475569]">
              Declared by {profile.name}. These classifications are self-declared and are not
              independently verified credentials.
            </p>
            {services.length > 0 && (
              <div className="mt-4">
                <h3 className="text-sm font-semibold text-[#10223E]">Services</h3>
                <div className="mt-2 flex flex-wrap gap-2">
                  {services.map(service => (
                    <span
                      key={service.key}
                      className="rounded-full bg-[#EDF5FC] px-3 py-1.5 text-sm font-medium text-[#005CA8]"
                    >
                      {service.label}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {propertySpecialisations.length > 0 && (
              <div className="mt-4">
                <h3 className="text-sm font-semibold text-[#10223E]">Property specialisations</h3>
                <div className="mt-2 flex flex-wrap gap-2">
                  {propertySpecialisations.map(specialisation => (
                    <span
                      key={specialisation.key}
                      className="rounded-full border border-[#DCE6F0] px-3 py-1.5 text-sm font-medium text-[#10223E]"
                    >
                      {specialisation.label}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        <section
          className="mx-auto max-w-[1280px] px-5 pt-10 md:px-8"
          aria-labelledby="agency-team-heading"
        >
          <h2 id="agency-team-heading" className="text-xl font-bold text-[#10223E] md:text-2xl">
            Meet the team
          </h2>
          <p className="mt-1 text-sm text-[#475569]">
            Approved agents currently affiliated with {profile.name} who are accepting public
            enquiries.
          </p>
          {team.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-[#DCE6F0] bg-[#F7FAFD] p-6 text-sm text-[#475569]">
              This agency does not have any publicly listed team members yet.
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {team.map(member => {
                const displayName =
                  member.displayName?.trim() ||
                  `${member.firstName} ${member.lastName}`.trim() ||
                  'Property practitioner';
                const roleLabel = ROLE_LABELS[member.role || ''] || 'Property Practitioner';
                const areas = (member.areasServed ?? [])
                  .map(area => area.label.split(',')[0]?.trim())
                  .filter(Boolean)
                  .slice(0, 3);
                return (
                  <Card
                    key={member.id}
                    className="border-[#DCE6F0]"
                    data-testid="agency-team-member"
                  >
                    <CardContent className="flex h-full flex-col p-5">
                      <div className="flex items-center gap-4">
                        <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#DCE6F0] bg-[#EDF5FC] text-lg font-bold text-[#005CA8]">
                          {member.profileImage ? (
                            <img
                              src={member.profileImage}
                              alt={displayName}
                              className="h-full w-full object-cover"
                              loading="lazy"
                            />
                          ) : (
                            `${member.firstName.charAt(0)}${member.lastName.charAt(0)}`.toUpperCase() ||
                            'A'
                          )}
                        </span>
                        <div className="min-w-0">
                          <Link
                            href={`/agents/${encodeURIComponent(member.slug)}`}
                            className="block truncate text-base font-bold text-[#10223E] hover:text-[#005CA8]"
                          >
                            {displayName}
                          </Link>
                          <p className="mt-0.5 text-sm text-[#475569]">{roleLabel}</p>
                        </div>
                      </div>
                      {member.specialization && (
                        <p className="mt-3 text-sm leading-6 text-slate-600">
                          {member.specialization}
                        </p>
                      )}
                      {areas.length > 0 && (
                        <div className="mt-4 flex flex-wrap gap-1.5">
                          {areas.map(area => (
                            <span
                              key={area}
                              className="rounded-full bg-[#EDF5FC] px-2.5 py-1 text-xs font-medium text-[#005CA8]"
                            >
                              {area}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="mt-auto pt-4">
                        <Link
                          href={`/agents/${encodeURIComponent(member.slug)}`}
                          className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-semibold text-[#005CA8] hover:underline"
                        >
                          View agent profile
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </section>

        <section
          className="mx-auto max-w-[1280px] px-5 pt-10 md:px-8"
          aria-labelledby="agency-listings-heading"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2
                id="agency-listings-heading"
                className="text-xl font-bold text-[#10223E] md:text-2xl"
              >
                Properties from this agency
              </h2>
              <p className="mt-1 max-w-[680px] text-sm leading-6 text-[#475569]">
                Current public listings attributed to {profile.name} or its listed agents.
              </p>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <div
              className="inline-flex rounded-lg border border-[#DCE6F0] bg-white p-1"
              role="group"
              aria-label="Listing intent"
            >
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
                  aria-pressed={intent === value}
                  onClick={() => {
                    setIntent(value);
                    resetPaging();
                  }}
                  className={`min-h-[38px] rounded-md px-3.5 text-sm font-semibold transition ${
                    intent === value
                      ? 'bg-[#005CA8] text-white'
                      : 'text-[#10223E] hover:bg-[#EDF5FC]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {inventoryLocations.length > 0 && (
              <label className="flex items-center gap-2 text-sm text-[#475569]">
                <span className="sr-only">Filter by area</span>
                <select
                  value={inventoryPlaceId}
                  onChange={event => {
                    setInventoryPlaceId(event.target.value);
                    resetPaging();
                  }}
                  className="min-h-[40px] rounded-lg border border-[#DCE6F0] bg-white px-3 text-sm font-medium text-[#10223E]"
                >
                  <option value="">All areas</option>
                  {inventoryLocations.map(location => (
                    <option key={location.canonicalPlaceId} value={location.canonicalPlaceId}>
                      {location.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex items-center gap-2 text-sm text-[#475569]">
              <span className="sr-only">Sort listings</span>
              <select
                value={sort}
                onChange={event => {
                  setSort(event.target.value as 'newest' | 'oldest');
                  resetPaging();
                }}
                className="min-h-[40px] rounded-lg border border-[#DCE6F0] bg-white px-3 text-sm font-medium text-[#10223E]"
              >
                <option value="newest">Newest added</option>
                <option value="oldest">Oldest added</option>
              </select>
            </label>
          </div>

          {inventoryQuery.isLoading ? (
            <p className="mt-6 text-sm text-[#475569]" role="status">
              Loading properties…
            </p>
          ) : inventoryQuery.isError ? (
            <div
              className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800"
              role="alert"
            >
              Properties could not be loaded right now.
              <button
                type="button"
                onClick={() => void inventoryQuery.refetch()}
                className="ml-2 font-semibold underline"
              >
                Try again
              </button>
            </div>
          ) : inventory.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-[#DCE6F0] bg-[#F7FAFD] p-6 text-sm text-[#475569]">
              No current public properties match these filters for {profile.name}.
            </div>
          ) : (
            <>
              <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {inventory.map(card => (
                  <div key={card.id} data-testid="agency-inventory-card">
                    <SimpleHomeListingCard {...publicInventoryCardData(card)} />
                  </div>
                ))}
              </div>
              {(pageCursors.length > 1 || nextCursor != null) && (
                <div className="mt-8 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    disabled={pageCursors.length <= 1}
                    onClick={() =>
                      setPageCursors(previous =>
                        previous.length > 1 ? previous.slice(0, -1) : previous,
                      )
                    }
                    className="inline-flex min-h-[44px] items-center rounded-lg border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#10223E] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={nextCursor == null}
                    onClick={() => {
                      if (nextCursor != null) setPageCursors(previous => [...previous, nextCursor]);
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Next
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </main>

      {enquiryAvailable && (
        <AgencyProfileEnquiryDialog
          agencyId={profile.id}
          agencyName={profile.name}
          open={isEnquiryOpen}
          onOpenChange={setIsEnquiryOpen}
        />
      )}
    </HomeLayout>
  );
}
