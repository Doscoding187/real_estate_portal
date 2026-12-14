import { useMemo, useState } from 'react';
import { trpc } from '@/lib/trpc';
import { ArrowRight, BadgeCheck, Building2, Mail, MapPin, Phone, Search } from 'lucide-react';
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
  agentDisplayName,
  collectSpecializationFacets,
  earlyCareerCollection,
  experiencedCollection,
  focusLabel,
  matchesAgentSearch,
  matchesPlace,
  matchesServiceIntent,
  matchesSpecialization,
  rotateAgentsFairly,
  todaySeed,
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
      bio: 'First-time buyers and family homes around Centurion.',
      profileImage: null,
      phone: null,
      email: null,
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
      bio: 'Apartments and rentals in Umhlanga.',
      profileImage: null,
      phone: null,
      email: null,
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
      bio: 'Sectional-title specialist in Bryanston.',
      profileImage: null,
      phone: null,
      email: null,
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
      bio: 'Estates and upmarket homes.',
      profileImage: null,
      phone: null,
      email: null,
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
      bio: 'Student accommodation and first rentals.',
      profileImage: null,
      phone: null,
      email: null,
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
      bio: 'New developments and off-plan purchases.',
      profileImage: null,
      phone: null,
      email: null,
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

type DirectoryAgent = {
  id: number;
  firstName: string;
  lastName: string;
  displayName?: string | null;
  slug: string;
  bio?: string | null;
  profileImage?: string | null;
  phone?: string | null;
  email?: string | null;
  role?: string | null;
  focus?: 'sales' | 'rentals' | 'both' | null;
  specialization?: string | null;
  propertyTypes?: string | null;
  yearsExperience?: number | null;
  areasServed?: Array<{ canonicalPlaceId: string; label: string }> | null;
  languages?: string | null;
  isVerified?: number | boolean | null;
};

