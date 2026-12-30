import React from 'react';
import { ArrowRight } from 'lucide-react';

const blue = 'text-[var(--brand-blue)]';

export function AgentAcquisitionCards({
  listingHref,
  profileHref,
  accessOpen,
}: {
  listingHref: string;
  profileHref: string;
  accessOpen: boolean;
}) {
  const cards = [
    {
      title: 'Grow your client base',
      category: 'Listings and enquiries',
      description:
        'Let buyers and tenants enquire about your approved listings and request a viewing.',
      action: accessOpen ? 'List a property' : 'Explore listing management',
      href: accessOpen ? listingHref : '#agent-workspace',
      image: '01-listing-enquiry.webp',
    },
    {
      title: 'Boost your visibility',
      category: 'Agent profiles and mini-websites',
      description:
        'Share your profile and listings so sellers and landlords can reach you directly.',
      action: 'Create your profile',
      href: profileHref,
      image: '02-agent-profile.webp',
    },
    {
      title: 'Find more deals',
      category: 'Suburb guides & campaigns',
      description:
        'Suburb guides can help local owners find you before they decide to list their home.',
      action: 'Explore marketing opportunities',
      href: '/agent/marketing',
      image: '03-suburb-guide.webp',
    },
    {
      title: 'Grow your business',
      category: 'Lead management and CRM',
      description:
        'Track enquiries, conversations and viewings so you know who to follow up with next.',
      action: 'Explore lead management',
      href: '/agent/leads',
      image: '04-leads.webp',
    },
  ];
  return (
    <div className="mt-10 grid auto-rows-fr gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map(({ title, category, description, action, href, image }) => (
        <article
          key={title}
          className="flex flex-col overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-sm"
        >
          <img
            src={'/images/agent-acquisition/' + image}
            alt=""
            width={870}
            height={624}
            loading="lazy"
            decoding="async"
            className="block h-auto w-full shrink-0 bg-blue-50"
          />
          <div className="flex flex-1 flex-col px-4 pb-3 pt-4">
            <h3 className="text-xl font-bold tracking-tight text-slate-950">{title}</h3>
            <p className={'mt-1 text-[13px] font-semibold leading-5 ' + blue}>{category}</p>
            <p className="mt-3 mb-4 text-sm leading-6 text-slate-600">{description}</p>
            <a
              href={href}
              className={
                'mt-auto inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm font-bold hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 ' +
                blue
              }
            >
              {action}
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </a>
          </div>
        </article>
      ))}
    </div>
  );
}
