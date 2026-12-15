// Why this section exists, its content and ranking rules, and its history:
// docs/product/homepage/trending-properties.md — update that file with any change here.
import { useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/_core/hooks/useAuth';
import { SavePropertyPrompt } from '@/components/SavePropertyPrompt';
import { SimpleHomeListingCard } from '@/components/SimpleHomeListingCard';
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from '@/components/ui/carousel';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ProvincePills } from '@/components/home/ProvincePills';
import { homeProvincePlaceId } from '@/lib/homeProvinceOptions';
import { buildDevelopmentsSearchUrl } from '@/lib/heroJourneySearch';
import { buildTransactionalGeographyHref } from '@/lib/geographySearchHandoff';
import { useSavedUnitTypes } from '@/lib/savedUnitTypes';
import { useSavedDevelopments } from '@/lib/savedDevelopments';
import { trpc } from '@/lib/trpc';
import type { HeroTab } from '@/types/hero';
import { PROPERTY_FACT_ICONS } from '@/components/icons/propertyFactIcons';
import type { SimpleHomeListingCardDetail } from '@/components/SimpleHomeListingCard';
import {
  TRENDING_RAIL_LIMIT,
  useTrendingRailQuery,
  type TrendingRailCard,
} from './useTrendingRailQuery';
import {
  developmentBedroomItem,
  developmentClassificationBadge,
  developmentClassificationBadgeForLabel,
  developmentFactRows,
  developmentPriceLabel,
  offeringItemsForKeys,
  useDevelopmentRailQuery,
} from './useDevelopmentRailQuery';
import {
  PreviewDataBadge,
  useDevHomepagePreviewState,
} from '@/pages/home/devHomepagePreview';
import {
  devPreviewDevelopments,
  devPreviewListings,
} from '@/pages/home/devHomepagePreviewData';

const positiveNumber = (value: unknown): number | null => {
  const number = typeof value === 'number' ? value : Number(value);
  return value !== null && value !== '' && Number.isFinite(number) && number > 0 ? number : null;
};

/**
 * Details row of a new-development card: size, beds, baths, then ONE fourth item, chosen in this
 * order: parking, stand size, otherwise nothing (never the available count). Missing values are left out (never invented), so a
 * card may show fewer than four. The yard and parking fields are optional: an older API omits them.
 */
function unitTypeDetails(
  unitType: NonNullable<TrendingRailCard['unitType']>,
): SimpleHomeListingCardDetail[] {
  const details: SimpleHomeListingCardDetail[] = [];
  const size = positiveNumber(unitType.unitSizeM2);
  const beds = positiveNumber(unitType.bedrooms);
  const baths = positiveNumber(unitType.bathrooms);
  if (size) {
    details.push({
      key: 'size',
      icon: PROPERTY_FACT_ICONS.residentialSize,
      label: `${size.toLocaleString('en-ZA')} m²`,
    });
  }
  if (beds) {
    details.push({ key: 'beds', icon: PROPERTY_FACT_ICONS.bedrooms, label: `${beds} Bed` });
  }
  if (baths) {
    details.push({ key: 'baths', icon: PROPERTY_FACT_ICONS.bathrooms, label: `${baths} Bath` });
  }
  const parking = positiveNumber(unitType.parking);
  const stand = positiveNumber(unitType.yardSizeM2);
  if (parking) {
    details.push({
      key: 'parking',
      icon: PROPERTY_FACT_ICONS.parking,
      label: `${parking} Parking`,
    });
  } else if (stand) {
    // Stand (erf) size, shown the same way listing cards show it.
    details.push({
      key: 'stand',
      icon: PROPERTY_FACT_ICONS.landSize,
      label: `${stand.toLocaleString('en-ZA')} m²`,
    });
  }
  return details;
}

type HomeTrendingSectionProps = {
  selectedProvince: string;
  onProvinceChange: (province: string) => void;
  activeHeroTab: HeroTab;
};

