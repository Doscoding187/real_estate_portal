import { Link } from 'wouter';
import { ArrowUp, Mail, MessageCircle, Phone } from 'lucide-react';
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
];

const discoverLinks = [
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

const FOOTER_LINK_CLASS =
  'inline-flex min-h-[44px] items-center text-sm text-slate-300 transition-colors hover:text-blue-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400';

/**
 * Public launch footer (Mandate C optimization, 2026-12-13): brand logo and
 * stacked support contacts, balanced Marketplace/Discover/Professionals
 * columns, and areas as a compact chip strip — the destination set is the
 * same verified marketplace boundary as before, with no deferred services,
 * tools, feeds or apps advertised.
 */
export function ModernFooter() {
  return (
    <footer className="border-t border-slate-800 bg-slate-950 text-slate-300">
      <div className="container mx-auto px-4 py-10 md:py-12">
        <div
          data-testid="footer-columns"
          className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))] lg:items-start"
        >
          <div className="col-span-2 max-w-md lg:col-span-1">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
            >
              <img
                src="/brand/logo-white-transparent.svg"
                alt="Property Listify"
                className="h-9 w-auto"
              />
            </Link>
            <p className="mt-3 text-sm leading-6 text-slate-400">
              Find property, connect with verified listing contacts, and advertise your property.
              Agents, agencies, developers and service businesses, in one ecosystem.
            </p>
            <h2 className="mt-6 text-xs font-bold uppercase tracking-[0.18em] text-slate-400">
              Support
            </h2>
            <ul className="mt-1">
              <li>
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  className={`${FOOTER_LINK_CLASS} gap-2.5`}
                >
                  <Mail className="h-4 w-4 shrink-0 text-blue-300" aria-hidden="true" />
                  {SUPPORT_EMAIL}
                </a>
              </li>
              <li>
                <a href={SUPPORT_PHONE_TEL_HREF} className={`${FOOTER_LINK_CLASS} gap-2.5`}>
                  <Phone className="h-4 w-4 shrink-0 text-blue-300" aria-hidden="true" />
                  {SUPPORT_PHONE_DISPLAY}
                </a>
              </li>
              <li>
                <a
                  href={SUPPORT_WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${FOOTER_LINK_CLASS} gap-2.5`}
                >
                  <MessageCircle className="h-4 w-4 shrink-0 text-blue-300" aria-hidden="true" />
                  WhatsApp
                </a>
              </li>
            </ul>
          </div>

          <nav aria-label="Marketplace footer navigation">
            <h2 className="mb-1 text-sm font-bold text-white">Marketplace</h2>
            <ul>
              {marketplaceLinks.map(link => (
                <li key={link.href}>
                  <Link href={link.href} className={FOOTER_LINK_CLASS}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-label="Discover footer navigation">
            <h2 className="mb-1 text-sm font-bold text-white">Discover</h2>
            <ul>
              {discoverLinks.map(link => (
                <li key={link.href}>
                  <Link href={link.href} className={FOOTER_LINK_CLASS}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-label="Professionals footer navigation" className="col-span-2 lg:col-span-1">
            <h2 className="mb-1 text-sm font-bold text-white">For professionals</h2>
            <ul className="grid grid-cols-2 gap-x-6 lg:grid-cols-1">
              {professionalLinks.map(link => (
                <li key={link.href}>
                  <Link href={link.href} className={FOOTER_LINK_CLASS}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <nav
          aria-label="Explore by area footer navigation"
          className="mt-10 border-t border-slate-800 pt-6"
        >
          <h2 className="text-sm font-bold text-white">Explore by area</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {areaLinks.map(link => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className={`inline-flex min-h-[44px] items-center rounded-full border px-3.5 text-[13px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 ${
                    link.label === 'All areas'
                      ? 'border-slate-500 bg-white/10 font-bold text-white hover:border-blue-400'
                      : 'border-slate-700/80 font-medium text-slate-300 hover:border-blue-400 hover:text-white'
                  }`}
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <PlaceDataAttribution className="mt-6" />

        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-slate-800 pt-6 text-sm text-slate-400">
          <span>© {new Date().getFullYear()} Property Listify. All rights reserved.</span>
          <div className="flex flex-wrap items-center gap-x-1">
            {legalLinks.map(link => (
              <Link
                key={link.href}
                href={link.href}
                className="inline-flex min-h-[44px] items-center px-2 transition-colors hover:text-blue-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
              >
                {link.label}
              </Link>
            ))}
          </div>
          <button
            type="button"
            aria-label="Back to top"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="ml-auto flex size-[44px] items-center justify-center rounded-full border border-slate-700 text-slate-300 transition-colors hover:border-blue-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
          >
            <ArrowUp className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </footer>
  );
}
