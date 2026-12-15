import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { trpc } from '@/lib/trpc';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Building2,
  Check,
  Home,
  MapPin,
  MessageCircle,
  Search,
  ShieldCheck,
  Tag,
  Users,
  UserRound,
} from 'lucide-react';
import { Link, useLocation, useSearch } from 'wouter';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { HomeLayout } from '@/layouts/HomeLayout';
import {
  CanonicalPlaceSelector,
  type CanonicalPlaceSelection,
} from '@/components/location/CanonicalPlaceSelector';
import { parseDelimitedList } from '@/lib/agentPresence';
import {
  agentContactHref,
  agentDisplayName,
  buildAgentDiscoveryQuery,
  collectAreaFacets,
  collectLanguageFacets,
  collectSpecializationFacets,
  landingDiscoverySet,
  matchesAgentSearch,
  matchesLandingTab,
  matchesLanguage,
  matchesPlace,
  matchesServiceIntent,
  matchesSpecialization,
  parseAgentDiscoveryQuery,
  resolveJourneyFilter,
  rotateAgentsFairly,
  sortAgentsForResults,
  todaySeed,
  type AgentJourneyIntent,
  type AgentServiceIntent,
  type LandingTab,
  type ResultsSort,
} from '@/lib/agentDiscovery';
import { isCanonicalPlaceId } from '@shared/placeAuthority';
import { CITY_GUIDES, POPULAR_CITY_SLUGS, cityGuideImage } from '@/lib/cityGuides';

const ROLE_LABELS: Record<string, string> = {
  agent: 'Property Practitioner',
  principal_agent: 'Principal Property Practitioner',
  broker: 'Property Broker',
};

const SERVICE_INTENTS: Array<{ value: AgentServiceIntent; label: string }> = [
  { value: 'all', label: 'All agents' },
  { value: 'buy_or_sell', label: 'Buy or sell' },
  { value: 'rent_or_let', label: 'Rent or let out' },
];

// The isVerified flag has no production setter yet (founder decision,
// Iteration 8/9): verification claims are shown only in dev builds
// (labelled preview fixtures) and never in production until a real
// verification authority exists.
const SHOW_VERIFIED_CLAIMS = import.meta.env.DEV;

const LANDING_TABS: Array<{ value: LandingTab; label: string }> = SHOW_VERIFIED_CLAIMS
  ? [
      { value: 'all', label: 'Discover agents' },
      { value: 'verified', label: 'Verified agents' },
    ]
  : [{ value: 'all', label: 'Discover agents' }];

const JOURNEY_SELECT_OPTIONS: Array<{ value: AgentJourneyIntent | ''; label: string }> = [
  { value: '', label: 'Any property service' },
  { value: 'buy', label: 'Buy' },
  { value: 'sell', label: 'Sell' },
  { value: 'rent', label: 'Rent' },
  { value: 'let', label: 'Let' },
  { value: 'developments', label: 'New developments' },
  { value: 'investment', label: 'Invest' },
];

/**
 * Development-only preview states (`?preview=populated|sparse|empty`),
 * following the Mandate C homepage pattern: clearly labelled sample
 * profiles so the populated composition can be reviewed while the live
 * directory has no agents. Forced to 'live' outside dev builds, so the
 * sample-data branches are unreachable in production.
 */
type AgentsPreviewState = 'live' | 'populated' | 'sparse' | 'empty';

function parseAgentsPreviewState(search: string): AgentsPreviewState {
  if (!import.meta.env.DEV) return 'live';
  const value = new URLSearchParams(search).get('preview');
  return value === 'populated' || value === 'sparse' || value === 'empty' ? value : 'live';
}

type DirectoryAgent = {
  id: number;
  firstName: string;
  lastName: string;
  displayName?: string | null;
  slug: string;
  bio?: string | null;
  profileImage?: string | null;
  role?: string | null;
  focus?: 'sales' | 'rentals' | 'both' | null;
  specialization?: string | null;
  propertyTypes?: string | null;
  yearsExperience?: number | null;
  areasServed?: Array<{ canonicalPlaceId: string; label: string }> | null;
  languages?: string | null;
  isVerified?: number | boolean | null;
  /** Dev-preview only: index into the synthetic illustration set. */
  previewPortrait?: number | null;
};

function previewAgents(): DirectoryAgent[] {
  if (!import.meta.env.DEV) return [];
  const centurion = {
    canonicalPlaceId: 'pl-place-01-000000000000000000000011',
    label: 'Centurion, Pretoria, Gauteng',
  };
  const bryanston = {
    canonicalPlaceId: 'pl-place-01-dee61758ef3bda7cd1a258ad',
    label: 'Bryanston, Johannesburg, Gauteng',
  };
  return [
    {
      id: 9001,
      firstName: 'Thandi',
      lastName: 'Mokoena',
      displayName: null,
      slug: 'preview-thandi-mokoena',
      bio: 'I help families find homes that suit their lifestyles and assist homeowners with navigating the selling process.',
      profileImage: '/properties/preview-professionals/agent-thandi-sample.jpg',
      previewPortrait: null,
      role: 'agent',
      focus: 'sales',
      specialization: 'Residential Sales, First-Time Buyers',
      propertyTypes: 'Houses, Townhouses',
      yearsExperience: 8,
      areasServed: [centurion],
      languages: 'English, Sesotho',
      isVerified: 1,
    },
    {
      id: 9002,
      firstName: 'Daniel',
      lastName: 'Jacobs',
      displayName: null,
      slug: 'preview-daniel-jacobs',
      bio: 'Townhouses, security estates and residential sales around Centurion.',
      profileImage: null,
      previewPortrait: null,
      role: 'agent',
      focus: 'sales',
      specialization: 'Security Estates, Residential Sales',
      propertyTypes: 'Townhouses, Houses',
      yearsExperience: 2,
      areasServed: [centurion],
      languages: 'English, Afrikaans',
      isVerified: 1,
    },
    {
      id: 9003,
      firstName: 'Naledi',
      lastName: 'Dlamini',
      displayName: null,
      slug: 'preview-naledi-dlamini',
      bio: 'Sectional-title specialist in Bryanston and surrounds. Bodies corporate, levies and resale explained plainly.',
      profileImage: null,
      previewPortrait: 1,
      role: 'principal_agent',
      focus: 'both',
      specialization: 'Sectional Title, Residential Sales',
      propertyTypes: 'Apartments, Townhouses',
      yearsExperience: 12,
      areasServed: [bryanston],
      languages: 'English, isiZulu',
      isVerified: 1,
    },
    {
      id: 9004,
      firstName: 'Pieter',
      lastName: 'van der Merwe',
      displayName: null,
      slug: 'preview-pieter-van-der-merwe',
      bio: 'Upmarket homes and security estates. Quiet, careful negotiation for buyers and sellers who value discretion.',
      profileImage: '/properties/preview-professionals/agent-pieter-sample.jpg',
      previewPortrait: null,
      role: 'agent',
      focus: 'sales',
      specialization: 'Luxury, Security Estates',
      propertyTypes: 'Houses',
      yearsExperience: 15,
      areasServed: [centurion, bryanston],
      languages: 'English, Afrikaans',
      isVerified: 1,
    },
    {
      id: 9005,
      firstName: 'Aisha',
      lastName: 'Patel',
      displayName: null,
      slug: 'preview-aisha-patel',
      bio: 'Student accommodation and first rentals around Centurion, with parents kept in the loop every step.',
      profileImage: null,
      previewPortrait: 3,
      role: 'agent',
      focus: 'rentals',
      specialization: 'Student Accommodation, Rentals',
      propertyTypes: 'Apartments',
      yearsExperience: 1,
      areasServed: [centurion],
      languages: 'English, Hindi',
      isVerified: 0,
    },
    {
      id: 9006,
      firstName: 'Johan',
      lastName: 'Botha',
      displayName: null,
      slug: 'preview-johan-botha',
      bio: 'New developments and off-plan purchases — occupation dates, snagging and transfer made predictable.',
      profileImage: null,
      previewPortrait: 4,
      role: 'broker',
      focus: 'both',
      specialization: 'New Developments, First-Time Buyers',
      propertyTypes: 'Houses, Apartments',
      yearsExperience: 5,
      areasServed: [bryanston],
      languages: 'English, Afrikaans',
      isVerified: 1,
    },
  ];
}

const SYNTHETIC_PORTRAITS = [
  {
    bg1: '#DCEFFE',
    bg2: '#B9D9F5',
    skin: '#8D5A3B',
    hair: '#2B1B12',
    top: '#0F4C75',
    style: 'bun',
  },
  {
    bg1: '#FDEBD7',
    bg2: '#F5D3AC',
    skin: '#6B4226',
    hair: '#17100B',
    top: '#7A3B12',
    style: 'curly',
  },
  {
    bg1: '#E4F2E4',
    bg2: '#BFE0C2',
    skin: '#F1C27D',
    hair: '#5B4632',
    top: '#2F5D3A',
    style: 'short',
  },
  {
    bg1: '#F3E8FD',
    bg2: '#DCC3F7',
    skin: '#C68642',
    hair: '#241611',
    top: '#5B3A8E',
    style: 'long',
  },
  {
    bg1: '#DFF3F6',
    bg2: '#AEDDE6',
    skin: '#E8B48C',
    hair: '#3A2A1A',
    top: '#155E6B',
    style: 'short',
  },
] as const;

/**
 * Flat synthetic illustration used only for clearly-labelled dev-preview
 * profiles. Real agents always use their own approved profile photograph
 * when one exists; this never impersonates a real person.
 */
