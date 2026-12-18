import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useRoute, useSearch } from 'wouter';
import { ArrowLeft, Building2 } from 'lucide-react';
import { trpc } from '@/lib/trpc';
import { applySeo } from '@/lib/seo';
import { AgencyProfileEnquiryDialog } from '@/components/agency/AgencyProfileEnquiryDialog';
import {
  parseAgencyDiscoveryPreviewState,
  previewAgencyBranding,
  previewAgencyInventoryPage,
  previewAgencyJournal,
  previewAgencyProfile,
  previewAgencyStoryImage,
} from '@/lib/agencyDiscoveryPreviewFixtures';
import {
  agencyBrandStyle,
  agencyCardData,
  resolveAgencyBrand,
  resolveAgencyPrimaryAction,
  type AgencyCardData,
  type AgencyEnquiryIntent,
  type AgencyInventoryCardInput,
} from '@/lib/agencyMicrosite';
import {
  AgencyMicrositeFooter,
  AgencyMicrositeHeader,
  type AgencyMicrositeSectionFlags,
} from '@/components/agency/microsite/AgencyMicrositeFrame';
import { AgencyMicrositeHero } from '@/components/agency/microsite/AgencyMicrositeHero';
import { AgencyPortfolioSection } from '@/components/agency/microsite/AgencyPortfolioSection';
import { AgencyStorySection } from '@/components/agency/microsite/AgencyStorySection';
import { AgencyServicesSection } from '@/components/agency/microsite/AgencyServicesSection';
import { AgencyTeamSection } from '@/components/agency/microsite/AgencyTeamSection';
import { AgencyAreasExplorer } from '@/components/agency/microsite/AgencyAreasExplorer';
import { AgencyJournalSection } from '@/components/agency/microsite/AgencyJournalSection';
import { AgencyContactSection } from '@/components/agency/microsite/AgencyContactSection';
import { AgencyPropertiesSearch } from '@/components/agency/microsite/AgencyPropertiesSearch';
import './AgencyMicrosite.css';

