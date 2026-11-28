import { ArrowRight } from 'lucide-react';
import {
  BILLBOARD_CLICK_PATH_PREFIX,
  BILLBOARD_DISCLOSURE_LABEL,
} from '@shared/locationBillboardPolicy';
import './LocationBillboard.css';

/** The server-built public shape (locationBillboard.public.getForPlace). */
export interface LocationBillboardCampaign {
  id: number;
  advertiserName: string;
  disclosureLabel?: string | null;
  creativeType: 'artwork' | 'structured';
  headline: string | null;
  body: string | null;
  ctaLabel: string | null;
  altText: string | null;
  imageUrl: string | null;
  /** Relative click-through path. The raw destination never reaches the browser. */
  clickHref: string;
}

interface LocationBillboardProps {
  campaign?: LocationBillboardCampaign | null;
  placeName: string;
  testId?: string;
  /** Inert sample: no link is rendered, so nothing can reach the click endpoint. */
  preview?: boolean;
}

/** Defensive only: the server owns the destination and builds this path. */
export function isBillboardClickHref(value: string | null | undefined): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith(BILLBOARD_CLICK_PATH_PREFIX) &&
    value.length > BILLBOARD_CLICK_PATH_PREFIX.length &&
    !/[\s\\]/.test(value)
  );
}

/** The sponsored link, or an inert span (no href) in preview mode. */
function Anchor({
  preview,
  href,
  children,
  ...rest
}: {
  preview: boolean;
  href: string;
  children: React.ReactNode;
  className?: string;
  'aria-label'?: string;
  'data-testid'?: string;
}) {
  if (preview) return <span {...rest}>{children}</span>;
  return (
    <a href={href} target="_blank" rel="sponsored noopener noreferrer" {...rest}>
      {children}
    </a>
  );
}

export function LocationBillboard({
  campaign,
  placeName,
  testId = 'location-billboard',
  preview = false,
}: LocationBillboardProps) {
  if (!campaign) return null;
  const advertiser = campaign.advertiserName?.trim();
  const imageUrl = campaign.imageUrl?.trim();
  if (!advertiser || (!preview && !isBillboardClickHref(campaign.clickHref))) return null;
  if (campaign.creativeType === 'artwork' && !imageUrl) return null;

  const href = campaign.clickHref;
  const label = BILLBOARD_DISCLOSURE_LABEL;

  const disclosure = (
    <p className="location-billboard__disclosure" data-testid={`${testId}-disclosure`}>
      <span className="location-billboard__sponsored">{label}</span>
      <span className="location-billboard__by">by {advertiser}</span>
    </p>
  );

  if (campaign.creativeType === 'artwork') {
    return (
      <section
        className="location-billboard location-billboard--artwork"
        aria-label={`${label} advertisement for ${placeName}`}
        data-commercial-surface="sponsored"
        data-testid={testId}
      >
        <Anchor
          preview={preview}
          className="location-billboard__artwork-link"
          href={href}
          aria-label={`${label}: ${advertiser}`}
          data-testid={`${testId}-cta`}
        >
          <img
            className="location-billboard__artwork"
            src={imageUrl}
            alt={campaign.altText?.trim() || `${label} advertisement for ${advertiser}`}
            width={1600}
            height={500}
            loading="lazy"
            decoding="async"
          />
        </Anchor>
        {disclosure}
      </section>
    );
  }

  const headline = campaign.headline?.trim();
  if (!headline) return null;

  return (
    <section
      className={`location-billboard location-billboard--structured${
        imageUrl ? '' : ' location-billboard--text-only'
      }`}
      aria-label={`${label} advertisement for ${placeName}`}
      data-layout={imageUrl ? 'with-image' : 'text-only'}
      data-commercial-surface="sponsored"
      data-testid={testId}
    >
      {imageUrl ? (
        <div className="location-billboard__image-wrap">
          <img
            className="location-billboard__image"
            src={imageUrl}
            alt={campaign.altText?.trim() || ''}
            width={1600}
            height={500}
            loading="lazy"
            decoding="async"
          />
        </div>
      ) : null}
      <div className="location-billboard__copy">
        <p className="location-billboard__brand">{advertiser}</p>
        <h2 className="location-billboard__headline">{headline}</h2>
        {campaign.body ? <p className="location-billboard__body">{campaign.body}</p> : null}
        <Anchor
          preview={preview}
          className="location-billboard__cta"
          href={href}
          data-testid={`${testId}-cta`}
        >
          {campaign.ctaLabel?.trim() || 'Discover more'}
          <ArrowRight size={17} aria-hidden="true" />
        </Anchor>
      </div>
      {disclosure}
    </section>
  );
}
