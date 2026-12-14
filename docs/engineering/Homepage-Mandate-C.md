# Homepage Product Experience — Mandate C (living report)

_Last updated: 2026-12-14 · Status: **MERGED to main (#823, `b53f8e99`); canonical preview verified on integrated main. Not deployed to production (D-007).**_

This file is the authoritative engineering record for Mandate C of Principal
Architect Assignment 01 (`docs/engineering/Homepage-Search-and-Discovery.md`
in the assessment worktree; Mandate C scope at its §C). It is synchronized to
the founder's Obsidian vault
(`03 - Build and Technical/Engineering Reports/Homepage-Mandate-C.md`) by
`scripts/sync-engineering-report.sh`.

## Merge and release state (2026-12-14)

- **Merged:** PR #823, merge commit `b53f8e99`, verified head `e5934cc8`,
  through the normal PR workflow after explicit founder approval of the local
  preview candidate (a direct push to main was declined by the branch
  ruleset; the PR path is the enforced route). All required checks green on
  the verified head.
- **Canonical preview refresh:** preview worktree fast-forwarded to
  `b53f8e99`; `localhost:3009` serves the Mandate C homepage (new hero copy
  and insights section confirmed in-browser) and `/api/readiness` reports
  `applicationReady: true` on the unchanged fingerprint `36415e92…`.
  No migrations, grants, fixtures or data were changed. Production untouched
  (D-007 still applies).

## Objective

Make the homepage significantly stronger, more consistent and commercially
credible — richer and more varied, **not shorter** — while preserving every
existing section, the Mandate A search contract, Mandate B navigation, canonical
Place authority, eligibility/commercial rules and all existing destinations.
Inspiration: Square Yards (primary), 99acres, Housing.com, Property Finder,
Property24, Private Property — principles only, no branding/assets copied.

## Starting state

- **Base:** `origin/main` `e3700a95` (Mandates A/B integrated; #821/#822 merged).
- **Baseline preview:** canonical `http://localhost:3009/` (unchanged throughout).
- **Worktree:** `/home/edwardspc/Desktop/Dev/worktrees/homepage-mandate-c-20261213`,
  branch `feat/homepage-mandate-c-20261213`.
- **Working preview:** `http://localhost:3020/` (sanctioned dev origin; vite
  proxy → canonical backend `:5000`, read-only). No database provisioning,
  seeding, migration or configuration change was made or is needed.
- **Founder Preview Approval rule** recorded in `AGENTS.md` (local checkpoint
  `678ce777`): significant customer-facing frontend changes require isolated
  preview, technical verification, founder inspection and explicit approval
  before any push/PR/merge. Automated tests do not substitute for approval.

## Comparative research (proportionate)

Square Yards rendered homepage measured in Chrome (headless Chromium is
Akamai-blocked): body 14px on a 16px root, section headings 26px/600,
white rounded section containers on a light-grey canvas, intent tabs
(Buy/Rent/Projects/Valuation/List/Agents), ranked project lists, developer
brand rows with project counts, locality modules, multi-card price-insights
visuals, audience service tiles, and image-led research cards.
Property24 provided the local-brand contrast (intent tabs, service tiles,
dense location discovery). Principles adopted: neutral canvas + modular
containers, consistent heading scale/rhythm, compact varied modules between
large discovery sections, brand-card merchandising, intelligence cards.

## Implementation (first candidate, local only)

- **Canvas + rhythm:** sections below the hero now sit as white modular
  containers on one neutral canvas (`#e9eff5`, `.home-canvas` in
  `client/src/index.css`) with a single flex-gap rhythm replacing ad-hoc
  56–96px section margins. Why/List retain their mega-card treatments on the
  same canvas, moderately tightened (no content, audience or destination
  removed; internal flex spacers that created dead space were removed).
- **Hero:** headline now "South Africa's smart property platform" with
  ecosystem supporting copy (Discover/Decide/Do). Journey tabs are true 44px
  targets; a "Start typing, then choose a suggestion" hint explains the
  initially disabled Search button. All journey/URL/Place behaviour untouched.
- **Consistency:** shared blue-caps eyebrow system; province/city pills and
  tabs at true 44px (`min-h-[44px]` — rem-based `min-h-11` renders ~39px
  under the clamped root font size).
- **New module — Newly launched developments:** tinted panel with compact
  horizontal project cards (image, ribbon, name, location, from-price,
  config) from the live `properties.searchDevelopments` feed (same authority
  as `/new-developments`); honest empty line when nothing is published.
- **New module — Property tools & services:** audience tabs (Home seekers /
  Owners & sellers / Professionals) with icon tiles to existing routes only.
- **New sections — Agencies, then Estate agents** (separate client types per
  founder direction, in that order): agents render live from the public
  `agent.list` directory; agencies are honest-empty live (no public homepage
  agencies feed exists — recorded dependency, no backend built).
- **Explore by area:** subtitle no longer promises counts when no tile shows
  one.
- **Developers:** empty state no longer offers the same directory destination
  twice (bottom button suppressed while empty).
- **New module — Research & guides:** tabbed editorial image cards linking
  to real city guides (`CITY_GUIDES`), the services guides library and the
  insights section. No statistics are stated in this module.
- **Development preview states** (`?preview=populated|sparse|empty`, dev
  builds only, switcher bar on the working preview): labelled sample
  listings, projects, developer brands, professionals/agencies, area counts
  and insights figures through the existing components. Live is default;
  production builds cannot activate a preview state
  (`import.meta.env.DEV` gate). No records were inserted anywhere.

## Verification evidence

- Focused suites: **148/148 passed** (15 files: Trending ×2, Insights, Why,
  List, CTA, professionals/agents+agencies, home modules, Discover, Explore,
  TopDevelopers, EnhancedHero journey-selection, HomeMetroJourney, shared
  province). New tests: `ProfessionalsSection.test.tsx` (3),
  `HomeModules.test.tsx` (4).
- Static: CI `type-check` (tsconfig.check) exit 0; ESLint on changed files
  0 errors (prettier warnings only, consistent with repo baseline).
- Browser (Playwright, both previews): desktop 1440, tablet 768, mobile 390
  × live/populated/sparse/empty + canonical baseline. **0 console errors,
  0 failed requests, no horizontal overflow** at any width/state. Preview
  heart interaction shows the disabled-in-preview notice. Screenshots:
  `/tmp/opencode/mandate-c-after/` (after) vs `/tmp/opencode/mandate-c-shots/`
  (before), Square Yards reference `/tmp/opencode/squareyards-shots/`.
- Heights: canonical 5,704px desktop / 8,024px mobile; candidate live
  7,319 / 10,843px — longer by design (three new modules + two professional
  sections; no section removed or shortened in purpose).

## Integration findings recorded (not expanded)

- No FE–BE defects found in the candidate: all homepage queries succeed on
  both previews in all states.
- **Dependency:** no public agencies discovery feed exists (agency procedures
  are workspace-scoped; `/agencies` is a landing page). Agencies section is
  honest-empty live until a governed public feed is commissioned.
- Pre-existing, unchanged: autocomplete GETs can record coverage evidence
  (Assignment 01) — inspection avoided typing in autosuggest; global navbar
  icon buttons (32–35px) and listing-card save hearts (32px) remain below
  44px in shared components outside this mandate's homepage-owned edits.

## Limitations / founder decisions required

- **Founder inspection and explicit approval required before any push/PR**
  (Founder Preview Approval rule). This candidate is a local checkpoint only.
- Populated preview content is fictional sample data, clearly badged; populated
  *live* appearance still depends on real inventory/analytics arriving in the
  preview database (no seeding authorized or performed).
- Section order follows the founder's proposed 15-part composition; module
  placement and card treatments are first-candidate judgments for refinement.

## Next objective

Founder/architect inspection of `http://localhost:3020/` (Live / Populated /
Sparse / Empty via the preview switcher), section-by-section refinement
direction, then — only on explicit approval — finalization, regression
verification and the normal PR workflow.


## Iteration 2 (founder direction, 2026-12-13, local checkpoint pending)

- **Hero subtitle:** "Empowering every property journey, connecting
  people/properties/professionals/services in one ecosystem" with the final
  word rolling through the four ecosystem nouns in brand colours (grid-stacked
  crossfade, sr-only full list, static under reduced motion).
- **Order:** Market insights moved to position 3 (right after Trending);
  Newly launched developments to position 4. No section removed.
- **Insights:** the repeated province pill row and the iteration-1 locality
  carousel were removed at founder direction. The selector is now the cities
  of the page-selected province; the three detail cards are unchanged.
  Dev-populated preview expands the city set (Johannesburg, Pretoria,
  Randburg, Centurion, Midrand, Sandton for Gauteng) using real canonical
  Place ids, so every link is genuine. Deferred with founder agreement to
  report back: interactive rates/price map per municipality (needs boundary
  geometry + per-place aggregates we do not yet hold — feasible later, not a
  quick style change), price-trend series and registration counts (no such
  data authority today; never fabricated).
- **Tools & services folded into Why:** the standalone module duplicated the
  Why audience section and was removed; its shortcut tiles now live inside
  each Why audience panel (four real-destination tiles per audience,
  services tiles filtered while held), with a faint audience-icon watermark.
- **Agencies vs Agents cards:** agencies are logo-first cards (brand tile,
  location, agents/for-sale/to-rent stat row in preview data); agents get a
  large photo tile (80px). Developer cards were left as-is at founder
  direction ("in tune"). Live agencies remain honest-empty (no public feed).
- **Footer:** 44px link targets throughout, Agencies + Shared Living added
  to Marketplace, "For Service Providers" added to Professionals, ecosystem
  sentence added to the brand blurb. The footer's verified-boundary comment
  and held-journey behaviour are unchanged.

- **Card refinement (founder direction):** agency cards are logo-first (wide
  brand tile, then agents / for-sale / to-rent stats) and agent cards use a
  large photo tile; developer cards were left unchanged at founder direction.
  Live agencies remain honest-empty until a public agencies feed exists.

## Iteration 3 (founder direction, 2026-12-13)

- **Hero copy:** "Connecting people, properties, professionals and services in
  one ecosystem — empowering every property journey." The noun rolls through
  people → properties → professionals → services in brand colours (stacked
  grid crossfade, sr-only list, reduced-motion static). Ecosystem positioning
  (Discover · Decide · Do / Connect · Operate · Grow) used consistently; no
  unsupported promises added.
- **Insights restructured Square Yards-style:** the three detail cards now sit
  in a horizontal snap carousel with Micromarket comparison (province cities
  ranked by median), Top developers and Top projects cards fed by existing
  live authorities. Price-trend and rental-supply cards render only in dev
  preview states (no live authority today). Registrations are not shown.
- **Interactive Gauteng map:** real OpenStreetMap municipal boundaries
  (Johannesburg, Tshwane, Ekurhuleni metros; West Rand, Sedibeng districts),
  simplified and bundled (`gautengMunicipalities.ts`, ODbL attribution in UI).
  Compact carousel card opens an expanded in-section experience: selectable
  SVG regions (hover/focus/selected states, keyboard operable) beside a
  dynamic panel — live statistics only where the insights authority returns a
  matching city, otherwise an honest unavailable message; labelled bond
  repayment estimate from the existing bond calculator; "Discover areas in
  this region" links to genuine canonical area guides. This replaces the
  iteration-2 tile cartogram. Locality-level drill-down (suburb polygons +
  per-locality aggregates) remains future work.
- **Agencies/agents cards:** agencies are logo-first with stat rows (preview
  data); agents use large photo tiles. Developer cards unchanged.
- **Footer:** 44px targets, Agencies + Shared Living + Service Providers
  links completed within the verified marketplace boundary.

- **Iteration 3 refinement (founder direction):** hero sentence reordered to
  "Connecting [rolling word] in one ecosystem — empowering every property
  journey." Insights selector is a single city row above the carousel
  (All of province + that province's cities) — the duplicate All-of control
  inside the map card was removed. Compact map clicks expand the experience;
  city chips sync region + detail. Expanded map enlarged (32–36rem).

- **Sizing refinement (founder direction):** carousel cards reduced
  (17–18.5rem wide, 23rem tall, smaller header/body type) so ~5 cards fit per
  desktop view and the row reads as a true scrollable carousel; the compact
  map is sized to the same card perspective with attribution + CTA inside
  the card (full ODbL accreditation in the expanded view, which stays large).

- **Iteration 4 (founder direction — last sections redesign):** Why rebuilt as
  a balanced hub (single framed panel on the canvas: headline/today/CTA left
  with CTA pinned to the foot, benefits as stacked rows right, shortcuts full
  width below; double-card framing and left-column void removed). List cards
  pin CTAs to a common baseline with de-emphasized "today" copy. Verified at
  desktop/mobile with tab-switch interaction; zero console/network errors.

- **Footer optimization (founder direction):** ModernFooter rebuilt within
  the same verified destination boundary — brand logo + stacked support
  contacts, Marketplace/Discover split columns, professionals, areas as a
  chip strip (all genuine guide/search links preserved), dynamic copyright
  year and a Back-to-top control. Footer height: desktop 843px → 675px,
  mobile 1,789px → 1,269px. The other public `Footer` component (non-home
  layouts) was left unchanged and remains a consistency follow-up.
