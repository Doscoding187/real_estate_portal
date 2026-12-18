import { useEffect, useMemo, useState } from 'react';
import { Link } from 'wouter';
import { trpc } from '@/lib/trpc';
import type { AgencyPublicProfileDto } from '../../../../../server/services/agencyPublicProfileService';
import {
  agencyCardData,
  agencyMicrositePropertiesHref,
  areaTypeLabel,
  coverageSourceCopy,
  shortAreaName,
  teamMemberName,
  teamRoleLabel,
  withPreviewQuery,
  type AgencyInventoryCardInput,
  type AgencyMicrositePreviewState,
} from '@/lib/agencyMicrosite';
import { previewAgencyInventoryPage } from '@/lib/agencyDiscoveryPreviewFixtures';
import { AgencyMark } from './AgencyMicrositeFrame';

type AgencyAreasExplorerProps = {
  profile: AgencyPublicProfileDto;
  preview: boolean;
  previewState: AgencyMicrositePreviewState;
  logoSrc: string | null;
};

export function AgencyAreasExplorer({
  profile,
  preview,
  previewState,
  logoSrc,
}: AgencyAreasExplorerProps) {
  const slug = profile.slug;
  const coverageAreas = profile.coverageAreas ?? [];
  const coverage = coverageSourceCopy(profile);
  const firstAreaId = coverageAreas[0]?.canonicalPlaceId ?? '';
  const areaKey = coverageAreas.map(area => area.canonicalPlaceId).join('|');

  const [selectedAreaId, setSelectedAreaId] = useState(firstAreaId);
  const [selectedPlaceId, setSelectedPlaceId] = useState('');
  const [areaImageFailed, setAreaImageFailed] = useState(false);

  useEffect(() => {
    setSelectedAreaId(firstAreaId);
    setSelectedPlaceId('');
  }, [slug, profile.coverageSource, areaKey, firstAreaId]);

  const selectedArea =
    coverageAreas.find(area => area.canonicalPlaceId === selectedAreaId) ??
    coverageAreas[0] ??
    null;
  const effectiveAreaId = selectedArea?.canonicalPlaceId ?? '';

  const areaQuery = trpc.agency.getPublicInventoryPageForAgency.useQuery(
    { slug, limit: 24, canonicalPlaceId: effectiveAreaId, sort: 'newest' },
    { enabled: !preview && !!effectiveAreaId, retry: false },
  );

  const previewItems = useMemo(() => {
    if (!preview || !effectiveAreaId) return [];
    return previewAgencyInventoryPage(slug, {
      limit: 24,
      canonicalPlaceId: effectiveAreaId,
      sort: 'newest',
    }).items;
  }, [preview, slug, effectiveAreaId]);

  const rawItems = preview ? previewItems : (areaQuery.data?.items ?? []);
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

  const fallbackPlaceLabel = selectedArea ? shortAreaName(selectedArea.name) : 'Area';
  const places = useMemo(() => {
    const seen = new Map<string, string>();
    for (const card of cards) {
      if (!card.canonicalPlaceId || seen.has(card.canonicalPlaceId)) continue;
      seen.set(card.canonicalPlaceId, shortAreaName(card.locationLabel) || fallbackPlaceLabel);
    }
    return Array.from(seen.entries()).map(([id, label]) => ({ id, label }));
  }, [cards, fallbackPlaceLabel]);

  const activePlaceId =
    selectedPlaceId && places.some(place => place.id === selectedPlaceId) ? selectedPlaceId : '';
  const activePlace = places.find(place => place.id === activePlaceId) ?? null;
  const showPlaceSelector =
    places.length > 1 || (places.length === 1 && places[0].id !== effectiveAreaId);
  const selectedPlaceLabel = activePlace?.label ?? fallbackPlaceLabel;

  const allowedAgentPlaceIds = useMemo(() => {
    if (activePlaceId) return new Set([activePlaceId]);
    return new Set([effectiveAreaId, ...places.map(place => place.id)].filter(Boolean));
  }, [activePlaceId, effectiveAreaId, places]);

  const matchingAgents = (profile.team ?? []).filter(member =>
    (member.areasServed ?? []).some(area => allowedAgentPlaceIds.has(area.canonicalPlaceId)),
  );
  const visibleCards = activePlaceId
    ? cards.filter(card => card.canonicalPlaceId === activePlaceId)
    : cards;
  const coverCard = visibleCards.find(card => card.image) ?? cards.find(card => card.image) ?? null;

  const propertiesHref = agencyMicrositePropertiesHref(slug);
  const explorePlaceId = activePlaceId || effectiveAreaId;
  const exploreHref = withPreviewQuery(
    explorePlaceId
      ? `${propertiesHref}?canonicalPlaceId=${encodeURIComponent(explorePlaceId)}`
      : propertiesHref,
    previewState,
  );

  useEffect(() => {
    setAreaImageFailed(false);
  }, [coverCard?.image, effectiveAreaId, activePlaceId]);

  const showCoverImage = Boolean(coverCard?.image) && !areaImageFailed;
  const areaLoading = !preview && !!effectiveAreaId && areaQuery.isLoading;
  const areaError = !preview && !!effectiveAreaId && areaQuery.isError;
  const areaReady = !areaLoading && !areaError;

  return (
    <section className="ams-section ams-areas" id="areas" aria-labelledby="ams-areas-heading">
      <div className="ams-container">
        <div className={`ams-areas-grid${coverageAreas.length === 0 ? ' is-single' : ''}`}>
          <div className="ams-areas-left">
            <p className="ams-kicker">Where we work</p>
            <h2 id="ams-areas-heading">
              Local knowledge.
              <br />
              <em>Real connections.</em>
            </h2>
            <p className="ams-areas-intro">
              Choose an area to explore the properties and people behind it.
            </p>
            <p className="ams-coverage-note">{coverage.note}</p>

            {coverageAreas.length === 0 ? (
              <div className="ams-coverage-empty" data-testid="agency-coverage-empty">
                <p>{coverage.empty}</p>
              </div>
            ) : (
              <>
                <div className="ams-regions" role="group" aria-label={coverage.listLabel}>
                  {coverageAreas.map(area => {
                    const active = area.canonicalPlaceId === effectiveAreaId;
                    return (
                      <button
                        key={area.canonicalPlaceId}
                        type="button"
                        className={`ams-region-btn${active ? ' is-active' : ''}`}
                        aria-pressed={active}
                        title={area.name}
                        onClick={() => {
                          setSelectedAreaId(area.canonicalPlaceId);
                          setSelectedPlaceId('');
                        }}
                      >
                        <span className="ams-region-name">{shortAreaName(area.name)}</span>
                        <span className="ams-region-sub">
                          {areaTypeLabel(area.type)} · {area.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {selectedArea && (
            <div className="ams-area-panel" aria-live="polite">
              {showCoverImage && coverCard?.image ? (
                <div className="ams-area-photo">
                  <img
                    src={coverCard.image}
                    alt={`Property in ${selectedPlaceLabel} represented by ${profile.name}`}
                    loading="lazy"
                    onError={() => setAreaImageFailed(true)}
                  />
                </div>
              ) : (
                <div className="ams-area-photo ams-area-photo-fallback" aria-hidden="true">
                  <AgencyMark name={profile.name} logoSrc={logoSrc} size="large" />
                </div>
              )}

              <div className="ams-area-body">
                <p className="ams-area-type">
                  {areaTypeLabel(selectedArea.type)} · {selectedArea.name}
                </p>
                <h3>{shortAreaName(selectedArea.name)}</h3>

                {areaLoading ? (
                  <p className="ams-area-note" role="status">
                    Loading properties in this area…
                  </p>
                ) : areaError ? (
                  <div className="ams-state ams-state-error" role="alert">
                    <p>Properties in this area could not be loaded right now.</p>
                    <button
                      type="button"
                      className="ams-text-btn"
                      onClick={() => void areaQuery.refetch()}
                    >
                      Try again
                    </button>
                  </div>
                ) : (
                  <>
                    {showPlaceSelector && (
                      <div className="ams-places-wrap">
                        <p className="ams-area-subhead">Suburbs &amp; places</p>
                        <div
                          className="ams-places"
                          role="group"
                          aria-label={`Suburbs and places in ${fallbackPlaceLabel}`}
                        >
                          {places.map(place => {
                            const active = place.id === activePlaceId;
                            return (
                              <button
                                key={place.id}
                                type="button"
                                className={`ams-place-btn${active ? ' is-active' : ''}`}
                                aria-pressed={active}
                                onClick={() =>
                                  setSelectedPlaceId(current =>
                                    current === place.id ? '' : place.id,
                                  )
                                }
                              >
                                {place.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="ams-area-block">
                      <p className="ams-area-subhead">Properties in {selectedPlaceLabel}</p>
                      {visibleCards.length > 0 ? (
                        <ul className="ams-area-list">
                          {visibleCards.slice(0, 3).map(card => (
                            <li key={card.id}>
                              <Link href={card.href} className="ams-area-item">
                                <span className="ams-area-item-title">{card.title}</span>
                                <span className="ams-area-item-meta">
                                  {card.priceLabel}
                                  {card.locationLabel ? ` · ${card.locationLabel}` : ''}
                                </span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="ams-area-note">
                          No published properties in {selectedPlaceLabel} right now.
                        </p>
                      )}
                    </div>

                    {(profile.team?.length ?? 0) > 0 && (
                      <div className="ams-area-block">
                        <p className="ams-area-subhead">Agents in {selectedPlaceLabel}</p>
                        {matchingAgents.length > 0 ? (
                          <ul className="ams-area-list">
                            {matchingAgents.slice(0, 3).map(member => (
                              <li key={member.id}>
                                <Link
                                  href={`/agents/${encodeURIComponent(member.slug)}`}
                                  className="ams-area-item"
                                >
                                  <span className="ams-area-item-title">
                                    {teamMemberName(member)}
                                  </span>
                                  <span className="ams-area-item-meta">
                                    {teamRoleLabel(member.role)}
                                    {member.specialization?.trim()
                                      ? ` · ${member.specialization.trim()}`
                                      : ''}
                                  </span>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="ams-area-note">
                            No team members list this exact area. Meet our full team to find the
                            right person.
                          </p>
                        )}
                      </div>
                    )}
                  </>
                )}

                <div className="ams-area-actions">
                  <Link className="ams-btn ams-btn-primary ams-btn-sm" href={exploreHref}>
                    Explore properties <span aria-hidden="true">→</span>
                  </Link>
                  {(profile.team?.length ?? 0) > 0 && (
                    <a className="ams-btn ams-btn-outline ams-btn-sm" href="#team">
                      Meet our agents <span aria-hidden="true">→</span>
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
