import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { PROPERTY_FACT_ICONS } from '@/components/icons/propertyFactIcons';

import {
  ArrowRight,
  Building2,
  Camera,
  GitCompareArrows,
  Heart,
  MapPin,
} from 'lucide-react';
import { Link } from 'wouter';
import { PROPERTY_IMAGE_FALLBACK, withApiBase } from '@/lib/mediaUtils';
import { isExplicitRentListing, withRentalPeriod } from '@/lib/rentPresentation';
import type { SearchCardIdentity } from '@shared/types';
import type { ListingCardHighlight } from '@shared/listing-highlight-registry';
import type { PublicPropertyDetailFact } from '@shared/public-property-detail-presentation';
import { getListingHighlightIcon } from './listingHighlightIcons';
import { COMMERCIAL_FACT_ICONS, type CommercialFactIcon } from './commercialFactIcons';

const {
  residentialSize: FloorSizeIcon,
  landSize: YardSizeIcon,
  bedrooms: BedroomIcon,
  bathrooms: BathroomIcon,
  parking: ParkingIcon,
} = PROPERTY_FACT_ICONS;

export interface ListingResultCardData {
  id: string;
  href?: string;
  title: string;
  location: string;
  price: number;
  image: string;
  description?: string;
  imageCount?: number;
  development?: {
    id?: string | number | null;
    name?: string | null;
    slug?: string | null;
  };
  /** Set when the card is one unit type of a development rather than a listing. */
  unitTypeId?: string;
  /** Units still available in this unit type; shown only when known and positive. */
  availableUnits?: number;
  area?: number;
  yardSize?: number;
  bedrooms?: number;
  bathrooms?: number;
  parking?: PublicPropertyDetailFact;
  rentalSnapshot?: PublicPropertyDetailFact[];
  highlights?: ListingCardHighlight[];
  listingType?: 'sale' | 'rent' | string;
  listingSource?: 'manual' | 'development';
  listerType?: 'agent' | 'agency' | 'private' | 'platform';
  contactRole?: 'agent' | 'agency' | 'developer' | 'private' | 'platform';
  identity?: SearchCardIdentity;
  postedBy?: string;
  agentAvatarUrl?: string;
  propertyId?: number;
  isSaved?: boolean;
  onSave?: () => void;
  isCompared?: boolean;
  onCompare?: () => void;
  compareDisabled?: boolean;
  onOpen?: () => void;
  /**
   * Optional Commercial variant fields. Residential cards never set them, so they render
   * exactly as before.
   */
  /** Replaces the formatted price line (e.g. "R 45 000 / month quoted" or "Quoted rent to confirm"). */
  priceLabel?: string;
  /** Smaller line under the price (derived figure, VAT note, lease tag). */
  priceSecondary?: string;
  /**
   * Commercial key facts. When set they render as one non-wrapping row with their own icons,
   * replacing the residential area/parking facts.
   */
  facts?: ReadonlyArray<{ key: string; icon: CommercialFactIcon; label: string; title?: string }>;
  /** Small tags beside the price (e.g. "excl. VAT", "Gross lease"). */
  priceTags?: ReadonlyArray<string>;
  /** Up to three known highlights shown as chips under the facts. */
  commercialHighlights?: ReadonlyArray<{ key: string; icon: CommercialFactIcon; label: string }>;
  /** Single all-in cost line; `title` carries the full plain-language list of open costs. */
  allIn?: { text: string; unknownNote?: string; muted?: boolean; title: string };
  /**
   * Commercial single price line: prominent rent plus a muted remainder. When set, the card
   * shows title, location, then this line, instead of the price on top.
   */
  priceLine?: { rent: string; muted?: string };
  /** Overlay badges on the image (top-left); only data-backed ones. */
  badges?: ReadonlyArray<string>;
  /** Replaces the advertiser name and role line in the card footer. */
  advertiser?: { name: string; role: string };
  /** Replaces "View property". */
  ctaLabel?: string;
}

function formatPrice(
  price: number,
  options?: { from?: boolean; listingType?: ListingResultCardData['listingType'] },
) {
  const normalizedPrice = Number(price || 0);
  if (normalizedPrice <= 0) return 'Price on request';
  const formattedPrice = `R ${normalizedPrice.toLocaleString()}`;
  return withRentalPeriod(
    options?.from ? `From ${formattedPrice}` : formattedPrice,
    options?.listingType,
  );
}

