// Why these sections exist, what they show and their rules:
// docs/product/homepage/estate-agents.md and docs/product/homepage/agencies.md
import { ArrowRight, Building2, MapPin, UserRound } from 'lucide-react';
import { Link } from 'wouter';

import { SectionEmptyState } from '@/components/ui/SectionEmptyState';
import { Skeleton } from '@/components/ui/skeleton';
import { trpc } from '@/lib/trpc';
import { homeProvincePlaceId } from '@/lib/homeProvinceOptions';
import { rotateAgenciesFairly } from '@/lib/agencyDiscovery';
import { PreviewDataBadge, useDevHomepagePreviewState } from '@/pages/home/devHomepagePreview';
import {
  DEV_PREVIEW_PROFESSIONALS,
  type DevPreviewProfessional,
} from '@/pages/home/devHomepagePreviewData';

/**
 * Homepage professional discovery, as two separate sections for two distinct
 * client types (founder direction, 2026-12-13):
 *
 * - AgentsSection: individual estate agents (property practitioners). Live
 *   cards come from the same public agent directory as /agents and link to
 *   the agent's public presence.
 * - AgenciesSection: agency businesses and their teams. Live cards come from
 *   the same public agency discovery procedure as /agencies and link to each
 *   agency's public storefront. Coverage is team-derived from current members.
 *
 * Development-only preview states swap in labelled sample professionals so
 * both compositions can be reviewed before live directory data exists.
 */

type ProfessionalCardData = {
  key: string;
  name: string;
  subline: string;
  areaLabel: string;
  image?: string | null;
  /** Cover photo band (preview samples + future live agency imagery). */
  coverImage?: string | null;
  /** Active listings count (preview agents; live DTO has no such figure). */
  listingsCount?: number;
  href: string;
  kindLabel: string;
  variant: 'agent' | 'agency';
  stats?: Array<{ label: string; value: string }>;
};

function initialsOf(name: string): string {
  const words = name
    .replace(/^sample\s+/i, '')
    .split(/\s+/)
    .filter(Boolean);
  const letters = words.length > 1 ? `${words[0][0]}${words[1][0]}` : (words[0] ?? '').slice(0, 2);
  return letters.toUpperCase();
}

const BRAND_MARK_COLORS = ['#2774AE', '#0e7490', '#1e5d8c', '#0369a1'] as const;

function brandColorFor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return BRAND_MARK_COLORS[hash % BRAND_MARK_COLORS.length];
}

/** Sample wordmark logo (preview brands): geometric roof mark + name. */
function BrandLogo({ name, large = false }: { name: string; large?: boolean }) {
  const color = brandColorFor(name);
  const words = name
    .replace(/^sample\s+/i, '')
    .split(/\s+/)
    .filter(Boolean);
  return (
    <span className="flex items-center gap-2">
      <svg
        viewBox="0 0 24 24"
        className={large ? 'h-11 w-11 shrink-0' : 'h-8 w-8 shrink-0'}
        aria-hidden="true"
      >
        <rect width="24" height="24" rx="6" fill={color} />
        <path
          d="M5.5 12.8 12 6.4l6.5 6.4"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M8 12.4V18h8v-5.6"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="min-w-0 text-left leading-tight">
        <span
          className={`block truncate font-bold text-slate-900 ${large ? 'text-base' : 'text-[12px]'}`}
        >
          {words[0] ?? name}
        </span>
        <span
          className={`block truncate font-semibold ${large ? 'text-xs' : 'text-[10px]'}`}
          style={{ color }}
        >
          {words.slice(1).join(' ') || 'Property'}
        </span>
      </span>
    </span>
  );
}

