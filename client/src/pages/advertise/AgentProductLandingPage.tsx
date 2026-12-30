import React from 'react';
import {
  ArrowDown,
  ArrowRight,
  BellRing,
  Check,
  CalendarDays,
  CircleDollarSign,
  House,
  RefreshCwOff,
  Inbox,
  ListChecks,
  MapPin,
  MessageSquareText,
  Search,
  ShieldCheck,
  UserRound,
  Workflow,
} from 'lucide-react';
import { Footer } from '@/components/Footer';
import { SEOHead } from '@/components/advertise/SEOHead';
import { CommercialLandingNavigation } from '@/components/advertise/CommercialLandingNavigation';
import {
  CommercialActivationNotice,
  PUBLIC_PUBLISHING_NOTICE,
} from '@/components/commercial/CommercialActivationNotice';
import { AgentWorkspacePreview } from './AgentWorkspacePreview';
import { useCommercialCatalog, type CommercialProduct } from '@/hooks/useCommercialCatalog';
import { useCommercialProductAvailability } from '@/hooks/useCommercialProductAvailability';
import { SalesPauseNotice } from '@/components/commercial/SalesPauseNotice';
import {
  formatCommercialLimitLabel,
  formatCommercialLimitValue,
  getCommercialActionPresentation,
  getCommercialPricePresentation,
  getCommercialPresentationLimits,
  getCommercialTermPresentation,
} from '@/lib/commercialCatalog';
import { getAccountAuthHref } from '@/lib/publicNavigation';

const AGENT_ACCOUNT_START_HREF = getAccountAuthHref('register', '/agent/select-package', {
  registerRole: 'agent',
});

const AGENT_PREPARATION_START_HREF = getAccountAuthHref('register', '/agent/setup', {
  registerRole: 'agent',
});

type AgentCapability = {
  label: string;
  title: string;
  description: string;
  href: string;
  icon: typeof ListChecks;
  matches: readonly string[];
};

const AGENT_CAPABILITIES: readonly AgentCapability[] = [
  {
    label: 'Listings',
    title: 'Keep your inventory under control.',
    description:
      'Create, manage and keep sight of the active properties behind your day-to-day work.',
    href: '/agent/listings',
    icon: ListChecks,
    matches: ['listing'],
  },
  {
    label: 'Enquiries',
    title: 'Know why someone got in touch.',
    description:
      'See the property behind a listing enquiry or the message sent through your profile.',
    href: '/agent/leads',
    icon: Inbox,
    matches: ['lead', 'enquir'],
  },
  {
    label: 'Follow-up',
    title: 'Know what needs attention next.',
    description:
      'Record a contact attempt, set a reminder and return to the conversation when it is due.',
    href: '/agent/productivity',
    icon: BellRing,
    matches: [],
  },
  {
    label: 'Agent profile',
    title: 'Build a professional Property Listify presence.',
    description:
      'Share one link with your service areas, specialisations and available properties.',
    href: '/agent/settings',
    icon: UserRound,
    matches: ['profile', 'directory'],
  },
];

const JOURNEY_STEPS = [
  {
    label: 'Introduce yourself',
    title: 'Share your profile',
    description: 'Give local clients a way to reach you even before you have a listing.',
    icon: ListChecks,
  },
  {
    label: 'Get discovered',
    title: 'Publish your properties',
    description: 'Submit homes for review. Approved properties can appear in search.',
    icon: MapPin,
  },
  {
    label: 'Receive enquiries',
    title: 'Bring interest back with context',
    description: 'See whether the client came through a property or your profile.',
    icon: MessageSquareText,
  },
  {
    label: 'Follow up',
    title: 'Keep the next action visible',
    description: 'Stay closer to the work between a new enquiry and the next conversation.',
    icon: BellRing,
  },
  {
    label: 'Progress the opportunity',
    title: 'Move the relationship forward',
    description: 'Review your notes and agree the next step with the client.',
    icon: Workflow,
  },
] as const;

const FAQS = [
  {
    question: 'What is included in Agent Launch Access?',
    answer:
      'The current product card lists the supported Agent workspace capabilities and limits. Profile approval, listing review and normal publication rules still apply.',
  },
  {
    question: 'When do my 90 days begin?',
    answer:
      'Your 90 days begin only after Property Listify finance verifies your manual EFT payment. Requesting an invoice or sending a payment notice does not activate access.',
  },
  {
    question: 'How do I pay?',
    answer:
      'After profile approval, request an invoice, pay by manual EFT using its reference, then select “I’ve paid” to notify finance. Access starts only after payment is verified.',
  },
  {
    question: 'Can Property Listify guarantee enquiries, leads or sales?',
    answer:
      'No. Property Listify provides the product, discovery surfaces and supported enquiry workflows. Demand depends on your inventory, pricing, location and buyer behaviour, so we do not promise a specific result.',
  },
  {
    question: 'Will access renew automatically?',
    answer:
      'No. The current offer does not renew automatically. Any future product, price or access period would need to be presented and accepted separately.',
  },
] as const;

function hasMatchingBenefit(product: CommercialProduct, matches: readonly string[]) {
  if (!matches.length) return true;
  const benefits = product.benefits.map(benefit => benefit.toLowerCase());
  return matches.some(match => benefits.some(benefit => benefit.includes(match)));
}

function formatLimit(value: unknown) {
  return formatCommercialLimitValue(value);
}

