# Search and Discovery Engineering — Mandate A (living report)

_Last updated: 2026-12-12 · Status: **implemented on feature branch; not merged, not deployed**_

This file is the authoritative engineering record for Mandate A of
Principal Architect Assignment 01 (`docs/engineering/Homepage-Search-and-Discovery.md`
in the assessment worktree). It is synchronized to the founder's Obsidian
vault (`03 - Build and Technical/Engineering Reports/Search-Discovery-Mandate-A.md`)
by `scripts/sync-engineering-report.sh`. Update this file at material
milestones; never edit the vault copy independently.

## Objective

Every eligible matching listing and development unit type is reachable
exactly once in a stable, correctly filtered Homes result set within the
supported page window. Project discovery stays a separate journey
(`/new-developments`). This change also establishes the shared search
contract Mandate B builds against.

## Starting state and integration overlap

- **Base:** `origin/main` `cf132d78` (#816), rechecked 2026-12-12.
- **PR #817 (Agent MVP):** was open at `56e46126` when this branch was cut
  independently per the handover integration order (Agent MVP worktree
  untouched; its `maxBathrooms` forwarding line was reserved, not
  duplicated). **#817 merged during this work** (merge `d89b1313`, head
  `20161eb4`); this branch was then rebased onto integrated main with no
  conflicts. Reconciliation verified: the manual-source `maxBathrooms`
  forwarding line and its contract test from #817 are present exactly
  once, so the rent maximum now applies to manual listings, unit types,
  guide counts and saved-search alerts alike.
- **Other #817 adjacency:** its additive enquiry-eligibility loader in
  `publicPropertyEligibilityService.ts` (as amended by `20161eb4`) does not
  overlap this change and is unchanged here.

## Defects reproduced (mocked harness, before fix)

Using the real `publicSearchService` with mocked Place/manual/development
reads (24 manuals M1–M24 from R1m, units at R700k/R800k, 12 per page):

- `price_asc`: 24 distinct IDs across 26 slots — M11 and M23 missing, the
  R800k unit repeated; R700k unit not first.
- Unit cards ignored bathroom and area filters (60 m² one-bath units
  returned for a two-bath/90 m² query).
- Changing page size reallocated earlier results (proportional mixer ran
  per page against a growing manual prefix).

## Implementation

- **One global order owns blended results** (`publicSearchService.ts`):
  explicit sorts and the `relevance` default merge both sources by the
  primary key (price, missing price last in both directions; or date),
  tie-break property-before-development, then each source's own stable
  order. `relevance` is deterministic newest-first. `trending` alone keeps
  proportional promotion — it is the homepage rail (single window, no
  paging). Fetched prefixes therefore always contain the head of the full
  order: page depth/size changes cannot reallocate earlier results.
- **Per-source filter parity:** unit cards now apply `min/maxBathrooms`
  and floor-area bounds (`minFloorSize ?? minArea`) to the unit's own
  facts; unrecorded bathrooms/size never satisfy an explicit bound. An
  explicit erf/land bound excludes unit cards (no unit fact can satisfy
  it) instead of being silently ignored. Eligibility, media, custody and
  canonical-Place checks still run before counting/paging (unchanged).
- **Caps explicit:** unit-type searches read at most 200 eligible
  developments; when cut, the result carries
  `unitTypeDevelopmentBoundApplied: true`. National (Place-less) searches
  never include unit types — unchanged, now documented in the contract.
- **Guide totals aligned:** area-guide counts now request the same
  `unit_type` universe the linked Homes page shows.
- **Saved-search alerts aligned:** criteria forward `maxBathrooms` and
  evaluate the `unit_type` universe, matching the destination page.
- **Farms stay farm-only:** the Farms page now requests `listingSource:
  'manual'`, so development cards can no longer be discarded after paging
  (which suppressed the empty state).

## Shared search contract for Mandate B

Authority: `properties.searchPublicInventory` →
`publicSearchService.searchInventory`
(`PublicSearchInventoryInput` / `PublicSearchInventoryResult`).

- **Journey:** `listingType` is required (`sale`|`rent`); anything else
  fails validation distinctly — never silently widened. Commercial
  property types are rejected with the dedicated-journey handoff.
- **Geography:** one `canonicalPlaceId`, or `canonicalPlaceIds` (1–10,
  exclusive with the single form; a one-item list behaves as single-Place).
  A province cannot be combined with other Places. Metro cities include
  governed member localities (union capped at 3,000 Place IDs); localities
  stay exact. Invalid/unresolved Places fail closed
  (`locationState: 'unavailable'`, empty cards) — no label fallback, no
  silent widening. Text/retired geography keys are rejected by validation.