function AgentCard({
  agent,
  cardTestId,
  specializationsTestId,
}: {
  agent: DirectoryAgent;
  cardTestId: string;
  specializationsTestId: string;
}) {
  const specializations = parseDelimitedList(agent.specialization);
  const propertyTypes = parseDelimitedList(agent.propertyTypes);
  const languages = parseDelimitedList(agent.languages);
  const areasServed = Array.isArray(agent.areasServed)
    ? agent.areasServed.map(area => area.label)
    : [];
  const name = agentDisplayName(agent);
  const serviceLabel = focusLabel(agent.focus);
  const isVerified = agent.isVerified === true || Number(agent.isVerified) === 1;

  return (
    <Link key={agent.id} href={`/agents/${agent.slug}`} data-testid={cardTestId}>
      <Card className="hover:shadow-lg focus-within:shadow-lg transition-shadow cursor-pointer h-full">
        <CardContent className="p-6 flex flex-col h-full">
          <div className="flex items-start gap-4 mb-4">
            {agent.profileImage ? (
              <img
                src={agent.profileImage}
                alt={name}
                className="w-20 h-20 rounded-full object-cover flex-shrink-0 border border-border"
              />
            ) : (
              <div
                aria-hidden="true"
                className="w-20 h-20 rounded-full bg-gradient-to-br from-[#0F4C75] to-[#3282B8] flex items-center justify-center text-white text-2xl font-bold flex-shrink-0"
              >
                {agent.firstName?.charAt(0) || '?'}
                {agent.lastName?.charAt(0) || '?'}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-lg mb-1 truncate">{name}</h3>
              {agent.role && (
                <div className="flex items-center gap-1 text-sm text-muted-foreground mb-1">
                  <Building2 className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {ROLE_LABELS[agent.role] || agent.role.replace(/_/g, ' ')}
                  </span>
                </div>
              )}
              {serviceLabel && <p className="text-sm text-muted-foreground">{serviceLabel}</p>}
              {typeof agent.yearsExperience === 'number' && agent.yearsExperience > 0 && (
                <p className="text-sm text-muted-foreground">
                  {agent.yearsExperience}+ years experience
                </p>
              )}
              {isVerified && (
                <Badge className="mt-2 bg-green-600 gap-1">
                  <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> Verified
                </Badge>
              )}
            </div>
          </div>

          {agent.bio && (
            <p className="text-sm text-muted-foreground line-clamp-2 mb-4">{agent.bio}</p>
          )}

          {specializations.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-3" data-testid={specializationsTestId}>
              {specializations.slice(0, 3).map(spec => (
                <Badge key={spec} variant="secondary" className="text-xs">
                  {spec}
                </Badge>
              ))}
            </div>
          )}

          {propertyTypes.length > 0 && (
            <p className="text-sm text-muted-foreground mb-3">
              {propertyTypes.slice(0, 3).join(' · ')}
            </p>
          )}

          {areasServed.length > 0 && (
            <div className="flex items-start gap-2 text-sm text-muted-foreground mb-4">
              <MapPin className="h-4 w-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
              <span className="line-clamp-2">{areasServed.join(' · ')}</span>
            </div>
          )}

          {languages.length > 0 && (
            <p className="text-sm text-muted-foreground mb-4">
              Speaks {languages.slice(0, 3).join(' · ')}
            </p>
          )}

          <div className="space-y-2 mt-auto pt-4 border-t">
            {agent.phone && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Phone className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                <span>{agent.phone}</span>
              </div>
            )}
            {agent.email && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Mail className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                <span className="truncate">{agent.email}</span>
              </div>
            )}
            <p className="inline-flex items-center gap-1.5 pt-1 text-sm font-semibold text-[#0F4C75]">
              View profile <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </p>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

export default function Agents() {
  const [searchQuery, setSearchQuery] = useState('');
  const [serviceIntent, setServiceIntent] = useState<AgentServiceIntent>('all');
  const [selectedSpecialization, setSelectedSpecialization] = useState<string | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<CanonicalPlaceSelection | null>(null);
  const [placeCleared, setPlaceCleared] = useState(false);
  // An inbound place (URL) drives the "serving this area" rail only and
  // leaves the national directory browsable below it. Only a place the
  // visitor explicitly picks in the finder filters the "All agents" grid.
  const [placeExplicitlySelected, setPlaceExplicitlySelected] = useState(false);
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
    // In production builds parseAgentsPreviewState always returns 'live',
    // so these branches (and the sample profiles) are unreachable — the
    // same guarantee the Mandate C homepage preview relies on. The
    // import.meta.env.DEV guards keep that intent explicit at the call site.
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
  const gridPlaceId = placeExplicitlySelected ? effectivePlaceId : null;

  const servingQuery = trpc.monetization.getRecommendedAgents.useQuery(
    { canonicalPlaceId: effectivePlaceId ?? '' },
    { enabled: isLive && Boolean(effectivePlaceId), retry: false, staleTime: 300_000 },
  );

  const facets = useMemo(() => collectSpecializationFacets(agents).slice(0, 12), [agents]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() || serviceIntent !== 'all' || selectedSpecialization || gridPlaceId,
  );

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

  // Default browsing rotates daily for fair exposure; a visitor who has
  // expressed a need (filters/search/area) keeps the server order.
  const displayedAgents = useMemo(
    () => (hasActiveFilters ? filteredAgents : rotateAgentsFairly(filteredAgents, todaySeed())),
    [filteredAgents, hasActiveFilters],
  );

  const experienced = useMemo(
    () => (hasActiveFilters ? [] : experiencedCollection(agents)),
    [agents, hasActiveFilters],
  );
  const earlyCareer = useMemo(
    () => (hasActiveFilters ? [] : earlyCareerCollection(agents)),
    [agents, hasActiveFilters],
  );

  const clearFilters = () => {
    setSearchQuery('');
    setServiceIntent('all');
    setSelectedSpecialization(null);
    setSelectedPlace(null);
    setPlaceCleared(true);
    setPlaceExplicitlySelected(false);
  };

  const handlePlaceChange = (place: CanonicalPlaceSelection | null) => {
    setSelectedPlace(place);
    setPlaceCleared(place === null);
    setPlaceExplicitlySelected(place !== null);
  };

  return (
    <HomeLayout>
      <main className="flex-1">
        {/* Header + finder */}
        <div className="bg-gradient-to-r from-[#0A2540] to-[#0F4C75] text-white py-14 md:py-16">
          <div className="container">
            <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
              <div className="max-w-2xl">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#7FB3D9] mb-3">
                  Find your agent
                </p>
                <h1 className="text-4xl md:text-5xl font-bold mb-4">
                  Find your perfect property agent.
                </h1>
                <p className="text-lg text-gray-200">
                  Who is the right property professional for your move? Start with your area and
                  what you need help with — every agent listed here is approved and can receive
                  enquiries.
                </p>
              </div>
              <a
                href="/advertise/sell/agents"
                className="inline-flex shrink-0 min-h-[44px] items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
              >
                Are you an agent? Get your own presence
              </a>
            </div>

            {directoryLoading || agents.length > 0 ? (
              <div className="mt-8 max-w-5xl rounded-2xl bg-white p-4 text-foreground shadow-lg sm:p-5">
                <div className="grid gap-4 md:grid-cols-[1.25fr_1fr_1fr] md:items-start">
                  <CanonicalPlaceSelector
                    value={effectivePlace}
                    onChange={handlePlaceChange}
                    purpose="search"
                    clearable
                    label="Where are you looking?"
                    placeholder="City, suburb or area"
                  />
                  <div>
                    <span
                      id="agents-service-label"
                      className="mb-2 block text-sm font-medium text-foreground"
                    >
                      How can an agent help?
                    </span>
                    <div
                      role="group"
                      aria-labelledby="agents-service-label"
                      className="flex flex-wrap gap-2"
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
                  </div>
                  <div>
                    <label htmlFor="agents-search" className="mb-2 block text-sm font-medium">
                      Name, specialisation or area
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
                </div>
                {facets.length > 0 && (
                  <div className="mt-4 border-t border-slate-100 pt-4">
                    <p className="mb-2 text-sm font-medium">Browse by specialisation</p>
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Specialisations">
                      {facets.map(facet => {
                        const selected =
                          selectedSpecialization?.toLowerCase() === facet.label.toLowerCase();
                        return (
                          <button
                            key={facet.label}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setSelectedSpecialization(selected ? null : facet.label)}
                            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75] ${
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
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>

        <div className="container py-12">
          {!isLive && (
            <div
              role="status"
              className="mb-8 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              <strong>Development preview — sample agent profiles.</strong>
              <span>These are fictional profiles for design review, not real agents.</span>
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
          )}
          {isLive && effectivePlaceId && (
            <section aria-labelledby="agents-serving-area" className="mb-10">
              <h2 id="agents-serving-area" className="text-2xl font-bold mb-1">
                Agents serving this area
              </h2>
              <p className="text-sm text-muted-foreground mb-4">
                {servingQuery.isLoading
                  ? 'Checking reviewed coverage…'
                  : servingQuery.isError
                    ? 'Coverage could not be checked right now.'
                    : servingQuery.data?.length
                      ? 'These approved agents have reviewed coverage in the area you searched.'
                      : 'No approved agent currently lists this exact area. Browse the directory below.'}
              </p>
              {!!servingQuery.data?.length && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {servingQuery.data.map(agent => (
                    <Link
                      key={agent.id}
                      href={`/agents/${agent.slug}`}
                      data-testid="agent-serving-card"
                    >
                      <Card className="hover:shadow-lg transition-shadow cursor-pointer h-full">
                        <CardContent className="p-6 flex items-center gap-4">
                          {agent.profileImage ? (
                            <img
                              src={agent.profileImage}
                              alt={
                                `${agent.firstName ?? ''} ${agent.lastName ?? ''}`.trim() || 'Agent'
                              }
                              className="w-14 h-14 rounded-full object-cover flex-shrink-0 border border-border"
                            />
                          ) : (
                            <div className="w-14 h-14 rounded-full bg-muted flex items-center justify-center flex-shrink-0">
                              <Building2 className="h-7 w-7 text-muted-foreground" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold truncate">
                              {`${agent.firstName ?? ''} ${agent.lastName ?? ''}`.trim() || 'Agent'}
                            </p>
                            {agent.agencyName && (
                              <p className="text-sm text-muted-foreground truncate">
                                {agent.agencyName}
                              </p>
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
          )}

          {!hasActiveFilters && experienced.length > 0 && (
            <section aria-labelledby="agents-experienced" className="mb-10">
              <h2 id="agents-experienced" className="text-2xl font-bold mb-1">
                Experienced professionals
              </h2>
              <p className="text-sm text-muted-foreground mb-4">
                Agents who declare 10 or more years of property experience.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {experienced.map(agent => (
                  <AgentCard
                    key={agent.id}
                    agent={agent}
                    cardTestId="agent-collection-card"
                    specializationsTestId="agent-collection-specializations"
                  />
                ))}
              </div>
            </section>
          )}

          {!hasActiveFilters && earlyCareer.length > 0 && (
            <section aria-labelledby="agents-early-career" className="mb-10">
              <h2 id="agents-early-career" className="text-2xl font-bold mb-1">
                Earlier-career practitioners
              </h2>
              <p className="text-sm text-muted-foreground mb-4">
                Agents in their first few years of practice. Every profile meets the same approval
                and enquiry standards as the rest of the directory.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {earlyCareer.map(agent => (
                  <AgentCard
                    key={agent.id}
                    agent={agent}
                    cardTestId="agent-collection-card"
                    specializationsTestId="agent-collection-specializations"
                  />
                ))}
              </div>
            </section>
          )}

          {directoryLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[...Array(6)].map((_, i) => (
                <Card key={i} className="animate-pulse">
                  <CardContent className="p-6">
                    <div className="h-32 bg-gray-200 rounded mb-4"></div>
                    <div className="h-4 bg-gray-200 rounded mb-2"></div>
                    <div className="h-4 bg-gray-200 rounded w-2/3"></div>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : directoryError ? (
            <div className="text-center py-16">
              <Building2 className="h-16 w-16 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-xl font-semibold mb-2">Something went wrong</h3>
              <p className="text-muted-foreground mb-6">
                We could not load the agent directory right now. Please try again.
              </p>
              <Button variant="outline" onClick={() => void agentsQuery.refetch()}>
                Try again
              </Button>
            </div>
          ) : (
            <>
              <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-bold">All agents</h2>
                  <p className="text-sm text-muted-foreground" aria-live="polite">
                    {displayedAgents.length} {displayedAgents.length === 1 ? 'agent' : 'agents'}{' '}
                    shown
                    {hasActiveFilters
                      ? ' for your selections.'
                      : displayedAgents.length > 0
                        ? ' · Order rotates daily so newer profiles get a fair chance to be seen.'
                        : '.'}
                  </p>
                </div>
                {hasActiveFilters && (
                  <Button type="button" variant="outline" onClick={clearFilters}>
                    Clear all filters
                  </Button>
                )}
              </div>

              {displayedAgents.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {displayedAgents.map(agent => (
                    <AgentCard
                      key={agent.id}
                      agent={agent}
                      cardTestId="agent-card"
                      specializationsTestId="agent-specializations"
                    />
                  ))}
                </div>
              ) : searchQuery.trim() ? (
                <div className="text-center py-12">
                  <Search className="h-16 w-16 text-muted-foreground mx-auto mb-4" />
                  <h3 className="text-xl font-semibold mb-2">No agents match your search</h3>
                  <p className="text-muted-foreground mb-6">
                    Try a different name, specialization or area.
                  </p>
                  <Button variant="outline" onClick={clearFilters}>
                    Clear search and filters
                  </Button>
                </div>
              ) : hasActiveFilters ? (
                <div className="text-center py-12">
                  <MapPin className="h-16 w-16 text-muted-foreground mx-auto mb-4" />
                  <h3 className="text-xl font-semibold mb-2">No agents match those filters</h3>
                  <p className="text-muted-foreground mb-6">
                    Coverage is matched to the exact area selected. Try widening your area or
                    clearing a filter.
                  </p>
                  <Button variant="outline" onClick={clearFilters}>
                    Clear all filters
                  </Button>
                </div>
              ) : (
                <div className="text-center py-12">
                  <Building2 className="h-16 w-16 text-muted-foreground mx-auto mb-4" />
                  <h3 className="text-xl font-semibold mb-2">No agents found</h3>
                  <p className="text-muted-foreground">Check back soon for available agents</p>
                </div>
              )}
            </>
          )}

          {!directoryLoading && !directoryError && (
            <section
              aria-labelledby="agents-grow"
              className="mt-14 flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:flex-row md:items-center md:justify-between"
            >
              <div>
                <h2 id="agents-grow" className="text-xl font-bold text-slate-900">
                  Grow your business with Property Listify
                </h2>
                <p className="mt-1 text-sm leading-6 text-slate-600">
                  Build a professional profile, reach clients in your areas and turn your visibility
                  into enquiries — buyers, sellers, tenants and landlords.
                </p>
              </div>
              <a
                href="/advertise/sell/agents"
                className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl bg-[#0F4C75] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#0A2540] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C75] focus-visible:outline-offset-2"
              >
                Set up your agent profile
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
            </section>
          )}
        </div>
      </main>
    </HomeLayout>
  );
}