function ProfessionalCard({ card }: { card: ProfessionalCardData }) {
  if (card.variant === 'agency') {
    // Agencies: the company logo owns the top image slot (like developer
    // logos), then name, location and the team/listings numbers.
    return (
      <Link
        href={card.href}
        className="group flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2774AE] focus-visible:ring-offset-2"
      >
        <span className="flex h-32 shrink-0 items-center justify-center border-b border-slate-100 bg-slate-50 px-6">
          {card.image ? (
            <img
              src={card.image}
              alt={`${card.name} logo`}
              className="max-h-24 w-auto object-contain"
            />
          ) : (
            <BrandLogo name={card.name} large />
          )}
        </span>
        <span className="flex flex-1 flex-col p-4">
          <span className="line-clamp-1 text-[15px] font-bold leading-tight text-slate-900 group-hover:text-[#2774AE]">
            {card.name}
          </span>
          <span className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#2774AE]" aria-hidden="true" />
            <span className="line-clamp-1">{card.areaLabel}</span>
          </span>
          {card.stats && card.stats.length > 0 ? (
            <span className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3">
              {card.stats.map(stat => (
                <span key={stat.label} className="flex flex-col items-center text-center">
                  <span className="text-sm font-bold text-slate-900">{stat.value}</span>
                  <span className="mt-0.5 text-[11px] font-medium leading-tight text-slate-500">
                    {stat.label}
                  </span>
                </span>
              ))}
            </span>
          ) : null}
          <span className="mt-auto inline-flex min-h-[44px] items-center gap-1 pt-3 text-sm font-semibold text-[#2774AE] group-hover:underline">
            View agency <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </span>
      </Link>
    );
  }

  // Agents: big round avatar (photo when the directory provides one,
  // gradient monogram otherwise — never a stock face), name, company,
  // experience and listings. No location line: agents present themselves by
  // company and track record, not their office address.
  return (
    <Link
      href={card.href}
      className="group flex h-full flex-col rounded-xl border border-slate-200 bg-white p-4 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2774AE] focus-visible:ring-offset-2"
    >
      <span className="flex items-center gap-4">
        <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-slate-100 bg-gradient-to-br from-[#2774AE] to-cyan-600 shadow-sm">
          {card.image ? (
            <img src={card.image} alt="" className="h-full w-full object-cover" />
          ) : (
            <span aria-hidden="true" className="text-xl font-bold text-white">
              {initialsOf(card.name)}
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-col justify-center">
          <span className="line-clamp-2 text-base font-bold leading-tight text-slate-900 transition-colors group-hover:text-[#2774AE]">
            {card.name}
          </span>
          <span className="mt-0.5 line-clamp-1 text-xs text-slate-500">{card.subline}</span>
          <span className="mt-1.5 flex flex-wrap gap-1.5">
            <span className="inline-flex w-fit rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
              {card.kindLabel}
            </span>
            {card.listingsCount !== undefined ? (
              <span className="inline-flex w-fit rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#1d5a8e]">
                {card.listingsCount} listings
              </span>
            ) : null}
          </span>
        </span>
      </span>
      <span className="mt-auto inline-flex min-h-[44px] items-center gap-1 pt-3 text-sm font-semibold text-[#2774AE] group-hover:underline">
        View profile <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
    </Link>
  );
}

function mockCard(professional: DevPreviewProfessional): ProfessionalCardData {
  return {
    key: professional.id,
    name: professional.name,
    subline:
      professional.kind === 'agent' && professional.agencyName
        ? professional.agencyName
        : professional.specialization,
    areaLabel: professional.areaLabel,
    image: professional.image ?? null,
    listingsCount: professional.listingsCount,
    href: professional.kind === 'agent' ? '/agents' : '/agencies',
    kindLabel:
      professional.kind === 'agent'
        ? `Estate agent${professional.yearsExperience ? ` · ${professional.yearsExperience} yrs` : ''}`
        : 'Agency',
    variant: professional.kind,
    stats:
      professional.kind === 'agency'
        ? [
            ...(professional.agentsCount !== undefined
              ? [{ label: 'Agents', value: String(professional.agentsCount) }]
              : []),
            ...(professional.forSaleCount !== undefined
              ? [{ label: 'For sale', value: String(professional.forSaleCount) }]
              : []),
            ...(professional.toRentCount !== undefined
              ? [{ label: 'To rent', value: String(professional.toRentCount) }]
              : []),
          ]
        : undefined,
  };
}

function SectionHeader({
  eyebrow,
  headingId,
  title,
  subtitle,
}: {
  eyebrow: string;
  headingId: string;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="home-section-header flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-3xl">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#2774AE]">{eyebrow}</p>
          <PreviewDataBadge />
        </div>
        <h2
          id={headingId}
          className="home-section-title mt-2 text-[1.125rem] font-bold text-slate-900 sm:text-xl md:text-[26px]"
        >
          {title}
        </h2>
        <p className="max-w-3xl text-[13px] leading-5 text-slate-600 md:text-sm md:leading-6">
          {subtitle}
        </p>
      </div>
    </div>
  );
}

export function AgentsSection({ selectedProvince }: { selectedProvince?: string } = {}) {
  const previewState = useDevHomepagePreviewState();
  const isPreviewMock = previewState === 'populated' || previewState === 'sparse';
  const forceEmpty = previewState === 'empty';

  const agentsQuery = trpc.agent.list.useQuery(undefined, {
    enabled: previewState === 'live',
    staleTime: 300_000,
    retry: false,
  });

  const liveCards: ProfessionalCardData[] = (agentsQuery.data ?? []).slice(0, 4).map(agent => {
    const name =
      agent.displayName?.trim() ||
      `${agent.firstName ?? ''} ${agent.lastName ?? ''}`.trim() ||
      'Agent';
    const areaLabels = Array.isArray(agent.areasServed)
      ? agent.areasServed.map(area => area.label).filter(Boolean)
      : [];
    return {
      key: String(agent.id),
      name,
      subline:
        agent.specialization
          ?.split(',')
          .map(part => part.trim())
          .filter(Boolean)[0] ?? 'Estate agent',
      areaLabel: areaLabels[0] || selectedProvince || 'South Africa',
      image: agent.profileImage ?? undefined,
      href: agent.slug ? `/agents/${agent.slug}` : '/agents',
      kindLabel:
        typeof agent.yearsExperience === 'number' && agent.yearsExperience > 0
          ? `Estate agent · ${agent.yearsExperience}+ yrs`
          : 'Estate agent',
      variant: 'agent' as const,
    };
  });

  const mockCards: ProfessionalCardData[] = DEV_PREVIEW_PROFESSIONALS.filter(
    item => item.kind === 'agent',
  )
    .slice(0, previewState === 'sparse' ? 2 : undefined)
    .map(mockCard);

  const cards = isPreviewMock ? mockCards : liveCards;
  const showEmpty =
    forceEmpty || (previewState === 'live' && !agentsQuery.isLoading && cards.length === 0);

  return (
    <section className="home-section" aria-labelledby="home-agents-heading">
      <SectionHeader
        eyebrow="Find an estate agent"
        headingId="home-agents-heading"
        title={
          selectedProvince
            ? `Estate agents serving ${selectedProvince}`
            : 'Estate agents across South Africa'
        }
        subtitle="Registered property practitioners who can list and show homes near you."
      />

      {agentsQuery.isLoading && previewState === 'live' ? (
        <div
          role="status"
          aria-label="Loading agent profiles"
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          {[0, 1, 2, 3].map(index => (
            <div key={index} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-3">
                <Skeleton className="h-14 w-14 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
              <Skeleton className="mt-4 h-3 w-2/3" />
            </div>
          ))}
          <span className="sr-only">Loading agent profiles</span>
        </div>
      ) : showEmpty ? (
        <SectionEmptyState
          icon={UserRound}
          message="Agent profiles will appear here as estate agents join Property Listify."
          action={{ label: 'Browse agents', href: '/agents' }}
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="home-agents-grid">
          {cards.map(card => (
            <li key={card.key} className="min-w-0">
              <ProfessionalCard card={card} />
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4">
        <Link
          href="/agents"
          className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#1d5a8e] hover:text-[#12395c] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700"
        >
          Browse all agents <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

export function AgenciesSection({ selectedProvince }: { selectedProvince?: string } = {}) {
  const previewState = useDevHomepagePreviewState();
  const isPreviewMock = previewState === 'populated' || previewState === 'sparse';
  const forceEmpty = previewState === 'empty';
  const provincePlaceId = selectedProvince ? homeProvincePlaceId(selectedProvince) : undefined;

  const agenciesQuery = trpc.agency.listPublic.useQuery(
    provincePlaceId ? { canonicalPlaceId: provincePlaceId } : undefined,
    {
      enabled: previewState === 'live',
      staleTime: 300_000,
      retry: false,
    },
  );

  const liveCards: ProfessionalCardData[] = rotateAgenciesFairly(agenciesQuery.data ?? [])
    .slice(0, 4)
    .map(agency => {
      const areaLabels = (agency.coverageAreas ?? [])
        .map(area => area.label.split(',')[0]?.trim())
        .filter(Boolean) as string[];
      const serviceLabels = (agency.services ?? []).slice(0, 2).map(service => service.label);
      return {
        key: `agency-${agency.id}`,
        name: agency.name,
        subline: `${agency.agentCount} listed ${agency.agentCount === 1 ? 'agent' : 'agents'}${
          serviceLabels.length > 0 ? ` · ${serviceLabels.join(' · ')}` : ''
        }`,
        areaLabel:
          areaLabels.length > 0
            ? `${areaLabels.slice(0, 2).join(' · ')}${areaLabels.length > 2 ? ` +${areaLabels.length - 2}` : ''}`
            : selectedProvince || 'South Africa',
        image: agency.logoUrl ?? undefined,
        href: agency.slug ? `/agencies/${agency.slug}` : '/agencies',
        kindLabel: 'Verified agency',
        variant: 'agency' as const,
        stats: [
          { label: 'Listed agents', value: agency.agentCount.toLocaleString('en-ZA') },
          {
            label: 'Public areas',
            value: (agency.coverageAreas?.length ?? 0).toLocaleString('en-ZA'),
          },
        ],
      };
    });

  const mockCards: ProfessionalCardData[] = DEV_PREVIEW_PROFESSIONALS.filter(
    item => item.kind === 'agency',
  )
    .slice(0, previewState === 'sparse' ? 1 : undefined)
    .map(mockCard);

  const cards = isPreviewMock ? mockCards : liveCards;
  const showError = previewState === 'live' && agenciesQuery.isError === true;
  const showEmpty =
    forceEmpty ||
    (previewState === 'live' && !agenciesQuery.isLoading && !showError && cards.length === 0);

  return (
    <section className="home-section" aria-labelledby="home-agencies-heading">
      <SectionHeader
        eyebrow="Find an agency"
        headingId="home-agencies-heading"
        title={
          selectedProvince ? `Agencies in ${selectedProvince}` : 'Agencies across South Africa'
        }
        subtitle="Verified agencies, the team behind them and their public listings — coverage is agency-declared where configured, otherwise derived from current listed agents."
      />

      {previewState === 'live' && agenciesQuery.isLoading ? (
        <div
          role="status"
          aria-label="Loading agency profiles"
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          {[0, 1, 2, 3].map(index => (
            <div key={index} className="rounded-xl border border-slate-200 bg-white p-4">
              <Skeleton className="h-20 w-full rounded-lg" />
              <Skeleton className="mt-3 h-4 w-3/4" />
              <Skeleton className="mt-2 h-3 w-1/2" />
            </div>
          ))}
        </div>
      ) : showError ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          Agency profiles could not be loaded right now.{' '}
          <button
            type="button"
            onClick={() => void agenciesQuery.refetch?.()}
            className="font-semibold underline underline-offset-2"
          >
            Try again
          </button>
        </div>
      ) : isPreviewMock ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="home-agencies-grid">
          {mockCards.map(card => (
            <li key={card.key} className="min-w-0">
              <ProfessionalCard card={card} />
            </li>
          ))}
        </ul>
      ) : showEmpty ? (
        <SectionEmptyState
          icon={Building2}
          message="Agency profiles will appear here as agencies join Property Listify."
          action={{ label: 'Browse agencies', href: '/agencies' }}
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="home-agencies-grid">
          {cards.map(card => (
            <li key={card.key} className="min-w-0">
              <ProfessionalCard card={card} />
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4">
        <Link
          href="/agencies"
          className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#1d5a8e] hover:text-[#12395c] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700"
        >
          Browse all agencies <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
