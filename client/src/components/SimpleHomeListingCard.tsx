import { Link } from 'wouter';
import { Building2, Heart, MapPin, type LucideIcon } from 'lucide-react';
import {
  getCompactPropertyFacts,
  getPropertyCardImage,
  getPropertyCardLocation,
  getPropertyCardPrice,
} from '@/lib/property';
import { withRentalPeriod } from '@/lib/rentPresentation';
import { FallbackImage } from './FallbackImage';

/** One fixed detail item for the bottom row (used where the facts are chosen by the caller). */
export interface SimpleHomeListingCardDetail {
  key: string;
  icon: LucideIcon;
  label: string;
}

export interface SimpleHomeListingCardProps {
  id: string;
  title: string;
  city: string;
  locationLabel?: string;
  suburb?: string;
  image?: string | null;
  href: string;
  price: number | null;
  pricePrefix?: 'From';
  onImageUnavailable?: () => void;
  bedrooms?: number | null;
  bathrooms?: number | null;
  area?: number | null;
  yardSize?: number | null;
  parkingCount?: number | null;
  parkingType?: string | null;
  propertyType?: string | null;
  listingType?: 'sale' | 'rent';
  badgeLabel?: string;
  /** Optional second chip beside the badge, e.g. the transaction on a development unit type. */
  secondaryBadgeLabel?: string;
  /** When given, replaces the facts worked out from the property fields. */
  detailItems?: SimpleHomeListingCardDetail[];
  /**
   * Project-card hierarchy (New Developments rail): the title is the primary
   * heading and the price sits below it at a smaller size. Default (Buy/Rent
   * listings and unit types) keeps the established price-first hierarchy.
   */
  titleFirst?: boolean;
  /** Pre-formatted price line for titleFirst cards, e.g. a development price range. */
  priceRangeLabel?: string;
  /** Optional icon inside the image badge (development classification). */
  badgeIcon?: LucideIcon;
  /**
   * Fixed two-row facts area for titleFirst cards: [property offerings,
   * bedroom range]. Rows render at reserved height even when empty so all
   * cards in a carousel share identical dimensions. Row 1 shows at most two
   * named items plus a "+N more" indicator.
   */
  factRows?: SimpleHomeListingCardDetail[][];
  isSaved?: boolean;
  favoritePending?: boolean;
  onFavoriteClick?: () => void;
  /** Overrides the heart's accessible name (default: Save property / Remove from saved homes). */
  favoriteLabel?: { save: string; remove: string };
  onOpen?: () => void;
}