function SyntheticPortrait({ kind }: { kind: number }) {
  const gradientId = useId();
  const palette = SYNTHETIC_PORTRAITS[kind % SYNTHETIC_PORTRAITS.length];
  return (
    <svg
      viewBox="0 0 400 300"
      preserveAspectRatio="xMidYMid slice"
      className="h-full w-full"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={palette.bg1} />
          <stop offset="100%" stopColor={palette.bg2} />
        </linearGradient>
      </defs>
      <rect width="400" height="300" fill={`url(#${gradientId})`} />
      <circle cx="330" cy="52" r="66" fill="#ffffff" opacity="0.35" />
      <circle cx="54" cy="238" r="44" fill="#ffffff" opacity="0.3" />
      <path d="M52 300c38-72 104-104 148-104s110 32 148 104Z" fill={palette.top} />
      <rect x="184" y="158" width="32" height="48" rx="10" fill={palette.skin} opacity="0.85" />
      <circle cx="200" cy="118" r="60" fill={palette.skin} />
      {palette.style === 'short' && (
        <path
          d="M139 116a61 61 0 0 1 122 0v-8c-20-26-42-34-61-34s-41 8-61 34Z"
          fill={palette.hair}
        />
      )}
      {palette.style === 'bun' && (
        <>
          <circle cx="200" cy="50" r="21" fill={palette.hair} />
          <path
            d="M139 118a61 61 0 0 1 122 0v-10c-18-28-40-36-61-36s-43 8-61 36Z"
            fill={palette.hair}
          />
        </>
      )}
      {palette.style === 'long' && (
        <>
          <rect x="132" y="104" width="30" height="140" rx="15" fill={palette.hair} />
          <rect x="238" y="104" width="30" height="140" rx="15" fill={palette.hair} />
          <path
            d="M138 118a62 62 0 0 1 124 0v-12c-16-30-38-40-62-40s-46 10-62 40Z"
            fill={palette.hair}
          />
        </>
      )}
      {palette.style === 'curly' && (
        <>
          <circle cx="158" cy="84" r="22" fill={palette.hair} />
          <circle cx="186" cy="66" r="24" fill={palette.hair} />
          <circle cx="216" cy="66" r="24" fill={palette.hair} />
          <circle cx="244" cy="86" r="21" fill={palette.hair} />
          <circle cx="200" cy="80" r="26" fill={palette.hair} />
        </>
      )}
      <path
        d="M180 140a24 24 0 0 0 40 0"
        fill="none"
        stroke="#00000055"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function AgentPortrait({ agent, name }: { agent: DirectoryAgent; name: string }) {
  const initials = `${agent.firstName?.charAt(0) || ''}${agent.lastName?.charAt(0) || ''}`;
  if (agent.profileImage) {
    return (
      <img
        src={agent.profileImage}
        alt={`Portrait of ${name}`}
        className="h-full w-full object-cover"
      />
    );
  }
  if (typeof agent.previewPortrait === 'number') {
    return <SyntheticPortrait kind={agent.previewPortrait} />;
  }
  return (
    <div
      aria-hidden="true"
      className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#0F4C75] to-[#3282B8] text-4xl font-bold text-white"
    >
      {initials || '?'}
    </div>
  );
}

function HeroPhotoPanel({ className = '' }: { className?: string }) {
  return (
    <div className={`overflow-hidden ${className}`} aria-hidden="true">
      <img
        src="/assets/agent-discovery-hero.webp"
        alt=""
        width={777}
        height={875}
        fetchPriority="high"
        className="absolute inset-0 h-full w-full object-cover object-[60%_center]"
      />
    </div>
  );
}

function focusPillLabel(focus: DirectoryAgent['focus']): string | null {
  if (focus === 'sales') return 'Sales';
  if (focus === 'rentals') return 'Rentals';
  if (focus === 'both') return 'Sales & rentals';
  return null;
}

function FocusPill({ agent }: { agent: DirectoryAgent }) {
  const label = focusPillLabel(agent.focus);
  if (!label) return null;
  return (
    <span className="absolute left-3 top-3 rounded-full bg-white/95 px-3 py-1 text-[11px] font-bold text-slate-800 shadow-sm">
      {label}
    </span>
  );
}

function isVerifiedAgent(agent: DirectoryAgent): boolean {
  return SHOW_VERIFIED_CLAIMS && (agent.isVerified === true || Number(agent.isVerified) === 1);
}

function AgentActions({
  agent,
  leadIntent,
  context,
  layout,
}: {
  agent: DirectoryAgent;
  leadIntent: AgentJourneyIntent | null;
  context: { placeLabel?: string | null; specialization?: string | null };
  layout: 'landing' | 'results';
}) {
  const profileHref = `/agents/${agent.slug}`;
  const contactHref = agentContactHref(agent.slug, leadIntent, context);
  const base =
    'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75] focus-visible:outline-offset-2';
  const contact = (
    <a
      key="contact"
      href={contactHref}
      data-testid="agent-contact-link"
      className={`${base} bg-[#0B5FA5] text-white hover:bg-[#0F4C75] ${layout === 'landing' ? 'flex-1' : 'w-full'}`}
    >
      <MessageCircle className="h-4 w-4" aria-hidden="true" />
      Contact agent
    </a>
  );
  const view = (
    <Link
      key="view"
      href={profileHref}
      data-testid="agent-profile-link"
      className={`${base} border border-slate-300 bg-white text-slate-800 hover:border-[#0F4C75] hover:text-[#0F4C75] ${layout === 'landing' ? 'flex-1' : 'w-full'}`}
    >
      View profile
    </Link>
  );
  return layout === 'landing' ? (
    <div className="flex gap-2">
      {view}
      {contact}
    </div>
  ) : (
    <div className="flex flex-col gap-2 md:w-44 md:shrink-0">
      {contact}
      {view}
    </div>
  );
}

type CardContext = { placeLabel?: string | null; specialization?: string | null };

function shortAreaLabel(label: string): string {
  return label.split(',')[0]?.trim() || label;
}

function PortraitCard({
  agent,
  leadIntent,
  context,
}: {
  agent: DirectoryAgent;
  leadIntent: AgentJourneyIntent | null;
  context: CardContext;
}) {
  const name = agentDisplayName(agent);
  const specializations = parseDelimitedList(agent.specialization);
  const areas = Array.isArray(agent.areasServed) ? agent.areasServed : [];
  const roleLabel =
    (agent.role && (ROLE_LABELS[agent.role] || agent.role.replace(/_/g, ' '))) || '';
  const contactHref = agentContactHref(agent.slug, leadIntent, context);
  const buttonBase =
    'inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] focus-visible:outline-offset-2';
  return (
    <article
      data-testid="agent-card"
      className="flex h-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md"
    >
      <div className="relative w-[84px] shrink-0 self-stretch overflow-hidden bg-slate-100">
        <AgentPortrait agent={agent} name={name} />
        {isVerifiedAgent(agent) && (
          <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-green-600 text-white shadow-sm">
            <Check className="h-3 w-3" aria-hidden="true" />
            <span className="sr-only">Verified profile</span>
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col p-3">
        <h3 className="truncate text-[15px] font-bold leading-snug text-slate-900">{name}</h3>
        {roleLabel && <p className="truncate text-xs leading-5 text-slate-500">{roleLabel}</p>}
        {areas[0] && (
          <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-slate-600">
            <MapPin className="h-3 w-3 shrink-0 text-[#005CA8]" aria-hidden="true" />
            <span className="truncate">{shortAreaLabel(areas[0].label)}</span>
          </p>
        )}
        {specializations[0] && (
          <p className="mt-0.5 truncate text-xs font-medium text-[#005CA8]">{specializations[0]}</p>
        )}
        <div className="mt-auto flex gap-1.5 pt-2.5">
          <Link
            href={`/agents/${agent.slug}`}
            data-testid="agent-profile-link"
            className={`${buttonBase} border border-slate-300 bg-white text-slate-800 hover:border-[#005CA8] hover:text-[#005CA8]`}
          >
            View profile
          </Link>
          <a
            href={contactHref}
            data-testid="agent-contact-link"
            className={`${buttonBase} bg-[#005CA8] text-white hover:bg-[#004780]`}
          >
            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
            Contact
          </a>
        </div>
      </div>
    </article>
  );
}

function ResultCard({
  agent,
  leadIntent,
  context,
}: {
  agent: DirectoryAgent;
  leadIntent: AgentJourneyIntent | null;
  context: CardContext;
}) {
  const name = agentDisplayName(agent);
  const specializations = parseDelimitedList(agent.specialization);
  const propertyTypes = parseDelimitedList(agent.propertyTypes);
  const languages = parseDelimitedList(agent.languages);
  const areas = Array.isArray(agent.areasServed) ? agent.areasServed : [];
  const roleLabel =
    (agent.role && (ROLE_LABELS[agent.role] || agent.role.replace(/_/g, ' '))) || '';
  const metaParts = [
    languages.length ? languages.slice(0, 3).join(' · ') : null,
    typeof agent.yearsExperience === 'number' && agent.yearsExperience > 0
      ? `${agent.yearsExperience} yrs declared experience`
      : null,
  ].filter(Boolean);
  return (
    <article
      data-testid="agent-result-card"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md sm:p-5"
    >
      <div className="flex flex-col gap-5 sm:flex-row">
        <div className="relative h-48 w-full shrink-0 overflow-hidden rounded-xl bg-slate-100 sm:h-44 sm:w-52">
          <AgentPortrait agent={agent} name={name} />
          <FocusPill agent={agent} />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-xl font-bold leading-snug text-slate-900">{name}</h3>
          {roleLabel && <p className="mt-0.5 text-sm text-slate-600">{roleLabel}</p>}
          {isVerifiedAgent(agent) && (
            <p className="mt-1.5 flex items-center gap-1 text-[13px] font-semibold text-green-700">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Verified profile
            </p>
          )}
          {areas[0] && (
            <p className="mt-1.5 flex items-start gap-1.5 text-sm text-slate-600">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#2774AE]" aria-hidden="true" />
              <span className="line-clamp-1">{areas[0].label}</span>
            </p>
          )}
          {specializations.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5" data-testid="agent-specializations">
              {specializations.slice(0, 3).map(spec => (
                <Badge key={spec} variant="secondary" className="text-xs">
                  {spec}
                </Badge>
              ))}
            </div>
          )}
          {agent.bio && (
            <p className="mt-2.5 line-clamp-2 text-sm leading-6 text-slate-600">{agent.bio}</p>
          )}
          <div className="mt-2.5 space-y-1 text-sm text-slate-500">
            {propertyTypes.length > 0 && <p>{propertyTypes.slice(0, 3).join(' · ')}</p>}
            {metaParts.length > 0 && <p>{metaParts.join(' · ')}</p>}
          </div>
        </div>
        <div className="shrink-0 sm:self-center">
          <AgentActions agent={agent} leadIntent={leadIntent} context={context} layout="results" />
        </div>
      </div>
    </article>
  );
}

/**
 * Real property photography for specialisation entry points, from the
 * existing optimised category image set in client/public/images/categories.
 * Keyword-mapped to the closest honest category photo; every tile still
 * filters by the agent's actual declared specialisation facet.
 */
function specImageForLabel(label: string): string {
  const text = label.toLowerCase();
  if (/development|new home|off-plan/.test(text)) return '/properties/40O7UI0lbxUn.jpg';
  if (/commercial|office|industrial/.test(text)) return '/images/categories/offices-480.webp';
  if (/retail|shop/.test(text)) return '/images/categories/shops-480.webp';
  if (/land|plot|farm/.test(text)) return '/images/categories/plots-and-land-480.webp';
  if (/student/.test(text)) return '/properties/35t5znQJ1v9V.jpg';
  if (/rental/.test(text)) return '/images/categories/apartments-320.webp';
  if (/shared living/.test(text)) return '/images/categories/cluster-homes-320.webp';
  if (/security estate/.test(text)) return '/images/categories/townhouses-480.webp';
  if (/townhouse/.test(text)) return '/images/categories/townhouses-320.webp';
  if (/apartment|sectional|flat/.test(text)) return '/images/categories/apartments-320.webp';
  if (/cluster/.test(text)) return '/images/categories/cluster-homes-320.webp';
  if (/first-time|affordable/.test(text)) return '/images/categories/cluster-homes-320.webp';
  if (/luxury|premium|upmarket/.test(text)) return '/images/categories/houses-480.webp';
  return '/images/categories/houses-320.webp';
}

const CITY_GUIDE_SLUGS = new Set([
  'alberton',
  'benoni',
  'bloemfontein',
  'boksburg',
  'cape-town',
  'centurion',
  'durban',
  'gqeberha',
  'johannesburg',
  'kempton-park',
  'kimberley',
  'mahikeng',
  'mbombela',
  'midrand',
  'polokwane',
  'pretoria',
  'randburg',
  'roodepoort',
  'sandton',
  'soweto',
  'stellenbosch',
  'umhlanga',
]);

function cityGuideImageForLabel(shortLabel: string): string | null {
  const slug = shortLabel
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return CITY_GUIDE_SLUGS.has(slug) ? `/images/city-guides-v1/${slug}-480.webp` : null;
}

const PREVIEW_INSIGHTS = [
  {
    eyebrow: 'Centurion · Buying',
    area: 'Centurion',
    title: 'What first-time buyers should know about Amberfield',
    excerpt:
      'Consider your commuting needs, monthly levies and the long-term costs of estate living.',
    authorName: 'Thandi Mokoena',
    authorSpec: 'Residential property',
    agentSlug: 'preview-thandi-mokoena',
    image: '/images/city-guides-v1/centurion-480.webp',
  },
  {
    eyebrow: 'Bryanston · Property market',
    area: 'Bryanston',
    title: 'What to consider when buying a sectional-title home',
    excerpt:
      'Understanding body corporate management, maintenance plans and monthly ownership costs.',
    authorName: 'Naledi Dlamini',
    authorSpec: 'Sectional-title property',
    agentSlug: 'preview-naledi-dlamini',
    image: '/images/city-guides-v1/johannesburg-480.webp',
  },
  {
    eyebrow: 'Pretoria East · Developments',
    area: 'Pretoria',
    title: 'Buying off-plan: what questions should you ask?',
    excerpt:
      'A closer look at completion dates, specifications and what is included in your purchase.',
    authorName: 'Johan Botha',
    authorSpec: 'New developments',
    agentSlug: 'preview-johan-botha',
    image: '/images/city-guides-v1/pretoria-480.webp',
  },
  {
    eyebrow: 'Centurion · Rentals',
    area: 'Centurion',
    title: 'Understanding the true cost of renting an apartment',
    excerpt: 'What tenants should consider beyond the advertised monthly rental amount.',
    authorName: 'Aisha Patel',
    authorSpec: 'Rental property',
    agentSlug: 'preview-aisha-patel',
    image: '/images/city-guides-v1/centurion-480.webp',
  },
] as const;

const previewStories = [
  {
    authorName: 'Johan Botha',
    area: 'Centurion',
    title: 'Helping first-time buyers in Centurion',
    excerpt: 'How I guide buyers through their first home purchase with confidence.',
    agentSlug: 'preview-johan-botha',
  },
  {
    authorName: 'Aisha Patel',
    area: 'Bryanston',
    title: 'From rental specialist to trusted local guide',
    excerpt: 'Why rentals are more than leases — they’re about people and places.',
    agentSlug: 'preview-aisha-patel',
  },
  {
    authorName: 'Pieter van der Merwe',
    area: 'Pretoria',
    title: 'Why local knowledge matters in Pretoria',
    excerpt: 'Market insights, growth areas and helping clients make informed moves.',
    agentSlug: 'preview-pieter-van-der-merwe',
  },
  {
    authorName: 'Naledi Dlamini',
    area: 'Sandton',
    title: 'A people-first approach to property',
    excerpt: 'Building long-term relationships and getting the right results.',
    agentSlug: 'preview-naledi-dlamini',
  },
] as const;

export default function Agents() {
  const rawSearch = useSearch();
  const [, navigate] = useLocation();
  // Initialise once from the URL so shared/back-linked searches restore
  // exactly; subsequent changes are written back below.
  const [initialQuery] = useState(() => parseAgentDiscoveryQuery(rawSearch));
  const [searchQuery, setSearchQuery] = useState(initialQuery.query);
  const [serviceIntent, setServiceIntent] = useState<AgentServiceIntent>(
    initialQuery.serviceIntent,
  );
  const [selectedSpecialization, setSelectedSpecialization] = useState<string | null>(
    initialQuery.specialization,
  );
  const [selectedLanguage, setSelectedLanguage] = useState<string | null>(initialQuery.language);
  const [sort, setSort] = useState<ResultsSort>(initialQuery.sort);
  const [journeyIntent, setJourneyIntent] = useState<AgentJourneyIntent | null>(
    initialQuery.intent,
  );
  const [previewApplied, setPreviewApplied] = useState(initialQuery.isFocused);
  const [viewAll, setViewAll] = useState(initialQuery.isFullResults);
  const [showFullFinder, setShowFullFinder] = useState(false);
  const discoveryRef = useRef<HTMLElement | null>(null);
  const lastUrlRef = useRef(rawSearch);
  const [selectedPlace, setSelectedPlace] = useState<CanonicalPlaceSelection | null>(null);
  const [placeCleared, setPlaceCleared] = useState(false);
  const [placeExplicitlySelected, setPlaceExplicitlySelected] = useState(
    () => initialQuery.isFocused && initialQuery.canonicalPlaceId !== null,
  );
  const [landingTab, setLandingTab] = useState<LandingTab>('all');
  const [showNameSearch, setShowNameSearch] = useState(false);
  const [insightAreaFilter, setInsightAreaFilter] = useState('All areas');
  const [specsExpanded, setSpecsExpanded] = useState(false);
  const [areasExpanded, setAreasExpanded] = useState(false);

  // Consumer discovery carries the searched area into this directory. The
  // server resolves exact coverage through Place Authority and commercial
  // eligibility, so agents shown here can actually receive the enquiry.
  const requestedPlaceId = useMemo(() => {
    const value = new URLSearchParams(rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch)
      .get('canonicalPlaceId')
      ?.trim();
    return value && isCanonicalPlaceId(value) ? value : undefined;
  }, [rawSearch]);

  const previewState = useMemo(() => parseAgentsPreviewState(rawSearch), [rawSearch]);
  const isLive = previewState === 'live';
  const agentsQuery = trpc.agent.list.useQuery(undefined, { enabled: isLive });
  const agents = useMemo<DirectoryAgent[]>(() => {
    if (import.meta.env.DEV && previewState === 'populated') return previewAgents();
    if (import.meta.env.DEV && previewState === 'sparse') return previewAgents().slice(0, 2);
    if (previewState === 'empty') return [];
    return (agentsQuery.data ?? []) as unknown as DirectoryAgent[];
  }, [previewState, agentsQuery.data]);
  const directoryLoading = isLive && agentsQuery.isLoading;
  const directoryError = isLive && agentsQuery.isError;

  // An inbound canonical place (e.g. from the homepage journey) selects the
  // area until the visitor picks or clears one in the finder.
  const effectivePlace = useMemo<CanonicalPlaceSelection | null>(() => {
    if (selectedPlace) return selectedPlace;
    if (placeCleared || !requestedPlaceId) return null;
    const covered = agents.find(agent =>
      (agent.areasServed ?? []).some(area => area.canonicalPlaceId === requestedPlaceId),
    );
    const label =
      covered?.areasServed
        ?.find(area => area.canonicalPlaceId === requestedPlaceId)
        ?.label.split(',')[0]
        ?.trim() || 'Selected area';
    return {
      canonicalPlaceId: requestedPlaceId,
      label,
      placeType: 'locality',
      scope: 'locality',
      administrativeContext: null,
    };
  }, [selectedPlace, placeCleared, requestedPlaceId, agents]);

  const effectivePlaceId = effectivePlace?.canonicalPlaceId ?? null;
  // Inbound place drives the serving rail only; an explicitly picked place
  // also filters the focused results grid (exact canonical coverage).
  const gridPlaceId = placeExplicitlySelected ? effectivePlaceId : null;

  const servingQuery = trpc.monetization.getRecommendedAgents.useQuery(
    { canonicalPlaceId: effectivePlaceId ?? '' },
    { enabled: isLive && Boolean(effectivePlaceId), retry: false, staleTime: 300_000 },
  );

  const facets = useMemo(() => collectSpecializationFacets(agents), [agents]);
  const areaFacets = useMemo(() => collectAreaFacets(agents), [agents]);
  const languageFacets = useMemo(() => collectLanguageFacets(agents), [agents]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
    serviceIntent !== 'all' ||
    selectedSpecialization ||
    gridPlaceId ||
    selectedLanguage,
  );
  const resultsMode = viewAll;
  const isContextual = previewApplied && hasActiveFilters;

  // Keep the URL shareable/back-safe: serialise canonical query state
  // (debounced for typing), preserving the dev preview param.
  useEffect(() => {
    const timer = setTimeout(() => {
      const target = buildAgentDiscoveryQuery({
        canonicalPlaceId: effectivePlaceId,
        intent: journeyIntent,
        serviceIntent,
        specialization: selectedSpecialization,
        query: searchQuery,
        language: selectedLanguage,
        sort,
        isFocused: resultsMode,
        preserveParams: previewState !== 'live' ? [['preview', previewState]] : [],
      });
      const currentParsed = parseAgentDiscoveryQuery(rawSearch);
      const current = buildAgentDiscoveryQuery({
        ...currentParsed,
        canonicalPlaceId: currentParsed.canonicalPlaceId,
        preserveParams: previewState !== 'live' ? [['preview', previewState]] : [],
      });
      if (target !== current) {
        lastUrlRef.current = target ? `?${target}` : '';
        navigate(`/agents${target ? `?${target}` : ''}`, { replace: true });
      }
    }, 300);
    return () => clearTimeout(timer);
    // rawSearch intentionally read for normalisation on each write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    effectivePlaceId,
    journeyIntent,
    serviceIntent,
    selectedSpecialization,
    searchQuery,
    selectedLanguage,
    sort,
    resultsMode,
    previewState,
    navigate,
  ]);

  // Browser back/forward or a pasted shared link: when the URL changes
  // other than by our own write-back, re-apply it to component state.
  useEffect(() => {
    const normalize = (value: string) => (value.startsWith('?') ? value.slice(1) : value);
    if (normalize(rawSearch) === normalize(lastUrlRef.current)) return;
    lastUrlRef.current = rawSearch;
    const parsed = parseAgentDiscoveryQuery(rawSearch);
    setSearchQuery(parsed.query);
    setServiceIntent(parsed.serviceIntent);
    setSelectedSpecialization(parsed.specialization);
    setSelectedLanguage(parsed.language);
    setSort(parsed.sort);
    setJourneyIntent(parsed.intent);
    setPreviewApplied(parsed.isFocused);
    setViewAll(parsed.isFullResults);
    setShowFullFinder(false);
    setSelectedPlace(null);
    setPlaceCleared(false);
    setPlaceExplicitlySelected(parsed.isFocused && parsed.canonicalPlaceId !== null);
  }, [rawSearch]);

  const filteredAgents = useMemo(() => {
    const query = searchQuery.trim();
    return agents.filter(
      agent =>
        (!query || matchesAgentSearch(agent, query)) &&
        matchesServiceIntent(agent, serviceIntent) &&
        matchesSpecialization(agent, selectedSpecialization) &&
        matchesPlace(agent, gridPlaceId) &&
        matchesLanguage(agent, selectedLanguage),
    );
  }, [agents, searchQuery, serviceIntent, selectedSpecialization, gridPlaceId, selectedLanguage]);

  const displayedResults = useMemo(
    () => sortAgentsForResults(filteredAgents, sort, todaySeed()),
    [filteredAgents, sort],
  );

  const landingAgents = useMemo(() => {
    if (landingTab === 'all') return landingDiscoverySet(agents, todaySeed(), 4);
    return rotateAgentsFairly(agents, todaySeed())
      .filter(agent => matchesLandingTab(agent, landingTab))
      .slice(0, 4);
  }, [agents, landingTab]);

  const leadIntent: AgentJourneyIntent | null =
    journeyIntent ??
    (serviceIntent === 'buy_or_sell' ? 'buy' : serviceIntent === 'rent_or_let' ? 'rent' : null);

  const cardContext: CardContext = {
    placeLabel: effectivePlace?.label ?? null,
    specialization: selectedSpecialization,
  };

  const scrollToTop = () => {
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      // Non-browser/test environments: mode change is enough.
    }
  };

  const scrollToDiscovery = () => {
    try {
      discoveryRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    } catch {
      // Non-browser/test environments: mode change is enough.
    }
  };

  const applyJourney = (journey: AgentJourneyIntent) => {
    const filter = resolveJourneyFilter(journey, facets);
    setServiceIntent(filter.serviceIntent);
    setSelectedSpecialization(filter.specialization);
    if (filter.searchTerm) setSearchQuery(filter.searchTerm);
    setJourneyIntent(journey);
    setPreviewApplied(true);
  };

  const clearFilters = () => {
    setSearchQuery('');
    setServiceIntent('all');
    setSelectedSpecialization(null);
    setSelectedLanguage(null);
    setSort('relevant');
    setSelectedPlace(null);
    setPlaceCleared(true);
    setPlaceExplicitlySelected(false);
    setJourneyIntent(null);
    setPreviewApplied(false);
    setViewAll(false);
    setShowFullFinder(false);
  };

  const backToDiscovery = () => {
    setViewAll(false);
    setTimeout(() => scrollToDiscovery(), 60);
  };

  const handlePlaceChange = (place: CanonicalPlaceSelection | null, activatePreview = false) => {
    setSelectedPlace(place);
    setPlaceCleared(place === null);
    if (place === null) {
      setPlaceExplicitlySelected(false);
      return;
    }
    if (viewAll) {
      setPlaceExplicitlySelected(true);
      return;
    }
    if (activatePreview) {
      setPlaceExplicitlySelected(true);
      setPreviewApplied(true);
    }
    // Finder picks on the landing page stay pending until Find agents
    // submits, so the contextual preview only follows an explicit search.
  };

  const selectAreaFacet = (canonicalPlaceId: string, label: string) => {
    handlePlaceChange(
      {
        canonicalPlaceId,
        label,
        placeType: 'locality',
        scope: 'locality',
        administrativeContext: null,
      },
      true,
    );
    scrollToDiscovery();
  };

  const handleJourneySelect = (journey: AgentJourneyIntent | null) => {
    setJourneyIntent(journey);
    if (journey && resultsMode) applyJourney(journey);
  };

  const selectServiceIntent = (intent: AgentServiceIntent) => {
    setServiceIntent(intent);
    setJourneyIntent(null);
  };

  const resultsTitle = useMemo(() => {
    const place = gridPlaceId ? effectivePlace?.label : null;
    const intentTitle = (withPlace: string, withoutPlace: string) =>
      place ? `${withPlace} in ${place}` : withoutPlace;
    if (journeyIntent === 'sell')
      return intentTitle(
        'Find an agent to help you sell your property',
        'Find an agent to help you sell your property',
      );
    if (journeyIntent === 'buy')
      return intentTitle(
        'Find an agent to help you buy a property',
        'Find an agent to help you buy a property',
      );
    if (journeyIntent === 'rent')
      return intentTitle(
        'Find an agent to help you find a rental',
        'Find an agent to help you find a rental',
      );
    if (journeyIntent === 'let')
      return intentTitle(
        'Find an agent to help you let your property',
        'Find an agent to help you let your property',
      );
    if (journeyIntent === 'developments')
      return intentTitle(
        'Find an agent for new developments',
        'Find an agent for new developments',
      );
    if (journeyIntent === 'investment')
      return intentTitle(
        'Find an agent for property investment',
        'Find an agent for property investment',
      );
    if (place) return `Find property professionals in ${place}`;
    if (selectedSpecialization) return `Discover ${selectedSpecialization} specialists`;
    if (serviceIntent === 'buy_or_sell') return 'Agents who can help you buy or sell';
    if (serviceIntent === 'rent_or_let') return 'Agents who can help you rent or let';
    return 'Discover property professionals';
  }, [gridPlaceId, effectivePlace, journeyIntent, selectedSpecialization, serviceIntent]);

  const resultsSubtitle = useMemo(() => {
    switch (journeyIntent) {
      case 'sell':
        return 'Looking to sell? Find professionals matching your search.';
      case 'buy':
        return 'Looking to buy? Find professionals matching your search.';
      case 'rent':
        return 'Looking for a rental? Find professionals matching your search.';
      case 'let':
        return 'Letting your property? Find professionals matching your search.';
      case 'developments':
        return 'Interested in new developments? Find professionals matching your search.';
      case 'investment':
        return 'Exploring investment? Find professionals matching your search.';
      default:
        if (gridPlaceId && effectivePlace)
          return `Professionals serving ${effectivePlace.label} — coverage is matched to this exact area.`;
        if (selectedSpecialization)
          return `Agents who declare ${selectedSpecialization} expertise.`;
        return 'Find professionals matching your search.';
    }
  }, [journeyIntent, gridPlaceId, effectivePlace, selectedSpecialization]);

  const contextLine = useMemo(
    () =>
      [
        effectivePlace?.label ?? null,
        journeyIntent
          ? (JOURNEY_SELECT_OPTIONS.find(option => option.value === journeyIntent)?.label ?? null)
          : serviceIntent !== 'all'
            ? SERVICE_INTENTS.find(intent => intent.value === serviceIntent)?.label
            : null,
        selectedSpecialization,
        selectedLanguage,
      ]
        .filter(Boolean)
        .join(' · '),
    [effectivePlace, journeyIntent, serviceIntent, selectedSpecialization, selectedLanguage],
  );

  const featuredGuides = useMemo(() => {
    const selectedSlug = effectivePlace
      ? effectivePlace.label
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
      : null;
    const prioritised = selectedSlug
      ? CITY_GUIDES.filter(guide => guide.slug === selectedSlug)
      : [];
    const popular = POPULAR_CITY_SLUGS.flatMap(
      slug => CITY_GUIDES.find(guide => guide.slug === slug) ?? [],
    );
    const seen = new Set<string>();
    return [...prioritised, ...popular]
      .filter(guide => {
        if (seen.has(guide.slug)) return false;
        seen.add(guide.slug);
        return true;
      })
      .slice(0, 5);
  }, [effectivePlace]);

  const insightAreas = useMemo(
    () => Array.from(new Set(PREVIEW_INSIGHTS.map(insight => insight.area))),
    [],
  );
  const visibleInsights = useMemo(() => {
    const filtered =
      insightAreaFilter === 'All areas'
        ? PREVIEW_INSIGHTS
        : PREVIEW_INSIGHTS.filter(insight => insight.area === insightAreaFilter);
    if (!effectivePlace) return filtered;
    const label = effectivePlace.label.toLowerCase();
    return [...filtered].sort((a, b) =>
      a.area.toLowerCase().includes(label) || label.includes(a.area.toLowerCase())
        ? -1
        : b.area.toLowerCase().includes(label) || label.includes(b.area.toLowerCase())
          ? 1
          : 0,
    );
  }, [insightAreaFilter, effectivePlace]);

  const servingSection = isLive && effectivePlaceId && (
    <section aria-labelledby="agents-serving-area" className="mb-10">
      <h2 id="agents-serving-area" className="mb-1 text-2xl font-bold text-slate-900">
        Agents serving this area
      </h2>
      <p className="mb-4 text-sm text-slate-600">
        {servingQuery.isLoading
          ? 'Checking reviewed coverage…'
          : servingQuery.isError
            ? 'Coverage could not be checked right now.'
            : servingQuery.data?.length
              ? 'These approved agents have reviewed coverage in the area you searched.'
              : 'No approved agent currently lists this exact area. Browse the directory below.'}
      </p>
      {!!servingQuery.data?.length && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {servingQuery.data.map(agent => (
            <Link key={agent.id} href={`/agents/${agent.slug}`} data-testid="agent-serving-card">
              <Card className="h-full cursor-pointer transition-shadow hover:shadow-lg">
                <CardContent className="flex items-center gap-4 p-6">
                  {agent.profileImage ? (
                    <img
                      src={agent.profileImage}
                      alt={`${agent.firstName ?? ''} ${agent.lastName ?? ''}`.trim() || 'Agent'}
                      className="h-14 w-14 shrink-0 rounded-full border border-border object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-muted">
                      <Building2 className="h-7 w-7 text-muted-foreground" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-semibold">
                      {`${agent.firstName ?? ''} ${agent.lastName ?? ''}`.trim() || 'Agent'}
                    </p>
                    {agent.agencyName && (
                      <p className="truncate text-sm text-muted-foreground">{agent.agencyName}</p>
                    )}
                    {SHOW_VERIFIED_CLAIMS && agent.isVerified && (
                      <Badge variant="secondary" className="mt-1">
                        Verified
                      </Badge>
                    )}
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </section>
  );

  const previewBanner = !isLive && (
    <div
      role="status"
      className="mb-8 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      <strong>Development preview — sample agent profiles.</strong>
      <span>These are fictional professionals for design review, not real agents.</span>
      {(
        [
          ['live', 'Live'],
          ['populated', 'Populated'],
          ['sparse', 'Sparse'],
          ['empty', 'Empty'],
        ] as Array<[AgentsPreviewState, string]>
      ).map(([state, label]) => (
        <a
          key={state}
          href={state === 'live' ? '/agents' : `/agents?preview=${state}`}
          aria-current={previewState === state ? 'true' : undefined}
          className={`inline-flex min-h-[36px] items-center rounded-full px-3 text-xs font-bold ${
            previewState === state
              ? 'bg-amber-400 text-amber-950'
              : 'text-amber-900 hover:bg-amber-100'
          }`}
        >
          {label}
        </a>
      ))}
    </div>
  );

  const finderForm = (directoryLoading || agents.length > 0 || hasActiveFilters || resultsMode) && (
    <form
      className="w-full max-w-[640px] rounded-2xl border border-[#DCE6F0] bg-white p-5 shadow-[0_2px_16px_rgba(16,34,62,0.08)] sm:p-6"
      onSubmit={event => {
        event.preventDefault();
        if (journeyIntent) applyJourney(journeyIntent);
        else {
          if (selectedPlace) setPlaceExplicitlySelected(true);
          setPreviewApplied(true);
        }
        if (resultsMode) scrollToTop();
        else scrollToDiscovery();
      }}
    >
      <div className="space-y-4">
        <div className="grid items-center gap-2 sm:grid-cols-[208px_minmax(0,1fr)] sm:gap-4">
          <label
            htmlFor="agents-place-input"
            className="flex items-center gap-2.5 whitespace-nowrap text-sm font-semibold text-[#10223E]"
          >
            <MapPin className="h-5 w-5 shrink-0 text-[#005CA8]" aria-hidden="true" />
            Where are you looking?
          </label>
          <CanonicalPlaceSelector
            value={effectivePlace}
            onChange={handlePlaceChange}
            purpose="search"
            clearable
            inputId="agents-place-input"
            labelClassName="sr-only"
            label="Where are you looking?"
            placeholder="City, suburb or area"
            inputClassName="min-h-[44px] text-base md:text-sm"
          />
        </div>
        <div className="grid items-center gap-2 sm:grid-cols-[208px_minmax(0,1fr)] sm:gap-4">
          <span
            id="agents-intent-label"
            className="flex items-center gap-2.5 whitespace-nowrap text-sm font-semibold text-[#10223E]"
          >
            <Home className="h-5 w-5 shrink-0 text-[#005CA8]" aria-hidden="true" />I need help with
          </span>
          <div role="group" aria-labelledby="agents-intent-label" className="flex flex-wrap gap-2">
            {(
              [
                ['buy', 'Buy'],
                ['sell', 'Sell'],
                ['rent', 'Rent'],
                ['let', 'Let'],
                ['investment', 'Invest'],
              ] as Array<[AgentJourneyIntent, string]>
            ).map(([value, label]) => {
              const selected = journeyIntent === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleJourneySelect(selected ? null : value)}
                  className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full border px-3 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] focus-visible:outline-offset-2 ${
                    selected
                      ? 'border-[#005CA8] bg-[#005CA8] text-white'
                      : 'border-[#DCE6F0] bg-white text-[#10223E] hover:border-[#005CA8]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid items-center gap-2 sm:grid-cols-[208px_minmax(0,1fr)] sm:gap-4">
          <label
            htmlFor="agents-specialisation"
            className="flex items-center gap-2.5 whitespace-nowrap text-sm font-semibold text-[#10223E]"
          >
            <Tag className="h-5 w-5 shrink-0 text-[#005CA8]" aria-hidden="true" />
            Specialisation
          </label>
          <select
            id="agents-specialisation"
            value={selectedSpecialization ?? ''}
            onChange={event =>
              setSelectedSpecialization(event.target.value === '' ? null : event.target.value)
            }
            className="flex min-h-[44px] w-full rounded-lg border border-[#DCE6F0] bg-white px-3 py-2 text-base text-[#10223E] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] md:text-sm"
          >
            <option value="">Any specialisation</option>
            {selectedSpecialization &&
              !facets.some(facet => facet.label === selectedSpecialization) && (
                <option value={selectedSpecialization}>{selectedSpecialization}</option>
              )}
            {facets.map(facet => (
              <option key={facet.label} value={facet.label}>
                {facet.label}
              </option>
            ))}
          </select>
        </div>
        {(showNameSearch || resultsMode) && (
          <div className="grid items-center gap-2 sm:grid-cols-[208px_minmax(0,1fr)] sm:gap-4">
            <label
              htmlFor="agents-search"
              className="flex items-center gap-2.5 whitespace-nowrap text-sm font-semibold text-[#10223E]"
            >
              <Search className="h-5 w-5 shrink-0 text-[#005CA8]" aria-hidden="true" />
              Agent name
            </label>
            <Input
              id="agents-search"
              type="search"
              value={searchQuery}
              onChange={event => setSearchQuery(event.target.value)}
              placeholder="e.g. Bryanston, sectional title…"
              aria-label="Search agents"
              className="min-h-[44px] rounded-lg border-[#DCE6F0] text-base md:text-sm"
            />
          </div>
        )}
        <Button
          type="submit"
          className="min-h-[48px] w-full rounded-lg bg-[#005CA8] text-[15px] font-semibold hover:bg-[#004780]"
        >
          <Search className="mr-2 h-5 w-5" aria-hidden="true" />
          Find agents
        </Button>
      </div>
    </form>
  );

  return (
    <HomeLayout>
      <main className="flex-1 bg-white">
        {/* Hero + finder (finder stays mounted across modes so typing
            never loses focus when results mode activates) */}
        <section
          className={resultsMode ? 'bg-[#EDF5FC] py-6' : 'relative overflow-hidden bg-[#EDF5FC]'}
        >
          <div className="mx-auto max-w-[1280px] px-5 md:px-8">
            {resultsMode ? (
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={backToDiscovery}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#DCE6F0] bg-white px-4 text-sm font-semibold text-[#005CA8] transition hover:border-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Back to Discovery
                  </button>
                  <button
                    type="button"
                    aria-expanded={showFullFinder}
                    onClick={() => setShowFullFinder(open => !open)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 px-2 text-sm font-semibold text-[#005CA8] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                  >
                    <Search className="h-4 w-4" aria-hidden="true" />
                    {showFullFinder ? 'Hide search' : 'Edit search'}
                  </button>
                </div>
                <h1 className="text-2xl font-bold leading-[1.15] tracking-[-0.02em] text-[#10223E] md:text-3xl">
                  {resultsTitle}
                </h1>
                <p className="mb-4 mt-1.5 text-sm leading-6 text-[#475569]">{resultsSubtitle}</p>
                {showFullFinder && finderForm}
              </div>
            ) : (
              <div className="grid items-stretch gap-10 py-10 md:py-12 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-6 lg:py-0">
                <div className="flex flex-col justify-center py-0 lg:py-14">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#005CA8] md:text-[13px]">
                    Find your agent
                  </p>
                  <h1 className="mt-3 text-[28px] font-bold leading-[1.12] tracking-[-0.025em] text-[#10223E] sm:text-[32px] md:text-[36px] lg:text-[clamp(1.875rem,3.1vw,2.75rem)]">
                    Great property journeys start with the right people.
                  </h1>
                  <p className="mt-3 max-w-[540px] text-sm leading-[1.6] text-[#475569] md:text-base">
                    Find local property professionals by area and specialisation — experts to help
                    you buy, sell, rent, let or invest.
                  </p>
                  <div className="mt-6">{finderForm}</div>
                  {!resultsMode && (
                    <div className="mt-5 space-y-4">
                      {areaFacets.length > 0 && (
                        <p className="flex flex-wrap items-center gap-2 text-sm text-[#475569]">
                          <span className="font-medium">Explore areas:</span>
                          {areaFacets.slice(0, 4).map(facet => (
                            <button
                              key={facet.canonicalPlaceId}
                              type="button"
                              onClick={() => selectAreaFacet(facet.canonicalPlaceId, facet.label)}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCE6F0] bg-white px-3.5 text-[13px] font-medium text-[#10223E] transition hover:border-[#005CA8] hover:text-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                            >
                              <MapPin className="h-3.5 w-3.5 text-[#005CA8]" aria-hidden="true" />
                              {facet.label}
                            </button>
                          ))}
                          {!showNameSearch && (
                            <button
                              type="button"
                              onClick={() => setShowNameSearch(true)}
                              className="inline-flex min-h-[44px] items-center gap-1.5 px-2 text-sm font-semibold text-[#005CA8] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                            >
                              Search by agent name
                              <ArrowRight className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                        </p>
                      )}
                      <p>
                        <a
                          href="/advertise/sell/agents"
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#DCE6F0] bg-white/70 px-4 text-sm font-semibold text-[#10223E] transition hover:border-[#005CA8] hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] focus-visible:outline-offset-2"
                        >
                          <UserRound
                            className="h-[18px] w-[18px] text-[#005CA8]"
                            aria-hidden="true"
                          />
                          Are you an agent? Build your professional presence
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </a>
                      </p>
                    </div>
                  )}
                </div>
                <div aria-hidden="true" className="hidden lg:block" />
              </div>
            )}
            {!resultsMode && (
              <>
                <HeroPhotoPanel className="absolute inset-y-0 right-0 hidden w-[45%] lg:block" />
                <HeroPhotoPanel className="relative -mx-5 mt-8 h-64 overflow-hidden rounded-t-2xl min-[400px]:h-72 sm:mx-0 sm:rounded-2xl lg:hidden" />
              </>
            )}
          </div>
        </section>

        <div className="container py-10">
          {previewBanner}

          {directoryLoading ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {[...Array(8)].map((_, i) => (
                <Card key={i} className="animate-pulse">
                  <CardContent className="p-6">
                    <div className="mb-4 h-32 rounded bg-gray-200"></div>
                    <div className="mb-2 h-4 rounded bg-gray-200"></div>
                    <div className="h-4 w-2/3 rounded bg-gray-200"></div>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : directoryError ? (
            <div className="py-16 text-center">
              <Building2 className="mx-auto mb-4 h-16 w-16 text-muted-foreground" />
              <h3 className="mb-2 text-xl font-semibold">Something went wrong</h3>
              <p className="mb-6 text-muted-foreground">
                We could not load the agent directory right now. Please try again.
              </p>
              <Button variant="outline" onClick={() => void agentsQuery.refetch()}>
                Try again
              </Button>
            </div>
          ) : resultsMode ? (
            <div className="grid items-start gap-8 lg:grid-cols-[280px_1fr]">
              <aside
                aria-labelledby="refine-heading"
                className="rounded-2xl border border-slate-200 bg-white p-5 lg:sticky lg:top-24"
              >
                <h2 id="refine-heading" className="text-lg font-bold text-slate-900">
                  Refine your search
                </h2>
                <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
                  <div>
                    <label htmlFor="refine-language" className="mb-2 block text-sm font-medium">
                      Language
                    </label>
                    <select
                      id="refine-language"
                      value={selectedLanguage ?? ''}
                      onChange={event =>
                        setSelectedLanguage(event.target.value === '' ? null : event.target.value)
                      }
                      className="flex min-h-[44px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                    >
                      <option value="">Any language</option>
                      {languageFacets.map(facet => (
                        <option key={facet.label} value={facet.label}>
                          {facet.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="border-t border-slate-100 pt-4">
                    <h3 className="text-sm font-bold text-slate-900">Discovery order</h3>
                    <p className="mt-1 text-xs leading-5 text-slate-500">
                      Matching agents are rotated. Listing volume is not a ranking factor.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[#0F4C75] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                  >
                    Clear search
                  </button>
                </div>
              </aside>

              <div>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-2xl font-bold text-slate-900">
                      {displayedResults.length}{' '}
                      {displayedResults.length === 1 ? 'matching agent' : 'matching agents'}
                    </h2>
                    {contextLine && <p className="mt-0.5 text-sm text-slate-500">{contextLine}</p>}
                  </div>
                  <div>
                    <label htmlFor="agents-sort" className="sr-only">
                      Sort agents
                    </label>
                    <select
                      id="agents-sort"
                      value={sort}
                      onChange={event => setSort(event.target.value as ResultsSort)}
                      className="min-h-[44px] rounded-lg border border-input bg-white px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                    >
                      <option value="relevant">Relevant · rotated</option>
                      <option value="name">Name A–Z</option>
                      <option value="experienced">Most experienced</option>
                    </select>
                  </div>
                </div>

                {hasActiveFilters && (
                  <div
                    className="mt-3 flex flex-wrap items-center gap-2 text-sm"
                    aria-live="polite"
                  >
                    <span className="font-medium text-slate-600">Showing:</span>
                    {gridPlaceId && effectivePlace && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 font-medium text-[#0F4C75]">
                        {effectivePlace.label}
                        <button
                          type="button"
                          aria-label={`Remove ${effectivePlace.label} filter`}
                          onClick={() => handlePlaceChange(null)}
                          className="ml-1 inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                        >
                          ×
                        </button>
                      </span>
                    )}
                    {serviceIntent !== 'all' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 font-medium text-[#0F4C75]">
                        {SERVICE_INTENTS.find(intent => intent.value === serviceIntent)?.label}
                        <button
                          type="button"
                          aria-label="Remove service filter"
                          onClick={() => selectServiceIntent('all')}
                          className="ml-1 inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                        >
                          ×
                        </button>
                      </span>
                    )}
                    {selectedSpecialization && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 font-medium text-[#0F4C75]">
                        {selectedSpecialization}
                        <button
                          type="button"
                          aria-label={`Remove ${selectedSpecialization} filter`}
                          onClick={() => setSelectedSpecialization(null)}
                          className="ml-1 inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                        >
                          ×
                        </button>
                      </span>
                    )}
                    {selectedLanguage && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 font-medium text-[#0F4C75]">
                        {selectedLanguage}
                        <button
                          type="button"
                          aria-label={`Remove ${selectedLanguage} filter`}
                          onClick={() => setSelectedLanguage(null)}
                          className="ml-1 inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                        >
                          ×
                        </button>
                      </span>
                    )}
                    {searchQuery.trim() && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 font-medium text-[#0F4C75]">
                        “{searchQuery.trim()}”
                        <button
                          type="button"
                          aria-label="Remove search filter"
                          onClick={() => setSearchQuery('')}
                          className="ml-1 inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                        >
                          ×
                        </button>
                      </span>
                    )}
                  </div>
                )}

                <div className="mt-6">{servingSection}</div>

                {displayedResults.length > 0 ? (
                  <div className="mt-6 space-y-5">
                    {displayedResults.map(agent => (
                      <ResultCard
                        key={agent.id}
                        agent={agent}
                        leadIntent={leadIntent}
                        context={cardContext}
                      />
                    ))}
                  </div>
                ) : searchQuery.trim() &&
                  !gridPlaceId &&
                  serviceIntent === 'all' &&
                  !selectedSpecialization &&
                  !selectedLanguage ? (
                  <div className="py-12 text-center">
                    <Search className="mx-auto mb-4 h-16 w-16 text-muted-foreground" />
                    <h3 className="mb-2 text-xl font-semibold">No agents match your search</h3>
                    <p className="mb-6 text-muted-foreground">
                      Try a different name, specialization or area.
                    </p>
                    <Button variant="outline" onClick={clearFilters}>
                      Clear search
                    </Button>
                  </div>
                ) : (
                  <div className="py-12 text-center">
                    <MapPin className="mx-auto mb-4 h-16 w-16 text-muted-foreground" />
                    <h3 className="mb-2 text-xl font-semibold">No agents match those filters</h3>
                    <p className="mx-auto mb-6 max-w-md text-muted-foreground">
                      Coverage is matched to the exact area selected. Try widening your area or
                      clearing a filter — we won’t silently show unrelated agents.
                    </p>
                    <Button variant="outline" onClick={clearFilters}>
                      Clear search
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              {!isContextual && servingSection}

              {/* Mixed portrait discovery — one set, exposure tabs, no duplication */}
              <section
                ref={discoveryRef}
                aria-labelledby="agents-discover"
                className="mb-14 scroll-mt-24"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2
                      id="agents-discover"
                      className="text-2xl font-bold text-slate-900 md:text-3xl"
                    >
                      {isContextual ? resultsTitle : 'Discover property professionals'}
                    </h2>
                    <p className="mt-1 text-slate-600">
                      {isContextual
                        ? resultsSubtitle
                        : 'Different strengths, different backgrounds. Find the right fit for you.'}
                    </p>
                  </div>
                  {!isContextual && agents.length > landingAgents.length && (
                    <button
                      type="button"
                      onClick={() => {
                        setViewAll(true);
                        scrollToTop();
                      }}
                      className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#0F4C75] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                    >
                      Explore all agents <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {isContextual ? (
                  <>
                    <div
                      className="mt-4 flex flex-wrap items-center gap-2 text-sm"
                      aria-live="polite"
                    >
                      <span className="font-medium text-slate-600">
                        {filteredAgents.length}{' '}
                        {filteredAgents.length === 1 ? 'matching agent' : 'matching agents'}
                      </span>
                      {gridPlaceId && effectivePlace && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 font-medium text-[#0F4C75]">
                          {effectivePlace.label}
                          <button
                            type="button"
                            aria-label={`Remove ${effectivePlace.label} filter`}
                            onClick={() => handlePlaceChange(null)}
                            className="ml-1 inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                          >
                            ×
                          </button>
                        </span>
                      )}
                      {serviceIntent !== 'all' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 font-medium text-[#0F4C75]">
                          {SERVICE_INTENTS.find(intent => intent.value === serviceIntent)?.label}
                          <button
                            type="button"
                            aria-label="Remove service filter"
                            onClick={() => selectServiceIntent('all')}
                            className="ml-1 inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                          >
                            ×
                          </button>
                        </span>
                      )}
                      {selectedSpecialization && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 font-medium text-[#0F4C75]">
                          {selectedSpecialization}
                          <button
                            type="button"
                            aria-label={`Remove ${selectedSpecialization} filter`}
                            onClick={() => setSelectedSpecialization(null)}
                            className="ml-1 inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                          >
                            ×
                          </button>
                        </span>
                      )}
                      {selectedLanguage && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 font-medium text-[#0F4C75]">
                          {selectedLanguage}
                          <button
                            type="button"
                            aria-label={`Remove ${selectedLanguage} filter`}
                            onClick={() => setSelectedLanguage(null)}
                            className="ml-1 inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                          >
                            ×
                          </button>
                        </span>
                      )}
                      {searchQuery.trim() && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 font-medium text-[#0F4C75]">
                          “{searchQuery.trim()}”
                          <button
                            type="button"
                            aria-label="Remove search filter"
                            onClick={() => setSearchQuery('')}
                            className="ml-1 inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                          >
                            ×
                          </button>
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="inline-flex min-h-[44px] items-center px-2 font-semibold text-[#0F4C75] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                      >
                        Clear search
                      </button>
                    </div>

                    {filteredAgents.length > 0 ? (
                      <>
                        <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
                          {sortAgentsForResults(filteredAgents, 'relevant', todaySeed())
                            .slice(0, 4)
                            .map(agent => (
                              <PortraitCard
                                key={agent.id}
                                agent={agent}
                                leadIntent={leadIntent}
                                context={cardContext}
                              />
                            ))}
                        </div>
                        {filteredAgents.length > 4 && (
                          <div className="mt-8 text-center">
                            <Button
                              type="button"
                              className="min-h-[48px] bg-[#005CA8] px-6 font-semibold hover:bg-[#004780]"
                              onClick={() => {
                                setViewAll(true);
                                scrollToTop();
                              }}
                            >
                              View all {filteredAgents.length} matching agents
                              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                            </Button>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="py-12 text-center">
                        <MapPin className="mx-auto mb-4 h-14 w-14 text-muted-foreground" />
                        <h3 className="mb-2 text-xl font-semibold">
                          No agents match those filters
                        </h3>
                        <p className="mx-auto mb-6 max-w-md text-muted-foreground">
                          Coverage is matched to the exact area selected. Try widening your area or
                          clearing a filter — we won’t silently show unrelated agents.
                        </p>
                        <Button variant="outline" onClick={clearFilters}>
                          Clear search
                        </Button>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    {agents.length > 0 && (
                      <div
                        className="mt-5 flex flex-wrap gap-2"
                        role="group"
                        aria-label="Discovery collections"
                      >
                        {LANDING_TABS.map(tab => {
                          const selected = landingTab === tab.value;
                          return (
                            <button
                              key={tab.value}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => setLandingTab(tab.value)}
                              className={`inline-flex min-h-[44px] items-center rounded-full border px-4 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75] ${
                                selected
                                  ? 'border-[#0F4C75] bg-[#0F4C75] text-white'
                                  : 'border-slate-300 bg-white text-slate-700 hover:border-[#0F4C75] hover:text-[#0F4C75]'
                              }`}
                            >
                              {tab.label}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {landingAgents.length > 0 ? (
                      <>
                        <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
                          {landingAgents.map(agent => (
                            <PortraitCard
                              key={agent.id}
                              agent={agent}
                              leadIntent={leadIntent}
                              context={cardContext}
                            />
                          ))}
                        </div>
                        <p className="mt-6 text-center text-sm text-slate-500">
                          Discovery rotates daily, with a discovery opportunity for suitable
                          emerging professionals. Experience is not the default ranking.
                        </p>
                      </>
                    ) : agents.length > 0 ? (
                      <p className="py-10 text-center text-muted-foreground">
                        {landingTab === 'early'
                          ? 'No agents with 1–3 years declared experience are listed right now.'
                          : landingTab === 'experienced'
                            ? 'No agents with 10 or more years declared experience are listed right now.'
                            : landingTab === 'verified'
                              ? 'No agents are marked verified right now.'
                              : 'No agents found'}
                      </p>
                    ) : (
                      <div className="py-12 text-center">
                        <Building2 className="mx-auto mb-4 h-16 w-16 text-muted-foreground" />
                        <h3 className="mb-2 text-xl font-semibold">No agents found</h3>
                        <p className="text-muted-foreground">
                          Check back soon for available agents
                        </p>
                      </div>
                    )}
                  </>
                )}
              </section>

              {/* Specialisation exploration */}
              {facets.length > 0 && (
                <section aria-labelledby="agents-specialisations" className="mb-14">
                  <h2
                    id="agents-specialisations"
                    className="text-2xl font-bold text-slate-900 md:text-3xl"
                  >
                    Find an agent by specialisation
                  </h2>
                  <p className="mt-1 text-slate-600">
                    Explore the property markets and customer needs that matter to you.
                  </p>
                  <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
                    {(specsExpanded ? facets : facets.slice(0, 10)).map(facet => (
                      <button
                        key={facet.label}
                        type="button"
                        onClick={() => {
                          setSelectedSpecialization(facet.label);
                          setPreviewApplied(true);
                          scrollToDiscovery();
                        }}
                        className="group overflow-hidden rounded-2xl border border-slate-200 bg-white text-left shadow-sm transition hover:border-[#0F4C75] hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                      >
                        <span className="block h-[104px] overflow-hidden bg-slate-100">
                          <img
                            src={specImageForLabel(facet.label)}
                            alt=""
                            loading="lazy"
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                          />
                        </span>
                        <span className="flex items-center justify-between gap-2 p-4">
                          <span>
                            <span className="block text-[15px] font-bold text-slate-900">
                              {facet.label}
                            </span>
                            <span className="mt-0.5 block text-xs text-slate-500">
                              {facet.count} {facet.count === 1 ? 'agent' : 'agents'}
                            </span>
                          </span>
                          <ArrowUpRight
                            className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:text-[#0F4C75]"
                            aria-hidden="true"
                          />
                        </span>
                      </button>
                    ))}
                  </div>
                  {facets.length > 10 && (
                    <div className="mt-4 text-center">
                      <button
                        type="button"
                        aria-expanded={specsExpanded}
                        onClick={() => setSpecsExpanded(open => !open)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-[#005CA8] transition hover:border-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                      >
                        {specsExpanded
                          ? 'Show fewer specializations'
                          : `View all ${facets.length} specializations`}
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </section>
              )}

              {/* Geographic exploration */}
              {areaFacets.length > 0 && (
                <section aria-labelledby="agents-areas" className="mb-14">
                  <h2 id="agents-areas" className="text-2xl font-bold text-slate-900 md:text-3xl">
                    Local knowledge makes a difference
                  </h2>
                  <p className="mt-1 text-slate-600">
                    Explore professionals serving your city or neighbourhood.
                  </p>
                  <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
                    {(areasExpanded ? areaFacets : areaFacets.slice(0, 6)).map(facet => {
                      const guideImage = cityGuideImageForLabel(facet.label);
                      return (
                        <button
                          key={facet.canonicalPlaceId}
                          type="button"
                          onClick={() => selectAreaFacet(facet.canonicalPlaceId, facet.label)}
                          aria-label={`Find agents in ${facet.fullLabel}`}
                          className="group flex min-h-[72px] items-stretch overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-sm transition hover:border-[#005CA8] hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                        >
                          {guideImage ? (
                            <span className="block w-20 shrink-0 overflow-hidden bg-slate-100 sm:w-24">
                              <img
                                src={guideImage}
                                alt=""
                                loading="lazy"
                                className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                              />
                            </span>
                          ) : (
                            <span className="flex w-20 shrink-0 items-center justify-center bg-[#EAF3FA] sm:w-24">
                              <MapPin className="h-6 w-6 text-[#005CA8]" aria-hidden="true" />
                            </span>
                          )}
                          <span className="flex min-w-0 flex-1 items-center justify-between gap-1 p-3">
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-bold leading-snug text-slate-900">
                                {facet.label}
                              </span>
                              <span className="mt-0.5 block text-xs text-slate-500">
                                {facet.count} {facet.count === 1 ? 'agent' : 'agents'}
                              </span>
                            </span>
                            <ArrowUpRight
                              className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:text-[#005CA8]"
                              aria-hidden="true"
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {areaFacets.length > 6 && (
                    <div className="mt-4 text-center">
                      <button
                        type="button"
                        aria-expanded={areasExpanded}
                        onClick={() => setAreasExpanded(open => !open)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-[#005CA8] transition hover:border-[#005CA8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                      >
                        {areasExpanded
                          ? 'Show fewer locations'
                          : `View all ${areaFacets.length} locations`}
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </section>
              )}

              {/* Why choose Property Listify agents */}
              <section aria-labelledby="agents-trust" className="mb-10">
                <h2 id="agents-trust" className="text-[22px] font-bold text-slate-900 md:text-2xl">
                  Why choose Property Listify agents
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Trusted local professionals — every profile here is approved before it can receive
                  enquiries.
                </p>
                <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    {
                      Icon: MapPin,
                      title: 'Find a local fit',
                      text: 'Work with professionals who know your area and its market.',
                    },
                    {
                      Icon: ShieldCheck,
                      title: 'Approved and credible',
                      text: 'Every listed agent is approved and can receive enquiries through Property Listify.',
                    },
                    {
                      Icon: Users,
                      title: 'More ways to connect',
                      text: 'Discover professionals by their expertise, including agents without active listings.',
                    },
                    {
                      Icon: Tag,
                      title: 'Specialists for every journey',
                      text: 'From first homes to investments, find the right expertise for your goals.',
                    },
                  ].map(({ Icon, title, text }) => (
                    <div
                      key={title}
                      className="flex gap-3 rounded-xl border border-slate-200 bg-white p-4"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#005CA8]">
                        <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                      </span>
                      <span>
                        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
                        <p className="mt-1 text-[13px] leading-5 text-slate-600">{text}</p>
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              {/* Featured neighbourhood guides */}
              <section aria-labelledby="agents-guides" className="mb-10">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2
                      id="agents-guides"
                      className="text-[22px] font-bold text-slate-900 md:text-2xl"
                    >
                      Featured neighbourhood guides
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">
                      Get to know key areas, with insights, market highlights and local property
                      expertise.
                    </p>
                  </div>
                  <a
                    href="/south-africa"
                    className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#005CA8] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                  >
                    Explore all neighbourhood guides
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </a>
                </div>
                <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
                  {featuredGuides.map(guide => (
                    <Link
                      key={guide.slug}
                      href={guide.href}
                      className="group relative block h-28 overflow-hidden rounded-xl shadow-sm transition hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                    >
                      <img
                        src={cityGuideImage(guide.slug).src}
                        srcSet={cityGuideImage(guide.slug).srcSet}
                        sizes="(max-width: 768px) 50vw, 20vw"
                        alt=""
                        loading="lazy"
                        className="absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                      />
                      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent p-3 pt-8">
                        <span className="block text-sm font-bold text-white">{guide.name}</span>
                        <span className="block text-[11px] text-white/80">{guide.province}</span>
                      </span>
                    </Link>
                  ))}
                </div>
              </section>

              {!isLive && (
                <>
                  {/* Neighbourhood insights — dev preview only until an
                      attributable editorial authority exists */}
                  <section aria-labelledby="agents-insights" className="mb-10">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <h2
                          id="agents-insights"
                          className="text-[22px] font-bold text-slate-900 md:text-2xl"
                        >
                          What local agents are saying
                        </h2>
                        <p className="mt-1 text-sm text-slate-600">
                          Get to know neighbourhoods through the people who work there.
                        </p>
                      </div>
                      <div
                        className="flex flex-wrap gap-1.5"
                        role="group"
                        aria-label="Insight areas"
                      >
                        {['All areas', ...insightAreas].map(area => {
                          const selected = insightAreaFilter === area;
                          return (
                            <button
                              key={area}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => setInsightAreaFilter(area)}
                              className={`inline-flex min-h-[36px] items-center rounded-full border px-3 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] ${
                                selected
                                  ? 'border-[#005CA8] bg-[#005CA8] text-white'
                                  : 'border-slate-300 bg-white text-slate-700 hover:border-[#005CA8] hover:text-[#005CA8]'
                              }`}
                            >
                              {area}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="mt-5 flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2">
                      {visibleInsights.map(insight => {
                        const author = previewAgents().find(a => a.slug === insight.agentSlug);
                        return (
                          <article
                            key={insight.title}
                            className="flex w-[272px] shrink-0 snap-start flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm sm:w-[300px]"
                          >
                            <span className="block h-28 overflow-hidden bg-slate-100">
                              <img
                                src={insight.image}
                                alt=""
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            </span>
                            <span className="flex flex-1 flex-col p-3.5">
                              <span className="text-[11px] font-bold uppercase tracking-wide text-[#005CA8]">
                                {insight.eyebrow}
                              </span>
                              <span className="mt-1.5 line-clamp-2 text-[15px] font-bold leading-snug text-slate-900">
                                {insight.title}
                              </span>
                              <span className="mt-1 line-clamp-2 text-[13px] leading-5 text-slate-600">
                                {insight.excerpt}
                              </span>
                              <span className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3">
                                {author && (
                                  <span className="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-slate-100">
                                    <AgentPortrait agent={author} name={agentDisplayName(author)} />
                                  </span>
                                )}
                                <span className="min-w-0">
                                  <span className="block truncate text-[13px] font-semibold text-slate-900">
                                    {insight.authorName}
                                  </span>
                                  <span className="block truncate text-xs text-slate-500">
                                    {insight.authorSpec}
                                  </span>
                                </span>
                              </span>
                              <Link
                                href={`/agents/${insight.agentSlug}`}
                                className="mt-2.5 inline-flex min-h-[36px] items-center gap-1 text-[13px] font-semibold text-[#005CA8] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8]"
                              >
                                Read local insight{' '}
                                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </Link>
                            </span>
                          </article>
                        );
                      })}
                    </div>
                    <p className="text-xs text-slate-400">
                      Illustrative editorial content and fictional contributors. These are not
                      actual published agent statements.
                    </p>
                  </section>

                  {/* Agent stories — dev preview only */}
                  <section aria-labelledby="agents-stories" className="mb-10">
                    <h2
                      id="agents-stories"
                      className="text-[22px] font-bold text-slate-900 md:text-2xl"
                    >
                      Agent stories
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">
                      Meet professionals behind the profiles and learn how they help clients
                      navigate their property journey.
                    </p>
                    <div className="mt-5 flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2">
                      {previewStories.map(story => {
                        const author = previewAgents().find(a => a.slug === story.agentSlug);
                        return (
                          <Link
                            key={story.title}
                            href={`/agents/${story.agentSlug}`}
                            className="flex w-[272px] shrink-0 snap-start gap-3 overflow-hidden rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition hover:border-[#005CA8] hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] sm:w-[300px]"
                          >
                            {author && (
                              <span className="h-[76px] w-[76px] shrink-0 overflow-hidden rounded-lg bg-slate-100">
                                <AgentPortrait agent={author} name={agentDisplayName(author)} />
                              </span>
                            )}
                            <span className="min-w-0">
                              <span className="block truncate text-[13px] font-bold text-slate-900">
                                {story.authorName}
                              </span>
                              <span className="block truncate text-xs text-slate-500">
                                {story.area}
                              </span>
                              <span className="mt-1 line-clamp-2 block text-[13px] font-semibold leading-snug text-slate-900">
                                {story.title}
                              </span>
                              <span className="mt-0.5 line-clamp-2 block text-xs leading-5 text-slate-600">
                                {story.excerpt}
                              </span>
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                    <p className="text-xs text-slate-400">
                      Illustrative stories for design preview. Live stories will link to published,
                      approved content.
                    </p>
                  </section>
                </>
              )}

              {/* How agent discovery works */}
              <section aria-labelledby="agents-how" className="mb-10">
                <h2 id="agents-how" className="text-[22px] font-bold text-slate-900 md:text-2xl">
                  How agent discovery works
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  A simple, guided way to find and connect with the right property professional.
                </p>
                <ol className="mt-5 grid gap-3 md:grid-cols-3">
                  {[
                    {
                      step: '1',
                      title: 'Choose your area',
                      text: 'Search by city, suburb or neighbourhood.',
                    },
                    {
                      step: '2',
                      title: 'Select your property goal',
                      text: 'Buy, sell, rent, let or invest — and refine by specialisation.',
                    },
                    {
                      step: '3',
                      title: 'Connect with the right agent',
                      text: 'Explore profiles, compare expertise and get in touch directly.',
                    },
                  ].map(({ step, title, text }) => (
                    <li
                      key={step}
                      className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#005CA8] text-sm font-bold text-white">
                        {step}
                      </span>
                      <span>
                        <span className="block text-sm font-bold text-slate-900">{title}</span>
                        <span className="mt-0.5 block text-[13px] leading-5 text-slate-600">
                          {text}
                        </span>
                      </span>
                    </li>
                  ))}
                </ol>
                <div className="mt-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-[#F8FBFD] p-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm leading-6 text-slate-700">
                    <strong className="text-slate-900">Need help choosing?</strong> Not sure which
                    agent is right for you? Get guidance on finding a local, verified professional
                    for your needs.
                  </p>
                  <a
                    href="mailto:support@propertylistifysa.co.za"
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-2 self-start rounded-lg border border-[#005CA8] bg-white px-4 text-sm font-semibold text-[#005CA8] transition hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005CA8] sm:self-center"
                  >
                    Contact our team
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </a>
                </div>
              </section>

              {/* Agent acquisition */}
              <section
                aria-labelledby="agents-grow"
                className="flex flex-col gap-4 rounded-2xl bg-[#EAF3FA] p-6 md:flex-row md:items-center md:justify-between md:p-8"
              >
                <div>
                  <h2 id="agents-grow" className="text-2xl font-bold text-slate-900">
                    Your expertise deserves to be discovered.
                  </h2>
                  <p className="mt-1 max-w-xl text-sm leading-6 text-slate-600">
                    Build your professional presence, reach new clients and grow your property
                    business with Property Listify.
                  </p>
                </div>
                <a
                  href="/advertise/sell/agents"
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl bg-[#0B5FA5] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#0F4C75] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0B5FA5] focus-visible:outline-offset-2"
                >
                  Grow your business
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
              </section>
            </>
          )}
        </div>
      </main>
    </HomeLayout>
  );
}
