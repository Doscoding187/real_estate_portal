import { useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { Share2 } from 'lucide-react';
import type { AgencyPublicProfileDto } from '../../../../../server/services/agencyPublicProfileService';
import {
  agencyMicrositeHref,
  agencyMicrositePropertiesHref,
  buildAgencyJourneys,
  withPreviewQuery,
  type AgencyEnquiryIntent,
  type AgencyMicrositePreviewState,
  type AgencyPrimaryAction,
} from '@/lib/agencyMicrosite';

type AgencyContactSectionProps = {
  profile: AgencyPublicProfileDto;
  primaryAction: AgencyPrimaryAction;
  hasInventory: boolean;
  enquiryAvailable: boolean;
  onEnquire: (intent: AgencyEnquiryIntent) => void;
  previewState: AgencyMicrositePreviewState;
};

export function AgencyContactSection({
  profile,
  primaryAction,
  hasInventory,
  enquiryAvailable,
  onEnquire,
  previewState,
}: AgencyContactSectionProps) {
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const profileHref = agencyMicrositeHref(profile.slug);
  const journeys = buildAgencyJourneys(profile, agencyMicrositePropertiesHref(profile.slug), {
    hasInventory,
  }).map(journey => ({
    ...journey,
    ...(journey.secondaryHref
      ? { secondaryHref: withPreviewQuery(journey.secondaryHref, previewState) }
      : {}),
  }));

  const safeWebsite =
    profile.website && /^https?:\/\//i.test(profile.website.trim()) ? profile.website.trim() : null;
  const officeLocation = [profile.city, profile.province].filter(Boolean).join(', ');

  const contactItems: Array<{ label: string; content: ReactNode; sub?: string }> = [];
  if (profile.phone) {
    contactItems.push({
      label: 'Call',
      content: <a href={`tel:${profile.phone}`}>{profile.phone}</a>,
    });
  }
  if (profile.email) {
    contactItems.push({
      label: 'Email',
      content: <a href={`mailto:${profile.email}`}>{profile.email}</a>,
    });
  }
  if (officeLocation) {
    contactItems.push({ label: 'Office location', content: officeLocation });
  }
  if (safeWebsite) {
    contactItems.push({
      label: 'Website',
      content: (
        <a href={safeWebsite} target="_blank" rel="noopener noreferrer nofollow">
          {safeWebsite.replace(/^https?:\/\//i, '').replace(/\/$/, '')}
        </a>
      ),
    });
  }

  const handleShare = async () => {
    const url = `${window.location.origin}${profileHref}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: profile.name, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareFeedback('Link copied');
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setShareFeedback('Copy this page URL from your address bar to share it.');
      }
    }
  };

  return (
    <section className="ams-section ams-contact" id="contact" aria-labelledby="ams-contact-heading">
      <div className="ams-container">
        <div className="ams-contact-top">
          <div>
            <p className="ams-kicker">Let&rsquo;s connect</p>
            <h2 id="ams-contact-heading">
              Whatever your <em>next move,</em> we&rsquo;re here to help.
            </h2>
            <p className="ams-contact-intro">
              Selling, letting, buying or renting — start with a conversation. Your enquiry goes
              directly to {profile.name}&rsquo;s Property Listify workspace.
            </p>
            <div className="ams-contact-direct">
              {enquiryAvailable ? (
                <button
                  type="button"
                  className="ams-btn ams-btn-cream"
                  onClick={() => onEnquire(primaryAction.intent)}
                >
                  {primaryAction.label}
                </button>
              ) : (
                profile.email && (
                  <a className="ams-btn ams-btn-cream" href={`mailto:${profile.email}`}>
                    Email {profile.name}
                  </a>
                )
              )}
              {profile.phone && (
                <a className="ams-btn ams-btn-ghost-cream" href={`tel:${profile.phone}`}>
                  {profile.phone}
                </a>
              )}
              {enquiryAvailable && primaryAction.intent !== 'general' && (
                <button
                  type="button"
                  className="ams-btn ams-btn-ghost-cream"
                  onClick={() => onEnquire('general')}
                >
                  General enquiry
                </button>
              )}
              <button
                type="button"
                className="ams-btn ams-btn-ghost-cream"
                onClick={() => void handleShare()}
              >
                <Share2 size={14} aria-hidden="true" /> Share
              </button>
            </div>
            {shareFeedback && (
              <p className="ams-share-feedback" role="status">
                {shareFeedback}
              </p>
            )}
          </div>

          <div className="ams-journeys">
            {journeys.map(journey => (
              <div key={journey.intent} className="ams-journey">
                <button
                  type="button"
                  className="ams-journey-action"
                  disabled={!enquiryAvailable}
                  onClick={() => onEnquire(journey.intent)}
                >
                  <span className="ams-journey-title">{journey.title}</span>
                  <span className="ams-journey-desc">{journey.description}</span>
                  <span className="ams-journey-link">
                    {journey.actionLabel} <span aria-hidden="true">→</span>
                  </span>
                </button>
                {journey.secondaryHref && journey.secondaryLabel && (
                  <Link href={journey.secondaryHref} className="ams-journey-secondary">
                    {journey.secondaryLabel} <span aria-hidden="true">→</span>
                  </Link>
                )}
              </div>
            ))}
          </div>
        </div>

        {contactItems.length > 0 && (
          <div className="ams-contact-strip">
            {contactItems.map(item => (
              <div key={item.label} className="ams-contact-item">
                <p className="ams-contact-label">{item.label}</p>
                <p className="ams-contact-value">{item.content}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
