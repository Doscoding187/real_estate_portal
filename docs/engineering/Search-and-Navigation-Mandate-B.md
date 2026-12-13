# Search and Navigation — Mandate B (living report)

_Last updated: 2026-12-13 · Status: **MERGED to main (#821, `498764d6`); canonical preview verified. Not deployed to production (D-007). Mandate B closed.**_

This file is the authoritative engineering record for Mandate B of
Principal Architect Assignment 01 (`docs/engineering/Homepage-Search-and-Discovery.md`
in the assessment worktree). It is synchronized to the founder's Obsidian
vault (`03 - Build and Technical/Engineering Reports/Search-and-Navigation-Mandate-B.md`)
by `scripts/sync-engineering-report.sh`.

## Objective

From any offered entry, the chosen task, place and refinements survive into
the first request, the visible results and the return journey — using the
shared search contract delivered by Mandate A
(`docs/engineering/Search-Discovery-Mandate-A.md`, merged #819 at
`4a4da63c`).

## Starting state

- **Base:** `origin/main` `4a4da63c` (Mandate A merged via #819; final head
  `0745cae6`). PR #817/#818 (Agent MVP) already integrated.
- **Docs follow-up:** #820 records Mandate A's merge and boundaries
  (docs-only; separate from this branch).
- **No server, schema, migration or fixture changes** in this mandate: the
  Home composer, results editing, Shared Living page and discovery links
  are client/contract changes over the merged search authority.
- **Authorization boundary:** no new database provisioning, migration,
  grant or fixture was executed. Real-database acceptance uses the
  governed disposable CI lane; the canonical preview was used read-only
  for browser journeys.

## Merge and release state (2026-12-13)

- **Merged:** PR #821, merge commit `498764d6`, verified head `91b722f4`
  (correction `67b0fe66`), through the protected-branch workflow after
  founder GO authorization; all required checks green on both verified
  heads (CI Pipeline runs 49110710413 and 49113776484: Unit &
  Integration Tests 548 files / 4,436 tests passed, 87 skipped, 0 failed,
  including the mixed-inventory suite 5/5 on the governed `listify_test`
  lane). Nothing on the feature branch is unmerged.
- **Canonical preview refresh (governed workflow, 2026-12-13):** preview
  worktree fast-forwarded to `origin/main` `498764d6`;
  `pnpm install --frozen-lockfile` up to date; `db:migrate:plan` shows
  **no pending migrations** (head `0218_sl_place_publication_lifecycle.sql`);
  schema congruency digest
  `981d468cae334e4a1635c414a9e407c0fd03fcb0ad75de799412a035d82859fc`
  matches; frontend `localhost:3009` HTTP 200; backend `localhost:5000`
  `/api/health` ok; `/api/readiness` reports `applicationReady: true` on
  fingerprint `36415e92…a232ce2` (unchanged canonical preview target).
  The local authority MySQL service was down with stale PID/socket/lock
  metadata from an earlier abnormal stop; the governed
  `db:authority:service:recover` removed only those three transient
  artifacts (data directory untouched) before restarting the service.
  No migrations, grants, fixtures, data or founder identity were changed.
  Purpose-aware `db:readiness --purpose=location-discovery` still reports
  the pre-existing required-data gap in this preview database
  (`canonical-places-national-v1`, `search-to-lead-v8` not installed) —
  recorded below as the remaining populated-browser limitation, not
  caused or repaired by this merge.
- **Post-merge review:** the Codex connector review at the original head
  was incomplete (usage limits reached; no substantive findings posted).
  No further review loop was entered.

## Defects addressed (from the handover)

1. **Broad Buy/Rent lost filters by diverting to the area guide.** An
   explicit Search could open the "Choose a Place" dialog for an already
   selected city and then land on `/gauteng/johannesburg?mode=sale`
   without the bedroom filter.
2. **"More Filters" submitted the same action as Search** — a duplicate
   control with the same diversion.
3. **The composer accepted selections the next step could not represent**
   (neutral search allowed up to five areas, then Buy/Rent required one).
4. **Journey edits rebuilt from one Place and carried prices across
   Buy/Rent** (a purchase ceiling could become a monthly budget; nearby
   areas were dropped on a journey-only edit).
5. **Shared Living ignored its URL**: sale-value budgets, blank fields on
   a student link, and a first request without the selected Place,
   `marketTag` or `maxPrice`.
6. **Unsupported development options**: Commercial (rejected by the API)
   and Land (held journey) appeared as development filters; a "For sale"
   Offices/Shops card led into the Commercial leasing product; Affordable
   Housing / Luxury Projects promised classifications the public search
   cannot distinguish; the homepage Developments rail promised "launching
   soon" next to a live journey.
7. **Professional discovery lost the searched area**, and the picker's
   confirmation control carried internal "Place ID" wording and changed
   its label/height mid-interaction.

## Implementation

### Hero composer (`client/src/components/EnhancedHero.tsx`)

- Explicit **Buy and Rent always land on filtered results**
  (`/property-for-sale` / `/property-to-rent`) with the canonical Place
  and every offered refinement. A broad city is a valid scope; the results
  page already includes its governed member suburbs. The area guide remains
  a separate location-first action (neutral search and place pages).
- The **mandatory clarification dialog is removed from the search path**;
  one living area is the composer contract for Buy/Rent/neutral, and
  explicit nearby-area expansion stays on the results page (Land keeps its
  five sibling places).
- The duplicate **More Filters** button is removed: Search is the single
  submit action; the results page owns the full refinement set.
- **Shared Living monthly budgets** use realistic rand rents (R5k–R50k),
  not sale values.
- **Find an Agent** carries the selected area into `/agents`.
- **New Developments** offers only Residential and Mixed use.

### Results editing (`client/src/components/search/CanonicalPlaceSearchBar.tsx`)

- Switching journey clears `minPrice`/`maxPrice` (purchase ceiling never
  becomes a monthly budget) while keeping compatible refinements
  (bedrooms, bathrooms, area, type), resets the page, and preserves the
  whole selected scope (including nearby areas) when only the journey was
  edited. Choosing a different Place replaces the scope with that one
  identity — an edited label never reuses a stale ID.

### Shared Living (`shared/sharedLivingSearchContract.ts`, `client/src/pages/SharedLiving.tsx`)

- One validated **URL → form → request** mapping: `canonicalPlaceId`,
  `market`/`marketTag`, `minPrice`, `maxPrice`, `furnished`, `bathroom`,
  `availableFrom`. Invalid or contradictory values are dropped, not
  coerced. The form hydrates before the first search fires, so a copied
  student link immediately queries the selected ID, `marketTag=student`
  and `maxPrice=5000`. Edits write the canonical URL back
  (`replaceState`); Back/forward rehydrate from the same parser.
- An unresolvable link Place is a distinct "area cannot be searched"
  state, never a genuine empty result.

### Discovery links and professionals

- Category handoffs (`publicDiscoveryRoutes.ts`) carry compatible composer
  refinements (price basis per journey, bedrooms, bathrooms, type) instead
  of rebuilding from Place + type only.
- Sale category rail no longer offers Offices/Shops (leasing inventory is
  not a sale promise); rent Offices/Shops keep their `/commercial` use type.
  Affordable Housing and Luxury Projects are removed.
- `DevelopmentsDemo` offers only served development types, and a historical
  URL naming an unsupported type fails visibly (distinct handoff message,
  no request, no silent widening) instead of a generic server error.
- The homepage Developments handoff links to the released province
  development search instead of a future-launch promise.
- `/agents?canonicalPlaceId=…` shows "Agents serving this area" from the
  existing exact-coverage, commercially eligible loader
  (`monetization.getRecommendedAgents`); the national directory stays
  below. A malformed Place id is ignored.
- The area picker (still used when a category has no area yet) says "Search
  this area" with a stable height and no internal "Place ID" wording.

## Verification evidence

### Mocked contract/client tests (focused; Vitest)

- `EnhancedHero.journey-selection` — 26 tests: broad Buy/Rent to filtered
  results (with/without journey-first selection), bedroom/rent-budget
  carry, neutral one-area rule, no dialog, no More Filters, Shared Living
  budgets, agent handoff, development types, plus all prior journey
  invariants.
- `CanonicalPlaceSearchBar` — 22 tests: journey switch clears price and
  keeps nearby areas/compatible refinements, place edits replace scope,
  reload round-trip.
- `SharedLiving` page + `sharedLivingSearchContract` — copied student link
  hydrates and queries `canonicalPlaceId`/`marketTag=student`/`maxPrice=5000`;
  invalid vs genuine empty; URL round-trip/default omission.
- `publicDiscoveryRoutes`, `DiscoverProperties`, `HomeTrendingSection`,
  `Agents`, `HomeMetroJourney` — category refinements, removed promises,
  released developments link, area context, direct broad-scope results.
- Full client project: **426 files / 2,976 tests pass**; affected server
  shared/services suites pass. Static gates: `type-check` clean,
  `lint:tsnocheck-baseline` passed, `lint:check` 0 errors,
  `git diff --check` clean.

### Real database (governed disposable CI lane)

New `server/__tests__/integration.search-mixed-inventory.test.ts` seeds 24
approved platform-managed listings (R1m + R50k steps) plus a published
development with two available unit types (R700k/R800k, 60 m², one
bathroom) on the dedicated admitted Alexandra Place (no other suite seeds
inventory there), then through the real `publicSearchService` asserts:

- 12/12/2 at 12 per page, 26 distinct IDs, exact `total`/`sourceCounts`,
  ascending price order with the R700k/R800k units first, both price
  directions, page-size prefix stability, overflow canonicalisation, exact
  locality scope without widening, and unit bathroom/area filters
  excluding the 60 m² one-bath units.

It runs only on `listify_test` in the CI Unit & Integration job and skips
locally (no test database). **CI result for this candidate is recorded in
the PR.**

#### Correction cycle after the first CI runs (2026-12-13)

The first disposable-CI runs failed only this suite (4 tests): the manual
universe was excluded by public eligibility, not by search geography
(the two development unit cards on the same Place passed throughout).

- At `a3335a5e` exactly **one** manual card passed (total 3; highest price
  R1,850,000 — the seed price). The raw seed snapshot stored in
  `propertySettings` carried the seed embedded asking price, so every clone
  at another price failed the source/projection price match, and the raw
  snapshot also lacked `corePropertyInformation`, which the public
  bathroom filter reads from `propertySettings`.
- At `ff3df82b` **zero** manual cards passed. That commit made `withPrice`
  return a JS object for both snapshot columns, but
  `listings.propertyDetails` is JSON while `properties.propertySettings`
  is TEXT: the text column has no object mapping, so the driver stored the
  literal `'[object Object]'`, `parseRecord` failed, and the
  approved-source mapper returned null for every clone. Production
  publication never does this — it writes
  `JSON.stringify(canonicalDetails)` to the text column
  (`buildCanonicalPublicPropertyProjection` in `server/db.ts`).

**Root cause: invalid test fixture** (not a production search defect and
not an environment defect). The bounded fixture-only correction stores,
per clone, the raw details object (with the rewritten embedded asking
price) in the JSON `propertyDetails` column and
`JSON.stringify(...)` of the canonical snapshot — built with the same
shared builders and order as `buildApprovedSourceDetails`
(`normalizeFeaturesContext`, `buildCanonicalCorePropertyDetails`,
`buildPricingContract`) — in the text `propertySettings` column. No
eligibility, ownership, entitlement, media or custody predicate was
changed or bypassed, and the 24+2 assertions are unchanged.

Local evidence for the correction (the suite itself is CI-lane only and
skips locally): a pure-function simulation through the real
`resolveApprovedPublicProperty` mapper accepts clones at R1,000,000,
R1,850,000 and R2,150,000 with the canonical string snapshot (bathrooms
known = 2, asking price exact), rejects the `'[object Object]'` snapshot
and the raw-string snapshot at a non-seed price — reproducing both CI
differentials. Focused suites `approvedPublicPropertyService` (23) and
`publicPropertyEligibilityService` (15) pass; the mixed-inventory suite
collects and skips locally. Static gates: `lint:tsnocheck-baseline`
passed, `lint:check` 0 errors, `type-check` (tsconfig.check) clean,
`git diff --check` clean. Local disposable database service was
unreachable and the suite's gate requires the exact CI `listify_test`
target, so no local real-database run was attempted (no provisioning).

Final CI status: correction commit `67b0fe66` — CI Pipeline run
49110710413 **all jobs SUCCESS** (Unit & Integration Tests: 548 files /
4,436 tests passed, 87 skipped, 0 failed on the governed `listify_test`
lane, including this suite 5/5). PR #821 is open and mergeable at that
head. The Codex connector review at the original head was incomplete
(usage limits reached; no substantive findings were posted), so there
are no review findings classified against this candidate.

### Browser acceptance (canonical preview, real backend/database)

The Mandate B frontend was served on the canonical `localhost:3009` origin
against the unchanged canonical preview API/DB (read-only). 28/28 checks
passed: Buy → Johannesburg → 2+ bedrooms lands on results with the right
URL, first request (`canonicalPlaceId`, `minBedrooms=2`), filter state and
location; reload and Back preserve/return correctly; the journey switch to
Rent clears the purchase ceiling and keeps the Place and bedrooms; the
Shared Living student link displays and requests the exact state; the
Developments tab offers no Commercial/Land; Find an Agent carries the
area; mobile Buy reaches results with no dialog; no More Filters button.

## Known boundaries

- **Remaining populated-browser acceptance limitation (open at close):**
  the canonical preview database has no publicly eligible sale/rent
  inventory and its purpose readiness still reports the pre-existing
  required-data gap (`canonical-places-national-v1`, `search-to-lead-v8`
  not installed), so the 24+2 mixed-inventory set cannot be rendered as
  populated browser cards on the canonical preview. Card-level
  mixed-inventory proof for the merged candidate is the real-database CI
  integration suite (5/5, above); the recorded browser journeys verify
  contract, URL, request and visible state (28/28 against the preview).
  Closing this limitation requires an authorized populated preview data
  role; no fixture was written to the preview (not authorized) and none
  was written during the post-merge refresh.
- **Nearby-area browser check skipped:** the preview serves no nearby
  suburbs for Sandton, so the "add a nearby area" click was not exercised
  against real data. The behavior is covered by `searchAreaSelection` and
  navbar tests (scope preserved, filters kept, page reset).
- Local dev previews product capability for held journeys (Commercial,
  Plots & Land); hosted builds keep the governed held behavior
  (`shared/launchHeldJourneys.ts`, sitemap and route gates unchanged).
- No homepage visual redesign, paid ranking or new vertical (Mandate C).
- Legacy development-type URLs (e.g. `developmentType=commercial`) now show
  a distinct handoff message; they are not offered anywhere in the UI.

## Next objective

**Mandate B is closed** (merged and preview-verified above). Mandate C is
a separate authorization and consumes the agreed scope/availability
meanings; the integrated home → card → detail → consent → confirmation →
recipient journey proof with the professional engine owners remains a
coordinated follow-up under authorized disposable evidence when
commissioned. The populated-browser limitation above also remains open
until an authorized populated preview data role exists.