const TAB_COPY: Record<HeroTab, { titleBase: string; subtitleBase: string }> = {
  buy: {
    titleBase: 'Homes for sale',
    subtitleBase: 'Explore published sale properties for the province you selected.',
  },
  rent: {
    titleBase: 'Rental properties',
    subtitleBase: 'Browse published rental homes and apartments by province.',
  },
  developments: {
    titleBase: 'New developments',
    subtitleBase: 'Explore residential developments and discover your next home.',
  },
  shared_living: {
    titleBase: 'Shared living opportunities',
    subtitleBase: 'Find student accommodation and shared living options in active urban hubs.',
  },
  plot_land: {
    titleBase: 'Land and plots to explore',
    subtitleBase:
      'View land opportunities suited to building, development, or long-term investment.',
  },
  commercial: {
    titleBase: 'Commercial space to lease',
    subtitleBase:
      'Compare Office, Industrial & Logistics, and Retail space with verified occupancy costs.',
  },
};

const MOBILE_FRIENDLY_SUBTITLES: Record<HeroTab, string> = {
  buy: 'Discover standout homes for sale across South Africa.',
  rent: 'Browse published rental homes and apartments across South Africa.',
  developments: 'Explore residential developments and discover your next home.',
  shared_living: 'Find student accommodation and shared living in prime urban hubs.',
  plot_land: 'View land opportunities suited to building or long-term investment.',
  commercial: 'Commercial leasing with verified occupancy costs and commercial terms.',
};

/** Journeys that hand the visitor to their own page instead of showing a rail here. */
const HANDOFF: Partial<Record<HeroTab, { href: string; label: string }>> = {
  commercial: { href: '/commercial', label: 'Browse commercial space to lease' },
  shared_living: { href: '/shared-living', label: 'Browse Shared Living' },
  plot_land: { href: '/plots-and-land', label: 'Browse plots and land' },
};

const HEADING_CLASS =
  'home-section-title max-w-[20.5rem] text-[1.125rem] font-bold text-slate-900 sm:max-w-none sm:text-xl md:text-[26px]';
const SUBTITLE_CLASS =
  'max-w-[21rem] text-[13px] leading-5 text-slate-600 sm:max-w-2xl sm:text-sm sm:leading-6 md:max-w-2xl md:text-sm md:leading-6';
const RAIL_LIMIT = TRENDING_RAIL_LIMIT;
const DEVICE_SAVE_NOTICE = 'Saved on this device. Sign-in sync for new developments is coming.';