export function SimpleHomeListingCard({
  id,
  title,
  city,
  locationLabel: publicLocationLabel,
  suburb,
  image,
  href,
  price,
  pricePrefix,
  onImageUnavailable,
  bedrooms,
  bathrooms,
  area,
  yardSize,
  parkingCount,
  parkingType,
  propertyType,
  listingType,
  badgeLabel = 'For sale',
  secondaryBadgeLabel,
  detailItems,
  titleFirst = false,
  priceRangeLabel,
  badgeIcon,
  factRows,
  isSaved = false,
  favoritePending = false,
  onFavoriteClick,
  favoriteLabel,
  onOpen,
}: SimpleHomeListingCardProps) {
  const normalizedProperty = {
    id,
    title,
    city,
    suburb,
    image,
    price,
    bedrooms,
    bathrooms,
    area,
    yardSize,
    parkingCount,
    parkingType,
    propertyType,
  };
  const locationLabel = publicLocationLabel || getPropertyCardLocation(normalizedProperty).label;
  const resolvedImage = image ? getPropertyCardImage(normalizedProperty) : undefined;
  const priceLabel = getPropertyCardPrice(normalizedProperty).label;
  const specItems = detailItems
    ? detailItems.map(item => ({ key: item.key, icon: item.icon, shortValue: item.label }))
    : getCompactPropertyFacts(normalizedProperty, 4);
  const BadgeIcon = badgeIcon;

  return (
    <div className="group relative h-full w-full overflow-hidden rounded-xl border border-slate-200 bg-white transition-all duration-300 hover:shadow-lg">
      <Link
        href={href || `/property/${id}`}
        onClick={onOpen}
        className="block focus-visible:outline-none"
      >
        <div className="relative aspect-[16/10] overflow-hidden bg-slate-100">
          {!resolvedImage && (
            <div className="absolute inset-0 flex items-center justify-center text-slate-300">
              <Building2 className="h-12 w-12" />
            </div>
          )}

          {resolvedImage &&
            (onImageUnavailable ? (
              <img
                src={resolvedImage}
                alt={title}
                loading="lazy"
                onError={onImageUnavailable}
                className="absolute inset-0 z-10 h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
              />
            ) : (
              <FallbackImage
                src={resolvedImage}
                alt={title}
                loading="lazy"
                className="absolute inset-0 z-10 h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
              />
            ))}

          <div className="absolute left-2.5 top-2.5 z-20 flex max-w-[calc(100%-1.25rem)] flex-wrap gap-1">
            <span
              className={`inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 font-semibold text-slate-700 shadow-sm ${
                titleFirst ? 'text-[10px]' : 'text-[9px]'
              }`}
            >
              {BadgeIcon ? <BadgeIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
              {badgeLabel}
            </span>
            {secondaryBadgeLabel ? (
              <span className="rounded-full bg-slate-900/80 px-2.5 py-1 text-[9px] font-semibold text-white shadow-sm">
                {secondaryBadgeLabel}
              </span>
            ) : null}
          </div>
        </div>

        <div className="p-4">
          {titleFirst ? (
            <>
              <h3 className="mb-1 truncate whitespace-nowrap text-sm font-bold leading-tight text-slate-900 transition-colors group-hover:text-[#2774AE]">
                {title}
              </h3>
              <div className="mb-2 truncate text-[13px] font-medium text-slate-700">
                {priceRangeLabel ??
                  `${pricePrefix && price !== null && price > 0 ? `${pricePrefix} ` : ''}${withRentalPeriod(priceLabel, listingType)}`}
              </div>
            </>
          ) : (
            <>
              <div className="mb-2 text-lg font-bold text-[#1e1b4b] sm:text-xl">
                {pricePrefix && price !== null && price > 0 ? `${pricePrefix} ` : ''}
                {withRentalPeriod(priceLabel, listingType)}
              </div>

              <h3 className="mb-1 truncate whitespace-nowrap text-sm font-semibold leading-tight text-slate-900 transition-colors group-hover:text-[#2774AE]">
                {title}
              </h3>
            </>
          )}

          <div className="mb-3 flex items-center gap-1 text-xs text-slate-500">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate">{locationLabel}</span>
          </div>

          {titleFirst && factRows ? (
            // Fixed two-row development facts area (offerings, bedroom range):
            // reserved height even when a row is empty, so every project card
            // in the carousel keeps identical dimensions.
            <div
              className="h-[46px] border-t border-slate-100 pt-2.5 text-[11px] text-slate-700"
              data-testid="development-fact-rows"
            >
              {factRows.slice(0, 2).map((row, rowIndex) =>
                row.length > 0 ? (
                  <div
                    key={rowIndex}
                    className={`flex h-4 items-center gap-1.5 overflow-hidden whitespace-nowrap ${
                      rowIndex === 1 ? 'mt-1' : ''
                    }`}
                  >
                    {row.slice(0, 2).map((item, itemIndex) => {
                      const Icon = item.icon;
                      return (
                        <span key={item.key} className="inline-flex items-center gap-1">
                          <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                          <span className="font-medium">{item.label}</span>
                          {itemIndex === 0 && row.length > 1 ? (
                            <span aria-hidden="true" className="ml-1 text-slate-300">
                              ·
                            </span>
                          ) : null}
                        </span>
                      );
                    })}
                    {row.length > 2 ? (
                      <span className="font-medium text-slate-500">+{row.length - 2} more</span>
                    ) : null}
                  </div>
                ) : (
                  <div key={rowIndex} aria-hidden="true" className={`h-4 ${rowIndex === 1 ? 'mt-1' : ''}`} />
                ),
              )}
            </div>
          ) : specItems.length > 0 ? (
            <div
              className={
                titleFirst
                  ? // Project facts (bedroom range + estate highlights) can be wordier
                    // than listing facts; wrap instead of clipping at the card edge.
                    // Buy/Rent cards keep the established single-row grid above.
                    'flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2.5 text-[11px] text-slate-700'
                  : 'grid grid-flow-col auto-cols-max items-center justify-between gap-1.5 border-t border-slate-100 pt-2.5 text-[11px] text-slate-700'
              }
            >
              {specItems.map(item => {
                const Icon = item.icon;
                return (
                  <div key={item.key} className="flex items-center gap-1 whitespace-nowrap">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <span className="font-medium">{item.shortValue}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="mt-2.5 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
              Listing details available on the property page.
            </div>
          )}
        </div>
      </Link>

      {onFavoriteClick ? (
        <button
          type="button"
          className={`absolute right-2.5 top-2.5 z-30 inline-flex h-9 w-9 items-center justify-center rounded-full border shadow-sm backdrop-blur-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2774AE] focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70 ${
            isSaved
              ? 'border-rose-200 bg-white/95 text-rose-600 hover:bg-rose-50'
              : 'border-white/80 bg-white/90 text-slate-600 hover:bg-white hover:text-rose-600'
          }`}
          aria-label={
            isSaved
              ? (favoriteLabel?.remove ?? 'Remove from saved homes')
              : (favoriteLabel?.save ?? 'Save property')
          }
          aria-pressed={isSaved}
          disabled={favoritePending}
          onClick={event => {
            event.preventDefault();
            event.stopPropagation();
            onFavoriteClick();
          }}
        >
          <Heart className="h-4 w-4" fill={isSaved ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
