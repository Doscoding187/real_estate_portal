import { ArrowRight, MessageSquareText } from 'lucide-react';
import { cn } from '@/lib/utils';

type Feedback = {
  rejectionReasons?: unknown;
  rejectionReason?: string | null;
  rejectionNote?: string | null;
};

// The moderation categories belong to ListingOversight. Only unambiguous
// matches should jump to a section. The editor still validates the full listing.
const categories = new Map<string, { label: string; step?: number; section?: string }>([
  [
    'poor_media_quality',
    { label: 'Check the quality of your photos and media.', step: 7, section: 'Media' },
  ],
  ['pricing_concern', { label: 'Review the advertised price.', step: 5, section: 'Pricing' }],
  ['location_issue', { label: 'Verify the location and address.', step: 6, section: 'Location' }],
  ['inaccurate_information', { label: 'Check the listing information for inaccuracies.' }],
  ['incomplete_details', { label: 'Complete the missing listing details.' }],
  ['duplicate_listing', { label: 'Check for an existing listing for this property.' }],
  ['compliance_concern', { label: 'Review the compliance concern raised by the reviewer.' }],
]);

function reasonsFor(row: Feedback) {
  let value = row.rejectionReasons;
  if (typeof value === 'string' && value.trim().startsWith('[')) {
    try {
      value = JSON.parse(value);
    } catch {
      /* Keep the original reviewer text. */
    }
  }
  const entries = (Array.isArray(value) ? value : [value])
    .filter((item): item is string => typeof item === 'string')
    .map(item => item.trim())
    .filter(Boolean);
  const fallback = row.rejectionReason?.trim();
  return [...new Set(entries.length ? entries : fallback ? [fallback] : [])];
}

export function ListingReviewFeedback({
  listing,
  onSection,
  className,
}: {
  listing: Feedback;
  onSection?: (step: number) => void;
  className?: string;
}) {
  const reasons = reasonsFor(listing);
  const note = listing.rejectionNote?.trim();
  return (
    <section
      aria-label="Review feedback"
      className={cn(
        'rounded-xl border border-rose-100 bg-rose-50/70 p-4 text-sm text-rose-950 [overflow-wrap:anywhere]',
        className,
      )}
    >
      <h3 className="flex items-center gap-2 font-semibold">
        <MessageSquareText size={16} />
        Reviewer feedback
      </h3>
      {reasons.length > 0 && (
        <ul className="mt-2 space-y-1">
          {reasons.map(reason => {
            const category = categories.get(reason);
            const step = category?.step;
            return (
              <li key={reason} className="flex flex-wrap items-center justify-between gap-1">
                <span>{category?.label ?? reason}</span>
                {onSection && step && (
                  <button
                    type="button"
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-white px-3 text-xs font-semibold text-primary hover:underline"
                    onClick={() => onSection(step)}
                  >
                    Edit {category.section}
                    <ArrowRight size={14} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {note && !reasons.includes(note) && <p className="mt-2 whitespace-pre-wrap">{note}</p>}
      {!note && !reasons.length && (
        <p className="mt-1">
          No review note was provided. Check the saved details and photos before resubmitting this
          listing.
        </p>
      )}
    </section>
  );
}