export function HomeTrendingSection({
  selectedProvince,
  onProvinceChange,
  activeHeroTab,
}: HomeTrendingSectionProps) {
  const { isAuthenticated } = useAuth();
  const [savePromptOpen, setSavePromptOpen] = useState(false);
  const [failedImages, setFailedImages] = useState<Set<string>>(() => new Set());
  const [saveTrigger, setSaveTrigger] = useState<HTMLElement | null>(null);
  const savedUnitTypes = useSavedUnitTypes();
  const savedDevelopments = useSavedDevelopments();
  const previewState = useDevHomepagePreviewState();
  const utils = trpc.useUtils();
  const { data: favorites = [] } = trpc.properties.getFavorites.useQuery(undefined, {
    enabled: isAuthenticated,
  });
  const setFavoriteMutation = trpc.properties.setFavorite.useMutation({
    onSuccess: result => {
      void utils.properties.getFavorites.invalidate();
      toast.success(
        result.saved ? 'Property saved to your homes.' : 'Property removed from saved homes.',
      );
    },
    onError: () => toast.error('Unable to update saved homes. Please try again.'),
  });
  const savedPropertyIds = new Set(
    (Array.isArray(favorites) ? favorites : []).map(favorite => Number(favorite.propertyId)),
  );

  const isListingTab = activeHeroTab === 'buy' || activeHeroTab === 'rent';
  // New Developments shows one card per residential development project in
  // the same discovery shell as Buy/Rent (founder clarification, Phase 1
  // correction): same eyebrow, province pills, carousel and states — only
  // the inventory entity changes (whole developments, never unit types).
  const isDevelopmentsTab = activeHeroTab === 'developments';
  const isRailTab = isListingTab || isDevelopmentsTab;
  const heroContent = {
    title: isRailTab
      ? `${TAB_COPY[activeHeroTab].titleBase} in ${selectedProvince}`
      : TAB_COPY[activeHeroTab].titleBase,
    subtitle: MOBILE_FRIENDLY_SUBTITLES[activeHeroTab] || TAB_COPY[activeHeroTab].subtitleBase,
  };

  // Buy/Rent run the blended rail query; New Developments runs the
  // project-level developments query. Handoff journeys run no query.
  const provincePlaceId = homeProvincePlaceId(selectedProvince);
  const trendingQuery = useTrendingRailQuery({
    listingType: activeHeroTab === 'rent' ? 'rent' : 'sale',
    canonicalPlaceId: provincePlaceId,
    enabled: isListingTab,
  });
  const developmentQuery = useDevelopmentRailQuery({
    canonicalPlaceId: provincePlaceId,
    enabled: isDevelopmentsTab,
  });
  const railCards = trendingQuery.cards;
  const isError = isDevelopmentsTab ? developmentQuery.isError : trendingQuery.isError;
  const isFetching = isDevelopmentsTab ? developmentQuery.isFetching : trendingQuery.isFetching;
  const isLoading = isDevelopmentsTab ? developmentQuery.isLoading : trendingQuery.isLoading;
  const refetch = isDevelopmentsTab ? developmentQuery.refetch : trendingQuery.refetch;

  const handoff = HANDOFF[activeHeroTab];

  if (handoff) {
    return (
      <section className="home-section">
        <div className="home-section-header">
          <h2 className={HEADING_CLASS}>{heroContent.title}</h2>
          <p className={SUBTITLE_CLASS}>{heroContent.subtitle}</p>
        </div>
        <a
          href={handoff.href}
          className="inline-flex min-h-11 items-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
        >
          {handoff.label}
        </a>
      </section>
    );
  }

  // Development-only preview states: representative cards so the populated
  // composition can be reviewed before live inventory exists. Never in prod.
  if (previewState === 'populated' || previewState === 'sparse') {
    const mockListings = devPreviewListings(
      activeHeroTab === 'rent' ? 'rent' : 'sale',
      previewState === 'sparse',
    );
    // New Developments preview shows labelled sample developments through the
    // same project-card rendering as live data; saving stays disabled in preview.
    const mockProjects = devPreviewDevelopments(previewState === 'sparse');
    return (
      <section className="home-section">
        <div className="home-section-header">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#2774AE]">
              Explore property
            </p>
            <PreviewDataBadge />
          </div>
          <h2 className={HEADING_CLASS}>{heroContent.title}</h2>
          <p className={SUBTITLE_CLASS}>{heroContent.subtitle}</p>
        </div>
        <ProvincePills selectedProvince={selectedProvince} onProvinceChange={onProvinceChange} />
        <div className="group/rail relative w-full" data-testid="home-property-carousel">
          <Carousel opts={{ align: 'start', loop: false }} className="w-full" aria-label="Explore property carousel (preview data)">
            <CarouselContent className="-ml-3.5 justify-start pb-2">
              {isDevelopmentsTab
                ? mockProjects.map(item => {
                    const badge = developmentClassificationBadgeForLabel(item.classification);
                    const bedroom = developmentBedroomItem({
                      unitTypes: [],
                      bedroomRange: item.bedroomRange,
                    });
                    return (
                      <CarouselItem key={item.id} className="basis-[77%] pl-3.5 sm:basis-[64%] md:basis-1/2 lg:basis-1/4">
                        <SimpleHomeListingCard
                          id={item.id}
                          title={item.name}
                          city=""
                          locationLabel={item.locationLabels.join(', ')}
                          image={item.image}
                          href={item.href}
                          price={item.priceFrom}
                          priceRangeLabel={developmentPriceLabel(item)}
                          titleFirst
                          factRows={[
                            offeringItemsForKeys(item.offerings ?? []),
                            bedroom ? [bedroom] : [],
                          ]}
                          listingType="sale"
                          badgeLabel={badge?.label ?? 'New development'}
                          badgeIcon={badge?.icon}
                          favoriteLabel={{
                            save: `Save ${item.name}`,
                            remove: `Remove ${item.name} from saved`,
                          }}
                          onFavoriteClick={() => toast.info('Preview data — saving is disabled in preview.')}
                        />
                      </CarouselItem>
                    );
                  })
                : mockListings.map(item => (
                    <CarouselItem key={item.id} className="basis-[77%] pl-3.5 sm:basis-[64%] md:basis-1/2 lg:basis-1/4">
                      <SimpleHomeListingCard
                        id={item.id}
                        title={item.title}
                        city={item.city}
                        suburb={item.suburb}
                        image={item.image}
                        href={activeHeroTab === 'rent' ? '/property-to-rent' : '/property-for-sale'}
                        price={item.price}
                        bedrooms={item.bedrooms}
                        bathrooms={item.bathrooms}
                        area={item.area}
                        yardSize={item.yardSize}
                        parkingCount={item.parkingCount}
                        propertyType={item.propertyType}
                        listingType={activeHeroTab === 'rent' ? 'rent' : 'sale'}
                        badgeLabel={activeHeroTab === 'rent' ? 'To rent' : 'For sale'}
                        onFavoriteClick={() => toast.info('Preview data — saving is disabled in preview.')}
                      />
                    </CarouselItem>
                  ))}
            </CarouselContent>
          </Carousel>
        </div>
      </section>
    );
  }

  // The server already orders, photo-filters and mixes unit types; only images that fail to load
  // in this browser are dropped here.
  const trendingItems =
    previewState === 'empty'
      ? []
      : railCards.filter(item => !failedImages.has(item.image as string)).slice(0, RAIL_LIMIT);
  const projectItems =
    previewState === 'empty'
      ? []
      : developmentQuery.projects.filter(item => !failedImages.has(item.images[0] ?? ''));
  const listingType = activeHeroTab === 'rent' ? 'rent' : 'sale';
  // Development directory scoped to residential developments for sale — the
  // New Developments "View all" and secondary actions. Province preserved.
  const developmentsDirectoryHref = buildDevelopmentsSearchUrl({
    canonicalPlaceId: provincePlaceId,
    developmentType: 'residential',
    transactionType: 'for_sale',
  });
  const viewAllHref = isDevelopmentsTab
    ? developmentsDirectoryHref
    : provincePlaceId
      ? buildTransactionalGeographyHref({
          journey: listingType === 'rent' ? 'rent' : 'buy',
          scope: { kind: 'province', canonicalPlaceId: provincePlaceId },
          resultState: { sort: 'relevance', page: 0 },
        })
      : undefined;
  const handleFavorite = (propertyId: number) => {
    if (!isAuthenticated) {
      setSaveTrigger(document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setSavePromptOpen(true);
      return;
    }
    if (setFavoriteMutation.isPending) return;
    setFavoriteMutation.mutate({ propertyId, saved: !savedPropertyIds.has(propertyId) });
  };

  return (
    <section className="home-section">
      <div className="home-section-header">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#2774AE]">
            Explore property
          </p>
          <PreviewDataBadge />
        </div>
        <h2 className={HEADING_CLASS}>{heroContent.title}</h2>
        <p className={SUBTITLE_CLASS}>{heroContent.subtitle}</p>
      </div>

      <ProvincePills selectedProvince={selectedProvince} onProvinceChange={onProvinceChange} />

      {isLoading && previewState === 'live' ? (
        <div
          className="-mx-4 overflow-hidden px-4 sm:mx-0 sm:px-0"
          data-testid="home-property-feed-loading"
          role="status"
          aria-label="Loading published property"
        >
          <div className="flex gap-3.5">
            {[0, 1, 2, 3].map(index => (
              <div
                key={index}
                className="min-w-0 flex-[0_0_77%] rounded-xl border border-slate-200 bg-white p-3 sm:flex-[0_0_48%] lg:flex-1"
                data-testid="home-property-skeleton"
              >
                <Skeleton className="h-32 w-full rounded-lg sm:h-44" />
                <Skeleton className="mt-3 h-4 w-2/3" />
                <Skeleton className="mt-2 h-3 w-1/2" />
              </div>
            ))}
          </div>
          <span className="sr-only">Loading published property</span>
        </div>
      ) : isError && previewState === 'live' ? (
        <div
          className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-8 text-center"
          role="alert"
        >
          <h3 className="text-sm font-bold text-slate-900">Property could not be loaded</h3>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
            We could not check the published property available in {selectedProvince}. Try again, or
            continue with the full search.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 border-amber-300 bg-white"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              {isFetching ? 'Trying again…' : 'Try again'}
            </Button>
            <Button asChild className="min-h-11">
              <a href={isDevelopmentsTab ? developmentsDirectoryHref : activeHeroTab === 'rent' ? '/property-to-rent' : '/property-for-sale'}>
                {isDevelopmentsTab ? 'Browse developments' : 'Open property search'}
              </a>
            </Button>
          </div>
        </div>
      ) : (isDevelopmentsTab ? projectItems.length > 0 : trendingItems.length > 0) ? (
        <div className="group/rail relative w-full" data-testid="home-property-carousel">
          <Carousel
            opts={{
              align: 'start',
              loop: (isDevelopmentsTab ? projectItems.length : trendingItems.length) > 4,
            }}
            className="w-full"
            aria-label="Explore property carousel"
          >
            <CarouselContent className="-ml-3.5 justify-start pb-2">
              {isDevelopmentsTab
                ? projectItems.map(item => {
                    const badge = developmentClassificationBadge(item);
                    return (
                      <CarouselItem
                        key={item.id}
                        className="basis-[77%] pl-3.5 sm:basis-[64%] md:basis-1/2 lg:basis-1/4"
                      >
                        <div className="relative h-full">
                          <SimpleHomeListingCard
                            id={String(item.id)}
                            title={item.name}
                            city=""
                            locationLabel={item.locationLabels.join(', ')}
                            image={item.images[0] ?? ''}
                            href={item.canonicalRoute}
                            price={item.priceFrom}
                            priceRangeLabel={developmentPriceLabel(item)}
                            titleFirst
                            factRows={developmentFactRows(item)}
                            listingType="sale"
                            badgeLabel={badge?.label ?? 'New development'}
                            badgeIcon={badge?.icon}
                          isSaved={savedDevelopments.isSaved(String(item.id))}
                          favoriteLabel={{
                            save: `Save ${item.name}`,
                            remove: `Remove ${item.name} from saved`,
                          }}
                          onFavoriteClick={() => {
                            const { saved: nowSaved, persisted } = savedDevelopments.toggle({
                              developmentId: String(item.id),
                              href: item.canonicalRoute,
                              title: item.name,
                              location: item.locationLabels.join(', '),
                              image: item.images[0] ?? '',
                            });
                            if (!persisted) {
                              toast.error(
                                'Could not save this on your device. Your browser blocked storage.',
                              );
                              return;
                            }
                            toast.success(
                              nowSaved
                                ? 'Development saved on this device.'
                                : 'Development removed from saved.',
                            );
                          }}
                          onImageUnavailable={() =>
                            setFailedImages(
                              previous => new Set(previous).add(item.images[0] ?? ''),
                            )
                          }
                          />
                        </div>
                      </CarouselItem>
                    );
                  })
                : trendingItems.map(item => (
                <CarouselItem
                  key={item.id}
                  className="basis-[77%] pl-3.5 sm:basis-[64%] md:basis-1/2 lg:basis-1/4"
                >
                  <div className="relative h-full">
                    {item.unitType ? (
                      // Development unit type: same card frame and heart as a listing. There is no
                      // server call for a unit type (setFavorite takes a property id), so the heart
                      // saves on this device only (owner decision 2026-11-12), with no sign-in prompt.
                      <SimpleHomeListingCard
                        id={String(item.id)}
                        title={item.title}
                        city=""
                        locationLabel={[item.unitType.developmentName, item.locationLabels?.[0]]
                          .filter(Boolean)
                          .join(' · ')}
                        image={item.image || ''}
                        href={item.href}
                        price={item.unitType.priceFrom ?? item.price ?? null}
                        pricePrefix="From"
                        detailItems={unitTypeDetails(item.unitType)}
                        // The server's propertyType on a unit card is a development-level guess, not the
                        // unit's own type, so it is not shown (never display a type the data does not state).
                        propertyType={undefined}
                        listingType={listingType}
                        badgeLabel="New development"
                        isSaved={savedUnitTypes.isSaved(String(item.unitType.id))}
                        favoriteLabel={{
                          save: `Save ${item.title} at ${item.unitType.developmentName}`,
                          remove: `Remove ${item.title} at ${item.unitType.developmentName} from saved`,
                        }}
                        onFavoriteClick={() => {
                          const unitType = item.unitType;
                          if (!unitType) return;
                          const nowSaved = savedUnitTypes.toggle({
                            unitTypeId: String(unitType.id),
                            developmentId: String(unitType.developmentId),
                            href: item.href,
                            title: item.title,
                            developmentName: unitType.developmentName,
                          });
                          if (nowSaved) toast.success(DEVICE_SAVE_NOTICE);
                          else toast.success('Removed from saved');
                        }}
                        onImageUnavailable={() =>
                          setFailedImages(previous => new Set(previous).add(item.image as string))
                        }
                      />
                    ) : (
                      <SimpleHomeListingCard
                        id={String(item.id)}
                        title={item.title}
                        city={item.city || ''}
                        suburb={item.suburb || ''}
                        locationLabel={item.locationLabels?.[0]}
                        image={item.image || ''}
                        href={item.href}
                        price={item.price ?? null}
                        bedrooms={item.bedrooms}
                        bathrooms={item.bathrooms}
                        area={item.area}
                        yardSize={item.yardSize}
                        parkingCount={Number(item.parking?.compactValue || 0) || null}
                        propertyType={item.propertyType}
                        listingType={listingType}
                        badgeLabel={listingType === 'rent' ? 'To rent' : 'For sale'}
                        isSaved={savedPropertyIds.has(Number(item.id))}
                        favoritePending={
                          setFavoriteMutation.isPending &&
                          Number(setFavoriteMutation.variables?.propertyId) === Number(item.id)
                        }
                        onFavoriteClick={() => handleFavorite(Number(item.id))}
                        onImageUnavailable={() =>
                          setFailedImages(previous => new Set(previous).add(item.image as string))
                        }
                      />
                    )}
                  </div>
                </CarouselItem>
              ))}
            </CarouselContent>
            <CarouselPrevious className="hidden size-10 border-slate-200 bg-white opacity-0 shadow-md transition-opacity duration-200 focus-visible:opacity-100 group-focus-within/rail:opacity-100 group-hover/rail:opacity-100 disabled:invisible lg:-left-12 lg:inline-flex" />
            <CarouselNext className="hidden size-10 border-slate-200 bg-white opacity-0 shadow-md transition-opacity duration-200 focus-visible:opacity-100 group-focus-within/rail:opacity-100 group-hover/rail:opacity-100 disabled:invisible lg:-right-12 lg:inline-flex" />
          </Carousel>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white px-5 py-6 text-center">
          <h3 className="text-sm font-bold text-slate-900">
            {isDevelopmentsTab
              ? `No new developments in ${selectedProvince} yet`
              : `No published matches in ${selectedProvince} yet`}
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
            {isDevelopmentsTab
              ? 'No residential developments are published here yet. Try another province, or browse released developments while more are launching.'
              : 'Try another province or start a broader search while more listings are being added.'}
          </p>
          <a
            href={isDevelopmentsTab ? developmentsDirectoryHref : activeHeroTab === 'rent' ? '/property-to-rent' : '/property-for-sale'}
            className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
          >
            {isDevelopmentsTab ? 'Browse developments' : 'Browse available property'}
          </a>
        </div>
      )}
      {viewAllHref && !isLoading && !isError ? (
        <a
          href={viewAllHref}
          className="mt-3 inline-flex min-h-[44px] items-center gap-1 text-sm font-bold text-blue-700 hover:text-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
        >
          {isDevelopmentsTab
            ? `View all developments in ${selectedProvince}`
            : `View all homes ${listingType === 'rent' ? 'to rent' : 'for sale'} in ${selectedProvince}`}
        </a>
      ) : null}
      <SavePropertyPrompt
        open={savePromptOpen}
        onOpenChange={setSavePromptOpen}
        returnPath={window.location.pathname + window.location.search}
        returnFocusTo={saveTrigger}
      />
    </section>
  );
}
