import React, { useEffect } from 'react';
import {
  ArrowDown,
  ArrowRight,
  BellRing,
  Check,
  CalendarDays,
  Clock3,
  CircleDollarSign,
  House,
  Mail,
  Minus,
  Plus,
  RefreshCwOff,
  Inbox,
  ListChecks,
  MapPin,
  MessageSquareText,
  Search,
  Share2,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { Footer } from '@/components/Footer';
import { SEOHead } from '@/components/advertise/SEOHead';
import { CommercialLandingNavigation } from '@/components/advertise/CommercialLandingNavigation';
import {
  CommercialActivationNotice,
  PUBLIC_PUBLISHING_NOTICE,
} from '@/components/commercial/CommercialActivationNotice';
import { AgentWorkspacePreview } from './AgentWorkspacePreview';
import { AgentAcquisitionCards } from './AgentAcquisitionCards';
import { useCommercialCatalog, type CommercialProduct } from '@/hooks/useCommercialCatalog';
import { useCommercialProductAvailability } from '@/hooks/useCommercialProductAvailability';
import {
  formatCommercialLimitValue,
  getCommercialActionPresentation,
  getCommercialPricePresentation,
  getCommercialTermPresentation,
} from '@/lib/commercialCatalog';
import { getAccountAuthHref } from '@/lib/publicNavigation';
import { SUPPORT_EMAIL, SUPPORT_WHATSAPP_URL } from '@shared/supportContact';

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
};

const AGENT_CAPABILITIES: readonly AgentCapability[] = [
  {
    label: 'Listings',
    title: 'Listings',
    description: 'Create, update and manage your sale and rental listings in one place.',
    href: '/agent/listings',
    icon: ListChecks,
  },
  {
    label: 'Enquiries',
    title: 'Enquiries',
    description: 'See who contacted you, which property they’re interested in and what they need.',
    href: '/agent/leads',
    icon: Inbox,
  },
  {
    label: 'Follow-ups',
    title: 'Follow-ups',
    description: 'Record conversations, set reminders and keep track of your next actions.',
    href: '/agent/productivity',
    icon: BellRing,
  },
  {
    label: 'Agent profile',
    title: 'Agent profile',
    description: 'Manage your professional details, service areas and public profile.',
    href: '/agent/setup',
    icon: UserRound,
  },
] as const;

const JOURNEY_STEPS = [
  {
    label: 'Listing details',
    title: 'Create your listing',
    description: 'Add your property information for sale or rent.',
    icon: House,
  },
  {
    label: 'Review',
    title: 'Submit for approval',
    description: 'Each listing is reviewed before it can be published.',
    icon: ListChecks,
  },
  {
    label: 'Public discovery',
    title: 'Approved listings can appear',
    description: 'Eligible properties can appear in normal public search.',
    icon: Search,
  },
  {
    label: 'Property enquiries',
    title: 'Clients can contact you',
    description: 'Buyers and tenants can contact the listed agent about that property.',
    icon: MessageSquareText,
  },
] as const;

function formatLimit(value: unknown) {
  return formatCommercialLimitValue(value);
}

const AGENT_LAUNCH_ACCESS_FEATURES = {
  listings: 'Agent listing management',
  profile: 'Agent profile and directory',
  enquiries: 'Lead and enquiry access',
} as const;

function getAgentLaunchAccessBenefits(product: CommercialProduct) {
  const features = new Set(product.benefits.map(benefit => benefit.trim()));
  const listingLimit = product.limits.max_active_listings;
  const hasPositiveListingLimit =
    listingLimit !== undefined &&
    listingLimit !== null &&
    Number.isFinite(Number(listingLimit)) &&
    Number(listingLimit) > 0;
  const hasCoreFeatures = Object.values(AGENT_LAUNCH_ACCESS_FEATURES).every(feature =>
    features.has(feature),
  );

  if (!hasCoreFeatures || !hasPositiveListingLimit) return null;

  return [
    `Up to ${formatLimit(listingLimit)} active sale and rental listings`,
    'Professional profile and shareable mini-website',
    'Search visibility for eligible profiles and listings',
    'Enquiries through eligible listings and profiles',
    'Lead inbox and contact history',
    'Follow-up reminders',
    'Viewing calendar',
  ];
}

