// Why this section exists, what it shows and its rules: docs/product/homepage/research-guides.md
import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'wouter';

import { CITY_GUIDES } from '@/lib/cityGuides';

/**
 * Editorial research & guides module (Mandate C): image-led cards in the
 * Square Yards research pattern, breaking up the page between intelligence
 * and the ecosystem sections. Every card links to an existing destination —
 * city/area guides, the services guides library, or the insights above. No
 * statistics are stated here; figures live only in the insights section's
 * verified data.
 */

type GuideCard = {
  category: string;
  title: string;
  excerpt: string;
  href: string;
  image: string;
};

function guideHref(slug: string, fallback: string): string {
  return CITY_GUIDES.find(guide => guide.slug === slug)?.href ?? fallback;
}

const AREA_GUIDES: GuideCard[] = [
  {
    category: 'Area guide',
    title: 'Johannesburg neighbourhoods, compared',
    excerpt: 'What each part of the city offers for daily life, schooling and getting around.',
    href: guideHref('johannesburg', '/south-africa'),
    image: '/properties/property-detail-preview-v1/arrival-exterior.webp',
  },
  {
    category: 'Area guide',
    title: 'Sandton and the northern suburbs',
    excerpt: 'Estates, apartments and family streets — and how their asking prices differ.',
    href: guideHref('sandton', '/south-africa'),
    image: '/properties/ZcWGSahwTdDK.jpg',
  },
  {
    category: 'Area guide',
    title: 'Cape Town, from the city bowl to the suburbs',
    excerpt: 'Lifestyle, landmarks and the pockets where new projects keep launching.',
    href: guideHref('cape-town', '/south-africa'),
    image: '/properties/35t5znQJ1v9V.jpg',
  },
];

const BUYING_GUIDES: GuideCard[] = [
  {
    category: 'Buying',
    title: 'Buying a home: costs to budget beyond the price',
    excerpt: 'Transfer costs, bonds and the once-offs buyers most often forget to plan for.',
    href: '/services/guides',
    image: '/properties/cb6IeI4pBCAG.jpg',
  },
  {
    category: 'Renting',
    title: 'Renting with confidence: deposits, leases and records',
    excerpt: 'What to check before you sign, and how to keep a clean rental record.',
    href: '/services/guides',
    image: '/properties/40O7UI0lbxUn.jpg',
  },
  {
    category: 'Selling',
    title: 'Selling through an agent, step by step',
    excerpt: 'Pricing, mandates and presentation — how an agent listing reaches buyers.',
    href: '/services/guides',
    image: '/properties/property-detail-preview-v1/hero-exterior.webp',
  },
];

const MARKET_GUIDES: GuideCard[] = [
  {
    category: 'Market knowledge',
    title: 'Reading asking prices without being misled',
    excerpt: 'Asking prices show what sellers hope for. Here is how to read them properly.',
    href: '/#home-insights-heading',
    image: '/properties/property-detail-preview-v1/living-kitchen.webp',
  },
  {
    category: 'Market knowledge',
    title: 'Where new projects are launching next',
    excerpt: 'Developer pipelines shape tomorrow\'s choices long before homes are listed.',
    href: '/new-developments',
    image: '/properties/OSNX9i1Pc92d.jpg',
  },
  {
    category: 'Market knowledge',
    title: 'Exploring an area before you shortlist it',
    excerpt: 'Guides, listings and price signals — a calmer way to compare neighbourhoods.',
    href: '/south-africa',
    image: '/properties/property-detail-preview-v1/pool-garden.webp',
  },
];

const TABS: Array<{ id: string; label: string; cards: GuideCard[] }> = [
  { id: 'areas', label: 'Area guides', cards: AREA_GUIDES },
  { id: 'buying-renting', label: 'Buying & renting', cards: BUYING_GUIDES },
  { id: 'market', label: 'Market knowledge', cards: MARKET_GUIDES },
];

export function ResearchGuidesSection() {
  const [activeId, setActiveId] = useState(TABS[0].id);
  const active = TABS.find(tab => tab.id === activeId) ?? TABS[0];

  return (
    <section className="home-section" aria-labelledby="home-research-heading">
      <div className="home-section-header max-w-3xl">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#2774AE]">
          Research & guides
        </p>
        <h2
          id="home-research-heading"
          className="home-section-title mt-2 text-[1.125rem] font-bold text-slate-900 sm:text-xl md:text-[26px]"
        >
          Guides and area knowledge
        </h2>
        <p className="max-w-3xl text-[13px] leading-5 text-slate-600 md:text-sm md:leading-6">
          Practical reading for every step — areas, buying, renting, selling and understanding
          what homes are asking.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Guide topics"
        className="scrollbar-hide -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0"
      >
        {TABS.map(tab => {
          const selected = tab.id === active.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`home-research-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`home-research-panel-${tab.id}`}
              onClick={() => setActiveId(tab.id)}
              className={`inline-flex min-h-[44px] shrink-0 items-center rounded-full border px-4 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                selected
                  ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-[#2774AE]/60 hover:text-[#2774AE]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <ul
        role="tabpanel"
        id={`home-research-panel-${active.id}`}
        aria-labelledby={`home-research-tab-${active.id}`}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        data-testid="home-research-grid"
      >
        {active.cards.map(card => (
          <li key={card.title} className="min-w-0">
            <Link
              href={card.href}
              className="group flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2774AE] focus-visible:ring-offset-2"
            >
              <span className="relative block h-36 overflow-hidden bg-slate-100">
                <img
                  src={card.image}
                  alt=""
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                />
                <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-[#1d5a8e]">
                  {card.category}
                </span>
              </span>
              <span className="flex flex-1 flex-col p-4">
                <span className="text-[15px] font-bold leading-snug text-slate-900 group-hover:text-[#2774AE]">
                  {card.title}
                </span>
                <span className="mt-1.5 text-sm leading-6 text-slate-600">{card.excerpt}</span>
                <span className="mt-auto inline-flex items-center gap-1 pt-3 text-sm font-bold text-[#2774AE] group-hover:underline">
                  Read more <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
