import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { Link } from 'wouter';

export type CommercialLandingNavItem = {
  label: string;
  href: string;
};

type CommercialLandingNavigationProps = {
  items: readonly CommercialLandingNavItem[];
  signInHref: string;
  getStartedHref: string;
  navigationLabel: string;
  getStartedLabel?: string;
};

const navigationLinkClass =
  'inline-flex min-h-11 items-center text-sm font-semibold text-slate-700 transition hover:text-[var(--brand-blue)] focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] focus-visible:ring-offset-2';

export function CommercialLandingNavigation({
  items,
  signInHref,
  getStartedHref,
  navigationLabel,
  getStartedLabel = 'Get started',
}: CommercialLandingNavigationProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-slate-200 bg-white/95 shadow-sm backdrop-blur">
      <div className="mx-auto flex min-h-[76px] max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          aria-label="Property Listify marketplace home"
          onClick={() => setMobileOpen(false)}
          className="inline-flex min-h-11 shrink-0 items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] focus-visible:ring-offset-2"
        >
          <img
            src="/brand/logo-full-blue.svg"
            alt="Property Listify"
            className="h-auto w-[150px] object-contain sm:w-[175px] xl:w-[185px]"
            width="871"
            height="316"
          />
        </Link>

        <nav
          aria-label={navigationLabel}
          className="hidden min-w-0 items-center justify-center gap-5 xl:flex xl:gap-7"
        >
          {items.map(item => (
            <a key={item.label} href={item.href} className={navigationLinkClass}>
              {item.label}
            </a>
          ))}
        </nav>

        <div className="hidden shrink-0 items-center gap-5 xl:flex">
          <Link href={signInHref} className={navigationLinkClass}>
            Sign in
          </Link>
          <Link
            href={getStartedHref}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[var(--brand-blue)] px-5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] focus-visible:ring-offset-2"
          >
            {getStartedLabel}
          </Link>
        </div>

        <div className="flex shrink-0 items-center gap-2 xl:hidden">
          <Link
            href={getStartedHref}
            className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[var(--brand-blue)] px-3.5 text-xs font-bold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] focus-visible:ring-offset-2 sm:px-4 sm:text-sm"
          >
            {getStartedLabel}
          </Link>
          <button
            type="button"
            className="inline-flex size-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-800 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)] focus-visible:ring-offset-2"
            aria-label={mobileOpen ? 'Close agent navigation' : 'Open agent navigation'}
            aria-controls="commercial-landing-mobile-navigation"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(open => !open)}
          >
            {mobileOpen ? (
              <X className="size-5" aria-hidden="true" />
            ) : (
              <Menu className="size-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <nav
        id="commercial-landing-mobile-navigation"
        aria-label={navigationLabel}
        hidden={!mobileOpen}
        onKeyDown={event => {
          if (event.key === 'Escape') setMobileOpen(false);
        }}
        className="border-t border-slate-200 bg-white px-4 py-3 shadow-lg sm:px-6 xl:hidden"
      >
        <div className="mx-auto grid max-w-7xl gap-1">
          {items.map(item => (
            <a
              key={item.label}
              href={item.href}
              className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-slate-800 transition hover:bg-blue-50 hover:text-[var(--brand-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]"
              onClick={() => setMobileOpen(false)}
            >
              {item.label}
            </a>
          ))}
          <Link
            href={signInHref}
            className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-slate-800 transition hover:bg-blue-50 hover:text-[var(--brand-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]"
            onClick={() => setMobileOpen(false)}
          >
            Sign in
          </Link>
        </div>
      </nav>
    </header>
  );
}
