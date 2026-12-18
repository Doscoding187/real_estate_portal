import { useEffect, useMemo, useState } from 'react';
import { Link } from 'wouter';
import { trpc } from '@/lib/trpc';
import type { AgencyPublicProfileDto } from '../../../../../server/services/agencyPublicProfileService';
import type { PublicPropertyType } from '@shared/property-taxonomy';
import {
  agencyCardData,
  agencyMicrositePropertiesHref,
  agencyPropertyTypeFilters,
  withPreviewQuery,
  type AgencyInventoryCardInput,
  type AgencyMicrositePreviewState,
} from '@/lib/agencyMicrosite';
import { previewAgencyInventoryPage } from '@/lib/agencyDiscoveryPreviewFixtures';
import { AgencyPropertyCard } from './AgencyPropertyCard';

type AgencyPortfolioSectionProps = {
  profile: AgencyPublicProfileDto;
  preview: boolean;
  hasInventory: boolean | undefined;
  defaultMode?: 'sale' | 'rent';
  previewState: AgencyMicrositePreviewState;
};

const PORTFOLIO_LIMIT = 4;

export function AgencyPortfolioSection({
  profile,
  preview,
  hasInventory,
  defaultMode = 'sale',
  previewState,
}: AgencyPortfolioSectionProps) {
  const slug = profile.slug;
  const [mode, setMode] = useState<'sale' | 'rent'>(defaultMode);
  const [typeFilter, setTypeFilter] = useState<PublicPropertyType | ''>('');
  const propertiesHref = withPreviewQuery(agencyMicrositePropertiesHref(slug), previewState);

  useEffect(() => {
    setMode(defaultMode);
    setTypeFilter('');
  }, [slug, defaultMode]);

  const liveQuery = trpc.agency.getPublicInventoryPageForAgency.useQuery(
    {
      slug,
      limit: PORTFOLIO_LIMIT,
      listingType: mode,
      propertyType: typeFilter || undefined,
      sort: 'newest',
    },
    { enabled: !preview && !!slug, retry: false },
  );

  const previewResult = useMemo(() => {
    if (!preview) return { items: [], nextCursor: null };
    return previewAgencyInventoryPage(slug, {
      limit: PORTFOLIO_LIMIT,
      listingType: mode,
      propertyType: typeFilter || undefined,
      sort: 'newest',
    });
  }, [preview, slug, mode, typeFilter]);

  const rawItems = preview ? previewResult.items : (liveQuery.data?.items ?? []);
  const cards = useMemo(
    () =>
      rawItems.map(item =>
        agencyCardData(
          item as AgencyInventoryCardInput,
          [profile.city, profile.province].filter(Boolean).join(', '),
        ),
      ),
    [rawItems, profile.city, profile.province],
  );

  const filters = agencyPropertyTypeFilters(profile);
  const isLoading = !preview && liveQuery.isLoading;
  const isError = !preview && liveQuery.isError;
  const showViewAll = hasInventory === true || cards.length > 0;

  return (
    <section
      className="ams-section ams-portfolio"
      id="portfolio"
      aria-labelledby="ams-portfolio-heading"
    >
      <div className="ams-container">
        <div className="ams-sec-head">
          <div>
            <p className="ams-kicker">Portfolio</p>
            <h2 id="ams-portfolio-heading">
              Find your <em>next home.</em>
            </h2>
          </div>
          <div className="ams-tabs" role="group" aria-label="Listing type">
            <button
              type="button"
              className={`ams-tab${mode === 'sale' ? ' is-active' : ''}`}
              aria-pressed={mode === 'sale'}
              onClick={() => setMode('sale')}
            >
              For sale
            </button>
            <button
              type="button"
              className={`ams-tab${mode === 'rent' ? ' is-active' : ''}`}
              aria-pressed={mode === 'rent'}
              onClick={() => setMode('rent')}
            >
              To rent
            </button>
          </div>
        </div>

        <div className="ams-chips" role="group" aria-label="Filter by home type">
          {filters.map(filter => (
            <button
              key={filter.label}
              type="button"
              className={`ams-chip${typeFilter === filter.value ? ' is-active' : ''}`}
              aria-pressed={typeFilter === filter.value}
              onClick={() => setTypeFilter(filter.value)}
            >
              {filter.label}
            </button>
          ))}
        </div>

        {isLoading ? (
          <p className="ams-state" role="status">
            Loading properties…
          </p>
        ) : isError ? (
          <div className="ams-state ams-state-error" role="alert">
            <p>Properties could not be loaded right now.</p>
            <button type="button" className="ams-text-btn" onClick={() => void liveQuery.refetch()}>
              Try again
            </button>
          </div>
        ) : cards.length === 0 ? (
          <div className="ams-state ams-state-empty">
            <p>
              {hasInventory === false
                ? `${profile.name} has no published properties at the moment.`
                : `No published properties match these filters right now.`}
            </p>
            {typeFilter && hasInventory !== false && (
              <button type="button" className="ams-text-btn" onClick={() => setTypeFilter('')}>
                Show all homes
              </button>
            )}
          </div>
        ) : (
          <div className="ams-property-grid">
            {cards.map(card => (
              <AgencyPropertyCard key={card.id} card={card} />
            ))}
          </div>
        )}

        {showViewAll && (
          <div className="ams-portfolio-foot">
            <p>Homes represented by {profile.name}.</p>
            <Link className="ams-link-arrow" href={propertiesHref}>
              View all properties <span aria-hidden="true">→</span>
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
