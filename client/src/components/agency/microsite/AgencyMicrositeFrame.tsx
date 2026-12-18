import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { Menu, ShieldCheck, X } from 'lucide-react';
import type { AgencyPublicProfileDto } from '../../../../../server/services/agencyPublicProfileService';
import {
  agencyMicrositeHref,
  withPreviewQuery,
  type AgencyBrandTokens,
  type AgencyMicrositePreviewState,
  type AgencyPrimaryAction,
  type AgencyEnquiryIntent,
} from '@/lib/agencyMicrosite';

type AgencyIdentity = Pick<
  AgencyPublicProfileDto,
  'name' | 'slug' | 'logoUrl' | 'city' | 'province'
>;

function brandInitials(name: string): string {
  const words = name
    .replace(/&/g, ' ')
    .split(/\s+/)
    .map(word => word.replace(/[^A-Za-z0-9]/g, ''))
    .filter(Boolean);
  if (words.length === 0) return 'A';
  return `${words[0].charAt(0)}${words.length > 1 ? words[1].charAt(0) : ''}`.toUpperCase();
}

export function AgencyMark({
  name,
  logoSrc,
  size = 'small',
}: {
  name: string;
  logoSrc: string | null;
  size?: 'small' | 'large';
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [logoSrc]);

  const showLogo = Boolean(logoSrc) && !failed;
  return (
    <span
      className={`ams-brand-mark${size === 'large' ? ' is-large' : ''}${showLogo ? ' has-logo' : ''}`}
      aria-hidden="true"
    >
      {showLogo ? (
        <img
          src={logoSrc as string}
          alt=""
          className="ams-brand-logo"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="ams-brand-monogram">{brandInitials(name)}</span>
      )}
    </span>
  );
}

export type AgencyMicrositeSectionFlags = {
  story: boolean;
  services: boolean;
  team: boolean;
  journal: boolean;
};

type HeaderProps = {
  profile: AgencyIdentity;
  brand: AgencyBrandTokens;
  primaryAction: AgencyPrimaryAction;
  onEnquire: (intent: AgencyEnquiryIntent) => void;
  enquiryAvailable: boolean;
  isPropertiesPage: boolean;
  sections: AgencyMicrositeSectionFlags;
  previewState: AgencyMicrositePreviewState;
};

export function AgencyMicrositeHeader({
  profile,
  brand,
  primaryAction,
  onEnquire,
  enquiryAvailable,
  isPropertiesPage,
  sections,
  previewState,
}: HeaderProps) {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const profileHref = withPreviewQuery(agencyMicrositeHref(profile.slug), previewState);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [profile.slug, isPropertiesPage]);

  const anchor = (hash: string) => (isPropertiesPage ? `${profileHref}#${hash}` : `#${hash}`);
  const navItems: Array<{ href: string; label: string }> = [
    { href: anchor('portfolio'), label: 'Properties' },
    ...(sections.story ? [{ href: anchor('story'), label: 'Our story' }] : []),
    ...(sections.services ? [{ href: anchor('services'), label: 'Services' }] : []),
    ...(sections.team ? [{ href: anchor('team'), label: 'Our people' }] : []),
    { href: anchor('areas'), label: 'Neighbourhoods' },
    ...(sections.journal ? [{ href: anchor('insights'), label: 'Journal' }] : []),
    { href: anchor('contact'), label: 'Contact' },
  ];

  const logoSrc = brand.logoUrl || profile.logoUrl || null;
  const brandSub =
    brand.tagline ||
    [profile.city, profile.province].filter(Boolean).join(', ') ||
    'Verified agency on Property Listify';

  const primaryCta = enquiryAvailable ? (
    <button
      type="button"
      className="ams-btn ams-btn-primary ams-header-cta"
      onClick={() => {
        setMenuOpen(false);
        onEnquire(primaryAction.intent);
      }}
    >
      {primaryAction.label}
    </button>
  ) : null;

  return (
    <header className={`ams-header${scrolled ? ' is-scrolled' : ''}`}>
      <div className="ams-container ams-header-inner">
        <Link href={profileHref} className="ams-brand" aria-label={`${profile.name} — home`}>
          <AgencyMark name={profile.name} logoSrc={logoSrc} />
          <span className="ams-brand-text">
            <span className="ams-brand-name">{profile.name}</span>
            <span className="ams-brand-sub">{brandSub}</span>
          </span>
        </Link>

        <nav className="ams-nav" aria-label="Agency microsite">
          {navItems.map(item => (
            <Link key={`${item.label}-${item.href}`} href={item.href}>
              {item.label}
            </Link>
          ))}
        </nav>

        {primaryCta}

        <button
          type="button"
          className="ams-menu-btn"
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={menuOpen}
          aria-controls="ams-mobile-navigation"
          onClick={() => setMenuOpen(open => !open)}
        >
          {menuOpen ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
        </button>
      </div>

      {menuOpen && (
        <nav id="ams-mobile-navigation" className="ams-mobile-nav" aria-label="Mobile agency menu">
          {navItems.map(item => (
            <Link
              key={`mobile-${item.label}-${item.href}`}
              href={item.href}
              onClick={() => setMenuOpen(false)}
            >
              <span>{item.label}</span>
              <span aria-hidden="true">→</span>
            </Link>
          ))}
          {enquiryAvailable && (
            <button
              type="button"
              className="ams-btn ams-btn-primary ams-mobile-cta"
              onClick={() => {
                setMenuOpen(false);
                onEnquire(primaryAction.intent);
              }}
            >
              {primaryAction.label}
            </button>
          )}
        </nav>
      )}
    </header>
  );
}

