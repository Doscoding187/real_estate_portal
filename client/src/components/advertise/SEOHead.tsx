/**
 * Route metadata for the public advertise landing pages.
 * Uses the shared route metadata authority so hydrated navigation updates the
 * same tags that the server prerender emits.
 */

import { MetaControl } from '@/components/seo/MetaControl';
import { toAbsoluteUrl } from '@/lib/seo/structuredData';

interface SEOHeadProps {
  title?: string;
  socialTitle?: string;
  description?: string;
  canonicalUrl?: string;
  ogImage?: string;
  ogImageAlt?: string;
  ogType?: string;
}

export function SEOHead({
  title = 'Launch Access | Property Listify',
  socialTitle = title,
  description = 'Bring property or development inventory onto Property Listify, make it discoverable, capture enquiries and follow up in the right business workspace.',
  canonicalUrl = 'https://www.propertylistifysa.co.za/advertise',
  ogImage = '/images/advertise-og-image.jpg',
  ogImageAlt = 'Property Listify property professionals and services',
  ogType = 'website',
}: SEOHeadProps) {
  return (
    <MetaControl
      title={title}
      socialTitle={socialTitle}
      description={description}
      canonicalUrl={toAbsoluteUrl(canonicalUrl)}
      image={toAbsoluteUrl(ogImage)}
      imageAlt={ogImageAlt}
      ogType={ogType}
      keywords="property advertising, real estate marketing, property developers, estate agents, property leads, South Africa property, property promotion, real estate advertising"
    />
  );
}
