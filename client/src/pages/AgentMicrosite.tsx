import { isProfileIntent, type ProfileIntent } from '@shared/agentProfileIntent';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useRoute, useSearch } from 'wouter';
import { trpc } from '@/lib/trpc';
import {
  SimpleHomeListingCard,
  type SimpleHomeListingCardProps,
} from '@/components/SimpleHomeListingCard';
import { normalizePublicPropertyCard } from '@/lib/property';
import type { PublicPropertyDetailPresentation } from '@shared/public-property-detail-presentation';
import { AgentProfileEnquiryDialog } from '@/components/agent/AgentProfileEnquiryDialog';
import { AgentInsightsSection } from '@/components/agent/AgentInsightsSection';
import { AgentVideoSection } from '@/components/agent/AgentVideoSection';
import { PresenceImage } from '@/components/PresenceImage';
import { selectPresenceImages } from '@/lib/presenceImages';
import { PROPERTY_IMAGE_FALLBACK } from '@/lib/mediaUtils';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  House,
  Mail,
  MapPin,
  Menu,
  X,
  MessageCircle,
  CalendarClock,
  CircleDollarSign,
  Phone,
  Send,
  Share2,
} from 'lucide-react';
import { applySeo } from '@/lib/seo';
import {
  AGENT_PROFILE_EVENTS,
  buildWhatsAppHref,
  parseDelimitedList,
  parseSocialLinksRecord,
  useAgentProfileTracker,
} from '@/lib/agentPresence';
import './AgentMicrosite.css';

const ROLE_LABELS: Record<string, string> = {
  agent: 'Property Practitioner',
  principal_agent: 'Principal Property Practitioner',
  broker: 'Property Broker',
};
interface CanonicalAreaLink {
  canonicalPlaceId: string;
  name: string;
  type: 'suburb' | 'city' | 'province' | null;
  url: string | null;
}
interface InventoryCard extends Record<string, unknown> {
  id: number;
  title: string;
  detailPresentation?: PublicPropertyDetailPresentation;
  images?: Array<{ url: string; isPrimary?: number; displayOrder?: number }>;
}
function publicInventoryCardData(card: InventoryCard): SimpleHomeListingCardProps {
  // The public inventory DTO exposes one price; the shared normalizer accepts
  // intent-specific price fields. Embedded pricing contracts retain precedence.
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
    listingType: normalized.listingType === 'rent' ? 'rent' : 'sale',
    badgeLabel: normalized.listingType === 'rent' ? 'To rent' : 'For sale',
  };
}

