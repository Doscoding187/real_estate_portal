import { Link } from 'wouter';
import { PlaceDataAttribution } from '@/components/PlaceDataAttribution';
import { isHomepageHeroJourneyEnabled } from '@/lib/publicNavigation';
import { CITY_GUIDES } from '@/lib/cityGuides';
import {
  SUPPORT_EMAIL,
  SUPPORT_PHONE_DISPLAY,
  SUPPORT_PHONE_TEL_HREF,
  SUPPORT_WHATSAPP_URL,
} from '@shared/supportContact';

const marketplaceLinks = [
  { label: 'Home', href: '/' },
  { label: 'Buy', href: '/property-for-sale' },
  ...(isHomepageHeroJourneyEnabled('rent') ? [{ label: 'Rent', href: '/property-to-rent' }] : []),
  ...(isHomepageHeroJourneyEnabled('developments')
    ? [{ label: 'Developments', href: '/new-developments' }]
    : []),
  { label: 'Shared Living', href: '/shared-living' },
  { label: 'Agents', href: '/agents' },
  { label: 'Agencies', href: '/agencies' },
  ...(isHomepageHeroJourneyEnabled('developments')
    ? [{ label: 'Developers', href: '/developers' }]
    : []),
  { label: 'Advertise / List Property', href: '/advertise' },
];

/**
 * Provinces (each slug is in PROVINCE_SLUGS and served by the /:province route), then cities
 * whose public page is published (see CITY_GUIDES), then the national list.
 */
const FOOTER_CITY_SLUGS = [
  'johannesburg',
  'pretoria',
  'cape-town',
  'durban',
  'sandton',
  'gqeberha',
  'bloemfontein',
  'centurion',
];
const areaLinks = [
  { label: 'Gauteng', href: '/gauteng' },
  { label: 'Western Cape', href: '/western-cape' },
  { label: 'KwaZulu-Natal', href: '/kwazulu-natal' },
  ...FOOTER_CITY_SLUGS.flatMap(slug => {
    const city = CITY_GUIDES.find(guide => guide.slug === slug);
    return city ? [{ label: city.name, href: city.href }] : [];
  }),
  { label: 'All areas', href: '/south-africa' },
];

/** Role entry pages. For Developers is never hidden by the developments hold. */
const professionalLinks = [
  { label: 'For Agents', href: '/advertise/sell/agents' },
  { label: 'For Agencies', href: '/advertise/sell/agencies' },
  { label: 'For Developers', href: '/advertise/sell/developers' },
  { label: 'For Service Providers', href: '/advertise/services' },
  { label: 'Referrals', href: '/distribution-network' },
];

const legalLinks = [
  { label: 'Privacy', href: '/legal/privacy' },
  { label: 'Terms', href: '/legal/terms' },
  { label: 'Cookies', href: '/legal/cookies' },
];

/**
 * Public launch footer. It deliberately mirrors the verified marketplace
 * boundary instead of advertising deferred services, tools, feeds, or apps.
 */
export function ModernFooter() {
  return (
    <footer className="border-t border-slate-800 bg-slate-950 text-slate-300">
      <div className="container mx-auto px-4 py-10 md:py-12">
        <div
          data-testid="footer-columns"
          className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))] lg:items-start"
        >
          <div className="max-w-md">
            <Link href="/" className="inline-flex min-h-[44px] items-center text-xl font-bold tracking-tight text-white">
              Property Listify
            </Link>
            <p className="mt-3 text-sm leading-6 text-slate-400">
              Find property, connect with verified listing contacts, and advertise your property.
              Agents, agencies, developers and service businesses, in one ecosystem.
            </p>
          </div>

          <nav aria-label="Marketplace footer navigation">
            <h2 className="mb-3 text-sm font-semibold text-white">Marketplace</h2>
            <ul className="grid grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-1">
              {marketplaceLinks.map(link => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="inline-flex min-h-[44px] items-center text-sm text-slate-300 transition-colors hover:text-blue-400"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <nav aria-label="Explore by area footer navigation">
            <h2 className="mb-3 text-sm font-semibold text-white">Explore by area</h2>
            <ul className="grid grid-cols-1 gap-x-8">
              {areaLinks.map(link => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="inline-flex min-h-[44px] items-center text-sm text-slate-300 transition-colors hover:text-blue-400"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <nav aria-label="Professionals footer navigation">
            <h2 className="mb-3 text-sm font-semibold text-white">For professionals</h2>
            <ul className="grid grid-cols-1 gap-x-8">
              {professionalLinks.map(link => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="inline-flex min-h-[44px] items-center text-sm text-slate-300 transition-colors hover:text-blue-400"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <p className="mt-8 border-t border-slate-800 pt-6 text-sm text-slate-400">
          Support:{' '}
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="inline-flex min-h-[44px] items-center text-slate-300 transition-colors hover:text-blue-400"
          >
            {SUPPORT_EMAIL}
          </a>{' '}
          |{' '}
          <a
            href={SUPPORT_PHONE_TEL_HREF}
            className="inline-flex min-h-[44px] items-center text-slate-300 transition-colors hover:text-blue-400"
          >
            {SUPPORT_PHONE_DISPLAY}
          </a>{' '}
          |{' '}
          <a
            href={SUPPORT_WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center text-slate-300 transition-colors hover:text-blue-400"
          >
            WhatsApp
          </a>
        </p>

        <PlaceDataAttribution className="mt-4" />

        <div className="mt-4 flex flex-col gap-3 border-t border-slate-800 pt-6 text-sm text-slate-400 sm:flex-row sm:items-center sm:justify-between">
          <span>© 2026 Property Listify. All rights reserved.</span>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {legalLinks.map(link => (
              <Link
                key={link.href}
                href={link.href}
                className="inline-flex min-h-[44px] items-center transition-colors hover:text-blue-400"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
