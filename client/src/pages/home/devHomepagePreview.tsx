import { useMemo } from 'react';
import { FlaskConical } from 'lucide-react';

/**
 * Development-only homepage preview states (Mandate C design review).
 *
 * `?preview=populated|sparse|empty` swaps inventory-backed homepage sections
 * for clearly labelled representative content so the founder can review the
 * populated, sparse and empty compositions. This is isolated from production
 * builds twice over: the state is forced to 'live' when
 * `import.meta.env.DEV` is false, and production builds tree-shake the DEV
 * branch. It never writes data and never bypasses eligibility — mock cards
 * link to the real search/directory destinations.
 */
export type DevHomepagePreviewState = 'live' | 'populated' | 'sparse' | 'empty';

export function parseDevHomepagePreviewState(
  search: string,
  isDev: boolean,
): DevHomepagePreviewState {
  if (!isDev) return 'live';
  const value = new URLSearchParams(search).get('preview');
  return value === 'populated' || value === 'sparse' || value === 'empty' ? value : 'live';
}

export function useDevHomepagePreviewState(): DevHomepagePreviewState {
  const search = typeof window === 'undefined' ? '' : window.location.search;
  return useMemo(
    () => parseDevHomepagePreviewState(search, import.meta.env.DEV),
    [search],
  );
}

const STATE_LINKS: Array<{ state: DevHomepagePreviewState; label: string }> = [
  { state: 'live', label: 'Live' },
  { state: 'populated', label: 'Populated' },
  { state: 'sparse', label: 'Sparse' },
  { state: 'empty', label: 'Empty' },
];

/**
 * Small dev-only switcher so populated/sparse/empty can be compared without
 * editing URLs by hand. Renders nothing in production builds.
 */
export function DevPreviewStateBar() {
  const active = useDevHomepagePreviewState();
  if (!import.meta.env.DEV) return null;
  return (
    <div
      data-testid="dev-preview-state-bar"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50/95 p-1 shadow-lg backdrop-blur"
      aria-label="Development preview data state"
    >
      <span className="inline-flex items-center gap-1 px-2 text-[11px] font-bold uppercase tracking-wide text-amber-900">
        <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
        Preview
      </span>
      {STATE_LINKS.map(({ state, label }) => (
        <a
          key={state}
          href={state === 'live' ? '/' : `/?preview=${state}`}
          aria-current={active === state ? 'true' : undefined}
          className={`inline-flex min-h-[36px] items-center rounded-full px-3 text-xs font-bold transition ${
            active === state
              ? 'bg-amber-400 text-amber-950'
              : 'text-amber-900 hover:bg-amber-100'
          }`}
        >
          {label}
        </a>
      ))}
    </div>
  );
}

/** Inline honesty label for any section rendering representative preview data. */
export function PreviewDataBadge() {
  const state = useDevHomepagePreviewState();
  if (!import.meta.env.DEV || state === 'live' || state === 'empty') return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-amber-900">
      <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
      Preview data
    </span>
  );
}