- **Filters (units are rand for price; rent prices are monthly):**
  `min/maxPrice`, `min/maxBedrooms`, `min/maxBathrooms`, `min/maxArea`,
  `min/maxFloorSize`, `min/maxErfSize`, `min/maxLandSize`, map bounds
  (all four or none, ordered), `requirePhoto` (manual source only),
  `propertyType` (single; validated against the Buy/Rent universes).
  Every filter applies per source to that card's own facts. Unknown fact
  values cannot satisfy explicit bounds. Unit-specific: bathrooms and
  internal area (unitSize) apply; erf/land bounds exclude unit cards.
  (Manual rent `maxBathrooms` forwarding arrived with #817, now merged.)
- **Card identity:** manual `id` is the listing ID (`kind: 'property'`);
  whole developments `id` is the development ID; unit types
  `id` is `"<developmentId>:<unitTypeId>"` with `unitTypeId` and an href to
  the unit detail (`kind: 'development'`, `listingSource: 'development'`).
- **Counts:** `total = sourceCounts.manual + sourceCounts.development`
  for the exact filtered universe (unit shape: count of unit cards within
  the 200-development bound). `page` is zero-based, canonicalized against
  `total`; `hasMore` derives from the same total/page/pageSize. Page
  window: index 0–100, size 1–50 (default 12).
- **Order:** `price_asc|price_desc` by card price (unpriced last);
  `date_asc|date_desc` by listed date; `relevance` (default) newest-first.
  Primary-key ties: property before development, then source order.
  `trending`: rail-only proportional mix in each source's own order — do
  not use it for paged results journeys.
- **Empty/errors:** genuine empty = `total: 0` with
  `locationState: 'resolved'`; unresolvable Place = empty + `unavailable`;
  missing transaction = empty + `unavailable`. Invalid combinations throw
  validation errors (distinct from empty).
- **Example:** Johannesburg (city Place) Buy, 2+ bedrooms, price asc:
  `{canonicalPlaceId, listingType:'sale', minBedrooms:2, sortOption:'price_asc', developmentResultShape:'unit_type', page:0, pageSize:12}`
  returns the globally cheapest-first page with unit cards interleaved by
  price and exact `total`/`sourceCounts`.

## Verification evidence (mocked; no database provisioned)

Focused Vitest (server + client configs), all passing:

- `publicSearchService.contract.test.ts` — new Mandate A block: 24+2 at
  12/page both price directions (12/12/2, 26 distinct, M11/M23 present),
  default date order with tie rule, bath/size filter parity, tied prices
  both directions, zero-manual source, page overflow, page-size stability,
  trending rail mix preserved, rent unit bathroom bounds with unknown
  facts, whole-development unpriced-last, erf exclusion, bound flag.
  Before-fix run: 9 of the new tests failed with the handover signatures.
- `developmentUnitTypeCards.test.ts` — unit-level bathroom/area bounds,
  unknown-fact exclusion (new).
- `publicPropertyGuideService.test.ts`, `savedSearchNotificationEngine.*`,
  `publicDevelopmentSearch.*` — guide/saved alignment pins.
- Client: `useTrendingRailQuery`, `HomeTrendingSection`,
  `searchResultsQueryReactivity` — rail and results wiring unchanged.

Mocked reproduction only: no real-database or browser acceptance claimed.
Repository gates run on the rebased candidate (`d89b1313` base):
`pnpm run type-check` clean, `pnpm run lint:tsnocheck-baseline` passed,
`pnpm run lint:check` 0 errors (pre-existing warnings only),
`git diff --check` clean. Full local server suite: services+shared subset
180 files / 1,585 tests all pass; the one full run showed 33 timeout
failures in boot/spawn suites under 988-file parallel load (the inspected
file passes standalone on both baseline `cf132d78` and this branch).
Database-backed CI jobs run on GitHub.

## Boundaries and remaining

- No new search infrastructure, no visual redesign, no schema/migration
  or production changes. MySQL/Drizzle, canonical Place, eligibility and
  lead-custody rules preserved.
- **#817 reconciliation complete** (merged `d89b1313`; branch rebased,
  reserved `maxBathrooms` line verified present once) — no outstanding
  overlap.
- Mandate B consumes the contract above (hero/URL journeys). Mandate C
  consumes its count/availability meanings.
- Deferred (P2/P3, unchanged): national unit-type coverage, guide
  fan-out performance, autocomplete exact-match crowding, diagnostic
  side-effecting GETs.
- **Next objective:** materiality review of this candidate; then B builds
  on the integrated contract.