function SectionIntro({
  eyebrow,
  title,
  children,
  align = 'left',
}: {
  eyebrow: string;
  title: string;
  children: React.ReactNode;
  align?: 'left' | 'center';
}) {
  return (
    <div className={align === 'center' ? 'mx-auto max-w-3xl text-center' : 'max-w-2xl'}>
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--brand-blue)]">
        {eyebrow}
      </p>
      <h2 className="mt-4 text-3xl font-bold leading-tight tracking-[-0.045em] text-slate-950 md:text-5xl">
        {title}
      </h2>
      <p className="mt-5 text-base leading-8 text-slate-600 md:text-lg">{children}</p>
    </div>
  );
}

function AgentWorkflow() {
  return (
    <div className="mt-12 grid gap-5 md:grid-cols-5">
      {JOURNEY_STEPS.map((step, index) => {
        const Icon = step.icon;
        return (
          <div key={step.label} className="relative md:pr-1">
            <div className="flex h-full flex-col rounded-[24px] border border-slate-200 bg-white p-6 shadow-[0_16px_45px_rgba(15,23,42,0.05)]">
              <div className="flex items-center justify-between gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-50 text-[var(--brand-blue)]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="font-mono text-xs font-semibold text-slate-400">0{index + 1}</span>
              </div>
              <p className="mt-6 text-xs font-bold uppercase tracking-[0.16em] text-[var(--brand-blue)]">
                {step.label}
              </p>
              <h3 className="mt-3 text-xl font-bold leading-tight text-slate-950 md:min-h-[3.5rem]">
                {step.title}
              </h3>
              <p className="mt-4 flex-1 text-sm leading-7 text-slate-600 md:min-h-[5.5rem]">
                {step.description}
              </p>
            </div>
            {index < JOURNEY_STEPS.length - 1 ? (
              <span className="absolute -right-3.5 top-1/2 z-10 hidden h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-blue-100 bg-white text-[var(--brand-blue)] shadow-sm md:flex">
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function CapabilityCard({
  capability,
  included,
}: {
  capability: AgentCapability;
  included: boolean;
}) {
  const Icon = capability.icon;
  return (
    <article className="group flex h-full flex-col rounded-[26px] border border-slate-200 bg-white p-7 shadow-[0_16px_45px_rgba(15,23,42,0.05)] transition hover:-translate-y-1 hover:border-blue-200 hover:shadow-[0_24px_60px_rgba(37,99,235,0.12)]">
      <div className="flex items-start justify-between gap-4">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-[var(--brand-blue)]">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-700">
          {included ? 'Launch Access' : 'Supported workspace'}
        </span>
      </div>
      <p className="mt-6 text-xs font-bold uppercase tracking-[0.17em] text-slate-500">
        {capability.label}
      </p>
      <h3 className="mt-3 text-2xl font-bold leading-tight tracking-[-0.03em] text-slate-950">
        {capability.title}
      </h3>
      <p className="mt-4 flex-1 text-sm leading-8 text-slate-600">{capability.description}</p>
      <a
        href={getAccountAuthHref('register', capability.href, { registerRole: 'agent' })}
        className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-slate-950 underline decoration-slate-300 underline-offset-4 transition group-hover:decoration-slate-950"
      >
        Explore {capability.label.toLowerCase()}
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </a>
    </article>
  );
}

function LaunchAccessCard({
  product,
  loading = false,
}: {
  product?: CommercialProduct;
  loading?: boolean;
}) {
  if (loading) {
    return (
      <div
        data-testid="agent-launch-access-loading-card"
        role="status"
        className="rounded-[30px] border border-blue-100 bg-white p-7 shadow-[0_24px_65px_rgba(0,92,168,0.08)] md:p-9"
      >
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--brand-blue)]">
          Agent Launch Access
        </p>
        <h3 className="mt-4 text-3xl font-bold tracking-[-0.03em] text-slate-950">
          Checking the current offer
        </h3>
        <p className="mt-4 text-sm leading-7 text-slate-600">
          Price, term and limits appear only after the current product catalogue is verified.
        </p>
        <div className="mt-8 space-y-3" aria-hidden="true">
          <div className="h-12 animate-pulse rounded-xl bg-slate-100" />
          <div className="h-12 animate-pulse rounded-xl bg-slate-100" />
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div
        data-testid="agent-launch-access-unavailable-card"
        className="rounded-[30px] border border-slate-200 bg-white p-7 text-slate-950 shadow-[0_28px_80px_rgba(15,23,42,0.12)]"
      >
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--brand-blue)]">
          Agent Launch Access
        </p>
        <h3 className="mt-4 text-3xl font-bold">Commercial details unavailable</h3>
        <p className="mt-4 text-sm leading-7 text-slate-600">
          You can still create your Agent account and begin setting up your public presence. If you
          need help while Launch Access details are unavailable, Property Listify can assist you.
        </p>
        <a
          href={AGENT_ACCOUNT_START_HREF}
          className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--conversion)] px-5 py-3.5 text-sm font-bold text-white transition hover:bg-[var(--conversion-hover)]"
        >
          Create your Agent account <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </a>
        <a
          href="/contact"
          className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 py-3.5 text-sm font-bold text-slate-950 transition hover:border-slate-950"
        >
          Contact Property Listify <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </a>
      </div>
    );
  }

  const price = getCommercialPricePresentation(product);
  const term = getCommercialTermPresentation(product);
  const action = getCommercialActionPresentation(product);
  const limits = getCommercialPresentationLimits(product);
  const actionHref =
    product.productKey === 'agent_launch_access'
      ? '/agent/select-package'
      : action.href || '/contact';

  return (
    <div
      data-testid="agent-launch-access-card"
      className="rounded-[30px] border border-blue-200 bg-white p-7 shadow-[0_30px_90px_rgba(15,23,42,0.18)] md:p-9"
    >
      <div className="flex items-start justify-between gap-5">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--brand-blue)]">
            Agent Launch Access
          </p>
          <h3 className="mt-4 text-3xl font-bold tracking-[-0.03em] text-slate-950">
            {product.displayName}
          </h3>
        </div>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-[var(--brand-blue)]">
          <ShieldCheck className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>

      <div className="mt-8 flex flex-wrap items-end justify-between gap-5 border-b border-slate-200 pb-8">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">Once-off</p>
          <p className="mt-2 font-mono text-5xl font-semibold tracking-[-0.06em] text-slate-950">
            {price.label}
          </p>
          {price.period ? (
            <p className="mt-1 text-sm font-semibold text-slate-500">{price.period.trim()}</p>
          ) : null}
        </div>
        <div className="rounded-2xl bg-blue-50 px-4 py-3 text-right">
          <p className="text-xs font-semibold text-slate-500">Access period</p>
          <p className="mt-1 text-xl font-extrabold text-[var(--brand-blue)]">{term.label}</p>
        </div>
      </div>

      <div className="mt-8 space-y-4">
        <p className="font-semibold text-slate-800">Plan features</p>
        {product.benefits.map(benefit => (
          <div key={benefit} className="flex items-start gap-2.5 text-sm leading-6 text-slate-700">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center text-[var(--brand-blue)]">
              <Check className="h-4 w-4" aria-hidden="true" />
            </span>
            <span>{benefit}</span>
          </div>
        ))}
        {limits.map(([key, value]) => (
          <div key={key} className="flex items-start gap-2.5 text-sm leading-6 text-slate-700">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center text-[var(--brand-blue)]">
              <Check className="h-4 w-4" aria-hidden="true" />
            </span>
            <span>
              {formatCommercialLimitLabel(key)}: {formatLimit(value)}
            </span>
          </div>
        ))}
      </div>

      <div className="mt-8 rounded-2xl bg-slate-50 px-5 py-5 text-sm leading-6 text-slate-600">
        <p className="font-semibold text-slate-800">How activation works</p>
        <p className="mt-2">
          After profile approval, request an invoice, pay by manual EFT and select “I’ve paid”. Finance verification starts the
          {` ${term.label.toLowerCase()}`} period.{' '}
          {term.renewalLabel || 'There is no automatic renewal.'}
        </p>
      </div>

      <a
        href={actionHref}
        className="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--conversion)] px-5 py-4 text-sm font-bold text-white shadow-lg shadow-orange-900/15 transition hover:bg-[var(--conversion-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2"
      >
        {action.label} <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </a>
      <a
        href="/agents"
        className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 py-4 text-sm font-bold text-slate-950 transition hover:border-slate-950"
      >
        See agent presences <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </a>
      <p className="mt-4 text-center text-xs leading-5 text-slate-500">
        Activation completes after finance verifies your manual EFT payment.
      </p>
    </div>
  );
}