function toAbsoluteUrl(value?: string | null): string | undefined {
  if (!value) return undefined;
  if (/^https?:\/\//i.test(value)) return value;
  if (typeof window === 'undefined') return undefined;
  return `${window.location.origin}${value.startsWith('/') ? '' : '/'}${value}`;
}

function pickNewestRaw(
  saleItem: Record<string, unknown> | undefined,
  rentItem: Record<string, unknown> | undefined,
): Record<string, unknown> | null {
  if (!saleItem) return rentItem ?? null;
  if (!rentItem) return saleItem;
  const saleId = Number(saleItem.id);
  const rentId = Number(rentItem.id);
  if (Number.isNaN(saleId) || Number.isNaN(rentId)) return saleItem;
  return rentId > saleId ? rentItem : saleItem;
}

export default function AgencyMicrosite() {
  const [, profileParams] = useRoute('/agencies/:slug');
  const [, propertiesParams] = useRoute('/agencies/:slug/properties');
  const isPropertiesPage = !profileParams?.slug && Boolean(propertiesParams?.slug);
  const slug = profileParams?.slug || propertiesParams?.slug || '';
  const rawSearch = useSearch();
  const previewState = useMemo(() => parseAgencyDiscoveryPreviewState(rawSearch), [rawSearch]);
  const isPreview = previewState !== 'live';
  const previewProfile = isPreview ? previewAgencyProfile(slug) : null;

  const [enquiry, setEnquiry] = useState<{ open: boolean; intent: AgencyEnquiryIntent }>({
    open: false,
    intent: 'general',
  });
  const contactAutoOpenedRef = useRef(false);

  const profileQuery = trpc.agency.getPublicProfileBySlug.useQuery(
    { slug },
    { enabled: !!slug && !isPreview, retry: false },
  );
  const profile = isPreview ? previewProfile : (profileQuery.data ?? null);

  const brandingQuery = trpc.agency.getPublicBrandingForAgency.useQuery(
    { slug },
    { enabled: !!slug && !isPreview && !!profile, retry: false },
  );
  const branding = isPreview ? previewAgencyBranding(slug) : (brandingQuery.data ?? null);
  const brand = useMemo(() => resolveAgencyBrand(branding), [branding]);

  const latestSaleQuery = trpc.agency.getPublicInventoryPageForAgency.useQuery(
    { slug, limit: 1, listingType: 'sale', sort: 'newest' },
    { enabled: !!profile && !isPreview, retry: false },
  );
  const latestRentQuery = trpc.agency.getPublicInventoryPageForAgency.useQuery(
    { slug, limit: 1, listingType: 'rent', sort: 'newest' },
    { enabled: !!profile && !isPreview, retry: false },
  );

  const previewLatestSale = useMemo(
    () =>
      isPreview
        ? previewAgencyInventoryPage(slug, { limit: 1, listingType: 'sale', sort: 'newest' }).items
        : [],
    [isPreview, slug],
  );
  const previewLatestRent = useMemo(
    () =>
      isPreview
        ? previewAgencyInventoryPage(slug, { limit: 1, listingType: 'rent', sort: 'newest' }).items
        : [],
    [isPreview, slug],
  );

  const previewJournalArticles = useMemo(
    () => (isPreview ? previewAgencyJournal(slug) : []),
    [isPreview, slug],
  );
  const previewStory = isPreview ? previewAgencyStoryImage(slug) : null;

  useEffect(() => {
    setEnquiry({ open: false, intent: 'general' });
    contactAutoOpenedRef.current = false;
  }, [slug]);

  useEffect(() => {
    if (!profile || isPropertiesPage) return;
    const params = new URLSearchParams(rawSearch);
    if (params.get('contact') === '1' && !contactAutoOpenedRef.current) {
      contactAutoOpenedRef.current = true;
      setEnquiry({ open: true, intent: 'general' });
    }
  }, [profile, rawSearch, isPropertiesPage]);

  useEffect(() => {
    if (!profile) return;
    const description =
      profile.description?.trim() ||
      `${profile.name} is a verified agency on Property Listify. Explore the team, browse public listings and send a direct agency enquiry.`;
    const logoSrc = branding?.logoUrl || profile.logoUrl;
    applySeo({
      title: isPropertiesPage
        ? `${profile.name} — Properties for sale and to rent | Property Listify`
        : `${profile.name} | Property Listify`,
      description: description.slice(0, 180),
      canonicalPath: isPropertiesPage
        ? `/agencies/${profile.slug}/properties`
        : `/agencies/${profile.slug}`,
      image: toAbsoluteUrl(logoSrc),
      twitterCard: logoSrc ? 'summary_large_image' : 'summary',
    });
  }, [profile, isPropertiesPage, branding?.logoUrl]);

  const latestSaleRaw = isPreview ? previewLatestSale[0] : latestSaleQuery.data?.items?.[0];
  const latestRentRaw = isPreview ? previewLatestRent[0] : latestRentQuery.data?.items?.[0];
  const officeLocation = profile ? [profile.city, profile.province].filter(Boolean).join(', ') : '';
  const newestCard = useMemo<AgencyCardData | null>(() => {
    const raw = pickNewestRaw(
      latestSaleRaw as Record<string, unknown> | undefined,
      latestRentRaw as Record<string, unknown> | undefined,
    );
    return raw ? agencyCardData(raw as AgencyInventoryCardInput, officeLocation) : null;
  }, [latestSaleRaw, latestRentRaw, officeLocation]);

  const latestSaleCard = useMemo<AgencyCardData | null>(
    () =>
      latestSaleRaw
        ? agencyCardData(latestSaleRaw as AgencyInventoryCardInput, officeLocation)
        : null,
    [latestSaleRaw, officeLocation],
  );
  const latestRentCard = useMemo<AgencyCardData | null>(
    () =>
      latestRentRaw
        ? agencyCardData(latestRentRaw as AgencyInventoryCardInput, officeLocation)
        : null,
    [latestRentRaw, officeLocation],
  );

  const latestQueriesReady =
    isPreview ||
    (!latestSaleQuery.isLoading &&
      !latestRentQuery.isLoading &&
      !latestSaleQuery.isError &&
      !latestRentQuery.isError);
  const hasInventory: boolean | undefined = latestQueriesReady
    ? Boolean(latestSaleRaw || latestRentRaw)
    : undefined;
  const defaultPortfolioMode: 'sale' | 'rent' = latestSaleRaw || !latestRentRaw ? 'sale' : 'rent';

  const storyVisual = useMemo(() => {
    if (previewStory) return previewStory;
    if (!profile) return null;
    const heroImage = newestCard?.image;
    const candidates = [latestSaleCard, latestRentCard].filter((card): card is AgencyCardData =>
      Boolean(card?.image && card.image !== heroImage),
    );
    const chosen = candidates[0];
    if (!chosen) return null;
    return {
      url: chosen.image,
      alt: `${chosen.title} — from ${profile.name}’s portfolio`,
      caption: `From ${profile.name}’s current portfolio`,
    };
  }, [previewStory, profile, newestCard?.image, latestSaleCard, latestRentCard]);

  const primaryAction = useMemo(
    () => resolveAgencyPrimaryAction(profile?.services ?? []),
    [profile?.services],
  );

  if (!isPreview && profileQuery.isLoading) {
    return (
      <div className="ams-root" style={agencyBrandStyle(brand)} data-testid="agency-microsite">
        <main id="main-content" className="ams-message-page">
          <p role="status">Loading agency profile…</p>
        </main>
      </div>
    );
  }

  if (!isPreview && profileQuery.isError) {
    return (
      <div className="ams-root" style={agencyBrandStyle(brand)} data-testid="agency-microsite">
        <main id="main-content" className="ams-message-page">
          <Building2 className="ams-message-icon" aria-hidden="true" />
          <h1>Agency profile could not be loaded</h1>
          <div role="alert" className="ams-message-body">
            This agency profile could not be loaded right now. Please try again in a moment.
          </div>
          <div className="ams-message-actions">
            <button
              type="button"
              className="ams-btn ams-btn-primary"
              onClick={() => void profileQuery.refetch?.()}
            >
              Try again
            </button>
            <Link href="/agencies" className="ams-btn ams-btn-outline">
              <ArrowLeft size={15} aria-hidden="true" /> Browse agencies
            </Link>
          </div>
        </main>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="ams-root" style={agencyBrandStyle(brand)} data-testid="agency-microsite">
        <main id="main-content" className="ams-message-page">
          <Building2 className="ams-message-icon" aria-hidden="true" />
          <h1>Agency profile not available</h1>
          <p className="ams-message-body">
            This agency profile is not publicly available right now. You can explore other verified
            agencies on Property Listify.
          </p>
          <div className="ams-message-actions">
            <Link href="/agencies" className="ams-btn ams-btn-primary">
              <ArrowLeft size={15} aria-hidden="true" /> Browse agencies
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const enquiryAvailable = profile.acceptingEnquiries !== false;
  const openEnquiry = (intent: AgencyEnquiryIntent) => {
    if (!enquiryAvailable) return;
    setEnquiry({ open: true, intent });
  };

  const journalArticles = previewJournalArticles;
  const sections: AgencyMicrositeSectionFlags = {
    story: Boolean(profile.description?.trim()),
    services:
      (profile.services?.length ?? 0) > 0 || (profile.propertySpecialisations?.length ?? 0) > 0,
    team: (profile.team?.length ?? 0) > 0,
    journal: journalArticles.length > 0,
  };

  const previewBanner = isPreview ? (
    <div role="status" data-testid="agency-profile-preview-banner" className="ams-preview-banner">
      <strong>Development preview — fictional sample agency profile.</strong>{' '}
      <span>This agency, team and inventory are design-review fixtures, not live records.</span>
    </div>
  ) : null;

  const logoSrc = brand.logoUrl || profile.logoUrl || null;

  return (
    <div
      className={`ams-root${isPreview ? ' has-preview-banner' : ''}`}
      style={agencyBrandStyle(brand)}
      data-testid="agency-microsite"
    >
      <AgencyMicrositeHeader
        profile={profile}
        brand={brand}
        primaryAction={primaryAction}
        onEnquire={openEnquiry}
        enquiryAvailable={enquiryAvailable}
        isPropertiesPage={isPropertiesPage}
        sections={sections}
        previewState={previewState}
      />

      {isPropertiesPage ? (
        <>
          {previewBanner}
          <AgencyPropertiesSearch
            key={`${profile.slug}:${rawSearch}`}
            profile={profile}
            preview={isPreview}
            previewState={previewState}
            initialSearch={rawSearch}
          />
        </>
      ) : (
        <main id="main-content">
          {previewBanner}
          <AgencyMicrositeHero
            profile={profile}
            brand={brand}
            primaryAction={primaryAction}
            newestCard={newestCard}
            hasInventory={hasInventory}
            enquiryAvailable={enquiryAvailable}
            onEnquire={openEnquiry}
          />
          <AgencyPortfolioSection
            profile={profile}
            preview={isPreview}
            hasInventory={hasInventory}
            defaultMode={defaultPortfolioMode}
            previewState={previewState}
          />
          <AgencyStorySection profile={profile} brand={brand} visual={storyVisual} />
          <AgencyServicesSection
            profile={profile}
            sellerImage={latestSaleCard?.image ?? newestCard?.image ?? null}
            landlordImage={latestRentCard?.image ?? newestCard?.image ?? null}
            onEnquire={openEnquiry}
          />
          <AgencyTeamSection profile={profile} />
          <AgencyAreasExplorer
            profile={profile}
            preview={isPreview}
            previewState={previewState}
            logoSrc={logoSrc}
          />
          <AgencyJournalSection articles={journalArticles} />
          <AgencyContactSection
            profile={profile}
            primaryAction={primaryAction}
            hasInventory={hasInventory === true}
            enquiryAvailable={enquiryAvailable}
            onEnquire={openEnquiry}
            previewState={previewState}
          />
        </main>
      )}

      <AgencyMicrositeFooter
        profile={profile}
        brand={brand}
        sections={sections}
        previewState={previewState}
      />

      {enquiryAvailable && (
        <AgencyProfileEnquiryDialog
          agencyId={profile.id}
          agencyName={profile.name}
          open={enquiry.open}
          onOpenChange={open => setEnquiry(current => ({ ...current, open }))}
          initialIntent={enquiry.intent}
        />
      )}
    </div>
  );
}
