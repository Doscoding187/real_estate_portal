# Agency Directory — living report

_Last updated: 2026-12-18 · Status: **UNMERGED LOCAL CANDIDATE — restored classification tabs and spacing refinement awaiting founder visual acceptance. No commit, push, PR, merge, migration or production change.**_

## Objective

Complete the public Agency Directory as the progressive matching surface between
the approved Agency Discovery landing page and the approved Agency Microsite,
without rebuilding existing backend authorities.

The founder reviewed the first results-page implementation and requested one
bounded product-flow correction: the directory must welcome customers and help
them establish search intent before presenting the full nationwide results grid.

A later founder review confirmed that flow and requested a bounded correction:
the contextual classification tabs must be restored (they were removed by
mistake; only the visible horizontal scrollbar beneath the tabs was to be
hidden), and vertical spacing around the restored tabs needed tightening.

## Worktree and base

- Worktree: `/home/edwardspc/Desktop/Dev/worktrees/agency-directory-20261218`
- Branch: `feature/agency-directory-mvp-20261218`
- Base: `origin/main` at `784e1d25` (includes merged Agency Discovery #832 and
  Agency Microsite #833).
- Control worktree `/mnt/data/real_estate_portal` left untouched on `818f94b8`.
- Dependencies installed offline from lockfile; `.env.local` linked.

## Progressive discovery states

`/agencies` remains the approved Agency Discovery landing page. The directory
uses the existing shared `mode=results` view state (matching the Agent/Developer
pattern) with three distinct purposes:

1. **Agency Discovery landing (`/agencies`)** — introduces and inspires
   customers; approved design retained unchanged.
2. **Directory landing (`/agencies?mode=results`, no criteria)** — focused
   welcome/search state that guides customers towards market and expertise.
3. **Search results (`mode=results` + criteria, or explicit `view=all`)** — full
   filtering, classification, sorting and agency selection, then microsite.

### Directory landing state (default)

- Compact welcome and search form: agency-name search and canonical location
  search (Place Authority selector); submitting transitions into results.
- Province discovery for all nine provinces with honest participating-agency
  counts. Selecting a province dynamically updates cities/towns derived from
  canonical agency operating coverage (no manufactured availability). Selecting
  a city/town or **View all agencies in [Province]** transitions into
  geographically scoped results with criteria preserved. Provinces without
  coverage show an honest empty-coverage message.
- Photographic specialisation-led discovery tiles (residential, luxury,
  apartments/sectional title, commercial, new developments, land/plots) plus
  declared extra specialisations; only supported catalogue values with declared
  coverage are shown. Clicking transitions into specialised results.
- Service-led discovery cards for buying, selling, renting, letting, property
  management and valuations plus any extra declared services (buyer/landlord
  representation). Clicking transitions into service-filtered results.
- Bounded agency discovery collection (4 cards, 2×2 desktop) with supported
  classification tabs (live: All agencies + New on Property Listify where
  supported; preview: labelled preview classifications), and an explicit
  **View all agencies** action for nationwide results or **View all [N]
  [classification] agencies** for classification results.
- Back to Agency Discovery action and concise guidance; no duplicated Discovery
  hero, editorial stories, showcase or Grow Your Agency sections.

### Search-results state (retained and updated)

- Existing results layout, agency cards, search, filter sidebar, result counts,
  classification controls, sorting, applied chips, mobile filter drawer,
  progressive loading and honest loading/error/empty states are retained.
- Triggered by any criteria (search name, canonical place, province, city,
  suburb, service, specialisation, classification) or explicit `view=all`.
- Direct result links continue working. Removing the last filter from an active
  results view keeps the customer in the all-agencies results state rather than
  ejecting them to landing.
- Back to Discovery returns to the Discovery landing with criteria preserved as
  contextual results; re-entering restores the same result criteria.
- Canonical hierarchy context on discovery coverage is projected from existing
  Place Authority (`resolveCanonicalAgentAreas(..., { includeContext: true })`);
  default agent/profile/settings outputs remain unchanged. Coverage is matched
  canonically; office city/province is never treated as coverage.
- Existing location billboard authority is reused for an exact-place sponsored
  directory slot only when an active eligible campaign exists; no house-ad
  fallback, pricing or new advertising engine.

## Contextual classification tabs and spacing correction

- Restored the classification tabs in matching/contextual results exactly as
  requested: **All agencies**, **Top performing**, **Top rated**, **Rising
  stars**, **New on Property Listify**, **Independent agencies** and
  **Established agencies**. They had previously been removed by mistake rather
  than only hiding the scrollbar.
- Selection, counts, URL/context preservation and classification eligibility are
  unchanged: live mode exposes only `All agencies` plus `New on Property
Listify` when supported, while preview mode shows labelled preview
  classifications.
- Removed only the visible horizontal scrollbar by copying the homepage's
  scrollbar-free horizontal tab navigation exactly (`[scrollbar-width:none]` +
  `[&::-webkit-scrollbar]:hidden`, `-mx-1 px-1`, `scroll-smooth`; no fade,
  arrows or other replacement indicator). Mobile keeps horizontal swipe;
  desktop wraps tabs naturally (`md:flex-wrap md:overflow-visible`): single-row
  fit at 1280/1366/1440, two rows at 768/900/1024, horizontal swipe below 768,
  with no page overflow at any checked width and `scrollbarWidth: none`
  throughout.
- Actual headed-browser verification at overflowing widths (640px and 390px)
  confirmed horizontal scrolling still works (300px wheel scroll), no visible
  scrollbar in screenshots, no scrollbar gutter/reserved height
  (`offsetHeight 46 = clientHeight 46`), unchanged gaps above (17.5px) and
  below (14px) the tabs, and 0 console errors.
- Refined spacing: heading → supporting copy → tabs → preview badge/applied
  filters → cards, aligned with the directory landing rhythm; the four-card
  preview grid stays balanced (2×2, `max-w-[920px]`). Province tablists no
  longer reserve space for a visible scrollbar.
- `client/src/pages/Agencies.test.tsx` covers restored tabs in contextual
  matching, tab order and scrollbar-free scroll classes, DOM rhythm and
  four-card preview balance, Top rated filtering and production-only
  classification eligibility.

## Verification evidence (local)

- **Type check:** `pnpm run type-check` — passed.
- **Lint static baseline:** `pnpm run lint:tsnocheck-baseline` — passed.
- **Changed-source ESLint:** 0 errors (only pre-existing `any` warnings).
- **Repository lint:** `pnpm run lint:check` — 0 errors (pre-existing warnings only).
- **Production-mode build:** `NODE_ENV=production VITE_DEPLOY_ENV=production
VITE_APP_URL=https://www.propertylistifysa.co.za
VITE_API_URL=https://api.propertylistifysa.co.za
VITE_API_BASE_URL=https://api.propertylistifysa.co.za BUILD_SHA=<40-char SHA>
pnpm build` — passed. The production bundle compiles the preview gates to
  `parseAgencyDiscoveryPreviewState() => 'live'`, `previewAgencyCards() => []`
  and `previewAgencyProfile() => null`; fictional fixture data remains in an
  inert, unreachable bundle chunk. A plain local `pnpm build` inherits
  `.env.local` (`NODE_ENV=development`, `DEV=true`) and is not a valid
  production-gating check.
- **Client focused suites:** **308/308** across 16 files (Agencies — 41 tests,
  agencyDiscovery, AgencyMicrosite, agencyMicrosite, Agents, AgentMicrosite,
  public discovery routes/navigation, CanonicalPlaceSelector x2, SuburbAgencies,
  EnhancedHero, HomeMetroJourney, ProfessionalsSection,
  AgencyDiscoverySettingsWorkspace, SuburbGuidePage).
- **Server focused suites:** **78/78** across 8 files (agency public profile,
  agency discovery management, public containment, management contract, agent
  public profile, agents serving location, sitemap static, canonical hierarchy
  context test).
- **Browser preview evidence:** 33 records in
  `docs/engineering/assets/agency-directory/preview-report.json`; 0 console
  errors and 0 horizontal overflow across desktop (1440×900) and mobile
  (390×844). 33 screenshots in the same folder, including restored-tab
  contextual matching/classification evidence on both viewports.
- **Tab layout sweep:** 640, 768, 900, 1024, 1280, 1366 and 1440 px — no visible
  scrollbar (`scrollbarWidth: none`), no page overflow; swipe below 768, wrap at
  768–1024, single-row fit at ≥1280.

## Acceptance preview URLs (local, running)

Base: `http://localhost:3011` (isolated Vite dev server; mock API `:5070`).

- **Default welcoming Agency Directory:** `/agencies?preview=populated&mode=results`
- **Province selection:** open the URL above and select any of the nine province
  tabs (cities/towns update dynamically, e.g. Western Cape → Cape Town,
  Stellenbosch; Limpopo shows honest no-coverage copy).
- **Geographically scoped results (city):** `/agencies?preview=populated&mode=results&province=Western%20Cape&city=pl-place-01-13ed41eeb1c2f1c0f9dd45b3`
- **Province-wide results:** `/agencies?preview=populated&mode=results&province=Western%20Cape`
- **Specialisation-led results:** `/agencies?preview=populated&mode=results&specialisation=new_developments`
- **Service-led results:** `/agencies?preview=populated&mode=results&service=property_valuations`
- **Classification results:** `/agencies?preview=populated&mode=results&classification=top_rated`
- **Contextual matching with restored classification tabs:**
  `/agencies?preview=populated&specialisation=residential_property`
- **Explicit nationwide results:** `/agencies?preview=populated&mode=results&view=all`
- **Existing direct result link:** `/agencies?preview=populated&mode=results&province=Western%20Cape&service=rentals_and_letting`
- **Sparse / empty states:** `/agencies?preview=sparse&mode=results` · `/agencies?preview=populated&mode=results&view=all&q=no-such-agency` · `/agencies?preview=empty&mode=results`
- **Approved Agency Discovery retained:** `/agencies?preview=populated`
- **Approved Agency Microsite retained:** click **Explore agency** from the
  directory collection/results → `/agencies/preview-northpoint-realty?preview=populated`

Screenshots in `docs/engineering/assets/agency-directory/`:
`01-directory-landing-{desktop,mobile}`, `01b-collection-classification-top-rated-*`,
`02-province-western-cape-*`, `02b-province-no-coverage-limpopo-desktop`,
`03-specialisation-discovery-*`, `03b-specialisation-results-*`,
`04-service-discovery-*`, `04b-service-results-*`, `05-geographic-results-*`,
`07-nationwide-results-*`, `08-back-discovery-preserved-criteria-*`,
`08b-back-reentered-results-desktop`, `09-mobile-results-filter-drawer-open`,
`10-direct-result-link-*`, `11-agency-discovery-retained-*`,
`12-agency-microsite-retained-*`, `13-contextual-matching-tabs-*`,
`14-contextual-top-rated-*`.

Restart commands:
`PORT=5070 node scripts/preview/mock-api.mjs` and
`VITE_API_URL=http://localhost:5070 VITE_DEPLOY_ENV=development pnpm exec vite --port 3011`.
(Other workstreams use ports 5000 and 3010; not disturbed.)

## Limitations and blockers

- **D-007:** production unavailable; no production deploy, live DB verification
  or hosted end-to-end testing.
- **No live property-count field in `agency.listPublic`:** contract avoids
  listing lookups. Live cards show supported team counts and link to the
  agency-scoped property search; preview fixtures show fictional counts.
- **No canonical agency cover photography authority:** live cards use neutral
  brand-gradient/logo fallbacks; preview covers are dev-only fictional assets.
- **Live ratings/classification authority absent:** Top rated / Top performing /
  Rising stars / Independent / Established are preview-only labels; live exposes
  only `All agencies` and `New on Property Listify` from `joinedAt`.
- **Advertising placement:** exact-place existing billboard authority only; no
  campaign inheritance or new advertising engine; no campaigns booked/invented.
- **No GitHub CI run yet:** required CI checks remain for the PR pipeline after
  founder approval.

## Founder decisions required / next objective

Founder visual acceptance of the corrected progressive directory flow and
handover evidence. After explicit approval: commit, push, open PR, and run
required CI; merge/deploy remain separate decisions under D-007.
