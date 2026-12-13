// Why this section exists, what it shows and its rules: docs/product/homepage/tools-services.md
import { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Calculator,
  Compass,
  Home,
  KeyRound,
  MapPin,
  Search,
  TrendingUp,
  UserRound,
  UsersRound,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'wouter';

/**
 * Compact audience-based tools & services module (Mandate C): illustrated
 * shortcut tiles, in the Square Yards "everything at one place" pattern, to
 * make the wider ecosystem navigable between the large discovery sections.
 * Every tile links to an existing destination; nothing advertises an
 * unreleased capability (held journeys keep their existing gates).
 */

type ToolTile = {
  icon: LucideIcon;
  label: string;
  description: string;
  href: string;
};

type Audience = {
  id: string;
  tab: string;
  tiles: ToolTile[];
};

const AUDIENCES: Audience[] = [
  {
    id: 'seekers',
    tab: 'Home seekers',
    tiles: [
      { icon: Home, label: 'Buy a home', description: 'Homes for sale across South Africa', href: '/property-for-sale' },
      { icon: KeyRound, label: 'Rent a home', description: 'Rental homes and apartments', href: '/property-to-rent' },
      { icon: Building2, label: 'New developments', description: 'Projects straight from developers', href: '/new-developments' },
      { icon: MapPin, label: 'Explore areas', description: 'Cities, suburbs and neighbourhoods', href: '/south-africa' },
      { icon: UserRound, label: 'Find an agent', description: 'Practitioners who can help you move', href: '/agents' },
      { icon: UsersRound, label: 'Shared living', description: 'Student and shared homes', href: '/shared-living' },
    ],
  },
  {
    id: 'owners',
    tab: 'Owners & sellers',
    tiles: [
      { icon: UserRound, label: 'Find an agent', description: 'An agent lists your property for you', href: '/agents' },
      { icon: TrendingUp, label: 'Market insights', description: 'Asking-price signals by area', href: '/#home-insights-heading' },
      { icon: Compass, label: 'Explore areas', description: 'See where demand is building', href: '/south-africa' },
      { icon: Wrench, label: 'Property services', description: 'Trades and services for your home', href: '/services' },
      { icon: Search, label: 'See your competition', description: 'Browse homes for sale near you', href: '/property-for-sale' },
      { icon: Calculator, label: 'Plan your move', description: 'Understand costs before you sell', href: '/services/guides' },
    ],
  },
  {
    id: 'professionals',
    tab: 'Professionals',
    tiles: [
      { icon: UserRound, label: 'Join as an agent', description: 'Your public profile and enquiries', href: '/advertise/sell/agents' },
      { icon: UsersRound, label: 'Join as an agency', description: 'One home for your team and listings', href: '/advertise/sell/agencies' },
      { icon: Building2, label: 'Join as a developer', description: 'Present projects and receive enquiries', href: '/advertise/sell/developers' },
      { icon: Wrench, label: 'Offer services', description: 'Join the property services directory', href: '/advertise/services' },
      { icon: Compass, label: 'Developer directory', description: 'Brands building across South Africa', href: '/developers' },
      { icon: Search, label: 'Agent directory', description: 'Practitioners consumers can find', href: '/agents' },
    ],
  },
];

export function ToolsServicesSection() {
  const [activeId, setActiveId] = useState(AUDIENCES[0].id);
  const active = AUDIENCES.find(audience => audience.id === activeId) ?? AUDIENCES[0];

  return (
    <section className="home-section" aria-labelledby="home-tools-heading">
      <div className="home-section-header max-w-3xl">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#2774AE]">
          Tools & services
        </p>
        <h2
          id="home-tools-heading"
          className="home-section-title mt-2 text-[1.125rem] font-bold text-slate-900 sm:text-xl md:text-[26px]"
        >
          Everything you need for your property journey
        </h2>
        <p className="max-w-3xl text-[13px] leading-5 text-slate-600 md:text-sm md:leading-6">
          Discover, decide and do — shortcuts to the people, places and services behind every
          move, for wherever you are in the journey.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Choose what describes you"
        className="scrollbar-hide -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0"
      >
        {AUDIENCES.map(audience => {
          const selected = audience.id === active.id;
          return (
            <button
              key={audience.id}
              type="button"
              role="tab"
              id={`home-tools-tab-${audience.id}`}
              aria-selected={selected}
              aria-controls={`home-tools-panel-${audience.id}`}
              onClick={() => setActiveId(audience.id)}
              className={`inline-flex min-h-[44px] shrink-0 items-center rounded-full border px-4 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                selected
                  ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-[#2774AE]/60 hover:text-[#2774AE]'
              }`}
            >
              {audience.tab}
            </button>
          );
        })}
      </div>

      <ul
        role="tabpanel"
        id={`home-tools-panel-${active.id}`}
        aria-labelledby={`home-tools-tab-${active.id}`}
        className="grid grid-cols-2 gap-3 lg:grid-cols-6"
        data-testid="home-tools-grid"
      >
        {active.tiles.map(tile => {
          const Icon = tile.icon;
          return (
            <li key={tile.label} className="min-w-0">
              <Link
                href={tile.href}
                className="group flex h-full flex-col items-center rounded-2xl border border-slate-200 bg-white px-3 py-5 text-center transition hover:-translate-y-0.5 hover:border-[#2774AE]/60 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2774AE] focus-visible:ring-offset-2"
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EEF5FB] text-[#2774AE] transition group-hover:bg-[#2774AE] group-hover:text-white">
                  <Icon className="h-7 w-7" aria-hidden="true" />
                </span>
                <span className="mt-3 text-sm font-bold text-slate-900 group-hover:text-[#2774AE]">
                  {tile.label}
                </span>
                <span className="mt-1 text-xs leading-5 text-slate-500">{tile.description}</span>
                <span className="mt-auto inline-flex items-center gap-1 pt-3 text-xs font-bold text-[#2774AE] opacity-0 transition group-hover:opacity-100">
                  Open <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