function FaqSection() {
  return (
    <section id="agent-faq" className="scroll-mt-20 border-t border-slate-200 bg-white py-24 md:py-32">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <SectionIntro
          align="center"
          eyebrow="Agent questions"
          title="Clear answers before you decide."
        >
          Launch Access is deliberately straightforward: a fixed 90-day period, assisted payment,
          and no promise of guaranteed market results.
        </SectionIntro>
        <div className="mt-12 divide-y divide-slate-200 rounded-[28px] border border-slate-200 bg-slate-50 px-5 sm:px-8 lg:px-10">
          {FAQS.map(item => (
            <details key={item.question} className="group py-7">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 text-left text-base font-bold text-slate-950 sm:text-lg [&::-webkit-details-marker]:hidden">
                {item.question}
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[var(--brand-blue)] shadow-sm">
                  <ArrowDown
                    className="h-4 w-4 transition group-open:rotate-180"
                    aria-hidden="true"
                  />
                </span>
              </summary>
              <p className="mt-4 max-w-4xl text-base leading-7 text-slate-600">{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}


const AGENT_COMMERCIAL_NAVIGATION = [
  { label: 'For Agents', href: '#top' },
  { label: 'Client Acquisition', href: '#clients' },
  { label: 'Workspace', href: '#agent-workspace' },
  { label: 'Pricing', href: '#launch-access' },
  { label: 'FAQs', href: '#agent-faq' },
] as const;

const CLIENT_OPPORTUNITIES = [
  {
    title: 'Buyers',
    image: '/images/agent-acquisition/buyers-520.webp',
    alt: 'Detached South African home beneath a flowering tree',
    description:
      'Prospective buyers can ask the listing agent about an approved sale property.',
    action: 'Browse homes for sale',
    href: '/property-for-sale',
  },
  {
    title: 'Sellers',
    image: '/images/agent-acquisition/sellers-520.webp',
    alt: 'Modern home with a landscaped pool courtyard',
    description:
      'Owners can find an approved agent profile and ask about selling before a property is listed.',
    action: 'Find an agent',
    href: '/agents',
  },
  {
    title: 'Tenants',
    image: '/images/agent-acquisition/tenants-520.webp',
    alt: 'Bright apartment living room opening onto a balcony',
    description:
      'Renters can enquire with the listing agent about an approved rental property.',
    action: 'Browse homes to rent',
    href: '/property-to-rent',
  },
  {
    title: 'Landlords',
    image: '/images/agent-acquisition/landlords-520.webp',
    alt: 'Contemporary apartment building among mature trees',
    description:
      'Owners can find an approved agent profile and ask about letting before a property is listed.',
    action: 'Find an agent',
    href: '/agents',
  },
] as const;

type AgentLandingMode = 'open' | 'loading' | 'closed' | 'unavailable';

function AgentAcquisitionHero({
  mode,
  product,
}: {
  mode: AgentLandingMode;
  product?: CommercialProduct;
}) {
  const price = product ? getCommercialPricePresentation(product) : null;
  const term = product ? getCommercialTermPresentation(product) : null;
  const limit = product?.limits.max_active_listings;
  const isOpen = mode === 'open';
  const primaryHref = isOpen ? AGENT_ACCOUNT_START_HREF : AGENT_PREPARATION_START_HREF;
  const primaryLabel =
    isOpen && price
      ? 'Get started for ' + price.label
      : isOpen
        ? 'Create your Agent account'
        : 'Set up your agent profile';

  return (
    <section
      id="top"
      data-commercial-hero="true"
      className="scroll-mt-20 relative mx-auto w-full max-w-[1600px] overflow-hidden bg-[#f7fafc]"
    >
      <div className="mx-auto w-[88%] max-w-[1408px] pb-0 min-[781px]:pb-[clamp(68px,6vw,96px)]">
        <div className="relative z-10 pb-6 pt-11 min-[781px]:w-[48vw] min-[781px]:max-w-[680px] min-[781px]:pb-0 min-[781px]:pt-[clamp(68px,6vw,96px)]">
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--brand-blue)] min-[961px]:gap-3 min-[961px]:text-[13px] min-[961px]:tracking-[0.14em]">
            <span className="h-0.5 w-7 bg-[var(--brand-blue)]" aria-hidden="true" />
            For independent property agents
          </p>
          <h1 className="mt-[22px] text-[clamp(32px,9.3vw,52px)] font-extrabold leading-[1.045] tracking-[-0.054em] text-slate-950 min-[781px]:text-[clamp(38px,4.5vw,64px)]">
            <span className="block">Grow your property</span>{' '}
            <span className="block">business with</span>{' '}
            <span className="text-[var(--brand-blue)] block">Property Listify.</span>
          </h1>
          <p className="mt-[22px] max-w-[555px] text-[16px] leading-[1.6] text-slate-700 min-[781px]:text-[18px]">
            Showcase your properties, help sellers and landlords find you, and manage every enquiry
            in one workspace.
          </p>
          <div className="mt-[30px] flex flex-col gap-3 min-[781px]:max-w-[360px] min-[1060px]:max-w-none min-[1060px]:flex-row min-[1060px]:flex-wrap">
            <a
              href={primaryHref}
              className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-[var(--conversion)] px-5 py-3 text-[15px] font-bold text-slate-950 shadow-md shadow-orange-900/15 transition hover:bg-[var(--conversion-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-950 focus-visible:ring-offset-2"
            >
              {primaryLabel}
              <ArrowRight className="size-4" aria-hidden="true" />
            </a>
            <a
              href="#agent-workspace"
              className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-blue-200 bg-white px-5 py-3 text-[15px] font-bold text-slate-950 transition hover:border-[var(--brand-blue)] hover:text-[var(--brand-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] focus-visible:ring-offset-2"
            >
              Explore the workspace
              <ArrowDown className="size-4" aria-hidden="true" />
            </a>
          </div>
        </div>

        <div className="relative -mx-[6vw] h-[clamp(235px,64vw,375px)] min-[781px]:absolute min-[781px]:inset-y-0 min-[781px]:right-0 min-[781px]:mx-0 min-[781px]:h-auto min-[781px]:w-[66%] min-[1251px]:w-[72%]">
          <picture>
            <source
              type="image/webp"
              srcSet="/images/agent-acquisition/hero-768.webp 768w, /images/agent-acquisition/hero-1440.webp 1440w"
              sizes="(max-width: 780px) 100vw, (max-width: 1250px) 66vw, (max-width: 1600px) 72vw, 1152px"
            />
            <img
              src="/images/agent-acquisition/hero-1440.webp"
              alt="Independent property agent standing outside a contemporary Gauteng home"
              className="absolute inset-0 size-full object-cover object-[50%_5%] min-[781px]:object-[60%_5%] min-[1251px]:object-[50%_5%]"
              width="1440"
              height="960"
              loading="eager"
              fetchPriority="high"
              decoding="async"
            />
          </picture>
          <div
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(#f7fafc,transparent_16%)] min-[781px]:hidden"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-0 hidden min-[781px]:block"
            style={{
              backgroundImage:
                'linear-gradient(90deg, #f7fafc 1%, rgba(247,250,252,.96) 25%, transparent 54%)',
            }}
            aria-hidden="true"
          />
        </div>
        {product && price && term ? (
          <ul
            aria-label="Agent Launch Access offer"
            className="relative z-10 -mx-[6vw] grid grid-cols-2 gap-x-3 gap-y-[18px] bg-blue-50 px-[5vw] py-6 text-center text-[13px] font-semibold leading-[1.4] text-slate-700 max-[349px]:grid-cols-1 min-[580px]:grid-cols-4 min-[781px]:mx-0 min-[781px]:w-fit min-[781px]:grid-cols-[max-content_max-content] min-[781px]:gap-x-[22px] min-[781px]:gap-y-3 min-[781px]:bg-transparent min-[781px]:p-0 min-[781px]:pt-[22px] min-[781px]:text-left min-[781px]:text-[14px] min-[1351px]:flex"
          >
            {[
              { Icon: CircleDollarSign, label: `${price.label} once-off` },
              { Icon: CalendarDays, label: term.label },
              ...(limit !== undefined
                ? [{ Icon: House, label: `Up to ${formatLimit(limit)} active listings` }]
                : []),
              { Icon: RefreshCwOff, label: 'No automatic renewal' },
            ].map(({ Icon, label }) => (
              <li
                key={label}
                className="flex min-w-0 flex-col items-center gap-[7px] text-balance min-[781px]:flex-row"
              >
                <Icon className="size-[18px] shrink-0 text-[var(--brand-blue)]" aria-hidden="true" />
                <span>{label}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="relative z-10 max-w-[46vw] pt-5 text-sm leading-5 text-slate-600 max-[780px]:max-w-none max-[780px]:pb-5">
            {mode === 'open'
              ? 'Current access details are shown only after the Agent offer is verified.'
              : 'Profile, listing and enquiry access follow the current approval and activation rules.'}
          </p>
        )}
      </div>
    </section>
  );
}

function AgentAvailabilityNotice({
  mode,
  onRetry,
}: {
  mode: Exclude<AgentLandingMode, 'open'>;
  onRetry?: () => void;
}) {
  if (mode === 'loading') {
    return (
      <div className="mx-auto max-w-7xl px-4 pt-5 sm:px-6 lg:px-8">
        <div
          role="status"
          data-testid="agent-commercial-availability-loading"
          className="flex items-center gap-3 rounded-2xl border border-blue-100 bg-white px-4 py-4 text-sm text-slate-700 shadow-sm"
        >
          <span className="size-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" aria-hidden="true" />
          Checking current Agent Launch Access availability. Paid actions remain unavailable until it is verified.
        </div>
      </div>
    );
  }

  if (mode === 'unavailable') {
    return (
      <div className="mx-auto max-w-7xl px-4 pt-5 sm:px-6 lg:px-8">
        <div
          role="alert"
          data-testid="agent-commercial-availability-error"
          className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between"
        >
          <p>Agent Launch Access could not be verified. Paid actions remain unavailable.</p>
          <button
            type="button"
            className="min-h-10 self-start font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 sm:self-auto"
            onClick={onRetry}
          >
            Retry availability check
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pt-5 sm:px-6 lg:px-8">
      <CommercialActivationNotice
        title={PUBLIC_PUBLISHING_NOTICE.title}
        message="You can set up your Agent account and professional profile. Publishing and paid plans are not open here."
      />
    </div>
  );
}

function ClientOpportunitySection({ accessOpen }: { accessOpen: boolean }) {
  return (
    <section id="clients" className="scroll-mt-20 bg-white py-16 sm:py-20 lg:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionIntro
          eyebrow="Client acquisition"
          title="Four ways to meet your next client."
          align="center"
        >
          {accessOpen
            ? 'Connect your public profile and approved listings to the people looking to buy, sell, rent or let.'
            : 'When profiles, listings and commercial access are approved, Property Listify connects the people looking to buy, sell, rent or let.'}
        </SectionIntro>

        <div className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {CLIENT_OPPORTUNITIES.map(opportunity => (
            <article
              key={opportunity.title}
              className="group overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-sm transition hover:-translate-y-1 hover:border-blue-300 hover:shadow-lg"
            >
              <div className="aspect-[1.62/1] overflow-hidden bg-blue-50">
                <img
                  src={opportunity.image}
                  alt={opportunity.alt}
                  width="520"
                  height="520"
                  loading="lazy"
                  decoding="async"
                  className="size-full object-cover transition duration-300 group-hover:scale-[1.03]"
                />
              </div>
              <div className="p-5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-xl font-bold tracking-tight text-slate-950">{opportunity.title}</h3>
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-lg text-[var(--brand-blue)]" aria-hidden="true">
                    +
                  </span>
                </div>
                <p className="mt-3 min-h-[3.5rem] text-sm leading-6 text-slate-600">
                  {opportunity.description}
                </p>
                <a
                  href={opportunity.href}
                  className="mt-5 inline-flex min-h-10 items-center gap-2 text-sm font-bold text-[var(--brand-blue)] underline decoration-blue-200 underline-offset-4 transition hover:decoration-[var(--brand-blue)] focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]"
                >
                  {opportunity.action}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </a>
              </div>
            </article>
          ))}
        </div>
        <p className="mx-auto mt-6 max-w-4xl text-center text-xs leading-6 text-slate-500">
          Direct profile enquiries depend on an approved public profile and active access. Listing
          enquiries require an approved published property. Search is organic; placement and lead
          volume are not guaranteed.
        </p>
      </div>
    </section>
  );
}

function AgentProfileShowcase() {
  return (
    <section id="agent-profile" className="bg-[#f2f8ff] py-16 sm:py-20 lg:py-24">
      <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-[.9fr_1.1fr] lg:gap-16 lg:px-8">
        <div>
          <p className="flex items-center gap-3 text-xs font-bold uppercase tracking-[0.18em] text-[var(--brand-blue)]">
            <span className="h-0.5 w-7 bg-[var(--brand-blue)]" aria-hidden="true" />
            Your professional profile
          </p>
          <h2 className="mt-5 max-w-xl text-3xl font-extrabold leading-tight tracking-[-0.045em] text-slate-950 sm:text-4xl">
            Give local clients a place to find you.
          </h2>
          <p className="mt-5 max-w-xl text-base leading-7 text-slate-700">
            Share one public profile with your service areas, professional focus and approved
            properties. Owners can start a sale or letting conversation before there is a listing.
          </p>
          <div className="mt-7 space-y-5">
            <div className="flex gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white text-[var(--brand-blue)] shadow-sm">
                <MapPin className="size-5" aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-bold text-slate-950">Show where you work</h3>
                <p className="mt-1 max-w-lg text-sm leading-6 text-slate-600">
                  Choose canonical coverage areas and tell clients whether you handle sales,
                  rentals or both.
                </p>
              </div>
            </div>
            <div className="flex gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white text-[var(--brand-blue)] shadow-sm">
                <HomeIcon className="size-5" aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-bold text-slate-950">Put approved listings in context</h3>
                <p className="mt-1 max-w-lg text-sm leading-6 text-slate-600">
                  Clients can see available properties and use the supported enquiry route.
                </p>
              </div>
            </div>
          </div>
          <a
            href="/agents"
            className="mt-8 inline-flex min-h-11 items-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-3 text-sm font-bold text-slate-900 transition hover:border-[var(--brand-blue)] hover:text-[var(--brand-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] focus-visible:ring-offset-2"
          >
            Explore public agent profiles
            <ArrowRight className="size-4" aria-hidden="true" />
          </a>
        </div>

        <figure className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-48 overflow-hidden bg-slate-200 sm:h-56">
            <img
              src="/images/agent-acquisition/agent-profile-cover.webp"
              alt=""
              width="1440"
              height="617"
              loading="lazy"
              decoding="async"
              className="size-full object-cover object-[center_54%]"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-slate-950/10 to-transparent" aria-hidden="true" />
            <span className="absolute left-4 top-4 rounded-full border border-white/80 bg-white/95 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.11em] text-slate-700 shadow-sm">
              Illustrative Agent microsite
            </span>
            <div className="absolute inset-x-5 bottom-4 flex items-end justify-between gap-4 text-white sm:inset-x-6 sm:bottom-5">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/80">Property Practitioner</p>
                <p className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">Your name</p>
                <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-white/90">
                  <MapPin className="size-3.5" aria-hidden="true" />
                  Your service areas
                </p>
              </div>
              <span className="flex size-12 shrink-0 items-center justify-center rounded-full border border-white/70 bg-white/90 text-[var(--brand-blue)] shadow-sm" aria-label="Profile photo placeholder">
                <UserRound className="size-6" aria-hidden="true" />
              </span>
            </div>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-sm leading-6 text-slate-600">
              Your professional introduction, areas of expertise and current properties appear here.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">Your specialisations</span>
              <span className="rounded-md bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">Sales or rentals</span>
              <span className="rounded-md bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600">Available properties</span>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
              <span className="inline-flex min-h-10 items-center rounded-lg bg-[var(--brand-blue)] px-4 text-xs font-bold text-white">Contact agent</span>
              <span className="inline-flex min-h-10 items-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700">WhatsApp, when configured</span>
              <span className="text-[10px] leading-4 text-slate-500">Enquiry options follow profile and access rules.</span>
            </div>
          </div>
        </figure>
      </div>
    </section>
  );
}

function HomeIcon({ className }: { className?: string }) {
  return <Search className={className} aria-hidden="true" />;
}

function AgentWorkspaceSection({ product }: { product?: CommercialProduct }) {
  return (
    <section id="agent-workspace" className="scroll-mt-20 bg-white py-16 sm:py-20 lg:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionIntro eyebrow="Your daily workspace" title="From first enquiry to follow-up." align="center">
          Keep listings, conversations and next actions close together as you work through your day.
        </SectionIntro>
        <figure className="mt-8 overflow-hidden rounded-2xl border border-slate-200 bg-[#f5f7fb] p-2 sm:mt-9 sm:p-3 lg:p-4">
          <figcaption className="mb-4 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-600">
            <span className="font-bold uppercase tracking-[0.1em] text-[var(--brand-blue)]">
              Your dashboard workspace
            </span>
            <span>Illustrative screen; names, counts and appointments are sample data.</span>
          </figcaption>
          <AgentWorkspacePreview />
        </figure>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {AGENT_CAPABILITIES.map(capability => {
            const included = product
              ? hasMatchingBenefit(product, capability.matches) || capability.matches.length === 0
              : false;
            return <CapabilityCard key={capability.label} capability={capability} included={included} />;
          })}
        </div>
      </div>
    </section>
  );
}

function AgentListingJourneySection() {
  return (
    <section id="property-marketing" className="bg-[#f6faff] py-16 sm:py-20 lg:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionIntro
          eyebrow="Property marketing"
          title="A clearer path from property details to a real enquiry."
          align="center"
        >
          Submit each listing for review. Approved properties can appear in normal public discovery,
          where buyers and tenants can contact the listed agent about that property.
        </SectionIntro>
        <AgentWorkflow />
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <a
            href={AGENT_ACCOUNT_START_HREF}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--brand-blue)] px-5 py-3 text-sm font-bold text-white transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] focus-visible:ring-offset-2"
          >
            Create your Agent account
            <ArrowRight className="size-4" aria-hidden="true" />
          </a>
          <a
            href="/explore"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-blue-200 bg-white px-5 py-3 text-sm font-bold text-slate-900 transition hover:border-[var(--brand-blue)] hover:text-[var(--brand-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] focus-visible:ring-offset-2"
          >
            Explore public discovery
            <ArrowRight className="size-4" aria-hidden="true" />
          </a>
        </div>
        <p className="mx-auto mt-5 max-w-3xl text-center text-xs leading-5 text-slate-500">
          Launch Access does not purchase sponsored placement or guarantee traffic, enquiries or sales.
          Profile, listing, verification and anti-abuse rules continue to apply.
        </p>
      </div>
    </section>
  );
}

export function AgentCommercialLandingPage() {
  const catalog = useCommercialCatalog('agent');
  const product = catalog.data?.products.find(
    item => item.productKey === 'agent_launch_access' && item.term.kind === 'paid_launch_access',
  );

  return (
    <div className="min-h-screen bg-white text-slate-950">
      <SEOHead
        title="Property Listify for Agents | Grow Your Property Business"
        description="Discover how Property Listify connects independent agents with buyers, sellers, tenants and landlords, while supporting listings, enquiries and follow-up."
        canonicalUrl="/advertise/sell/agents"
      />
      <CommercialLandingNavigation
        items={AGENT_COMMERCIAL_NAVIGATION}
        navigationLabel="Agent commercial navigation"
        alignWithAgentHero
        signInHref={getAccountAuthHref('signin', '/agent/select-package')}
        getStartedHref={AGENT_ACCOUNT_START_HREF}
      />

      <main id="main-content">
        <AgentAcquisitionHero mode="open" product={product} />

        <ClientOpportunitySection accessOpen />
        <AgentProfileShowcase />
        <AgentWorkspaceSection product={product} />
        <AgentListingJourneySection />

        <section id="launch-access" className="scroll-mt-20 bg-[#f1f7fc] py-12 sm:py-16">
          <div className="mx-auto grid max-w-7xl items-center gap-6 px-4 sm:px-6 lg:grid-cols-[.9fr_1.1fr] lg:gap-10 lg:px-8">
            <div>
              <p className="flex items-center gap-3 text-xs font-bold uppercase tracking-[0.18em] text-[var(--brand-blue)]">
                <span className="h-0.5 w-7 bg-[var(--brand-blue)]" aria-hidden="true" />
                Start with a clear process
              </p>
              <h2 className="mt-5 max-w-xl text-3xl font-extrabold leading-tight tracking-[-0.045em] text-slate-950 sm:text-4xl">
                From your profile to active access.
              </h2>
              <p className="mt-5 max-w-xl text-base leading-7 text-slate-700">
                Follow the existing Agent onboarding and finance review steps. The card shows the
                current catalogue offer, listing limit and access period.
              </p>
              <ol className="mt-6 grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
                {[
                  ['01', 'Create and verify your account'],
                  ['02', 'Complete your professional profile for review'],
                  ['03', 'After approval, request an invoice and pay by EFT'],
                ].map(([step, label]) => (
                  <li key={step} className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-white/80 px-3 py-3">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white text-xs font-bold text-[var(--brand-blue)] shadow-sm">{step}</span>
                    <span className="text-sm font-semibold leading-5 text-slate-800">{label}</span>
                  </li>
                ))}
              </ol>
              <div className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-600">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[var(--brand-blue)]" aria-hidden="true" />
                Finance confirmation activates the access period. No payment is taken on this page.
              </div>
            </div>
            <LaunchAccessCard product={product} loading={catalog.isLoading} />
          </div>
        </section>

        <FaqSection />

        <section className="bg-white py-14 sm:py-16">
          <div className="mx-auto flex max-w-5xl flex-col items-start justify-between gap-5 rounded-3xl border border-blue-100 bg-[#f3f8ff] px-5 py-7 sm:flex-row sm:items-center sm:px-8">
            <div>
              <h2 className="text-xl font-bold text-slate-950 sm:text-2xl">
                Put your professional presence to work.
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Continue to Agent registration and review the current access option.
              </p>
            </div>
            <a
              href={AGENT_ACCOUNT_START_HREF}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--conversion)] px-5 py-3 text-sm font-bold text-white transition hover:bg-[var(--conversion-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2"
            >
              Create your Agent account
              <ArrowRight className="size-4" aria-hidden="true" />
            </a>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}

function PreparationFaqSection() {
  return (
    <section id="agent-faq" className="scroll-mt-20 bg-white py-16 sm:py-20">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <SectionIntro eyebrow="Agent questions" title="Clear answers before you begin." align="center">
          Account creation and profile preparation do not start paid access or publish a property.
        </SectionIntro>
        <div className="mt-8 divide-y divide-blue-100 rounded-2xl border border-blue-100 bg-white px-5 sm:px-8">
          <details className="py-5">
            <summary className="cursor-pointer text-left font-bold text-slate-950">Can I set up a profile now?</summary>
            <p className="mt-3 text-sm leading-6 text-slate-600">Yes. Create an Agent account, verify your email and complete your professional profile for review.</p>
          </details>
          <details className="py-5">
            <summary className="cursor-pointer text-left font-bold text-slate-950">Can I publish a property now?</summary>
            <p className="mt-3 text-sm leading-6 text-slate-600">Publishing requires active commercial access and an approved profile. Paid plans are currently unavailable here.</p>
          </details>
          <details className="py-5">
            <summary className="cursor-pointer text-left font-bold text-slate-950">Are leads or sales guaranteed?</summary>
            <p className="mt-3 text-sm leading-6 text-slate-600">No. Property Listify does not guarantee traffic, enquiries, sales or rental outcomes.</p>
          </details>
        </div>
      </div>
    </section>
  );
}

function PreparationAccessCard({
  mode,
}: {
  mode: Exclude<AgentLandingMode, 'open'>;
}) {
  if (mode === 'loading') {
    return (
      <div
        id="launch-access"
        data-testid="agent-launch-access-loading-card"
        role="status"
        className="rounded-3xl border border-blue-100 bg-white p-6 shadow-sm sm:p-8"
      >
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--brand-blue)]">
          Agent Launch Access
        </p>
        <h2 className="mt-3 text-2xl font-bold text-slate-950">Checking current availability</h2>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          No price or paid action is shown until the commercial authority responds.
        </p>
      </div>
    );
  }

  if (mode === 'unavailable') {
    return (
      <div
        id="launch-access"
        data-testid="agent-launch-access-unavailable-card"
        className="rounded-3xl border border-amber-200 bg-amber-50 p-6 sm:p-8"
      >
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-amber-900">
          Agent Launch Access
        </p>
        <h2 className="mt-3 text-2xl font-bold text-slate-950">Offer details are unavailable</h2>
        <p className="mt-3 text-sm leading-6 text-slate-700">
          We could not verify the current commercial details. Paid actions remain closed until the
          approved availability and product catalogue can be checked.
        </p>
      </div>
    );
  }

  return (
    <div
      id="launch-access"
      data-testid="agent-launch-access-closed-card"
      className="rounded-3xl border border-amber-200 bg-white p-6 shadow-sm sm:p-8"
    >
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-amber-900">
        What is not open yet
      </p>
      <h2 className="mt-3 text-2xl font-bold text-slate-950">Publishing opens later.</h2>
      <p className="mt-3 text-sm leading-6 text-slate-600">
        Paid plans are unavailable here. You can set up your Agent profile, but listing publication
        requires active access and an approved profile.
      </p>
      <a
        href={AGENT_PREPARATION_START_HREF}
        className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--conversion)] px-4 py-3 text-sm font-bold text-white transition hover:bg-[var(--conversion-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2"
      >
        Set up your agent profile
        <ArrowRight className="size-4" aria-hidden="true" />
      </a>
    </div>
  );
}

function AgentPreparationLandingPage({
  mode,
  onRetry,
}: {
  mode: Exclude<AgentLandingMode, 'open'>;
  onRetry?: () => void;
}) {
  return (
    <div className="min-h-screen bg-white text-slate-950">
      <SEOHead
        title="Property Listify for Agents | Professional Profile Setup"
        description="Set up your professional Agent profile and prepare your Property Listify presence."
        canonicalUrl="/advertise/sell/agents"
      />
      <CommercialLandingNavigation
        items={AGENT_COMMERCIAL_NAVIGATION}
        navigationLabel="Agent commercial navigation"
        alignWithAgentHero
        signInHref={getAccountAuthHref('signin', '/agent/setup')}
        getStartedHref={AGENT_PREPARATION_START_HREF}
        getStartedLabel="Set up profile"
      />

      <main id="main-content">
        <AgentAcquisitionHero mode={mode} />
        <AgentAvailabilityNotice mode={mode} onRetry={onRetry} />
        <ClientOpportunitySection accessOpen={false} />
        <AgentProfileShowcase />
        <AgentWorkspaceSection />
        <AgentListingJourneySection />

        <section className="bg-[#eaf4ff] py-14 sm:py-16">
          <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
            <PreparationAccessCard mode={mode} />
          </div>
        </section>

        <PreparationFaqSection />

        <section className="bg-white py-12">
          <div className="mx-auto max-w-5xl rounded-3xl border border-blue-100 bg-[#f3f8ff] px-5 py-7 sm:px-8">
            <h2 className="text-xl font-bold text-slate-950">Build your professional presence.</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Start an Agent account and complete your profile. This does not create a subscription
              or publish a property.
            </p>
            <a
              href={AGENT_PREPARATION_START_HREF}
              className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--conversion)] px-4 py-3 text-sm font-bold text-white transition hover:bg-[var(--conversion-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2"
            >
              Set up your agent profile
              <ArrowRight className="size-4" aria-hidden="true" />
            </a>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}

export default function AgentProductLandingPage() {
  const availability = useCommercialProductAvailability('agent_launch_access');

  if (availability.isError) {
    return <AgentPreparationLandingPage mode="unavailable" onRetry={() => void availability.refetch()} />;
  }
  if (availability.isLoading && !availability.data) {
    return <AgentPreparationLandingPage mode="loading" />;
  }
  if (!availability.isAvailable) {
    return <AgentPreparationLandingPage mode="closed" />;
  }

  return (
    <>
      {availability.salesPaused ? <SalesPauseNotice /> : null}
      <AgentCommercialLandingPage />
    </>
  );
}