function toAbsoluteUrl(value?: string | null): string | undefined {
  if (!value) return undefined;
  if (/^https?:\/\//i.test(value)) return value;
  if (typeof window === 'undefined') return undefined;
  return `${window.location.origin}${value.startsWith('/') ? '' : '/'}${value}`;
}

export default function AgentMicrosite() {
  const [, slugParams] = useRoute('/agents/:slug');
  const [, aliasParams] = useRoute('/a/:slug');
  const [isInventoryPage, inventoryParams] = useRoute('/agents/:slug/properties');
  const [isAliasInventoryPage, aliasInventoryParams] = useRoute('/a/:slug/properties');
  const allProperties = isInventoryPage || isAliasInventoryPage;
  const slug =
    slugParams?.slug ||
    aliasParams?.slug ||
    inventoryParams?.slug ||
    aliasInventoryParams?.slug ||
    '';
  const track = useAgentProfileTracker();
  const profileQuery = trpc.agent.getPublicProfileBySlug.useQuery(
    { slug },
    { enabled: !!slug, retry: false },
  );
  const profile = profileQuery.data;
  const displayName =
    profile?.displayName?.trim() ||
    `${profile?.firstName || ''} ${profile?.lastName || ''}`.trim() ||
    'Agent';
  const areas = useMemo<CanonicalAreaLink[]>(
    () => profile?.canonicalAreas || [],
    [profile?.canonicalAreas],
  );
  const primaryArea = areas.find(area => area.type === 'suburb') || areas[0];
  const [showAllAreas, setShowAllAreas] = useState(false);
  const [intent, setIntent] = useState<'all' | 'sale' | 'rent'>('all');
  const [inventoryArea, setInventoryArea] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [cursor, setCursor] = useState<number | undefined>();
  const [previousCursors, setPreviousCursors] = useState<Array<number | undefined>>([]);
  const [isEnquiryDialogOpen, setIsEnquiryDialogOpen] = useState(false);
  const [shareFeedback, setShareFeedback] = useState('');
  const [coverImages, setCoverImages] = useState<
    ({ slug: string } & ReturnType<typeof selectPresenceImages>) | null
  >(null);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const inventoryQuery = trpc.agent.getPublicInventoryPageForAgent.useQuery(
    {
      slug,
      limit: allProperties ? 12 : 6,
      cursor,
      listingType: intent === 'all' ? undefined : intent,
      canonicalPlaceId: inventoryArea || undefined,
      sort,
    },
    { enabled: !!slug && !!profile, retry: false },
  );
  const inventoryLocationsQuery = trpc.agent.getPublicInventoryLocationsForAgent.useQuery(
    { slug },
    { enabled: !!slug && !!profile, retry: false, staleTime: 60_000 },
  );
  const inventoryLocations = inventoryLocationsQuery.data || [];
  const inventory = useMemo<InventoryCard[]>(
    () => (inventoryQuery.data?.items || []) as InventoryCard[],
    [inventoryQuery.data?.items],
  );
  const displayedInventory =
    !allProperties && inventoryQuery.data?.nextCursor != null && inventory.length >= 6
      ? inventory.slice(0, 5)
      : inventory;
  const portfolioImages = useMemo(
    () =>
      selectPresenceImages(
        inventory.map(card => ({
          primary: publicInventoryCardData(card).image,
          images: card.images || [],
        })),
      ),
    [inventory],
  );
  useEffect(() => {
    if (!profile || !inventoryQuery.data || intent !== 'all' || inventoryArea || cursor) return;
    setCoverImages(current =>
      current?.slug === slug &&
      current.hero === portfolioImages.hero &&
      current.contact === portfolioImages.contact &&
      current.hasListingPhoto === portfolioImages.hasListingPhoto
        ? current
        : { slug, ...portfolioImages },
    );
  }, [profile, inventoryQuery.data, portfolioImages, intent, inventoryArea, cursor, slug]);
  const specializations = parseDelimitedList(profile?.specialization);
  const languages = parseDelimitedList(profile?.languages);
  const socialLinks = parseSocialLinksRecord(profile?.socialLinks);
  const whatsappHref = buildWhatsAppHref(
    profile?.whatsapp || profile?.phone,
    `Hello ${displayName}, I found your profile on Property Listify.`,
  );
  const trackedAgentIdRef = useRef<number | null>(null);
  const rawSearch = useSearch();
  // Directory "Contact agent" deep link: ?contact=1 opens the enquiry
  // dialog once the profile is known to accept enquiries; ?intent=
  // prefills an editable starting message from the visitor's journey.
  const contactIntent = useMemo(() => {
    const params = new URLSearchParams(rawSearch);
    if (params.get('contact') !== '1') return null;
    const firstNameForMessage =
      profileQuery.data?.firstName?.trim() || profileQuery.data?.displayName?.trim() || 'there';
    const intentMessage = (() => {
      switch (params.get('intent')) {
        case 'buy':
          return `Hi ${firstNameForMessage}, I'm looking to buy a home and would appreciate your help.`;
        case 'sell':
          return `Hi ${firstNameForMessage}, I'd like to sell my property and would appreciate your advice.`;
        case 'rent':
          return `Hi ${firstNameForMessage}, I'm looking for a rental and would appreciate your help.`;
        case 'let':
          return `Hi ${firstNameForMessage}, I'd like to let out my property and would appreciate your help.`;
        case 'developments':
          return `Hi ${firstNameForMessage}, I'm interested in new developments and would appreciate your help.`;
        case 'investment':
          return `Hi ${firstNameForMessage}, I'm looking at property investment opportunities and would appreciate your advice.`;
        default:
          return undefined;
      }
    })();
    if (!intentMessage) return undefined;
    const contextParts = [
      params.get('place')?.trim() ? `I'm looking in ${params.get('place')?.trim()}.` : null,
      params.get('spec')?.trim() ? `I'm interested in ${params.get('spec')?.trim()}.` : null,
    ].filter(Boolean);
    return contextParts.length ? `${intentMessage} ${contextParts.join(' ')}` : intentMessage;
  }, [rawSearch, profileQuery.data]);
  const contactAutoOpenedRef = useRef(false);
  const [help, setHelp] = useState<{ message: string; intent?: ProfileIntent } | null>(null);
  const params = new URLSearchParams(rawSearch);
  const purpose = params.get('contact') === '1' ? params.get('intent') : null;
  const directoryIntent = isProfileIntent(purpose) ? purpose : undefined;
  const directoryOrigin = new URLSearchParams(rawSearch).get('contact') === '1';
  const profileHref = `/agents/${slug}`;
  const propertiesHref = `/agents/${slug}/properties`;

  useEffect(() => {
    setIntent('all');
    setInventoryArea('');
    setSort('newest');
    setCursor(undefined);
    setPreviousCursors([]);
    setShowAllAreas(false);
    setMobileNavigationOpen(false);
    setIsEnquiryDialogOpen(false);
    setHelp(null);
    contactAutoOpenedRef.current = false;
  }, [slug, allProperties]);

  useEffect(() => {
    if (!profile || trackedAgentIdRef.current === profile.id) return;
    trackedAgentIdRef.current = profile.id;
    track(AGENT_PROFILE_EVENTS.profileView, { slug: profile.slug, agentId: profile.id });
  }, [profile, track]);

  // Declared after the slug-reset effect above on purpose: on mount the
  // reset runs first, then a directory contact deep link may open.
  useEffect(() => {
    if (contactAutoOpenedRef.current) return;
    if (!profile || profile.acceptingEnquiries !== true) return;
    if (new URLSearchParams(rawSearch).get('contact') !== '1') return;
    contactAutoOpenedRef.current = true;
    track(AGENT_PROFILE_EVENTS.contactCta, {
      slug: profile.slug,
      agentId: profile.id,
      action: 'send_enquiry',
      surface: 'directory',
    });
    setIsEnquiryDialogOpen(true);
  }, [profile, rawSearch, track]);

  useEffect(() => {
    if (!profile) return;
    const description =
      profile.bio?.trim() ||
      `${displayName}, ${ROLE_LABELS[profile.role || ''] || 'Property practitioner'}${primaryArea ? ` serving ${primaryArea.name}` : ''}.`;
    applySeo({
      title: `${allProperties ? 'Properties with ' : ''}${displayName} | Property Listify`,
      description: description.slice(0, 180),
      canonicalPath: allProperties ? propertiesHref : profileHref,
      image: toAbsoluteUrl(profile.profileImage),
      twitterCard: profile.profileImage ? 'summary_large_image' : 'summary',
    });
  }, [profile, displayName, primaryArea, allProperties, profileHref, propertiesHref]);

  const resetPage = () => {
    setCursor(undefined);
    setPreviousCursors([]);
  };
  const handleShare = async () => {
    track(AGENT_PROFILE_EVENTS.share, { slug });
    const url = `${window.location.origin}${profileHref}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: displayName, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareFeedback('Profile link copied');
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError'))
        setShareFeedback('Copy the profile URL from your address bar to share it.');
    }
  };

  if (profileQuery.isLoading)
    return (
      <main className="agent-site agent-site-state">
        <p>Loading professional profile...</p>
      </main>
    );
  if (!profile)
    return (
      <main className="agent-site agent-site-state">
        <Building2 size={44} />
        <h1>Profile not available</h1>
        <p>This agent profile is not publicly available.</p>
        <Link className="as-button as-outline" href="/agents">
          Browse Property Listify agents
        </Link>
      </main>
    );

  const initials = `${profile.firstName?.charAt(0) || ''}${profile.lastName?.charAt(0) || ''}`;
  const firstName = profile.firstName || displayName;
  const shortArea = primaryArea?.name.split(',')[0];
  const roleLabel = ROLE_LABELS[profile.role || ''] || 'Property Practitioner';
  const pageImages = coverImages?.slug === slug ? coverImages : portfolioImages;
  const enquiryAvailable = profile.acceptingEnquiries === true;
  const openEnquiryDialog = (surface: 'header' | 'hero' | 'contact' | 'mobile' | 'help-intent') => {
    if (!enquiryAvailable) return;
    if (surface !== 'help-intent') setHelp(null);
    track(AGENT_PROFILE_EVENTS.contactCta, {
      slug: profile.slug,
      agentId: profile.id,
      action: 'send_enquiry',
      surface,
    });
    setIsEnquiryDialogOpen(true);
  };
  const whatsapp = (className = 'as-button as-whatsapp') =>
    whatsappHref ? (
      <a
        className={className}
        href={whatsappHref}
        target="_blank"
        rel="noreferrer"
        onClick={() => track(AGENT_PROFILE_EVENTS.whatsappClick, { slug })}
      >
        <MessageCircle size={18} />
        <span>WhatsApp</span>
      </a>
    ) : null;
  const call = (className = 'as-contact-link') =>
    profile.phone ? (
      <a
        className={className}
        href={`tel:${profile.phone}`}
        onClick={() => track(AGENT_PROFILE_EVENTS.callClick, { slug })}
      >
        <Phone size={17} />
        <span>Call</span>
      </a>
    ) : null;
  const hasAbout =
    !!profile.bio?.trim() ||
    !!specializations.length ||
    !!languages.length ||
    !!profile.licenseNumber ||
    !!Object.keys(socialLinks).length;
  const hasProfessionalDetails =
    !!profile.agency ||
    languages.length > 0 ||
    !!profile.licenseNumber ||
    Object.keys(socialLinks).length > 0 ||
    (typeof profile.yearsExperience === 'number' && profile.yearsExperience > 0) ||
    profile.isVerified === 1;
  const hasInventory =
    inventory.length > 0 ||
    allProperties ||
    intent !== 'all' ||
    !!inventoryArea ||
    inventoryQuery.isLoading ||
    inventoryQuery.isError ||
    inventoryQuery.data?.nextCursor != null;

  return (
    <div className="agent-site">
      <header className="as-header">
        <div className="as-shell as-header-inner">
          <Link className="as-brand" href={profileHref}>
            <House size={25} aria-hidden="true" />
            <span>Property Listify</span>
          </Link>
          <nav className="as-nav" aria-label="Agent page">
            <a href={allProperties ? propertiesHref : '#current-properties'}>Properties</a>
            {areas.length > 0 && (
              <a href={allProperties ? `${profileHref}#areas` : '#areas'}>Areas</a>
            )}
            <a href={allProperties ? `${profileHref}#insights` : '#insights'}>Advice</a>
            {hasAbout && <a href={allProperties ? `${profileHref}#about` : '#about'}>About</a>}
          </nav>
          <div className="as-header-actions">
            <button
              className="as-share"
              onClick={() => void handleShare()}
              aria-label="Share this profile"
              data-testid="share-profile"
            >
              <Share2 size={17} />
              <span>Share</span>
            </button>
            <button
              className="as-button as-primary as-header-enquiry"
              onClick={() => openEnquiryDialog('header')}
              disabled={!enquiryAvailable}
              title={
                enquiryAvailable ? undefined : 'This agent is not currently accepting enquiries'
              }
            >
              Contact agent
            </button>
            <button
              className="as-menu-toggle"
              aria-label="Agent page menu"
              aria-expanded={mobileNavigationOpen}
              aria-controls="agent-mobile-navigation"
              onClick={() => setMobileNavigationOpen(!mobileNavigationOpen)}
            >
              {mobileNavigationOpen ? <X size={21} /> : <Menu size={21} />}
            </button>
          </div>
        </div>
        {mobileNavigationOpen && (
          <nav
            id="agent-mobile-navigation"
            className="as-mobile-nav"
            aria-label="Mobile agent page"
            onClick={() => setMobileNavigationOpen(false)}
          >
            <a href={allProperties ? propertiesHref : '#current-properties'}>Agent's listings</a>
            {areas.length > 0 && (
              <a href={allProperties ? `${profileHref}#areas` : '#areas'}>Areas</a>
            )}
            <a href={allProperties ? `${profileHref}#insights` : '#insights'}>Advice</a>
            {hasAbout && <a href={allProperties ? `${profileHref}#about` : '#about'}>About</a>}
            <a href="#contact">Contact agent</a>
          </nav>
        )}
        {shareFeedback && (
          <p className="as-share-feedback" role="status">
            {shareFeedback}
          </p>
        )}
      </header>

      {allProperties ? (
        <section className="as-collection-header as-shell">
          <Link href={profileHref} className="as-text-link">
            <ArrowLeft size={16} />
            Back to {firstName}'s profile
          </Link>
          <p className="as-eyebrow">Current properties</p>
          <h1>Properties with {firstName}</h1>
          <p>Explore available listings and open a property for its details and enquiry options.</p>
        </section>
      ) : (
        <>
          <section className="as-hero as-hero-with-image">
            <PresenceImage
              className="as-hero-image"
              src={pageImages.hero}
              fallbackSrc={PROPERTY_IMAGE_FALLBACK}
              alt=""
              aria-hidden="true"
            />
            <div className="as-hero-shade" />
            <div className="as-shell as-hero-inner">
              <div className="as-hero-copy">
                <p className="as-eyebrow">
                  {shortArea ? 'Your local property specialist' : roleLabel}
                </p>
                <h1 data-testid="agent-name">{displayName}</h1>
                <p className="as-hero-position">
                  {roleLabel}
                  {shortArea ? ` · ${shortArea}` : ''}
                </p>
                {primaryArea && (
                  <p className="as-hero-location">
                    <MapPin size={16} />
                    {primaryArea.name}
                    {areas.length > 1
                      ? ` · ${areas.length - 1} more service ${areas.length === 2 ? 'area' : 'areas'}`
                      : ''}
                  </p>
                )}
                {profile.agency && (
                  <p className="as-affiliation" data-testid="agency-affiliation">
                    Currently with{' '}
                    <Link
                      href={`/agencies/${encodeURIComponent(profile.agency.slug)}`}
                      className="font-semibold underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-current"
                    >
                      {profile.agency.name}
                    </Link>
                  </p>
                )}
                {specializations.length > 0 && (
                  <div className="as-hero-specs">
                    {specializations.slice(0, 3).map(value => (
                      <span key={value}>{value}</span>
                    ))}
                  </div>
                )}
                <div className="as-hero-actions" data-testid="hero-contact-actions">
                  <button
                    className="as-button as-light"
                    data-testid="send-profile-enquiry"
                    onClick={() => openEnquiryDialog('hero')}
                    disabled={!enquiryAvailable}
                    title={
                      enquiryAvailable
                        ? undefined
                        : 'This agent is not currently accepting enquiries'
                    }
                  >
                    <Send size={17} />
                    Contact agent
                  </button>
                  {hasInventory && (
                    <a className="as-button as-light-outline" href="#current-properties">
                      Explore my properties <ArrowRight size={17} />
                    </a>
                  )}
                  {whatsapp('as-button as-blueprint-whatsapp')}
                </div>
                <div className="as-trust-strip">
                  {hasInventory && (
                    <a href="#current-properties">
                      <House size={23} />
                      <span>
                        Current
                        <br />
                        listings
                      </span>
                    </a>
                  )}

                  {areas.length > 0 && (
                    <span>
                      <MapPin size={17} />
                      <strong>{areas.length}</strong> service{' '}
                      {areas.length === 1 ? 'area' : 'areas'}
                    </span>
                  )}
                  {profile.yearsExperience != null && profile.yearsExperience > 0 && (
                    <span>{profile.yearsExperience}+ years experience</span>
                  )}
                  {import.meta.env.DEV && profile.isVerified === 1 && (
                    <span data-testid="verified-badge">
                      <CheckCircle2 size={17} />
                      Profile verified
                    </span>
                  )}
                </div>
              </div>
              <div className={`as-portrait ${profile.profileImage ? '' : 'as-portrait-fallback'}`}>
                {profile.profileImage ? (
                  <img src={profile.profileImage} alt={displayName} />
                ) : (
                  <>
                    <span className="as-initials">{initials}</span>
                    <span className="as-portrait-name">{displayName}</span>
                    <span className="as-portrait-role">{roleLabel}</span>
                  </>
                )}
              </div>
              {pageImages.hasListingPhoto && (
                <span className="as-hero-caption">
                  A property currently represented by {firstName}
                </span>
              )}
            </div>
          </section>
        </>
      )}

      <main className="as-shell as-main">
        {!allProperties && (
          <>
            <Link
              href="/agents"
              className="as-back-link"
              onClick={event => {
                if (typeof window !== 'undefined' && window.history.length > 1) {
                  event.preventDefault();
                  window.history.back();
                }
              }}
            >
              <ArrowLeft size={16} /> Back to search results
            </Link>
            <nav className="as-profile-tabs" aria-label="Profile sections">
              <a href="#about">Overview</a>
              {areas.length > 0 && <a href="#areas">Expertise & areas</a>}
              {hasInventory && <a href="#current-properties">Properties</a>}
              {hasProfessionalDetails && <a href="#professional-details">Professional details</a>}
              <a href="#contact">Contact</a>
            </nav>
          </>
        )}
        {hasInventory && (
          <section
            id="current-properties"
            data-testid="inventory-section"
            className="as-inventory-section"
          >
            {!allProperties && (
              <div className="as-section-heading">
                <div>
                  <p className="as-eyebrow">Current portfolio</p>
                  <h2>Agent's listings</h2>
                  <p className="as-section-description">
                    A selection of current properties represented by {firstName}.<br />
                    Open a listing for photos, details and enquiry options.
                  </p>
                </div>
                {inventoryQuery.data?.nextCursor != null && (
                  <Link
                    data-testid="view-all-properties"
                    className="as-text-link"
                    href={propertiesHref}
                    onClick={() =>
                      track(AGENT_PROFILE_EVENTS.contactCta, {
                        slug,
                        action: 'view_all_properties',
                      })
                    }
                  >
                    View all properties <ArrowRight size={17} />
                  </Link>
                )}
              </div>
            )}
            <div className="as-inventory-controls">
              <div className="as-intent-tabs" role="group" aria-label="Property intent">
                {(['all', 'sale', 'rent'] as const).map(value => (
                  <button
                    key={value}
                    aria-pressed={intent === value}
                    className={intent === value ? 'is-selected' : ''}
                    onClick={() => {
                      setIntent(value);
                      resetPage();
                    }}
                  >
                    {value === 'all' ? 'All properties' : value === 'sale' ? 'For sale' : 'To rent'}
                  </button>
                ))}
              </div>
              <div className="as-selects">
                {inventoryLocations.length > 0 && (
                  <label>
                    <span className="sr-only">Filter properties by area</span>
                    <select
                      aria-label="Filter properties by area"
                      value={inventoryArea}
                      onChange={event => {
                        setInventoryArea(event.target.value);
                        resetPage();
                      }}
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
                {allProperties && (
                  <label>
                    <span className="sr-only">Property order</span>
                    <select
                      aria-label="Property order"
                      value={sort}
                      onChange={event => {
                        setSort(event.target.value as 'newest' | 'oldest');
                        resetPage();
                      }}
                    >
                      <option value="newest">Newest added</option>
                      <option value="oldest">Oldest added</option>
                    </select>
                  </label>
                )}
              </div>
            </div>
            {inventoryQuery.isLoading ? (
              <p className="as-inventory-status" role="status">
                Loading properties...
              </p>
            ) : inventoryQuery.isError ? (
              <div className="as-inventory-status" role="alert">
                <p>Properties couldn't be loaded. Please try again.</p>
                <button
                  className="as-button as-outline"
                  onClick={() => void inventoryQuery.refetch()}
                >
                  Try again
                </button>
              </div>
            ) : (
              <>
                <div className="as-property-grid">
                  {displayedInventory.map(card => (
                    <div key={card.id} data-testid="inventory-card">
                      <SimpleHomeListingCard
                        {...publicInventoryCardData(card)}
                        onOpen={() =>
                          track(AGENT_PROFILE_EVENTS.listingClick, {
                            slug: profile.slug,
                            agentId: profile.id,
                            propertyId: card.id,
                          })
                        }
                      />
                    </div>
                  ))}
                  {!allProperties && inventoryQuery.data?.nextCursor != null && (
                    <Link className="as-portfolio-card" href={propertiesHref}>
                      <House size={32} />
                      <p className="as-eyebrow">Keep exploring</p>
                      <h3>
                        More properties,
                        <br />
                        more possibilities.
                      </h3>
                      <p>Browse {firstName}'s available listings by area and sale or rental.</p>
                      <span className="as-button as-primary">
                        View all properties <ArrowRight size={17} />
                      </span>
                    </Link>
                  )}
                </div>
                {!inventory.length && (
                  <p className="as-inventory-status">
                    {inventoryQuery.data?.nextCursor != null
                      ? 'No public properties in this batch. Continue to check the next page.'
                      : 'No current properties match these filters.'}
                  </p>
                )}
                {allProperties && (
                  <nav className="as-pagination" aria-label="Property pages">
                    <button
                      className="as-button as-outline"
                      disabled={!previousCursors.length || inventoryQuery.isFetching}
                      onClick={() => {
                        setCursor(previousCursors[previousCursors.length - 1]);
                        setPreviousCursors(previousCursors.slice(0, -1));
                      }}
                    >
                      <ChevronLeft size={17} />
                      Previous
                    </button>
                    <span>Page {previousCursors.length + 1}</span>
                    <button
                      className="as-button as-outline"
                      disabled={
                        inventoryQuery.data?.nextCursor == null || inventoryQuery.isFetching
                      }
                      onClick={() => {
                        setPreviousCursors([...previousCursors, cursor]);
                        setCursor(inventoryQuery.data?.nextCursor ?? undefined);
                      }}
                    >
                      Next
                      <ChevronRight size={17} />
                    </button>
                  </nav>
                )}
              </>
            )}
          </section>
        )}

        {!allProperties && !hasInventory && (
          <section className="as-zero-listings" data-testid="no-listings-state">
            <h2>No active listings right now</h2>
            <p>
              {firstName} has no published properties here yet, but can still help with your next
              move — including selling, valuations and finding property through their network.
            </p>
            <button
              type="button"
              className="as-button as-primary"
              onClick={() => openEnquiryDialog('contact')}
              disabled={!enquiryAvailable}
            >
              Contact {firstName}
            </button>
          </section>
        )}

        {!allProperties && areas.length > 0 && (
          <section id="areas" className="as-area-section" data-testid="areas-section">
            <div className="as-area-layout">
              <div className="as-area-intro" data-testid="area-guides-intro">
                <p className="as-eyebrow">Local expertise</p>
                <h2>Areas I work in</h2>
                <p>{firstName} works across these service areas.</p>
                <a className="as-button as-primary as-all-area-guides" href="/south-africa">
                  Browse canonical places <ArrowRight size={16} />
                </a>
              </div>
              <div className="as-area-picker" role="group" aria-label="Service areas">
                {(showAllAreas ? areas : areas.slice(0, 4)).map(area => (
                  <article
                    key={area.canonicalPlaceId}
                    className="as-area-option"
                    data-testid="area-guide-card"
                    aria-label={area.name}
                  >
                    <PresenceImage
                      className="as-area-image"
                      alt=""
                      loading="lazy"
                      width={320}
                      height={180}
                      aria-hidden="true"
                    />
                    <div className="as-area-card-body">
                      <h3>{area.name.split(',')[0]}</h3>
                      <p>{area.name.split(',').slice(1).join(',').trim() || 'Service area'}</p>
                      <p className="as-area-guide-unavailable">Service area</p>
                    </div>
                  </article>
                ))}
                {areas.length > 4 && (
                  <button
                    className="as-text-link as-more-areas"
                    onClick={() => setShowAllAreas(!showAllAreas)}
                  >
                    {showAllAreas ? 'Show fewer areas' : `See all ${areas.length} areas`}
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        {!allProperties && <AgentInsightsSection area={primaryArea} />}
        {!allProperties && <AgentVideoSection key={slug} slug={slug} agentName={displayName} />}

        {!allProperties && hasAbout && (
          <section id="about" className="as-about" data-testid="about-section">
            <div>
              <p className="as-eyebrow">Meet your property professional</p>
              <h2>Meet {firstName}</h2>
              {profile.bio?.trim() && <p className="as-bio">{profile.bio}</p>}
              {(typeof profile.yearsExperience === 'number' && profile.yearsExperience > 0) ||
              languages.length > 0 ? (
                <div className="as-about-chips">
                  {typeof profile.yearsExperience === 'number' && profile.yearsExperience > 0 && (
                    <span>{profile.yearsExperience} years declared experience</span>
                  )}
                  {languages.length > 0 && <span>{languages.join(' · ')}</span>}
                </div>
              ) : null}
              <h3 className="as-help-heading">How can I help you?</h3>
              <div className="as-help-actions">
                {[
                  {
                    intent: 'buy' as const,
                    label: 'Buy a home',
                    sub: 'Find a property to call home',
                    Icon: House,
                    message: `Hi ${firstName}, I'd like help buying a home.`,
                  },
                  {
                    intent: 'sell' as const,
                    label: 'Sell my property',
                    sub: 'Find help with your next move',
                    Icon: CircleDollarSign,
                    message: `Hi ${firstName}, I'd like to sell my property and would appreciate your advice.`,
                  },
                  {
                    label: 'Discuss my needs',
                    sub: 'Ask a general question',
                    Icon: MessageCircle,
                    message: `Hi ${firstName}, I'd like to discuss my property needs.`,
                  },
                  {
                    label: 'Request a consultation',
                    sub: 'Book time to talk through your move',
                    Icon: CalendarClock,
                    message: `Hi ${firstName}, I'd like to request a consultation about my property plans.`,
                  },
                ].map(({ label, sub, Icon, message, intent: helpIntent }) => (
                  <button
                    key={label}
                    type="button"
                    className="as-help-action"
                    data-testid="help-intent-button"
                    disabled={!enquiryAvailable}
                    onClick={() => {
                      setHelp({ message, intent: helpIntent });
                      openEnquiryDialog('help-intent');
                    }}
                  >
                    <span className="as-help-icon">
                      <Icon size={19} />
                    </span>
                    <span>
                      <strong>{label}</strong>
                      <small>{sub}</small>
                    </span>
                  </button>
                ))}
              </div>
              {(specializations.length > 0 ||
                parseDelimitedList(profile.propertyTypes).length > 0) && (
                <>
                  <h3 className="as-help-heading">Areas of expertise</h3>
                  <div className="as-specializations">
                    {[...specializations, ...parseDelimitedList(profile.propertyTypes)]
                      .filter((value, index, all) => all.indexOf(value) === index)
                      .map(value => (
                        <span key={value}>{value}</span>
                      ))}
                  </div>
                </>
              )}
            </div>
            {hasProfessionalDetails && (
              <aside className="as-professional-details" id="professional-details">
                <h3>Professional details</h3>
                <p>
                  <strong>Professional status:</strong> {roleLabel}
                </p>
                {profile.agency && (
                  <p data-testid="agency-detail">
                    <Building2 size={17} />
                    <span>
                      <strong>Agency:</strong>{' '}
                      <Link
                        href={`/agencies/${encodeURIComponent(profile.agency.slug)}`}
                        className="text-[#005CA8] underline-offset-2 hover:underline"
                      >
                        {profile.agency.name}
                      </Link>
                    </span>
                  </p>
                )}
                {typeof profile.yearsExperience === 'number' && profile.yearsExperience > 0 && (
                  <p>
                    <strong>Experience:</strong> {profile.yearsExperience} years declared
                  </p>
                )}
                {import.meta.env.DEV && profile.isVerified === 1 && (
                  <p>
                    <strong>Verification:</strong> Profile verified (preview)
                  </p>
                )}
                {languages.length > 0 && <p>Languages: {languages.join(', ')}</p>}
                {profile.licenseNumber && <p>Registration supplied: {profile.licenseNumber}</p>}
                {Object.keys(socialLinks).length > 0 && (
                  <div className="as-socials">
                    {Object.entries(socialLinks).map(([name, href]) => (
                      <a key={name} href={href} target="_blank" rel="noreferrer">
                        {name}
                      </a>
                    ))}
                  </div>
                )}
              </aside>
            )}
          </section>
        )}

        <section id="contact" className="as-contact" data-testid="contact-section">
          <PresenceImage
            className="as-contact-image"
            src={pageImages.contact}
            alt=""
            loading="lazy"
            aria-hidden="true"
          />
          <div className="as-contact-copy">
            <p className="as-eyebrow">Let's talk</p>
            <h2>Let's discuss your property needs.</h2>
            <p>Whether you're buying or selling, start a conversation with {firstName}.</p>
            <div className="as-contact-actions" data-testid="contact-actions">
              {whatsapp()}
              {call('as-button as-light')}
              {profile.email && (
                <a
                  className="as-button as-light"
                  href={`mailto:${profile.email}`}
                  onClick={() => track(AGENT_PROFILE_EVENTS.emailClick, { slug })}
                >
                  <Mail size={17} />
                  Email
                </a>
              )}
            </div>
          </div>
          {enquiryAvailable ? (
            <AgentProfileEnquiryDialog
              key={profile.id}
              onSubmitted={() =>
                track(AGENT_PROFILE_EVENTS.contactCta, {
                  slug: profile.slug,
                  agentId: profile.id,
                  action: 'send_enquiry',
                  surface: 'contact',
                })
              }
              presentation="inline"
              open={true}
              onOpenChange={() => {}}
              agentId={profile.id}
              agentName={displayName}
              initialMessage={contactIntent ?? undefined}
              initialIntent={directoryIntent}
              sourceSurface={directoryOrigin ? 'agent_discovery' : undefined}
              leadSource={directoryOrigin ? 'agent_discovery' : undefined}
            />
          ) : (
            <div className="as-inline-enquiry">
              <h3>Not accepting online enquiries</h3>
              <p className="mt-2 text-sm">Find another agent to help with your property plans.</p>
              <Link className="mt-3 inline-block underline" href="/agents">Browse agents</Link>
            </div>
          )}
        </section>
      </main>

      <footer className="as-footer">
        <div className="as-shell as-footer-inner">
          <div>
            <strong>{displayName}</strong>
            <p>{roleLabel}</p>
          </div>
          <nav aria-label="Profile footer">
            <Link href={propertiesHref}>Properties</Link>
            <a href="/agents">Agent directory</a>
            <a href="/advertise">Get your own presence</a>
          </nav>
          <p>
            Powered by <a href="/">Property Listify</a>
          </p>
        </div>
      </footer>
      <div className="as-mobile-contact" data-testid="mobile-contact-actions">
        {whatsapp()}
        {profile.phone ? (
          call('as-button as-outline')
        ) : (
          <button
            className="as-button as-outline"
            onClick={() => openEnquiryDialog('mobile')}
            disabled={!enquiryAvailable}
            title={enquiryAvailable ? undefined : 'This agent is not currently accepting enquiries'}
          >
            Send enquiry
          </button>
        )}
      </div>
      <AgentProfileEnquiryDialog
        open={enquiryAvailable && isEnquiryDialogOpen}
        onOpenChange={setIsEnquiryDialogOpen}
        agentId={profile.id}
        agentName={displayName}
        initialMessage={help?.message ?? contactIntent ?? undefined}
        initialIntent={help ? help.intent : directoryIntent}
        sourceSurface={directoryOrigin ? 'agent_discovery' : undefined}
        leadSource={directoryOrigin ? 'agent_discovery' : undefined}
      />
    </div>
  );
}
