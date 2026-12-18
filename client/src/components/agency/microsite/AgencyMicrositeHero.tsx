import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { ShieldCheck } from 'lucide-react';
import type { AgencyPublicProfileDto } from '../../../../../server/services/agencyPublicProfileService';
import {
  agencyBrandStyle,
  partnershipYear,
  splitAgencyDescription,
  type AgencyBrandTokens,
  type AgencyCardData,
  type AgencyEnquiryIntent,
  type AgencyPrimaryAction,
} from '@/lib/agencyMicrosite';
import { AgencyMark } from './AgencyMicrositeFrame';

type AgencyMicrositeHeroProps = {
  profile: AgencyPublicProfileDto;
  brand: AgencyBrandTokens;
  primaryAction: AgencyPrimaryAction;
  newestCard: AgencyCardData | null;
  hasInventory: boolean | undefined;
  enquiryAvailable: boolean;
  onEnquire: (intent: AgencyEnquiryIntent) => void;
};

export function AgencyMicrositeHero({
  profile,
  brand,
  primaryAction,
  newestCard,
  hasInventory,
  enquiryAvailable,
  onEnquire,
}: AgencyMicrositeHeroProps) {
  const sinceYear = partnershipYear(profile.joinedAt);
  const officeLocation = [profile.city, profile.province].filter(Boolean).join(', ');
  const kickerParts = [
    officeLocation,
    sinceYear ? `On Property Listify since ${sinceYear}` : null,
  ].filter(Boolean) as string[];
  const kicker = kickerParts.length
    ? kickerParts.join(' · ')
    : 'Verified agency on Property Listify';
  const tagline = brand.tagline;
  const { heroCopy } = splitAgencyDescription(profile.description);
  const subcopy =
    heroCopy ||
    `${profile.name} is a verified agency on Property Listify${
      officeLocation ? `, based in ${officeLocation}` : ''
    }. ${
      profile.services?.length
        ? `Declared services: ${profile.services.map(service => service.label).join(', ')}.`
        : 'Enquire directly with the team about your property plans.'
    }`;

  const facts: Array<{ key: string; content: ReactNode }> = [];
  if (profile.isVerified) {
    facts.push({
      key: 'verified',
      content: (
        <>
          <ShieldCheck size={15} aria-hidden="true" />
          Verified agency
        </>
      ),
    });
  }
  if (sinceYear) {
    facts.push({
      key: 'since',
      content: (
        <>
          <strong>{sinceYear}</strong> on Property Listify
        </>
      ),
    });
  }
  const teamCount = profile.team?.length ?? 0;
  if (teamCount > 0) {
    facts.push({
      key: 'team',
      content: (
        <>
          <strong>{teamCount}</strong> listed {teamCount === 1 ? 'professional' : 'professionals'}
        </>
      ),
    });
  }
  const areaCount = profile.coverageAreas?.length ?? 0;
  if (areaCount > 0) {
    facts.push({
      key: 'areas',
      content: (
        <>
          <strong>{areaCount}</strong> {areaCount === 1 ? 'area' : 'areas'} covered
        </>
      ),
    });
  }

  const logoSrc = brand.logoUrl || profile.logoUrl || null;
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => {
    setImageFailed(false);
  }, [newestCard?.image]);
  const showListingImage = Boolean(newestCard?.image) && !imageFailed;
  const fallback = (
    <div className="ams-hero-fallback" style={agencyBrandStyle(brand)}>
      <AgencyMark name={profile.name} logoSrc={logoSrc} size="large" />
      <p className="ams-hero-fallback-name">{profile.name}</p>
      {tagline && <p className="ams-hero-fallback-tagline">{tagline}</p>}
      {profile.services?.length > 0 && (
        <p className="ams-hero-fallback-services">
          {profile.services
            .slice(0, 3)
            .map(service => service.label)
            .join(' · ')}
        </p>
      )}
    </div>
  );

  const listedCard = newestCard ? (
    <Link
      href={newestCard.href}
      className="ams-hero-card"
      aria-label={`Just listed: ${newestCard.title}`}
    >
      <span className="ams-hero-card-tag">Just listed</span>
      <span className="ams-hero-card-price">{newestCard.priceLabel}</span>
      <span className="ams-hero-card-meta">
        {newestCard.title}
        {newestCard.locationLabel ? ` · ${newestCard.locationLabel}` : ''}
      </span>
    </Link>
  ) : null;

  return (
    <section className="ams-hero" aria-labelledby="ams-hero-heading">
      <div className="ams-container ams-hero-grid">
        <div className="ams-hero-copy">
          <p className="ams-hero-kicker">{kicker}</p>
          <h1 id="ams-hero-heading" className="ams-hero-title">
            {profile.name}
          </h1>
          {tagline && <p className="ams-hero-tagline">{tagline}</p>}
          <p className="ams-hero-sub">{subcopy}</p>
          <div className="ams-hero-cta">
            {enquiryAvailable ? (
              <button
                type="button"
                className="ams-btn ams-btn-primary"
                onClick={() => onEnquire(primaryAction.intent)}
              >
                {primaryAction.label}
              </button>
            ) : (
              profile.email && (
                <a className="ams-btn ams-btn-primary" href={`mailto:${profile.email}`}>
                  Email {profile.name}
                </a>
              )
            )}
            {hasInventory !== false && (
              <a className="ams-link-arrow" href="#portfolio">
                Explore homes <span aria-hidden="true">→</span>
              </a>
            )}
          </div>
        </div>

        <div className="ams-hero-media">
          {showListingImage && newestCard?.image ? (
            <img
              className="ams-hero-visual"
              src={newestCard.image}
              alt={`${newestCard.title} — represented by ${profile.name}`}
              onError={() => setImageFailed(true)}
            />
          ) : (
            fallback
          )}
          {listedCard}
        </div>
      </div>

      {facts.length > 0 && (
        <div className="ams-trust-band" aria-label="Agency facts">
          <div className="ams-container">
            <div className="ams-trust-grid">
              {facts.map(fact => (
                <div key={fact.key} className="ams-trust-item">
                  {fact.content}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
