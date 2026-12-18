import { useEffect, useState } from 'react';
import type { AgencyPublicProfileDto } from '../../../../../server/services/agencyPublicProfileService';
import { splitAgencyDescription, type AgencyBrandTokens } from '@/lib/agencyMicrosite';
import { AgencyMark } from './AgencyMicrositeFrame';

export type AgencyStoryVisual = {
  url: string;
  alt: string;
  caption?: string | null;
};

type AgencyStorySectionProps = {
  profile: AgencyPublicProfileDto;
  brand: AgencyBrandTokens;
  visual: AgencyStoryVisual | null;
};

export function AgencyStorySection({ profile, brand, visual }: AgencyStorySectionProps) {
  const { storyParagraphs } = splitAgencyDescription(profile.description);
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => {
    setImageFailed(false);
  }, [visual?.url]);
  if (storyParagraphs.length === 0) return null;
  const paragraphs = storyParagraphs;
  const logoSrc = brand.logoUrl || profile.logoUrl || null;
  const showImage = Boolean(visual?.url) && !imageFailed;

  return (
    <section className="ams-section ams-story" id="story" aria-labelledby="ams-story-heading">
      <div className="ams-container ams-story-grid">
        <div className="ams-story-media">
          {showImage && visual?.url ? (
            <>
              <img
                className="ams-story-visual"
                src={visual.url}
                alt={visual.alt}
                loading="lazy"
                onError={() => setImageFailed(true)}
              />
              {visual.caption && <p className="ams-story-caption">{visual.caption}</p>}
            </>
          ) : (
            <div className="ams-story-fallback">
              <AgencyMark name={profile.name} logoSrc={logoSrc} size="large" />
              <p className="ams-story-fallback-name">{profile.name}</p>
              {brand.tagline && <p className="ams-story-fallback-tagline">{brand.tagline}</p>}
              <p className="ams-story-fallback-note">Verified agency on Property Listify</p>
            </div>
          )}
        </div>
        <div className="ams-story-copy">
          <p className="ams-kicker">Our story</p>
          <h2 id="ams-story-heading">
            Property is <em>personal</em>
            <br />
            to us.
          </h2>
          {paragraphs.map((paragraph, index) => (
            <p key={index} className={index === 0 ? 'ams-story-lede' : 'ams-story-body'}>
              {paragraph}
            </p>
          ))}
        </div>
      </div>
    </section>
  );
}