type FooterProps = {
  profile: AgencyIdentity & Pick<AgencyPublicProfileDto, 'phone' | 'email' | 'isVerified'>;
  brand: AgencyBrandTokens;
  sections: AgencyMicrositeSectionFlags;
  previewState: AgencyMicrositePreviewState;
};

export function AgencyMicrositeFooter({ profile, brand, sections, previewState }: FooterProps) {
  const profileHref = withPreviewQuery(agencyMicrositeHref(profile.slug), previewState);
  const officeLocation = [profile.city, profile.province].filter(Boolean).join(', ');
  const exploreLinks: Array<{ href: string; label: string }> = [
    { href: `${profileHref}#portfolio`, label: 'Properties' },
    ...(sections.story ? [{ href: `${profileHref}#story`, label: 'Our story' }] : []),
    ...(sections.services ? [{ href: `${profileHref}#services`, label: 'Services' }] : []),
    ...(sections.team ? [{ href: `${profileHref}#team`, label: 'Our people' }] : []),
    { href: `${profileHref}#areas`, label: 'Neighbourhoods' },
    ...(sections.journal ? [{ href: `${profileHref}#insights`, label: 'Journal' }] : []),
  ];
  const logoSrc = brand.logoUrl || profile.logoUrl || null;

  return (
    <footer className="ams-footer">
      <div className="ams-container">
        <div className="ams-footer-top">
          <div className="ams-footer-brand">
            <Link href={profileHref} className="ams-brand" aria-label={profile.name}>
              <AgencyMark name={profile.name} logoSrc={logoSrc} />
              <span className="ams-brand-text">
                <span className="ams-brand-name">{profile.name}</span>
                <span className="ams-brand-sub">
                  {brand.tagline || officeLocation || 'Verified agency on Property Listify'}
                </span>
              </span>
            </Link>
            <p>
              {profile.isVerified
                ? `${profile.name} is a verified agency on Property Listify.`
                : `View ${profile.name} on Property Listify.`}
            </p>
          </div>

          <div className="ams-footer-col">
            <p className="ams-footer-heading">Explore</p>
            {exploreLinks.map(link => (
              <Link key={link.label} href={link.href}>
                {link.label}
              </Link>
            ))}
          </div>

          <div className="ams-footer-col">
            <p className="ams-footer-heading">Contact</p>
            {officeLocation && <p>{officeLocation}</p>}
            {profile.phone && <a href={`tel:${profile.phone}`}>{profile.phone}</a>}
            {profile.email && <a href={`mailto:${profile.email}`}>{profile.email}</a>}
            {!officeLocation && !profile.phone && !profile.email && (
              <p>Use the enquiry form to get in touch.</p>
            )}
          </div>

          <div className="ams-footer-col">
            <p className="ams-footer-heading">Property Listify</p>
            <Link href="/agencies">Agency directory</Link>
            <Link href="/">Property Listify</Link>
            {profile.isVerified ? (
              <p className="ams-footer-verified">
                <ShieldCheck size={14} aria-hidden="true" /> Verified agency
              </p>
            ) : null}
          </div>
        </div>

        <div className="ams-footer-bottom">
          <p>
            © {new Date().getFullYear()} {profile.name}. All rights reserved.
          </p>
          <p>
            <Link href="/legal/privacy">Privacy</Link> · Powered by{' '}
            <Link href="/">Property Listify</Link>
          </p>
        </div>
      </div>
    </footer>
  );
}
