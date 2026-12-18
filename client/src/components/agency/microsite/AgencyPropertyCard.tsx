import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { PROPERTY_IMAGE_FALLBACK } from '@/lib/mediaUtils';
import type { AgencyCardData } from '@/lib/agencyMicrosite';

export function AgencyPropertyCard({
  card,
  testId = 'agency-inventory-card',
}: {
  card: AgencyCardData;
  testId?: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => {
    setImageFailed(false);
  }, [card.image]);

  const imageSrc = imageFailed ? PROPERTY_IMAGE_FALLBACK : card.image;
  return (
    <article className="ams-prop-card" data-testid={testId}>
      <Link href={card.href} className="ams-prop-media" aria-label={`View ${card.title}`}>
        <img src={imageSrc} alt={card.title} loading="lazy" onError={() => setImageFailed(true)} />
        <span className={`ams-prop-tag${card.listingType === 'rent' ? ' is-rent' : ''}`}>
          {card.listingLabel}
        </span>
      </Link>
      <div className="ams-prop-body">
        <p className="ams-prop-price">{card.priceLabel}</p>
        <h3 className="ams-prop-title">
          <Link href={card.href}>{card.title}</Link>
        </h3>
        {card.metaParts.length > 0 && <p className="ams-prop-meta">{card.metaParts.join(' · ')}</p>}
      </div>
    </article>
  );
}
