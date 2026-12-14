import { useId, useMemo, useState } from 'react';
import { trpc } from '@/lib/trpc';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Building2,
  CircleDollarSign,
  Home,
  KeyRound,
  MapPin,
  MessageCircle,
  PiggyBank,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  TrendingUp,
} from 'lucide-react';
import { Link, useSearch } from 'wouter';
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
  collectAreaFacets,
  collectSpecializationFacets,
  focusLabel,
  matchesAgentSearch,
  matchesPlace,
  matchesServiceIntent,
  matchesSpecialization,
  resolveJourneyFilter,
  rotateAgentsFairly,
  todaySeed,
  type AgentJourneyIntent,
  type AgentServiceIntent,
} from '@/lib/agentDiscovery';
import { isCanonicalPlaceId } from '@shared/placeAuthority';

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

const JOURNEY_TILES: Array<{
  value: AgentJourneyIntent;
  label: string;
  sublabel: string;
  Icon: typeof Home;
}> = [
  { value: 'buy', label: 'Buy a home', sublabel: 'Find your next home', Icon: Home },
  {
    value: 'sell',
    label: 'Sell my property',
    sublabel: 'List with a local expert',
    Icon: CircleDollarSign,
  },
  { value: 'rent', label: 'Find a rental', sublabel: 'Homes to rent near you', Icon: KeyRound },
  {
    value: 'let',
    label: 'Let my property',
    sublabel: 'Trusted tenants, managed well',
    Icon: Building2,
  },
  {
    value: 'developments',
    label: 'New developments',
    sublabel: 'Off-plan and new projects',
    Icon: Sparkles,
  },
  {
    value: 'investment',
    label: 'Invest in property',
    sublabel: 'Grow your portfolio',
    Icon: PiggyBank,
  },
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
  const umhlanga = {
    canonicalPlaceId: 'pl-place-01-000000000000000000000099',
    label: 'Umhlanga, Durban, KwaZulu-Natal',
  };
  return [
    {
      id: 9001,
      firstName: 'Thandi',
      lastName: 'Mokoena',
      displayName: null,
      slug: 'preview-thandi-mokoena',
      bio: 'I help first-time buyers take their first step with confidence, and families find homes that fit the next chapter.',
      profileImage: null,
      previewPortrait: 0,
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
      bio: 'Apartments and rentals in Umhlanga — from first leases to long-term tenants.',
      profileImage: null,
      previewPortrait: null,
      role: 'agent',
      focus: 'rentals',
      specialization: 'Apartments, Rentals',
      propertyTypes: 'Apartments',
      yearsExperience: 2,
      areasServed: [umhlanga],
      languages: 'English',
      isVerified: 0,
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
      profileImage: null,
      previewPortrait: 2,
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

function shortAreaLabel(label: string): string {
  return label.split(',')[0]?.trim() || label;
}

function AgentActions({
  agent,
  leadIntent,
  layout,
}: {
  agent: DirectoryAgent;
  leadIntent: AgentJourneyIntent | null;
  layout: 'stack' | 'row';
}) {
  const profileHref = `/agents/${agent.slug}`;
  const contactHref = agentContactHref(agent.slug, leadIntent);
  const base =
    'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75] focus-visible:outline-offset-2';
  return (
    <div className={layout === 'stack' ? 'flex gap-2' : 'flex flex-col gap-2 md:w-44 md:shrink-0'}>
      <a
        href={contactHref}
        data-testid="agent-contact-link"
        className={`${base} bg-[#0F4C75] text-white hover:bg-[#0A2540] ${layout === 'stack' ? 'flex-1' : 'w-full'}`}
      >
        <MessageCircle className="h-4 w-4" aria-hidden="true" />
        Contact agent
      </a>
      <Link
        href={profileHref}
        data-testid="agent-profile-link"
        className={`${base} border border-slate-300 bg-white text-slate-800 hover:border-[#0F4C75] hover:text-[#0F4C75] ${layout === 'stack' ? 'flex-1' : 'w-full'}`}
      >
        View profile
      </Link>
    </div>
  );
}

function VerifiedBadge({ agent }: { agent: DirectoryAgent }) {
  const isVerified = agent.isVerified === true || Number(agent.isVerified) === 1;
  if (!isVerified) return null;
  return (
    <Badge className="gap-1 bg-green-600">
      <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> Verified
    </Badge>
  );
}

function PortraitCard({
  agent,
  leadIntent,
}: {
  agent: DirectoryAgent;
  leadIntent: AgentJourneyIntent | null;
}) {
  const name = agentDisplayName(agent);
  const specializations = parseDelimitedList(agent.specialization);
  const areas = Array.isArray(agent.areasServed) ? agent.areasServed : [];
  const roleLabel =
    (agent.role && (ROLE_LABELS[agent.role] || agent.role.replace(/_/g, ' '))) || '';
  const serviceLabel = focusLabel(agent.focus);
  return (
    <article
      data-testid="agent-card"
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-lg"
    >
      <div className="aspect-[4/3] w-full shrink-0 bg-slate-100">
        <AgentPortrait agent={agent} name={name} />
      </div>
      <div className="flex flex-1 flex-col p-5">
        <h3 className="text-lg font-bold leading-snug text-slate-900">{name}</h3>
        <p className="mt-0.5 text-sm text-slate-600">
          {[roleLabel, areas[0] ? shortAreaLabel(areas[0].label) : null]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {specializations.length > 0 && (
          <p className="mt-2 text-sm font-semibold text-[#0F4C75]">
            {specializations.slice(0, 2).join(' · ')}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <VerifiedBadge agent={agent} />
          {serviceLabel && (
            <span className="text-xs font-medium text-slate-500">{serviceLabel}</span>
          )}
          {typeof agent.yearsExperience === 'number' && agent.yearsExperience > 0 && (
            <span className="text-xs text-slate-500">{agent.yearsExperience}+ yrs experience</span>
          )}
        </div>
        {agent.bio && (
          <p className="mt-3 line-clamp-2 text-sm leading-6 text-slate-600">{agent.bio}</p>
        )}
        {areas.length > 0 && (
          <p className="mt-3 flex items-start gap-1.5 text-sm text-slate-500">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="line-clamp-1">
              {areas.map(area => shortAreaLabel(area.label)).join(' · ')}
            </span>
          </p>
        )}
        <div className="mt-auto pt-5">
          <AgentActions agent={agent} leadIntent={leadIntent} layout="stack" />
        </div>
      </div>
    </article>
  );
}

function ResultCard({
  agent,
  leadIntent,
}: {
  agent: DirectoryAgent;
  leadIntent: AgentJourneyIntent | null;
}) {
  const name = agentDisplayName(agent);
  const specializations = parseDelimitedList(agent.specialization);
  const propertyTypes = parseDelimitedList(agent.propertyTypes);
  const languages = parseDelimitedList(agent.languages);
  const areas = Array.isArray(agent.areasServed) ? agent.areasServed : [];
  const roleLabel =
    (agent.role && (ROLE_LABELS[agent.role] || agent.role.replace(/_/g, ' '))) || '';
  const serviceLabel = focusLabel(agent.focus);
  return (
    <article
      data-testid="agent-result-card"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md sm:p-5"
    >
      <div className="flex flex-col gap-5 sm:flex-row">
        <div className="h-44 w-full shrink-0 overflow-hidden rounded-xl bg-slate-100 sm:h-40 sm:w-40 lg:h-44 lg:w-44">
          <AgentPortrait agent={agent} name={name} />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-xl font-bold leading-snug text-slate-900">{name}</h3>
          <p className="mt-0.5 text-sm text-slate-600">
            {[roleLabel, serviceLabel].filter(Boolean).join(' · ')}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <VerifiedBadge agent={agent} />
            {typeof agent.yearsExperience === 'number' && agent.yearsExperience > 0 && (
              <span className="text-xs font-medium text-slate-500">
                {agent.yearsExperience}+ yrs experience
              </span>
            )}
          </div>
          {agent.bio && (
            <p className="mt-3 line-clamp-2 text-sm leading-6 text-slate-600">{agent.bio}</p>
          )}
          {specializations.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5" data-testid="agent-specializations">
              {specializations.slice(0, 3).map(spec => (
                <Badge key={spec} variant="secondary" className="text-xs">
                  {spec}
                </Badge>
              ))}
            </div>
          )}
          <div className="mt-3 space-y-1 text-sm text-slate-500">
            {areas.length > 0 && (
              <p className="flex items-start gap-1.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="line-clamp-1">{areas.map(area => area.label).join(' · ')}</span>
              </p>
            )}
            {propertyTypes.length > 0 && <p>{propertyTypes.slice(0, 3).join(' · ')}</p>}
            {languages.length > 0 && <p>Speaks {languages.slice(0, 3).join(' · ')}</p>}
          </div>
        </div>
        <div className="shrink-0 sm:self-center">
          <AgentActions agent={agent} leadIntent={leadIntent} layout="row" />
        </div>
      </div>
    </article>
  );
}

function specializationIcon(label: string): typeof Home {
  const text = label.toLowerCase();
  if (/development|new home|off-plan/.test(text)) return Sparkles;
  if (/luxury|upmarket|premium/.test(text)) return TrendingUp;
  if (/rent|let|student/.test(text)) return KeyRound;
  if (/commercial|office|retail|industrial/.test(text)) return Briefcase;
  if (/residential|house|townhouse|sectional|apartment/.test(text)) return Home;
  if (/first|invest/.test(text)) return PiggyBank;
  return Tag;
}

export default function Agents() {
  const [searchQuery, setSearchQuery] = useState('');
  const [serviceIntent, setServiceIntent] = useState<AgentServiceIntent>('all');
  const [selectedSpecialization, setSelectedSpecialization] = useState<string | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<CanonicalPlaceSelection | null>(null);
  const [placeCleared, setPlaceCleared] = useState(false);
  const [placeExplicitlySelected, setPlaceExplicitlySelected] = useState(false);
  const [journeyIntent, setJourneyIntent] = useState<AgentJourneyIntent | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const rawSearch = useSearch();
  // Consumer discovery carries the searched area into this directory. The
  // server resolves exact coverage through Place Authority and commercial
  // eligibility, so agents shown here can actually receive the enquiry.
  const requestedPlaceId = useMemo(() => {
    const value = new URLSearchParams(rawSearch).get('canonicalPlaceId')?.trim();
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

  const hasActiveFilters = Boolean(
    searchQuery.trim() || serviceIntent !== 'all' || selectedSpecialization || gridPlaceId,
  );
  const resultsMode = submitted || hasActiveFilters;

  const filteredAgents = useMemo(() => {
    const query = searchQuery.trim();
    return agents.filter(
      agent =>
        (!query || matchesAgentSearch(agent, query)) &&
        matchesServiceIntent(agent, serviceIntent) &&
        matchesSpecialization(agent, selectedSpecialization) &&
        matchesPlace(agent, gridPlaceId),
    );
  }, [agents, searchQuery, serviceIntent, selectedSpecialization, gridPlaceId]);

  // Landing discovery: one mixed, fairly rotated set — no agent is shown
  // twice and no hierarchy is built into the page structure.
  const landingAgents = useMemo(
    () => rotateAgentsFairly(agents, todaySeed()).slice(0, 6),
    [agents],
  );

  const leadIntent: AgentJourneyIntent | null =
    journeyIntent ??
    (serviceIntent === 'buy_or_sell' ? 'buy' : serviceIntent === 'rent_or_let' ? 'rent' : null);

  const scrollToTop = () => {
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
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
    setSubmitted(true);
    scrollToTop();
  };

  const clearFilters = () => {
    setSearchQuery('');
    setServiceIntent('all');
    setSelectedSpecialization(null);
    setSelectedPlace(null);
    setPlaceCleared(true);
    setPlaceExplicitlySelected(false);
    setJourneyIntent(null);
    setSubmitted(false);
  };

  const handlePlaceChange = (place: CanonicalPlaceSelection | null) => {
    setSelectedPlace(place);
    setPlaceCleared(place === null);
    setPlaceExplicitlySelected(place !== null);
    if (place !== null) setSubmitted(true);
  };

  const selectAreaFacet = (canonicalPlaceId: string, label: string) => {
    handlePlaceChange({
      canonicalPlaceId,
      label,
      placeType: 'locality',
      scope: 'locality',
      administrativeContext: null,
    });
  };

  const resultsTitle = useMemo(() => {
    if (gridPlaceId && effectivePlace) return `Property agents in ${effectivePlace.label}`;
    if (selectedSpecialization) return `Agents specialising in ${selectedSpecialization}`;
    if (serviceIntent === 'buy_or_sell') return 'Agents who can help you buy or sell';
    if (serviceIntent === 'rent_or_let') return 'Agents who can help you rent or let';
    return 'Property agents';
  }, [gridPlaceId, effectivePlace, selectedSpecialization, serviceIntent]);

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
                    {agent.isVerified && (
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

  return (
    <HomeLayout>
      <main className="flex-1 bg-white">
        {/* Hero + finder (finder stays mounted across modes so typing
            never loses focus when results mode activates) */}
        <section
          className={
            resultsMode
              ? 'border-b border-slate-200 bg-[#EEF5FB] py-6'
              : 'bg-gradient-to-b from-[#EEF5FB] via-white to-white pb-10 pt-10 md:pt-14'
          }
        >
          <div className="container">
            {!resultsMode && (
              <div className="max-w-3xl">
                <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-[#2774AE]">
                  Find your agent
                </p>
                <h1 className="text-4xl font-bold leading-tight text-slate-900 md:text-5xl">
                  Great property journeys start with the right people.
                </h1>
                <p className="mt-4 max-w-2xl text-lg leading-7 text-slate-600">
                  Find local property professionals who understand your neighbourhood, your needs
                  and your ambitions.
                </p>
              </div>
            )}

            {(directoryLoading || agents.length > 0 || hasActiveFilters) && (
              <form
                className="mt-6 max-w-5xl rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
                onSubmit={event => {
                  event.preventDefault();
                  if (journeyIntent) applyJourney(journeyIntent);
                  else {
                    setSubmitted(true);
                    scrollToTop();
                  }
                }}
              >
                <div className="grid items-start gap-4 md:grid-cols-[1.3fr_1fr_auto]">
                  <CanonicalPlaceSelector
                    value={effectivePlace}
                    onChange={handlePlaceChange}
                    purpose="search"
                    clearable
                    label="Where are you looking?"
                    placeholder="City, suburb or area"
                  />
                  <div>
                    <label htmlFor="agents-journey" className="mb-2 block text-sm font-medium">
                      I need help with
                    </label>
                    <select
                      id="agents-journey"
                      value={journeyIntent ?? ''}
                      onChange={event => {
                        const value = event.target.value as AgentJourneyIntent | '';
                        setJourneyIntent(value === '' ? null : value);
                      }}
                      className="flex min-h-[44px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                    >
                      <option value="">Select a service</option>
                      <option value="buy">Buying a home</option>
                      <option value="sell">Selling my property</option>
                      <option value="rent">Finding a rental</option>
                      <option value="let">Letting my property</option>
                      <option value="developments">New developments</option>
                      <option value="investment">Investing</option>
                    </select>
                  </div>
                  <div className="flex items-end md:pt-6">
                    <Button
                      type="submit"
                      className="min-h-[44px] w-full bg-[#0F4C75] px-6 font-semibold hover:bg-[#0A2540] md:w-auto"
                    >
                      <Search className="mr-2 h-4 w-4" aria-hidden="true" />
                      Find agents
                    </Button>
                  </div>
                </div>
                <div className="mt-4">
                  <label htmlFor="agents-search" className="mb-2 block text-sm font-medium">
                    Search by agent name, specialisation or keyword
                  </label>
                  <div className="relative">
                    <Search
                      className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      id="agents-search"
                      type="search"
                      value={searchQuery}
                      onChange={event => setSearchQuery(event.target.value)}
                      placeholder="e.g. Bryanston, sectional title…"
                      aria-label="Search agents"
                      className="min-h-[44px] pl-9"
                    />
                  </div>
                </div>
                {!resultsMode && areaFacets.length > 0 && (
                  <p className="mt-4 text-sm text-slate-600">
                    <span className="font-medium text-slate-800">Explore by area:</span>{' '}
                    {areaFacets.slice(0, 4).map((facet, index) => (
                      <span key={facet.canonicalPlaceId}>
                        {index > 0 && ' · '}
                        <button
                          type="button"
                          onClick={() => selectAreaFacet(facet.canonicalPlaceId, facet.label)}
                          className="min-h-[44px] px-1 font-semibold text-[#0F4C75] underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                        >
                          {facet.label}
                        </button>
                      </span>
                    ))}
                  </p>
                )}
              </form>
            )}
          </div>
        </section>

        <div className="container py-10">
          {previewBanner}

          {directoryLoading ? (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {[...Array(6)].map((_, i) => (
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
            <>
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#0F4C75] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Explore agents
                </button>
                <p className="text-sm text-slate-600" aria-live="polite">
                  {filteredAgents.length} {filteredAgents.length === 1 ? 'agent' : 'agents'}
                </p>
              </div>

              <h2 className="text-3xl font-bold text-slate-900">{resultsTitle}</h2>

              {/* Applied filters + refinement */}
              <div className="mt-5 space-y-3">
                <div
                  className="flex flex-wrap items-center gap-2"
                  role="group"
                  aria-label="Service"
                >
                  {SERVICE_INTENTS.map(intent => {
                    const selected = serviceIntent === intent.value;
                    return (
                      <button
                        key={intent.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setServiceIntent(intent.value)}
                        className={`inline-flex min-h-[44px] items-center rounded-full border px-4 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75] ${
                          selected
                            ? 'border-[#0F4C75] bg-[#0F4C75] text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:border-[#0F4C75] hover:text-[#0F4C75]'
                        }`}
                      >
                        {intent.label}
                      </button>
                    );
                  })}
                </div>
                {facets.length > 0 && (
                  <div
                    className="flex gap-2 overflow-x-auto pb-1"
                    role="group"
                    aria-label="Specialisations"
                  >
                    {facets.slice(0, 12).map(facet => {
                      const selected =
                        selectedSpecialization?.toLowerCase() === facet.label.toLowerCase();
                      return (
                        <button
                          key={facet.label}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setSelectedSpecialization(selected ? null : facet.label)}
                          className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75] ${
                            selected
                              ? 'border-[#0F4C75] bg-[#0F4C75] text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:border-[#0F4C75] hover:text-[#0F4C75]'
                          }`}
                        >
                          {facet.label}
                          <span className={selected ? 'text-white/75' : 'text-slate-400'}>
                            {facet.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
                {hasActiveFilters && (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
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
                          onClick={() => {
                            setServiceIntent('all');
                            setJourneyIntent(null);
                          }}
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
                      className="inline-flex min-h-[44px] items-center px-2 font-semibold text-[#0F4C75] underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                    >
                      Clear all filters
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-8">{servingSection}</div>

              {filteredAgents.length > 0 ? (
                <div className="space-y-5">
                  {filteredAgents.map(agent => (
                    <ResultCard key={agent.id} agent={agent} leadIntent={leadIntent} />
                  ))}
                </div>
              ) : searchQuery.trim() &&
                !gridPlaceId &&
                serviceIntent === 'all' &&
                !selectedSpecialization ? (
                <div className="py-12 text-center">
                  <Search className="mx-auto mb-4 h-16 w-16 text-muted-foreground" />
                  <h3 className="mb-2 text-xl font-semibold">No agents match your search</h3>
                  <p className="mb-6 text-muted-foreground">
                    Try a different name, specialization or area.
                  </p>
                  <Button variant="outline" onClick={clearFilters}>
                    Clear search and filters
                  </Button>
                </div>
              ) : (
                <div className="py-12 text-center">
                  <MapPin className="mx-auto mb-4 h-16 w-16 text-muted-foreground" />
                  <h3 className="mb-2 text-xl font-semibold">No agents match those filters</h3>
                  <p className="mx-auto mb-6 max-w-md text-muted-foreground">
                    Coverage is matched to the exact area selected. Try widening your area or
                    clearing a filter to see more property professionals.
                  </p>
                  <Button variant="outline" onClick={clearFilters}>
                    Clear all filters
                  </Button>
                </div>
              )}

              {!hasActiveFilters && (
                <p className="mt-8 text-center text-sm text-slate-500">
                  Order rotates daily so newer profiles get a fair chance to be seen.
                </p>
              )}
            </>
          ) : (
            <>
              {servingSection}

              {/* Journey discovery */}
              <section aria-labelledby="agents-journeys" className="mb-14">
                <h2 id="agents-journeys" className="text-2xl font-bold text-slate-900 md:text-3xl">
                  What is your next move?
                </h2>
                <p className="mt-1 text-slate-600">
                  Find a professional who understands what you want to achieve.
                </p>
                <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
                  {JOURNEY_TILES.map(({ value, label, sublabel, Icon }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => applyJourney(value)}
                      className="group flex min-h-[132px] flex-col items-start rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-[#0F4C75] hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                    >
                      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-50 text-[#0F4C75] transition group-hover:bg-[#0F4C75] group-hover:text-white">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="mt-3 text-[15px] font-bold leading-snug text-slate-900">
                        {label}
                      </span>
                      <span className="mt-1 text-xs leading-5 text-slate-500">{sublabel}</span>
                    </button>
                  ))}
                </div>
              </section>

              {/* Mixed portrait discovery — one set, no duplication */}
              <section aria-labelledby="agents-discover" className="mb-14">
                <h2 id="agents-discover" className="text-2xl font-bold text-slate-900 md:text-3xl">
                  Discover property professionals
                </h2>
                <p className="mt-1 text-slate-600">
                  Different backgrounds. Different strengths. One place to find the right fit.
                </p>
                {landingAgents.length > 0 ? (
                  <>
                    <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                      {landingAgents.map(agent => (
                        <PortraitCard key={agent.id} agent={agent} leadIntent={leadIntent} />
                      ))}
                    </div>
                    {agents.length > landingAgents.length && (
                      <div className="mt-8 text-center">
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-[44px] px-5 font-semibold"
                          onClick={() => {
                            setSubmitted(true);
                            scrollToTop();
                          }}
                        >
                          Explore all property professionals
                          <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                    )}
                    <p className="mt-6 text-center text-sm text-slate-500">
                      Shown in rotating order, so newer profiles get a fair chance to be seen.
                    </p>
                  </>
                ) : (
                  <div className="py-12 text-center">
                    <Building2 className="mx-auto mb-4 h-16 w-16 text-muted-foreground" />
                    <h3 className="mb-2 text-xl font-semibold">No agents found</h3>
                    <p className="text-muted-foreground">Check back soon for available agents</p>
                  </div>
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
                    Specialised knowledge for every kind of property journey.
                  </p>
                  <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
                    {facets.slice(0, 6).map(facet => {
                      const Icon = specializationIcon(facet.label);
                      return (
                        <button
                          key={facet.label}
                          type="button"
                          onClick={() => {
                            setSelectedSpecialization(facet.label);
                            setSubmitted(true);
                            scrollToTop();
                          }}
                          className="group flex min-h-[132px] flex-col items-start rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-[#0F4C75] hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                        >
                          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-50 text-[#0F4C75] transition group-hover:bg-[#0F4C75] group-hover:text-white">
                            <Icon className="h-5 w-5" aria-hidden="true" />
                          </span>
                          <span className="mt-3 text-[15px] font-bold leading-snug text-slate-900">
                            {facet.label}
                          </span>
                          <span className="mt-1 text-xs text-slate-500">
                            {facet.count} {facet.count === 1 ? 'agent' : 'agents'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Geographic exploration */}
              {areaFacets.length > 0 && (
                <section aria-labelledby="agents-areas" className="mb-14">
                  <h2 id="agents-areas" className="text-2xl font-bold text-slate-900 md:text-3xl">
                    Local knowledge makes a difference
                  </h2>
                  <p className="mt-1 text-slate-600">
                    Explore agents who serve your neighbourhood.
                  </p>
                  <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
                    {areaFacets.slice(0, 6).map(facet => (
                      <button
                        key={facet.canonicalPlaceId}
                        type="button"
                        onClick={() => selectAreaFacet(facet.canonicalPlaceId, facet.label)}
                        aria-label={`Find agents in ${facet.fullLabel}`}
                        className="group flex min-h-[132px] flex-col items-start rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-[#0F4C75] hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75]"
                      >
                        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-50 text-[#0F4C75] transition group-hover:bg-[#0F4C75] group-hover:text-white">
                          <MapPin className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="mt-3 text-[15px] font-bold leading-snug text-slate-900">
                          {facet.label}
                        </span>
                        <span className="mt-1 text-xs text-slate-500">
                          {facet.count} {facet.count === 1 ? 'agent' : 'agents'}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {/* Trust guidance */}
              <section aria-labelledby="agents-trust" className="mb-14">
                <h2 id="agents-trust" className="text-2xl font-bold text-slate-900 md:text-3xl">
                  Choosing the right agent
                </h2>
                <div className="mt-6 grid gap-4 md:grid-cols-3">
                  {[
                    {
                      Icon: ShieldCheck,
                      title: 'Approved profiles',
                      text: 'Every agent in this directory is approved and able to receive enquiries through Property Listify.',
                    },
                    {
                      Icon: BadgeCheck,
                      title: 'Verified where shown',
                      text: 'Agents displaying a Verified badge have had their professional details checked. Look for it on the profile.',
                    },
                    {
                      Icon: MessageCircle,
                      title: 'Contact with confidence',
                      text: 'Send an enquiry from the agent’s profile and Property Listify records it in their workspace for follow-up.',
                    },
                  ].map(({ Icon, title, text }) => (
                    <div
                      key={title}
                      className="rounded-2xl border border-slate-200 bg-[#F8FBFD] p-5"
                    >
                      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#0F4C75] shadow-sm">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <h3 className="mt-3 font-bold text-slate-900">{title}</h3>
                      <p className="mt-1 text-sm leading-6 text-slate-600">{text}</p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Agent acquisition */}
              <section
                aria-labelledby="agents-grow"
                className="flex flex-col gap-4 rounded-2xl bg-[#0F4C75] p-6 text-white md:flex-row md:items-center md:justify-between md:p-8"
              >
                <div>
                  <h2 id="agents-grow" className="text-2xl font-bold">
                    Your expertise deserves to be discovered.
                  </h2>
                  <p className="mt-1 max-w-xl text-sm leading-6 text-blue-100">
                    Build your professional brand, connect with new clients and grow your property
                    business with Property Listify.
                  </p>
                </div>
                <a
                  href="/advertise/sell/agents"
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-[#0F4C75] transition hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-2"
                >
                  Grow your business with us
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