function SectionIntro({
  eyebrow,
  title,
  children,
  align = 'left',
  balanced = false,
}: {
  eyebrow: string;
  title: string;
  children?: React.ReactNode;
  align?: 'left' | 'center';
  balanced?: boolean;
}) {
  return (
    <div className={align === 'center' ? 'mx-auto max-w-3xl text-center' : 'max-w-2xl'}>
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--brand-blue)]">
        {eyebrow}
      </p>
      <h2
        className={
          'mt-4 text-3xl font-bold leading-tight tracking-[-0.045em] text-slate-950 md:text-5xl' +
          (balanced ? ' mx-auto max-w-4xl [text-wrap:balance]' : '')
        }
      >
        {title}
      </h2>
      {children ? (
        <p
          className={
            'mt-5 text-base leading-8 text-slate-600 md:text-lg' +
            (balanced ? ' mx-auto max-w-4xl [text-wrap:balance]' : '')
          }
        >
          {children}
        </p>
      ) : null}
    </div>
  );
}

function AgentWorkflow() {
  return (
    <div className="mt-10 grid auto-rows-fr gap-4 md:grid-cols-2 xl:mt-12 xl:grid-cols-4 xl:gap-5">
      {JOURNEY_STEPS.map((step, index) => {
        const Icon = step.icon;
        return (
          <div key={step.label} className="relative md:pr-1">
            <div className="flex h-full flex-col rounded-[24px] border border-slate-200 bg-white p-6 shadow-[0_16px_45px_rgba(15,23,42,0.05)]">
              <div className="flex items-center justify-between gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-50 text-[var(--brand-blue)]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="font-mono text-xs font-semibold text-slate-600">0{index + 1}</span>
              </div>
              <p className="mt-5 text-[11px] font-semibold tracking-[0.1em] text-[var(--brand-blue)]">
                {step.label}
              </p>
              <h3 className="mt-2 text-xl font-bold leading-tight text-slate-950">{step.title}</h3>
              <p className="mt-3 flex-1 text-sm leading-6 text-slate-600">{step.description}</p>
            </div>
            {index < JOURNEY_STEPS.length - 1 ? (
              <span
                className={`absolute -right-3.5 top-1/2 z-10 h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-blue-100 bg-white text-[var(--brand-blue)] shadow-sm ${index % 2 === 1 ? 'hidden xl:flex' : 'hidden md:flex'}`}
              >
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function CapabilityCard({ capability }: { capability: AgentCapability }) {
  const Icon = capability.icon;
  return (
    <article className="flex h-full flex-col rounded-2xl border border-blue-100 bg-white p-5 shadow-sm">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[var(--brand-blue)]">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <h3 className="mt-4 text-lg font-bold leading-tight text-slate-950 [text-wrap:balance]">
        {capability.title}
      </h3>
      <p className="mt-2 flex-1 text-sm leading-6 text-slate-600 [text-wrap:pretty]">
        {capability.description}
      </p>
      <a
        href={getAccountAuthHref('register', capability.href, { registerRole: 'agent' })}
        className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-bold text-[var(--brand-blue)] underline decoration-blue-200 underline-offset-4 hover:decoration-[var(--brand-blue)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-blue)]"
      >
        Explore {capability.label.toLowerCase()}
        <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
      </a>
    </article>
  );
}

function LaunchAccessCard({
  product,
  loading = false,
  mode,
}: {
  product?: CommercialProduct;
  loading?: boolean;
  mode: AgentLandingMode;
}) {
  if (mode === 'unavailable') {
    return (
      <div
        data-testid="agent-launch-access-unavailable-card"
        role="alert"
        className="rounded-[30px] border border-amber-200 bg-white p-7 text-slate-950 shadow-sm sm:p-8"
      >
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-900">
          Agent Launch Access
        </p>
        <h3 className="mt-4 text-2xl font-bold">Offer details are unavailable</h3>
        <p className="mt-3 text-sm leading-6 text-slate-700">
          We could not verify the current offer and included capabilities. Paid actions remain
          unavailable until the catalogue can be checked.
        </p>
      </div>
    );
  }

  if (loading || mode === 'loading') {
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
  const benefits = getAgentLaunchAccessBenefits(product);

  if (!benefits || price.kind !== 'fixed' || term.label === 'Term configured by Property Listify') {
    return (
      <div
        data-testid="agent-launch-access-unavailable-card"
        role="alert"
        className="rounded-[30px] border border-amber-200 bg-white p-7 text-slate-950 shadow-sm sm:p-8"
      >
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-900">
          Agent Launch Access
        </p>
        <h3 className="mt-4 text-2xl font-bold">Offer details are unavailable</h3>
        <p className="mt-3 text-sm leading-6 text-slate-700">
          The current catalogue does not contain the verified Agent capabilities, price and term
          needed to present this offer. Paid actions remain unavailable until those details are
          confirmed.
        </p>
      </div>
    );
  }

  const actionHref = action.href;
  const offerOpen = mode === 'open' && !action.disabled && Boolean(actionHref);

  return (
    <div
      data-testid="agent-launch-access-card"
      className="rounded-[30px] border border-blue-200 bg-white p-6 shadow-[0_24px_70px_rgba(15,23,42,0.12)] sm:p-8 md:p-9"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-2xl font-extrabold tracking-[-0.03em] text-slate-950 sm:text-3xl">
          {product.displayName}
        </h3>
        <span className="rounded-full bg-blue-50 px-3 py-2 text-xs font-bold text-[var(--brand-blue)] sm:text-sm">
          Introductory offer
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-blue-200 pb-5 sm:mt-4 sm:pb-6">
        <p className="font-mono text-5xl font-semibold tracking-[-0.06em] text-slate-950">
          {price.label}
        </p>
        <p className="text-base font-semibold text-slate-700 sm:text-lg">
          {price.period?.trim()} for {term.label.toLowerCase()}
        </p>
      </div>

      <div className="mt-5 sm:mt-6">
        <h4 className="text-lg font-bold text-slate-950">What’s included</h4>
        <ul className="mt-3">
          {benefits.map(benefit => (
            <li
              key={benefit}
              className="flex items-start gap-3 py-2.5 text-sm leading-6 text-slate-700 sm:text-[15px]"
            >
              <Check className="mt-1 size-4 shrink-0 text-[var(--brand-blue)]" aria-hidden="true" />
              <span>{benefit}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-4 border-t border-blue-100 pt-4">
        <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <ShieldCheck className="size-5 shrink-0 text-[var(--brand-blue)]" aria-hidden="true" />
          {term.renewalLabel || 'No automatic renewal'}
        </p>
        {product.term.kind === 'paid_launch_access' && product.term.requiresVerifiedPayment ? (
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Your {term.label.toLowerCase()} start when we verify your EFT payment.
          </p>
        ) : null}
      </div>

      {offerOpen ? (
        <a
          href={actionHref!}
          className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--conversion)] px-5 py-3.5 text-sm font-bold text-white shadow-sm shadow-orange-900/15 transition hover:bg-[var(--conversion-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2"
        >
          Get Agent Launch Access <ArrowRight className="size-4" aria-hidden="true" />
        </a>
      ) : (
        <div
          role="status"
          data-testid="agent-launch-access-paused"
          className="mt-5 flex items-center gap-3 rounded-xl bg-amber-50 px-4 py-3.5 text-sm font-bold text-amber-900"
        >
          <Clock3 className="size-5 shrink-0" aria-hidden="true" />
          Paid access is currently paused
        </div>
      )}
    </div>
  );
}

function FaqSection({
  mode,
  product,
  loading = false,
}: {
  mode: AgentLandingMode;
  product?: CommercialProduct;
  loading?: boolean;
}) {
  const price = product ? getCommercialPricePresentation(product) : null;
  const term = product ? getCommercialTermPresentation(product) : null;
  const benefits = product ? getAgentLaunchAccessBenefits(product) : null;
  const hasVerifiedOffer = Boolean(
    mode !== 'loading' &&
    mode !== 'unavailable' &&
    product &&
    !loading &&
    price?.kind === 'fixed' &&
    term?.label !== 'Term configured by Property Listify' &&
    benefits,
  );
  const accessGuidance =
    mode === 'closed'
      ? 'You can prepare your account and professional profile now, but paid access is currently paused. Invoice requests and paid activation are unavailable until it reopens.'
      : mode === 'unavailable'
        ? 'You can prepare your account and professional profile. We could not verify current paid access, so invoice requests and activation remain unavailable.'
        : loading || !hasVerifiedOffer
          ? 'You can create your account and prepare your profile. Current offer details and paid activation remain unavailable until they can be verified.'
          : 'After your profile is approved, you can request an invoice and pay by EFT. Your access begins after finance verifies your payment.';

  const publishGuidance =
    mode === 'closed'
      ? 'Publishing requires an approved profile, active paid access and approval of each listing. Paid access is currently paused, so you can prepare your profile but cannot publish a property yet.'
      : mode === 'unavailable' || loading || !hasVerifiedOffer
        ? 'Publishing requires an approved profile, active paid access and approval of each listing. Current paid access could not be verified, so publishing is unavailable until it can be checked.'
        : 'Publishing requires an approved profile, active paid access and approval of each listing. Approved properties can appear in normal discovery; placement is not guaranteed.';

  const packageBenefitsAnswer = hasVerifiedOffer ? (
    <>
      <p>Your Agent Launch Access package includes:</p>
      <ul className="mt-3 list-disc space-y-1 pl-5">
        {benefits!.map(benefit => (
          <li key={benefit}>{benefit}</li>
        ))}
      </ul>
    </>
  ) : (
    <p>
      We could not verify the current package details. Paid activation remains unavailable until the
      commercial catalogue can be checked.
    </p>
  );

  const availabilityNote =
    mode === 'closed'
      ? 'Paid access is currently paused. You can prepare your profile, but invoice requests and activation are unavailable until it reopens.'
      : mode === 'unavailable'
        ? 'Paid access could not be verified. Invoice requests and activation remain unavailable until it can be checked.'
        : loading || !hasVerifiedOffer
          ? 'Paid access details are unavailable until the current offer can be verified.'
          : null;
  const priceAndPaymentAnswer =
    hasVerifiedOffer && price && term ? (
      <p>
        Agent Launch Access is offered at {price.label} {price.period?.trim()} for{' '}
        {term.label.toLowerCase()}. Once your professional profile is approved and paid access is
        available, request an invoice and pay by EFT. Your access begins after your payment is
        verified. {availabilityNote}
      </p>
    ) : (
      <p>{accessGuidance}</p>
    );

  const renewalAnswer =
    hasVerifiedOffer && term ? (
      <p>
        {term.renewalLabel || 'Current renewal details are not available.'} You decide whether you
        would like to continue when your current access period ends.
      </p>
    ) : (
      <p>Current renewal conditions will be shown when the Agent offer can be verified.</p>
    );

  const categories = [
    {
      title: 'Getting started',
      className: 'lg:col-start-1 lg:row-start-1',
      items: [
        {
          question: 'What is Property Listify?',
          answer: (
            <p>
              Property Listify is a South African property platform designed to help property
              professionals showcase their properties, connect with potential clients and manage
              their business from one workspace.
            </p>
          ),
        },
        {
          question: 'Who can join Property Listify?',
          answer: (
            <p>
              Our Agent Launch Access package is designed for individual property agents working in
              sales, rentals or both. Whether you&apos;re just getting started or managing an
              established portfolio, you can build your professional presence on Property Listify.
            </p>
          ),
        },
        {
          question: 'Can I join without any properties to list?',
          answer: (
            <p>
              Yes. You can start by creating your professional profile, adding your service areas
              and completing your professional details. Once eligible for public discovery, your
              profile can help potential clients find you, even before you have properties to
              advertise.
            </p>
          ),
        },
        { question: 'How do I get started?', answer: <p>{accessGuidance}</p> },
        { question: 'Can I publish a property now?', answer: <p>{publishGuidance}</p> },
      ],
    },
    {
      title: 'Growing your business',
      className: 'lg:col-start-2 lg:row-start-1',
      items: [
        {
          question: 'How can Property Listify help me grow my business?',
          answer: (
            <p>
              Property Listify gives you a professional online presence, additional opportunities to
              reach potential clients and tools to manage your enquiries, conversations and viewings
              as your business grows.
            </p>
          ),
        },
        {
          question: 'How will potential clients find me?',
          answer: (
            <p>
              Clients can discover eligible profiles through our agent directory, find approved
              listings through property searches or visit your personal agent page through a link
              you share on WhatsApp, social media or other channels.
            </p>
          ),
        },
        {
          question: 'How does Property Listify attract buyers and tenants?',
          answer: (
            <p>
              Our strategy is to grow an active property marketplace through location-based
              discovery, relevant property content and digital marketing initiatives. As the
              platform grows, we aim to connect more property seekers with properties and
              professionals in their preferred areas.
            </p>
          ),
        },
        {
          question: 'Does Property Listify guarantee leads or sales?',
          answer: (
            <p>
              No. We provide the platform and tools to help you attract and manage opportunities.
              Results depend on factors such as market demand, property pricing, listing quality and
              your engagement with potential clients. Launch Access does not include guaranteed
              exposure or individual paid advertising campaigns.
            </p>
          ),
        },
      ],
    },
    {
      title: 'Pricing and access',
      className: 'lg:col-start-1 lg:row-start-2',
      items: [
        { question: 'What is included in Agent Launch Access?', answer: packageBenefitsAnswer },
        { question: 'How much does it cost, and how do I pay?', answer: priceAndPaymentAnswer },
        { question: 'Will my package renew automatically?', answer: renewalAnswer },
      ],
    },
    {
      title: 'Support and our vision',
      className: 'lg:col-start-2 lg:row-start-2',
      items: [
        {
          question: 'What support will I receive?',
          answer: (
            <p>
              You can contact us for assistance with setting up your account, completing your
              professional profile, managing your listings and using your workspace. We&apos;re
              available through WhatsApp and email.
            </p>
          ),
        },
        {
          question: 'Can I suggest improvements or request new features?',
          answer: (
            <p>
              Absolutely. As an early participant, your experience and feedback can help shape the
              future of Property Listify. We welcome suggestions that help us build a better
              platform for property professionals.
            </p>
          ),
        },
        {
          question: 'What is the vision behind Property Listify?',
          answer: (
            <p>
              Our vision is to build a connected South African property ecosystem where property
              professionals can grow their businesses and consumers can find the right properties
              and professionals. We aim to bring property discovery, client acquisition and business
              management closer together, continually improving the platform alongside the people
              who use it.
            </p>
          ),
        },
      ],
    },
  ] as const;

  return (
    <section
      id="agent-faq"
      className="scroll-mt-20 border-t border-slate-200 bg-white py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <SectionIntro
          align="center"
          eyebrow="Frequently asked questions"
          title="Everything you need to know."
        >
          Discover how Property Listify works and how it can support your property business.
        </SectionIntro>
        <div className="mt-10 grid grid-cols-1 gap-x-12 gap-y-10 lg:mt-12 lg:grid-cols-2 lg:gap-y-12">
          {categories.map(category => (
            <section key={category.title} className={category.className}>
              <h3 className="mb-3 text-xl font-bold text-slate-950">{category.title}</h3>
              <div className="divide-y divide-slate-200">
                {category.items.map(item => (
                  <details key={item.question} className="group">
                    <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-5 py-3 text-left text-base font-semibold text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] focus-visible:ring-offset-2 sm:text-[17px] [&::-webkit-details-marker]:hidden">
                      {item.question}
                      <span
                        className="flex size-8 shrink-0 items-center justify-center text-[var(--brand-blue)]"
                        aria-hidden="true"
                      >
                        <Plus className="size-5 group-open:hidden" />
                        <Minus className="hidden size-5 group-open:block" />
                      </span>
                    </summary>
                    <div className="max-w-xl pb-5 pr-8 text-sm leading-7 text-slate-600 sm:text-base">
                      {item.answer}
                    </div>
                  </details>
                ))}
              </div>
            </section>
          ))}
        </div>

        <div className="mt-12 flex flex-col gap-4 border-t border-slate-200 pt-8 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-xl font-bold text-slate-950">Still have questions?</h3>
            <p className="mt-1 text-sm leading-6 text-slate-600">
              We&apos;re here to help you get started.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <a
              href={SUPPORT_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--brand-blue)] px-4 py-3 text-sm font-bold text-white hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] focus-visible:ring-offset-2"
            >
              Chat on WhatsApp
            </a>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-3 text-sm font-bold text-slate-900 hover:border-[var(--brand-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] focus-visible:ring-offset-2"
            >
              <Mail className="size-4" aria-hidden="true" />
              Email support
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

function AgentLaunchAccessPricingSection({
  mode,
  product,
  loading,
}: {
  mode: AgentLandingMode;
  product?: CommercialProduct;
  loading?: boolean;
}) {
  const steps = [
    {
      number: '01',
      title: 'Create your account',
      description: 'Register and verify your email address.',
    },
    {
      number: '02',
      title: 'Complete your profile',
      description: 'Submit your professional details for review.',
    },
    {
      number: '03',
      title: 'Activate your access',
      description: 'Once approved, request an invoice and pay by EFT.',
    },
  ] as const;

  return (
    <section id="launch-access" className="scroll-mt-20 bg-[#f1f7fc] py-16 sm:py-20 lg:py-24">
      <div className="mx-auto grid max-w-7xl gap-x-8 gap-y-8 px-4 sm:px-6 lg:grid-cols-[.9fr_1.1fr] lg:gap-x-10 lg:gap-y-0 lg:px-8">
        <div className="contents order-1 lg:order-none lg:col-start-1 lg:row-start-1 lg:flex lg:flex-col lg:justify-center lg:gap-8">
          <div>
            <p className="flex items-center gap-3 text-[11px] font-semibold tracking-[0.1em] text-[var(--brand-blue)]">
              <span className="h-0.5 w-7 bg-[var(--brand-blue)]" aria-hidden="true" />
              For independent agents
            </p>
            <h2 className="mt-4 max-w-xl text-3xl font-extrabold leading-tight tracking-[-0.045em] text-slate-950 [text-wrap:balance] sm:text-4xl">
              One plan to grow your property business.
            </h2>
            <p className="mt-4 max-w-xl text-base leading-7 text-slate-700 [text-wrap:balance] sm:text-lg">
              Showcase your properties, manage enquiries and plan your day in one workspace.
            </p>
          </div>

          <div className="order-3 lg:order-none">
            <h3 className="text-xl font-bold text-slate-950 sm:text-2xl">How to get started</h3>
            <ol className="relative mt-6 space-y-5 before:absolute before:bottom-6 before:left-[21px] before:top-6 before:w-px before:bg-blue-200">
              {steps.map(step => (
                <li key={step.number} className="relative flex items-start gap-4">
                  <span className="z-10 flex size-11 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-extrabold text-[var(--brand-blue)] ring-4 ring-[#f1f7fc]">
                    {step.number}
                  </span>
                  <div className="pt-0.5">
                    <h4 className="text-base font-bold text-slate-950">{step.title}</h4>
                    <p className="mt-1 text-sm leading-6 text-slate-600">{step.description}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>

        <div className="min-w-0 order-2 lg:order-none lg:col-start-2 lg:row-start-1">
          <LaunchAccessCard product={product} loading={loading} mode={mode} />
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
                <Icon
                  className="size-[18px] shrink-0 text-[var(--brand-blue)]"
                  aria-hidden="true"
                />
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
          <span
            className="size-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent"
            aria-hidden="true"
          />
          Checking current Agent Launch Access availability. Paid actions remain unavailable until
          it is verified.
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
        ></SectionIntro>

        <AgentAcquisitionCards
          listingHref="/listings/create"
          profileHref={AGENT_PREPARATION_START_HREF}
          accessOpen={accessOpen}
        />
      </div>
    </section>
  );
}

function AgentProfileShowcase() {
  const features = [
    {
      Icon: MapPin,
      title: 'Show where you work',
      description:
        'Tell clients which suburbs you cover and how you can help them buy, sell or rent.',
    },
    {
      Icon: House,
      title: 'Bring your listings together',
      description: 'Let buyers and tenants browse your available properties and enquire directly.',
    },
    {
      Icon: Share2,
      title: 'Share one link anywhere',
      description: 'Add your page to WhatsApp, social media or your email signature.',
    },
  ];

  return (
    <section id="agent-profile" className="bg-[#f2f8ff] py-16 sm:py-20 lg:py-24">
      <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-[.88fr_1.12fr] lg:gap-14 lg:px-8">
        <div>
          <p className="flex items-center gap-3 text-xs font-bold uppercase tracking-[0.18em] text-[var(--brand-blue)]">
            <span className="h-0.5 w-7 bg-[var(--brand-blue)]" aria-hidden="true" />
            Your professional profile
          </p>
          <h2 className="mt-5 max-w-xl text-3xl font-extrabold leading-tight tracking-[-0.045em] text-slate-950 sm:text-4xl">
            Your own professional property page.
          </h2>
          <p className="mt-5 max-w-xl text-base leading-7 text-slate-700">
            Give clients one link to get to know you, explore your properties and get in touch.
          </p>
          <ul className="mt-7 space-y-5">
            {features.map(({ Icon, title, description }) => (
              <li key={title} className="flex gap-4">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-full border border-blue-100 bg-white text-[var(--brand-blue)]">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-950">{title}</h3>
                  <p className="mt-1 text-sm leading-6 text-slate-600">{description}</p>
                </div>
              </li>
            ))}
          </ul>
          <a
            href="/agents"
            className="mt-7 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--brand-blue)] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] focus-visible:ring-offset-2"
          >
            Explore agent profiles
            <ArrowRight className="size-4" aria-hidden="true" />
          </a>
        </div>
        <figure className="min-w-0">
          <img
            src="/images/agent-acquisition/thandi-mokoena-property-showcase.webp"
            alt="Thandi Mokoena’s public agent page with her profile, service areas, enquiry and WhatsApp actions, and sale and rental properties"
            width="1254"
            height="1254"
            loading="lazy"
            decoding="async"
            className="block h-auto w-full rounded-2xl shadow-lg shadow-blue-950/10"
          />
        </figure>
      </div>
    </section>
  );
}

function AgentWorkspaceSection() {
  return (
    <section id="agent-workspace" className="scroll-mt-20 bg-white py-16 sm:py-20 lg:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionIntro
          eyebrow="Your daily workspace"
          title="From first enquiry to follow-up."
          align="center"
          balanced
        >
          Manage your listings, track conversations and schedule viewings, all in one workspace.
        </SectionIntro>
        <div className="mt-8">
          <AgentWorkspacePreview />
        </div>
        <p className="mt-2 text-right text-xs text-slate-500">
          Illustrative workspace with sample data.
        </p>
        <div className="mt-6 grid auto-rows-fr gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {AGENT_CAPABILITIES.map(capability => (
            <CapabilityCard key={capability.label} capability={capability} />
          ))}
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
          title="A direct route from listing to enquiry."
          align="center"
        >
          Submit sale and rental listings for review. Approved properties can appear in normal
          public discovery, where buyers and tenants can contact the listed agent about that
          property.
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
        title="Property Advertising for Estate Agents | Property Listify SA"
        socialTitle="Grow Your Property Business with Property Listify"
        description="Showcase your properties, build your professional profile and manage enquiries, follow-ups and viewings with Property Listify for South African estate agents."
        canonicalUrl="/advertise/sell/agents"
        ogImage="/og-image.png"
        ogImageAlt="Property Listify South African property discovery and professionals"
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
        <AgentWorkspaceSection />
        <AgentListingJourneySection />

        <AgentLaunchAccessPricingSection
          mode="open"
          product={product}
          loading={catalog.isLoading}
        />

        <FaqSection mode="open" product={product} loading={catalog.isLoading} />
      </main>

      <Footer showUnconfiguredSocialLinks={false} showNewsletter={false} />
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
  const catalog = useCommercialCatalog('agent');
  const product = catalog.data?.products.find(
    item => item.productKey === 'agent_launch_access' && item.term.kind === 'paid_launch_access',
  );

  return (
    <div className="min-h-screen bg-white text-slate-950">
      <SEOHead
        title="Property Advertising for Estate Agents | Property Listify SA"
        socialTitle="Grow Your Property Business with Property Listify"
        description="Showcase your properties, build your professional profile and manage enquiries, follow-ups and viewings with Property Listify for South African estate agents."
        canonicalUrl="/advertise/sell/agents"
        ogImage="/og-image.png"
        ogImageAlt="Property Listify South African property discovery and professionals"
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

        <AgentLaunchAccessPricingSection
          mode={mode}
          product={product}
          loading={catalog.isLoading}
        />

        <FaqSection mode={mode} product={product} loading={catalog.isLoading} />
      </main>

      <Footer showUnconfiguredSocialLinks={false} showNewsletter={false} />
    </div>
  );
}

export default function AgentProductLandingPage() {
  const availability = useCommercialProductAvailability('agent_launch_access');
  const anchorLayoutKey = [
    availability.isLoading,
    availability.isError,
    availability.isAvailable,
    availability.salesPaused,
  ].join(':');
  useAgentLandingAnchorNavigation(anchorLayoutKey);

  if (availability.isError) {
    return (
      <AgentPreparationLandingPage mode="unavailable" onRetry={() => void availability.refetch()} />
    );
  }
  if (availability.isLoading && !availability.data) {
    return <AgentPreparationLandingPage mode="loading" />;
  }
  if (!availability.isAvailable || availability.salesPaused) {
    return <AgentPreparationLandingPage mode="closed" />;
  }

  return <AgentCommercialLandingPage />;
}

function useAgentLandingAnchorNavigation(layoutKey: string) {
  useEffect(() => {
    let request = 0;
    let mounted = true;

    const alignCurrentAnchor = () => {
      const currentRequest = ++request;
      let id: string;
      try {
        id = decodeURIComponent(window.location.hash.slice(1));
      } catch {
        return;
      }
      if (!id) return;
      const target = document.getElementById(id);
      if (!target) return;

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (mounted && currentRequest === request && target.isConnected) {
            target.scrollIntoView({ behavior: 'auto', block: 'start' });
          }
        });
      });
    };

    const keepVisibleAnchorAligned = () => {
      const id = window.location.hash.slice(1);
      const target = id ? document.getElementById(id) : null;
      if (!target) return;
      const top = target.getBoundingClientRect().top;
      if (top >= -24 && top <= 144) alignCurrentAnchor();
    };

    alignCurrentAnchor();
    window.addEventListener('hashchange', alignCurrentAnchor);
    window.addEventListener('popstate', alignCurrentAnchor);
    window.addEventListener('resize', keepVisibleAnchorAligned);
    return () => {
      mounted = false;
      request += 1;
      window.removeEventListener('hashchange', alignCurrentAnchor);
      window.removeEventListener('popstate', alignCurrentAnchor);
      window.removeEventListener('resize', keepVisibleAnchorAligned);
    };
  }, [layoutKey]);
}