function identityRoleLabel(role: ListingResultCardData['contactRole']): string {
  switch (role) {
    case 'developer':
      return 'Developer';
    case 'agency':
      return 'Listing agency';
    case 'agent':
      return 'Listing agent';
    case 'private':
      return 'Private advertiser';
    case 'platform':
      return 'Platform listing';
    default:
      return 'Property lister';
  }
}

export function ListingResultCard({ data }: { data: ListingResultCardData }) {
  const canonicalIdentity = data.identity;
  const contactRole = canonicalIdentity?.role ?? data.contactRole;
  const isDevelopmentListing = data.listingSource === 'development' || contactRole === 'developer';
  const isRentalListing = isExplicitRentListing(data.listingType);
  const compareHandler = isRentalListing ? undefined : data.onCompare;
  const identityDisplayName =
    data.advertiser?.name?.trim() ||
    canonicalIdentity?.name?.trim() ||
    data.postedBy?.trim() ||
    (contactRole === 'private'
      ? isRentalListing
        ? 'Private Advertiser'
        : 'Private Seller'
      : contactRole === 'platform'
        ? 'Property Listify'
        : isDevelopmentListing
          ? 'Developer Team'
          : 'Listing contact unavailable');
  const agentInitials = identityDisplayName
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part.charAt(0))
    .join('')
    .toUpperCase();
  const developmentName = String(data.development?.name || '').trim();
  const developmentHref = developmentName
    ? data.development?.slug
      ? `/development/${data.development.slug}`
      : data.development?.id
        ? `/development/${data.development.id}`
        : null
    : null;
  const listingHref =
    data.href ||
    (isDevelopmentListing && developmentHref ? developmentHref : `/property/${data.id}`);
  const isUnitType = Boolean(data.unitTypeId);
  const availableUnits =
    isUnitType && typeof data.availableUnits === 'number' && data.availableUnits > 0
      ? data.availableUnits
      : null;
  const resolvedImage = withApiBase(data.image) || PROPERTY_IMAGE_FALLBACK;
  const resolvedAvatar = withApiBase(
    canonicalIdentity?.organizationLogoUrl || canonicalIdentity?.avatarUrl || data.agentAvatarUrl,
  );
  const roleLabel = data.advertiser?.role ?? identityRoleLabel(contactRole);
  const agentProfileHref =
    canonicalIdentity?.agentSlug && contactRole === 'agent'
      ? `/agents/${canonicalIdentity.agentSlug}`
      : null;
  const highlights = Array.isArray(data.highlights) ? data.highlights.slice(0, 3) : [];
  const description = data.description?.trim();
  const hasYardSize = typeof data.yardSize === 'number' && data.yardSize > 0;
  // Rentals keep their explicit parking fact (known value or "to confirm"); sale cards show a
  // parking count only when there is no erf/yard size to show instead.
  const rentalParking = isRentalListing
    ? (data.parking ?? {
        key: 'parking',
        label: 'Parking',
        value: 'To confirm',
        icon: 'parking' as const,
        status: 'not_supplied' as const,
      })
    : undefined;
  const parkingCount =
    !isRentalListing && !hasYardSize && data.parking?.status === 'known'
      ? Number(data.parking.compactValue)
      : undefined;
  const showParkingCount =
    parkingCount !== undefined && Number.isFinite(parkingCount) && parkingCount > 0;
  const rentalSnapshot = isRentalListing
    ? (Array.isArray(data.rentalSnapshot) ? data.rentalSnapshot : [])
        .filter(
          fact => fact.key === 'availability' || fact.key === 'lease' || fact.key === 'furnishing',
        )
        .slice(0, 3)
    : [];

  // Residential shows price, title, location. Commercial (priceLine) shows title, location, price.
  const titleBlock = (
    <>
      {/* Long titles on older listings are clamped visually to two lines. */}
      <h3
        className={`${data.priceLine ? '' : data.priceSecondary ? 'mt-3' : 'mt-4'} ${data.facts ? 'line-clamp-1' : 'line-clamp-2'} text-[17px] font-bold leading-5 text-slate-800`}
        title={data.title}
      >
        {data.title}
      </h3>
      <p className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
        <MapPin className="h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
        <span className="truncate">{data.location || '-'}</span>
      </p>
    </>
  );

  return (
    <article className="group relative w-full overflow-hidden rounded-[12px] border border-slate-200/90 bg-white shadow-[0_16px_40px_-30px_rgba(15,23,42,0.45)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_24px_48px_-24px_rgba(15,23,42,0.35)] sm:h-[328px] lg:rounded-[13px]">
      <Link
        href={listingHref}
        onClick={data.onOpen}
        aria-label={`View ${data.title}`}
        className="absolute inset-0 z-10 rounded-[12px] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-blue-500/35 lg:rounded-[13px]"
      >
        <span className="sr-only">View {data.title}</span>
      </Link>

      <div className="flex flex-col sm:h-[328px] sm:flex-row">
        <div className="relative h-[196px] flex-shrink-0 overflow-hidden sm:h-[328px] sm:w-[43%] lg:w-[44%]">
          <img
            src={resolvedImage}
            alt={data.title}
            className="h-full w-full object-cover object-center transition-transform duration-500 group-hover:scale-105"
            onError={event => {
              const target = event.currentTarget;
              target.onerror = null;
              target.src = PROPERTY_IMAGE_FALLBACK;
            }}
          />
          {data.badges && data.badges.length > 0 && (
            <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
              {data.badges.map(badge => (
                <span
                  key={badge}
                  className="rounded-md bg-white/95 px-2 py-1 text-[11px] font-semibold text-slate-800 shadow-sm"
                >
                  {badge}
                </span>
              ))}
            </div>
          )}
          {data.facts && typeof data.imageCount === 'number' && data.imageCount > 1 && (
            <span className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-md bg-black/70 px-2 py-1 text-xs font-semibold text-white">
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              {data.imageCount}
            </span>
          )}
          {!data.facts && typeof data.imageCount === 'number' && data.imageCount > 0 && (
            <span className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-md bg-black/70 px-2 py-1 text-xs font-semibold text-white">
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              {data.imageCount}
            </span>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden px-4 py-4 sm:h-[328px] sm:px-5 sm:py-5 lg:px-6">
          {data.priceLine && titleBlock}
          <div
            className={`flex min-w-0 items-center justify-between gap-4 ${data.priceLine ? 'mt-2.5' : ''}`}
          >
            {data.priceLine ? (
              <p
                className="flex min-w-0 items-baseline gap-x-2 whitespace-nowrap"
                aria-label="Rent"
              >
                <span className="shrink-0 text-[22px] font-bold tracking-tight text-blue-900 sm:text-[24px]">
                  {data.priceLine.rent}
                </span>
                {data.priceLine.muted && (
                  <span
                    className="min-w-0 truncate text-[12px] font-medium text-slate-500"
                    title={data.priceLine.muted}
                  >
                    {data.priceLine.muted}
                  </span>
                )}
              </p>
            ) : (
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <p className="min-w-0 text-[22px] font-bold tracking-tight text-blue-900 sm:text-[26px]">
                {data.priceLabel ??
                  formatPrice(data.price, {
                    from: isDevelopmentListing,
                    listingType: data.listingType,
                  })}
              </p>
              {data.priceTags?.map(tag => (
                <span
                  key={tag}
                  className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600"
                >
                  {tag}
                </span>
              ))}
            </div>
            )}
            {(data.onSave || (compareHandler && data.propertyId)) && (
              <div className="relative z-20 flex shrink-0 items-center gap-1 sm:gap-2">
                {data.onSave && (
                  <Button
                    variant="outline"
                    size="sm"
                    className={`h-9 gap-1.5 rounded-full border-slate-200 bg-slate-50 px-3 text-slate-700 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 ${
                      data.isSaved ? 'border-rose-200 bg-rose-50 text-rose-700' : ''
                    }`}
                    onClick={event => {
                      event.stopPropagation();
                      data.onSave?.();
                    }}
                    aria-label={data.isSaved ? 'Remove property from saved homes' : 'Save property'}
                    aria-pressed={data.isSaved}
                  >
                    <Heart
                      className="h-4 w-4 text-blue-600"
                      fill={data.isSaved ? 'currentColor' : 'none'}
                    />
                    <span className="hidden sm:inline">Save</span>
                  </Button>
                )}
                {compareHandler && data.propertyId && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={data.compareDisabled}
                    className={`h-9 gap-1.5 rounded-full border-blue-200 bg-blue-50 px-3 text-blue-700 hover:border-blue-300 hover:bg-blue-100 hover:text-blue-800 ${
                      data.isCompared ? 'border-blue-300 bg-blue-100 text-blue-800' : ''
                    }`}
                    onClick={event => {
                      event.stopPropagation();
                      compareHandler();
                    }}
                    aria-label={
                      data.isCompared ? 'Remove property from comparison' : 'Compare property'
                    }
                    aria-pressed={data.isCompared}
                  >
                    <GitCompareArrows className="h-4 w-4 text-blue-600" />
                    <span className="hidden sm:inline">Compare</span>
                  </Button>
                )}
              </div>
            )}
          </div>
          {data.priceSecondary && (
            <p
              className="mt-0.5 truncate text-[12px] font-medium text-slate-500"
              title={data.priceSecondary}
            >
              {data.priceSecondary}
            </p>
          )}
          {!data.priceLine && titleBlock}
          {isUnitType && (
            <p className="mt-1 truncate text-[11px] font-semibold text-blue-700">
              New development · {identityDisplayName}
              {availableUnits !== null ? ` · ${availableUnits} available` : ''}
            </p>
          )}
          {developmentName && (
            <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
              {developmentHref ? (
                <Link
                  href={developmentHref}
                  className="relative z-20 truncate rounded-sm transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  {developmentName}
                </Link>
              ) : (
                <span className="truncate">{developmentName}</span>
              )}
            </p>
          )}

          {data.facts ? (
            <div
              className="mt-3 flex flex-nowrap items-center gap-x-4 overflow-x-auto whitespace-nowrap pb-1 pr-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              aria-label="Key facts"
            >
              {data.facts.map(fact => {
                const FactIcon = COMMERCIAL_FACT_ICONS[fact.icon];
                return (
                  <span
                    key={fact.key}
                    className="flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-slate-600"
                    title={fact.title}
                    aria-label={fact.title ? `${fact.title}: ${fact.label}` : undefined}
                  >
                    <FactIcon className="h-[18px] w-[18px] shrink-0 text-blue-600" aria-hidden="true" />
                    {fact.label}
                  </span>
                );
              })}
            </div>
          ) : (
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 pr-2">
            {typeof data.area === 'number' && data.area > 0 && (
              <span
                className="flex items-center gap-1.5 text-[13px] font-medium text-slate-600"
                aria-label={`Internal area ${data.area} square metres`}
              >
                <FloorSizeIcon className="h-[18px] w-[18px] text-blue-600" aria-hidden="true" />
                {data.area}m²
              </span>
            )}
            {typeof data.bedrooms === 'number' && data.bedrooms > 0 && (
              <span className="flex items-center gap-1.5 text-[13px] font-medium text-slate-600">
                <BedroomIcon className="h-[18px] w-[18px] text-blue-600" aria-hidden="true" />
                {data.bedrooms} {data.bedrooms === 1 ? 'bed' : 'beds'}
              </span>
            )}
            {typeof data.bathrooms === 'number' && data.bathrooms > 0 && (
              <span className="flex items-center gap-1.5 text-[13px] font-medium text-slate-600">
                <BathroomIcon className="h-[18px] w-[18px] text-blue-600" aria-hidden="true" />
                {data.bathrooms} {data.bathrooms === 1 ? 'bath' : 'baths'}
              </span>
            )}
            {rentalParking && (
              <span
                className="flex items-center gap-1.5 text-[13px] font-medium text-slate-600"
                aria-label={`${rentalParking.label}: ${rentalParking.value}`}
              >
                <ParkingIcon className="h-[18px] w-[18px] text-blue-600" aria-hidden="true" />
                <span className={rentalParking.status === 'known' ? undefined : 'text-slate-500'}>
                  {rentalParking.status === 'known' ? rentalParking.value : 'Parking to confirm'}
                </span>
              </span>
            )}
            {hasYardSize && (
              <span
                className="flex items-center gap-1.5 text-[13px] font-medium text-slate-600"
                aria-label={`Erf or yard area ${data.yardSize} square metres`}
              >
                <YardSizeIcon className="h-[18px] w-[18px] text-blue-600" aria-hidden="true" />
                {data.yardSize}m²
              </span>
            )}
            {showParkingCount && (
              <span
                className="flex items-center gap-1.5 text-[13px] font-medium text-slate-600"
                aria-label={`${parkingCount} parking spaces`}
              >
                <ParkingIcon className="h-[18px] w-[18px] text-blue-600" aria-hidden="true" />
                {parkingCount}
              </span>
            )}
          </div>
          )}

          {description && data.facts && (
            <p className="mt-2 line-clamp-2 pr-3 text-[13px] leading-5 text-muted-foreground">
              {description}
            </p>
          )}

          {highlights.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2" aria-label="Property highlights">
              {highlights.map(highlight => {
                const HighlightIcon = getListingHighlightIcon(highlight.iconKey);
                return (
                  <span
                    key={highlight.key}
                    className="flex max-w-[220px] items-center gap-1.5 truncate rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700"
                    title={highlight.label}
                  >
                    <HighlightIcon
                      className="h-3.5 w-3.5 shrink-0 text-blue-600"
                      aria-hidden="true"
                    />
                    <span className="truncate">{highlight.label}</span>
                  </span>
                );
              })}
            </div>
          )}

          {data.commercialHighlights && data.commercialHighlights.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5" aria-label="Space highlights">
              {data.commercialHighlights.map(highlight => {
                const HighlightIcon = COMMERCIAL_FACT_ICONS[highlight.icon];
                return (
                  <span
                    key={highlight.key}
                    className="flex max-w-full items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700"
                    title={highlight.label}
                  >
                    <HighlightIcon className="h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
                    <span className="truncate">{highlight.label}</span>
                  </span>
                );
              })}
            </div>
          )}

          {data.allIn && (
            <p
              className={`mt-2.5 truncate text-[12px] ${data.allIn.muted ? 'font-normal text-slate-500' : 'font-semibold text-slate-700'}`}
              title={data.allIn.title}
            >
              {data.allIn.text}
              {data.allIn.unknownNote && (
                <span className="ml-1 font-normal text-slate-500">{data.allIn.unknownNote}</span>
              )}
            </p>
          )}

          {description && !data.facts && (
            <p className="mt-3 line-clamp-2 pr-3 text-[13px] leading-5 text-muted-foreground">
              {description}
            </p>
          )}

          {rentalSnapshot.length > 0 && (
            <section
              className="mt-auto border-t border-slate-100 pt-3"
              aria-label="Rental snapshot"
            >
              <div
                className="grid divide-x divide-slate-100"
                style={{
                  gridTemplateColumns: `repeat(${rentalSnapshot.length}, minmax(0, 1fr))`,
                }}
              >
                {rentalSnapshot.map(fact => (
                  <div key={fact.key} className="min-w-0 px-2 first:pl-0 last:pr-0">
                    <p className="truncate text-[9px] font-bold uppercase tracking-[0.09em] text-slate-500">
                      {fact.label}
                    </p>
                    <p
                      className={`mt-1 truncate text-[11px] font-semibold leading-tight ${
                        fact.status === 'known' ? 'text-slate-800' : 'text-slate-500'
                      }`}
                      title={`${fact.label}: ${fact.value}`}
                    >
                      {fact.value}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div
            className={`flex items-center justify-between gap-3 border-t border-slate-100 ${
              rentalSnapshot.length > 0 ? 'mt-3 pt-3' : 'mt-auto pt-4'
            }`}
          >
            <div className="min-w-0">
              {agentProfileHref ? (
                <Link
                  href={agentProfileHref}
                  className="relative z-20 flex min-w-0 items-center gap-2.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                  aria-label={`View ${identityDisplayName}'s profile`}
                >
                  <IdentityAvatar
                    avatarUrl={resolvedAvatar}
                    initials={agentInitials}
                    name={identityDisplayName}
                    contain={isDevelopmentListing}
                  />
                  <IdentityCopy name={identityDisplayName} role={roleLabel} />
                </Link>
              ) : (
                <div className="flex min-w-0 items-center gap-2.5">
                  <IdentityAvatar
                    avatarUrl={resolvedAvatar}
                    initials={agentInitials}
                    name={identityDisplayName}
                    contain={isDevelopmentListing}
                  />
                  <IdentityCopy name={identityDisplayName} role={roleLabel} />
                </div>
              )}
            </div>

            <Link
              href={listingHref}
              onClick={data.onOpen}
              className="relative z-20 inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-blue-600 px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:ring-offset-2"
              aria-label={`${data.ctaLabel ?? 'View property'}: ${data.title}`}
            >
              {data.ctaLabel ?? 'View property'}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </article>
  );
}

function IdentityAvatar({
  avatarUrl,
  initials,
  name,
  contain,
}: {
  avatarUrl?: string;
  initials: string;
  name: string;
  contain: boolean;
}) {
  return (
    <Avatar className="h-10 w-10 shrink-0 border border-slate-200 bg-white ring-2 ring-slate-100">
      <AvatarImage
        src={avatarUrl || ''}
        alt={name}
        className={contain ? 'object-contain p-0.5' : 'object-cover'}
      />
      <AvatarFallback className="bg-slate-100 text-xs font-semibold text-slate-600">
        {initials || '?'}
      </AvatarFallback>
    </Avatar>
  );
}

function IdentityCopy({ name, role }: { name: string; role: string }) {
  return (
    <span className="min-w-0 max-w-[128px] sm:max-w-[160px]">
      <span className="block truncate text-xs font-semibold leading-snug text-slate-800">
        {name}
      </span>
      <span className="block truncate text-[10px] leading-snug text-slate-500">{role}</span>
    </span>
  );
}
