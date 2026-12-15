# Agent Discovery Engine — `/agents` (living report)

_Last updated: 2026-12-14 · Status: **V2 LOCAL CHECKPOINT — founder approval was withheld on V1 (`898f55fa`) and the bounded redesign cycle below is implemented and verified locally; still NOT pushed, no PR. Founder preview inspection and explicit approval required before push/PR/merge (Founder Preview Approval rule, `AGENTS.md`). Not deployed to production (D-007).**_

## Objective

Transform the public `/agents` page from a searchable directory grid into an
agent-discovery experience ("Find your perfect property agent") that:

- helps a visitor find the right professional by area, service need and
  specialisation;
- gives credible emerging agents a fair chance of being seen (no permanent
  dominance by featured/experienced/listing-rich agents);
- sends qualified visitors to the existing agent microsite/enquiry engine;
- never presents invented ratings, responsiveness, reviews or badges.

No production, database, credential or deployment changes. No new backend,
schema or API was needed.

## Starting state (investigated 2026-12-14)

- Worktree: `/home/edwardspc/Desktop/Dev/worktrees/agent-discovery-20261214`,
  branch `feat/agent-discovery-20261214`, from `origin/main` `818f94b8`.
- Page: `client/src/pages/Agents.tsx` — dark hero, free-text search, plain
  grid, plus a server-resolved "Agents serving this area" rail when
  `?canonicalPlaceId=` is present.
- Server authority (already strong, reused unchanged):
  `agent.list` (`server/services/agentPublicProfileService.ts`) returns only
  approved, profile-complete (≥80, photo + areas) and enquiry-eligible
  agents, ordered by featured/updated. The public projection is a strict
  allowlist — `createdAt`, `rating`, `reviewCount`, `totalSales`,
  `isFeatured` are classified governance fields and never leave the server
  (enforced by `server/__tests__/contract.agent-public-profile.test.ts`).
- Declared profile fields available for discovery: `focus`
  (sales/rentals/both), `specialization`, `propertyTypes`, `languages`,
  `yearsExperience`, `role`, canonical `areasServed`, `isVerified`.
  `focus` was returned but unused by the old page.
- Microsite (`/agents/:slug`, `AgentMicrosite.tsx`) and consent-aware
  enquiry (`AgentProfileEnquiryDialog` → `leads.create`) already work and
  gate on the same eligibility truth. Left untouched.
- Gaps: no service-intent filter, no specialisation facets, no in-page area
  picker (only inbound URL place), server order buries new agents, search
  ignored `propertyTypes`/`languages`.

## Independent design decisions (for founder acceptance)

1. **Service intent comes from declared `focus`, honestly labelled.**
   Chips are "Buy or sell" (sales/both) and "Rent or let out"
   (rentals/both). Sales agents serve both sides of a sale, so separate
   Buy/Sell filters on the same set would be dishonest differentiation.
   Agents with no declared focus appear only in the unfiltered view.
2. **Specialisation facets are derived from live directory data**
   (counted, capped at 12), not a fixed taxonomy invented on this page.
   Legacy JSON-encoded specialisation strings fail closed (existing test
   contract) and never become facets.
3. **Area authority unchanged.** The finder reuses
   `CanonicalPlaceSelector` (purpose=search). An inbound
   `?canonicalPlaceId=` (e.g. homepage journey) drives the serving rail
   only and keeps the national directory browsable — the behaviour the
   pre-existing tests encode. Only a place explicitly picked in the finder
   filters the "All agents" grid, by exact canonical coverage.
4. **Fair exposure = daily rotation, not a ranking score.** The default
   unfiltered grid is deterministically rotated daily (FNV-1a over
   date+agent id, `client/src/lib/agentDiscovery.ts`) with an on-page
   caption saying so. Filtered/search results keep server order. No
   performance/rating/responsiveness signal exists publicly, so none is
   derived; "Rising Star"/"Highly Responsive" style badges are deferred
   until a real, governed performance authority exists (P3).
5. **Collections present only declared facts.** "Experienced
   professionals" = declared ≥10 years. "Earlier-career practitioners" =
   declared 1–3 years (0/null treated as unspecified, never as a beginner
   claim). No "new on platform" claim: join date is a governance field
   that must not be exposed.
6. **Dev-only preview states** (`?preview=populated|sparse|empty`),
   following the Mandate C homepage pattern, exist because the local
   directory currently has zero approved agents. Sample profiles are
   fictional and labelled in-page; production builds force `live`, so the
   sample branches are unreachable there. (Verified: sample literals may
   remain in the production bundle as dead code — same as Mandate C
   preview data — but the parser forces `live` when `import.meta.env.DEV`
   is false, so they can never render.)

## Implementation (local checkpoint)

- `client/src/lib/agentDiscovery.ts` — pure, unit-tested discovery rules:
  service-intent matching, extended search haystack (name, specialisation,
  property types, languages, covered-area labels), specialisation facets,
  exact-place matching, collections, fair daily rotation.
- `client/src/pages/Agents.tsx` — finder card (canonical place selector +
  service-intent chips + search), specialisation facet chips with counts,
  serving-area rail (unchanged server resolver), collections, "All agents"
  grid with fair rotation and honest captions, consistent Verified badge,
  focus/experience/languages/property-type presentation, "View profile"
  affordance, clear-all-filters, filtered-empty state, and a
  "Grow your business with Property Listify" agent-acquisition strip
  linking to the existing `/advertise/sell/agents` journey.
- `client/src/pages/Agents.test.tsx` — selector mocked; new coverage for
  collections, service filter, facets, explicit place filter, clear-all,
  dev preview. Two pre-existing assertions adjusted from `getByText` to
  `getAllByText` because agents now also appear in collections (same
  assertions, duplicate-safe).
- No server, schema, migration, seed or configuration changes.

## Verification evidence (2026-12-14, this worktree)

- Focused tests: **61/61 passed** — `agentDiscovery.test.ts` (13),
  `Agents.test.tsx` (15), `ProfessionalsSection.test.tsx` (3),
  `AgentMicrosite.test.tsx` (25), `App.agentRoutes.test.ts` (5).
  (Baseline on `origin/main`: Agents 9/9 passed before changes.)
- CI static gates (per `docs/development/pr-validation-before-push.md`):
  `pnpm run lint:tsnocheck-baseline` ✓; `pnpm run lint:check` ✓ 0 errors
  (18,237 pre-existing repo warnings); `pnpm run type-check` ✓.
- Production build: `pnpm run build` ✓ (1m36s; chunk-size warning is
  pre-existing repo-wide).
- Browser (Playwright, isolated preview `http://localhost:5173/agents`
  proxying the canonical local backend `:5000`, read-only):
  desktop 1440 + mobile 390 × live-empty, dev-populated, and
  rent-filtered states — **0 console errors, 0 failed requests, 0px
  horizontal overflow** in all captures. Screenshots:
  `/tmp/opencode/agent-discovery-shots/` (`desktop-live`,
  `desktop-populated`, `desktop-populated-rent-filter`,
  `mobile-populated`, `mobile-live`). The rent-filter capture confirms
  the intent filter works end-to-end in the browser.
- Pre-existing, unchanged: local backend CORS allows the sanctioned dev
  origins (3000/3009/3020/5173); without `VITE_API_URL` pointing at
  `:5000` a non-sanctioned port gets CORS failures in layout-level
  queries (`auth.me`, `landPublic.status`). Not caused by this change.

## Limitations / founder decisions required

- **Founder inspection of `http://localhost:5173/agents?preview=populated`
  (and `/agents` live) plus explicit approval required before any
  push/PR/merge.** This candidate is a local checkpoint only.
- Independent product decisions needing founder acceptance: daily-rotation
  fair exposure (decision 4), service-intent labelling (decision 1), and
  the inbound-place vs explicit-place distinction (decision 3).
- Populated *live* appearance depends on real approved agents existing in
  the target database; none were created or seeded (no authorization).
- Deferred (P3): earned badges (responsive/recommended/rising-star) once a
  governed performance authority measured from real enquiry outcomes
  exists; verified client reviews; agency discovery rail on this page (no
  public agencies feed exists — recorded dependency on the homepage too);
  intent-aware enquiry prefill on the microsite.

## Next objective

Founder inspection of the local preview, refinement direction, then — only
on explicit approval — final regression verification and the normal PR
workflow. Production remains unavailable (D-007) regardless.

---

## Iteration 2 — V2 product-experience redesign (2026-12-14, local checkpoint)

Founder review withheld approval on V1: technically sound, but a filtering
exercise rather than a people-first marketplace. Benchmarks inspected:
Zillow Agent Finder (2024 redesign: headshot-first cards, location-aware
search, personal branding), Airbnb search help (explicit new-participant
visibility + result variety), local portals via founder research (Zocdoc
returned 403; its needs-based model was taken from the founder brief).
One bounded correction cycle, same worktree/branch; no backend rewrite.

### What changed

- **Two experience modes on one route.** Landing (no search): light hero,
  prominent finder (canonical place + "I need help with" journey select +
  Find agents), journey tiles (Buy/Sell/Rent/Let/Developments/Invest),
  one mixed portrait-led discovery set (daily-rotated, no agent shown
  twice, no experienced/earlier-career sections — both removed), visually
  presented specialisation tiles and exact-area geography tiles derived
  from live data, trust guidance, agent-acquisition CTA. Focused results
  (any filter/search/journey/place): compact retained finder (stays
  mounted so typing never loses focus), context title + count, service and
  specialisation refinement, removable applied-filter chips, horizontal
  comparison cards, honest empty states; discovery sections disappear.
- **People-first cards.** Landing: 4:3 portrait area (real approved photo
  when present, synthetic flat illustration for dev-preview profiles,
  elegant monogram fallback otherwise), name, role · area, specialisation,
  Verified badge where earned, experience, bio, coverage — with prominent
  **Contact agent** (primary) and **View profile** actions. Results cards
  are horizontal equivalents. Whole-card-as-link removed.
- **Conversion wiring (existing engines only).** Contact agent links to
  `/agents/:slug?contact=1&intent=<journey>`; the microsite opens the
  existing consent-based enquiry dialog with an editable intent-prefilled
  message (`surface: 'directory'` analytics). No second lead authority.
  Journey→filter mapping is pure and tested (`resolveJourneyFilter`);
  Buy and Sell map to the same sales-capable population with intent
  carried only into the enquiry message — no invented capability claims.
- **Geography** tiles/quick-links come from `collectAreaFacets` (exact
  canonical coverage counts from live data). Dev preview fixtures now
  include synthetic illustrated portraits (clearly fictional, no real
  people's photos), a no-photo fallback profile, varied focus/areas and
  verified/unverified states — still dev-only, still no seeding.
- Removed: `experiencedCollection`/`earlyCareerCollection` and their
  thresholds from `agentDiscovery.ts` (founder direction: no second-class
  framing). Daily rotation, canonical place semantics, serving rail,
  public-data allowlists and preview-state boundaries preserved.

### Independent decisions in V2 (for founder acceptance)

1. Landing shows a maximum of six rotated professionals with an
   "Explore all" transition into results mode (all agents, server order).
2. Journey tiles for developments/investment resolve to an exact declared
   specialisation facet when the live data has one, else a search term —
   results may honestly be empty.
3. Contact intent prefill is editable message text, never auto-sent;
   analytics surface `directory` distinguishes directory-originated enquiries.
4. Synthetic SVG portraits exist only in dev preview; live agents without
   a photograph keep the monogram fallback (never a stock face).

### Verification evidence (V2, 2026-12-14)

- Focused + governance suites: **96/96 passed** (`Agents.test.tsx` 16,
  `agentDiscovery.test.ts` 17, `AgentMicrosite.test.tsx` 26 incl. the new
  contact deep-link test, `AgentProfileEnquiryDialog.test.tsx` 7,
  `ProfessionalsSection.test.tsx` 3, `App.agentRoutes.test.ts` 5,
  `server/__tests__/contract.agent-public-profile.test.ts` 22).
- CI static gates: `lint:tsnocheck-baseline` ✓, `lint:check` ✓ 0 errors,
  `type-check` ✓. Production build ✓.
- Browser (Playwright, `http://localhost:5173/agents`, canonical local
  backend read-only): desktop + mobile landing, desktop + mobile
  rent-journey results, area-tile results, sparse and empty preview
  states — **0 console errors, 0 failed requests, 0px overflow** in all
  seven captures; journey and area clicks exercised in-browser.
  Screenshots: `/tmp/opencode/agent-discovery-v2-shots/`.
- Limitation: no browser capture of the live enquiry dialog against a
  real agent — the local directory has zero approved agents and seeding
  is unauthorized. The deep link is covered by microsite/dialog unit
  tests instead. Preview-profile contact links land on the microsite's
  graceful unavailable state, as intended for fictional slugs.

### Next objective (V2)

Founder inspection of `http://localhost:5173/agents?preview=populated`
(landing + journey/area tiles for results). Only on explicit approval:
push/PR. Further substantive findings return to founder/ChatGPT for a
materiality decision (one correction cycle rule). Production remains
unavailable (D-007).

---

## Iteration 3 — founder prototype alignment (2026-12-14, local checkpoint)

Reference: `/home/edwardspc/Downloads/see this/` (interactive HTML prototype
+ `agent-discovery-design-handoff.md` + design screenshots), founder-directed
after V2. Same branch/worktree; technical foundation preserved (eligibility
gate, canonical coverage, microsite/enquiry authorities, public allowlists).

### What changed

- **Matching logic made explicit (eligibility → relevance → exposure).**
  Location = declared canonical operating areas only (never office address
  or listing locations); intent (buy/sell/rent/let) kept separate from
  capability (`focus`) and carried into the enquiry; specialisation =
  declared facets intersected with intent/place/language. No listing-count
  or experience advantage in the default relevant-rotated order.
  `landingDiscoverySet` guarantees a suitable 1–3-year declared-experience
  profile a slot in the limited landing collection when available
  (exposure policy, not an earned badge).
- **Landing** matches the prototype composition: light-blue hero panel
  with illustration, numbered 3-step finder (Where / What do you need /
  Any specialisation?), popular-area pills, name-search link, four journey
  tiles, exposure tabs (Discover / 1–3 years / Experienced / Verified —
  factual filters, no hierarchy sections), 4-column portrait cards with
  focus pill + verified line + View/Contact actions, illustrated
  specialisation tiles, compact geography tiles, trust panel, light CTA.
- **Results**: breadcrumb, "Property agents serving {area}" titles,
  refine sidebar (name, language facets from declared data, discovery-order
  note), applied-filter chips, sort select (Relevant·rotated default,
  Name A–Z, Most experienced — all from declared data), focus-pill cards.
  **URL query state** is now canonical and shareable
  (`canonicalPlaceId`, `intent`, `service`, `spec`, `q`, `lang`, `sort`,
  `mode=results`): parsed on load, written back debounced; a bare legacy
  inbound place link keeps rail-only semantics (not focused).
- **Microsite (agent profile)**: "Your local property specialist"
  eyebrow, role · area subline, specialisation chips, always-present
  Contact agent hero action, back-to-search-results (history-aware),
  anchor tabs (Overview / Expertise & areas / Properties / Professional
  details / Contact), "Meet {first}" with declared-experience/language
  chips, "How can I help you?" intent actions (Buy/Sell/Discuss/Consultation
  → dialog with editable prefill), combined expertise chips
  (specialisations + property types), expanded Professional details
  (status, agency, declared experience, credential check when verified,
  languages), honest zero-listings state, "Let's discuss your property
  needs" contact panel. All pre-existing testids preserved.
- **Lead context**: discovery Contact links carry `intent`, `place`, `spec`;
  the microsite composes them into the editable message and tags the lead
  `sourceSurface`/`leadSource = agent_discovery` through the existing
  enquiry schema (defaults unchanged elsewhere). Recipient resolution and
  consent stay server-authoritative; nothing is auto-sent.

### Verification evidence (V3, 2026-12-14)

- Regression: **114/114** across Agents (20), discovery lib (29),
  microsite (28, incl. help-intent, zero-listings, deep-link context +
  provenance submit), enquiry dialog (7), homepage professionals (3),
  routes (5), public-profile governance contract (22).
- CI gates: `lint:tsnocheck-baseline` ✓, `lint:check` ✓ 0 errors,
  `type-check` ✓, production `build` ✓.
- Browser (Playwright on `http://localhost:5173`, canonical local backend
  read-only): desktop+mobile landing, URL-restored focused results
  (Centurion + Sell via shared link), desktop+mobile agent profile
  (browser-intercepted tRPC fixture in the screenshot harness only — no
  DB seeding, no app-code fake), sparse, empty — **0 console errors,
  0 failed requests, 0px overflow** in all finals. Screenshots:
  `/tmp/opencode/agent-discovery-v3-shots/`.
- Live directory still has zero approved agents locally, so live
  populated evidence uses the labelled dev-preview fixtures.

### Independent decisions in V3 (for founder acceptance)

1. Results default order is the daily rotation within the relevant pool
   (prototype behaviour); explicit visitor-chosen sorts are offered.
2. Landing exposure tabs filter by declared years/verified flags only;
   no earned badges (Rising Star / Highly Responsive / Client Recommended
   remain deferred until governed performance data exists, and
   "New on Property Listify" still needs an approved derived-data
   contract — join dates stay restricted).
3. The established dark editorial microsite design system was retained
   and restructured to the prototype's information architecture rather
   than reskinned to the prototype's light card hero.
4. Place/specialisation context travels in the editable enquiry message
   plus `agent_discovery` provenance fields; no new lead schema fields.

### Next objective (V3)

Founder inspection of `http://localhost:5173/agents?preview=populated`,
a shared results link, and the profile via the preview harness notes in
the handover. Approval → push/PR; otherwise refinement direction.
Production remains unavailable (D-007).

---

## Iteration 4 — hero section to precise founder specification (2026-12-14, local checkpoint)

Scope strictly hero + finder integration (rest of page unchanged). Founder
supplied `agent-hero-photo.webp` (777×875, 61KB, synthetic marketing subject,
curved transition baked in) and a precise composition/typography/spacing/
colour/alignment specification benchmarked by the reference hero image.

- Asset copied to `client/public/assets/agent-discovery-hero.webp`
  (existing public-assets convention; shipped verbatim in the build).
  Eager-loaded with reserved dimensions (777×875), `object-cover` at
  60% centre; decorative alt (illustrative imagery, implies no real agent).
- Layout: full-width `#EDF5FC` band, 1280px container (32px desktop /
  20px mobile padding), CSS grid 1.2fr/1fr (≈55/45). Photo panel extends
  to the section's right/bottom edges on desktop; compact cropped panel
  below the content on mobile/tablet. No competing mask added.
- Typography: existing Inter stack kept. Eyebrow 13px/600/1.8px tracking,
  H1 `clamp(1.875rem, 3.1vw, 2.75rem)` weight 700 line-height 1.12
  (#10223E, no forced breaks), supporting copy 16px/1.6 (#475569),
  labels 14px/600, inputs 14px desktop / 16px mobile, CTA 15px/600.
- Finder card: max-width 640px, 24px padding, 16px radius, #DCE6F0 border.
  Label column 180px with 20px outline icons shared by all rows; controls
  share one column. Location reuses CanonicalPlaceSelector (labelled by
  the row label via its sr-only label + explicit input id). Intent is a
  segmented pill group (Buy/Sell/Rent/Let/Invest, aria-pressed; maps to
  journeyIntent → existing resolveJourneyFilter, neutral = unselected).
  Specialisation select from live facets with "Any specialisation".
  Full-width 48px Find agents button (#005CA8 → #004780 hover) with search
  icon submits into the existing focused-results mode/URL state.
  Name search remains a secondary toggle row inside the card.
- Below card, one shared left alignment grid: "Explore areas:" chips from
  live canonical area facets (functional, exact coverage), search-by-name
  link, and the low-emphasis agent CTA
  ("Are you an agent? Build your professional presence →") to the existing
  `/advertise/sell/agents` route.
- Results mode keeps the same finder card on the light band (breadcrumb +
  context title above it), preserving focus behaviour across modes.

### Verification (Iteration 4)

- Agents + discovery-lib tests: **49/49**. `lint:check` 0 errors,
  `type-check` ✓, production `build` ✓ (photo present in `dist`).
- Browser (Playwright, populated dev preview): viewport screenshots at
  **1920 / 1440 / 1280 / 1024 / 768 / 390 / 320** inspected personally —
  two-column desktop blend, aligned left grid, stacked mobile form, pills
  wrap at 320px, **0px horizontal overflow at every width**. Interactions
  verified in-browser: Buy pill + Find agents → focused results with
  `intent=buy&mode=results` URL; area chip → "Property agents serving
  Centurion" with canonicalPlaceId URL. Screenshots:
  `/tmp/opencode/agent-hero-shots/`.
- Limitation: live canonical place *typing* could not be re-verified
  against the backend in this pass — the machine rebooted mid-workstream
  and the local Database Authority MySQL service refuses to start with a
  stale PID file preserved for review (not forced). Selector integration
  is covered by component tests; backend `:5000` console errors in the
  width captures are that same outage, unrelated to the hero change.

### Next objective (Iteration 4)

Founder visual approval of the hero at the preview URL, then — per the
section-by-section plan — professional discovery/agent cards next.
No push/PR without explicit approval. Production unavailable (D-007).

---

## Iteration 5 — context-aware landing (2026-12-14, local checkpoint)

Founder direction: hero selections must drive the page underneath as one
coherent marketplace instead of disconnected sections, on top of the
approved hero (Iteration 4, incl. full-bleed photo-edge fix `059c7d0e`).

- **Removed** the "What is your next move?" journey-tiles section (intent
  already lives in the hero pills). Professional discovery is now the
  first section after the hero (inbound serving rail stays directly above
  it only for legacy place links).
- **Context-adaptive focused results.** Heading/subtitle now follow the
  actual search: place → "Find property professionals in {place}";
  place+intent → "Find an agent to sell your property in {place}" (and
  buy/rent/let/developments/investment parallels); specialisation →
  "Discover {spec} specialists"; intent-only parallels; default results →
  "Discover property professionals". Applied-filter chips, count and
  context line already reflected the same shared state. No silent
  broadening anywhere (exact canonical coverage, honest empty states).
- **Specialisation tiles** now use real optimised category photography
  from the existing `client/public/images/categories` set (keyword-mapped
  houses/townhouses/apartments/offices/shops/land), replacing SVG scenes.
  Tiles still filter by the agent's actual declared facet; counts are
  live eligible counts.
- **Geography tiles** use recognisable city-guide photography
  (`client/public/images/city-guides-v1/{slug}-480.webp`) when the short
  area label is one of the 21 guided metros; suburb tiles without a guide
  render an honest icon panel rather than borrowed imagery.
- Landing discovery stays a balanced, capped mixed set (daily rotation +
  guaranteed 1–3-year slot + exposure tabs) with "Explore all agents"
  into focused results — no long directory on the landing page.

### Verification (Iteration 5)

- Agents suite **21/21** (hero-pill journeys, adaptive headings incl.
  combined place+intent+spec, tabs, URL restore, sort, language);
  discovery lib unchanged-green; `type-check` ✓; scoped lint ✓.
- Browser evidence (`/tmp/opencode/agent-context-shots/`): desktop +
  mobile default discovery, area-specific results, combined
  Centurion+Sell+Residential Sales results, and the honest
  Commercial empty state — headings verified in-page, 0px overflow.
  Backend `:5000` remains down post-reboot (stale local DB service PID
  preserved for review), so captures use the labelled dev-preview
  fixtures; canonical typing remains component-tested only.

No push/PR without founder approval. Next section per founder plan:
professional discovery/agent cards refinement on request.

---

## Iteration 6 — three-state progressive discovery (2026-12-14, local checkpoint)

Founder refinement: hero submission must not discard the landing page.
Three states on one route/state authority:

- **A Default discovery** — hero + bounded mixed collection (now 4 on
  desktop, tabs retained) + specialisation/geography/trust/CTA.
  "Explore all agents" only when more eligible agents exist.
- **B Contextual matching preview** — hero submit, area chip or
  specialisation tile updates the discovery section in place: adaptive
  heading ("Find an agent to help you sell your property in Centurion",
  "Find property professionals in {area}", "Discover {spec} specialists",
  intent phrasing per founder §4), supporting copy, applied-filter chips
  with per-criterion removal + Clear search, matching count, up to four
  relevant portrait cards (relevant-rotated), and "View all N matching
  agents" only when more than four match. Hero, specialisation,
  geography, trust and CTA all remain mounted below. Finder picks stay
  pending until Find submits; tiles/chips activate preview immediately
  and scroll the discovery section into view.
- **C Full search results** — entered only via Explore/View-all actions
  (or a shared `mode=results` link). Compact header (Back to Discovery
  preserving criteria, context title, Edit search toggle revealing the
  finder), refine sidebar without duplicated name/service controls
  (language + discovery-order note + clear), sort select, existing
  horizontal result cards and empty states.
- **Shared state/back-forward:** all entry points write the same
  canonical URL query state; external URL changes (back/forward, pasted
  links) re-apply to component state without fighting write-back
  (last-written tracking). Legacy bare `canonicalPlaceId` links keep
  rail-only semantics. Profile return preserves context via URL +
  microsite history back.
- Removed in full results: sidebar name input and service-chip row
  (finder owns name/intent; applied chips allow removal). "Clear all
  filters" renamed to "Clear search" throughout.
- Journey-tiles section removed (Iteration 5 already); intent pills in
  the hero are the single intent control on the landing page.

Verification: Agents 21/21 + lib/microsite/dialog/professionals/routes/
governance suites green in the full regression run (117 total across
the set); `lint:check` 0 errors; `type-check` ✓; production build ✓.
Browser journeys verified end-to-end (default → chip preview with
sections retained → combined Sell+Centurion+Residential preview →
Explore all → compact full results → Back to Discovery; mobile
preview; honest Commercial empty preview), screenshots in
`/tmp/opencode/agent-interaction-shots/`, 0px overflow. Backend `:5000`
still down post-reboot (stale local DB PID preserved), so captures use
labelled dev-preview fixtures; canonical typing remains
component-tested.

No push/PR without founder approval.

---

## Iteration 7 — compact final landing (2026-12-14, local checkpoint)

Founder reference: "Property Listify Agent Discovery Homepage (1).png" +
final implementation specification (10-section architecture). Hero and
three-state interaction behaviour preserved; presentation rebuilt compact.

- **Compact horizontal agent cards** replace the tall portrait cards on
  the landing/preview: 84px portrait left with verified check badge,
  name/role/area/specialisation right, View profile + Contact actions,
  ~140px tall, four across. Preview agents Thandi/Pieter now use the
  repo's existing fictional sample headshots; remaining preview agents
  keep synthetic illustrations/monogram fallback (labelled preview only).
- **Discovery tabs reduced to supported classifications**: "Discover
  agents" + "Verified agents" only. Experience-band tabs removed;
  "Local specialists"/"New on Property Listify" deliberately not exposed
  (no governed signal for either — declared areas ≠ demonstrated local
  expertise; join dates remain restricted). The 1–3-year exposure slot
  inside the mixed set is retained as an internal fairness mechanism,
  unlabelled.
- **Specialisation** is now a five-column photographic grid (up to 10
  live facets, ~104px images) using distinct existing category/listing
  photography; only facets actually declared by eligible agents render.
- **Geography** is five compact horizontal tiles with city-guide imagery
  where a published guide exists (21 guided metros), honest icon panel
  otherwise. Matching semantics unchanged.
- **Why choose Property Listify agents** trust strip (four compact items,
  accurate verification wording).
- **Featured neighbourhood guides**: five cards from the existing
  published `CITY_GUIDES` authority (real guide routes/images), prioritising
  the selected area's guide when one exists, else the curated popular
  order; "Explore all neighbourhood guides" → `/south-africa`.
- **Neighbourhood Insights + Agent Stories**: no attributable editorial
  authority (author + canonical-place association) exists in the current
  codebase — only the generic `/insights/:slug` landing route — so both
  sections render **only in dev preview** (`!isLive`) from clearly labelled
  fictional fixtures (horizontally scrollable cards, area-filterable
  insights prioritised by the selected area), and are hidden in live.
  Dependency recorded: an approved editorial authority with author
  attribution + canonical place association; then publish-once/reuse
  across discovery, microsite, guide and Insights surfaces.
- **How agent discovery works**: three steps + assistance row linking to
  the existing support email (no invented consultation service).
- Section rhythm tightened (22–24px headings, 13–14px descriptions,
  28–36px section spacing per iteration 6→final pass).

Verification: Agents 24/24 (incl. verified-only tabs, live guides present,
editorial sections absent live / present in preview), lib tests green,
full regression set previously run for the shared state (117 across
touched suites at Iteration 6; microsite/dialog suites unchanged since),
`lint:check` 0 errors, `type-check` ✓, production `build` ✓. Browser:
desktop + mobile final landing inspected personally (compact cards,
5-column tiles, guides, insights/stories preview, how-it-works, CTA),
0px overflow; backend `:5000` still down post-reboot (stale local DB PID
preserved), so live-data captures remain preview-fixture based.

No push/PR without founder approval.

---

## Iteration 8 — final refinements, functional audit, PR closure (2026-12-14)

### Final UI refinements

- Specialisations: capped at 10 by default with a functional
  "View all N specializations" / "Show fewer specializations" toggle
  (all live declared facets; nothing hardcoded).
- Geography: six locations by default (2 rows desktop / 3 rows mobile)
  with a functional "View all N locations" expansion to every declared
  canonical area. Selection still drives exact-coverage matching.

### Functional audit (evidence-traced, 2026-12-14)

Classifications: **1** fully implemented+connected · **2** partial ·
**3** mock/hardcoded (preview only, labelled) · **4** missing backend
dependency · **5** not yet implemented.

| Capability | Class | Evidence / notes |
|---|---|---|
| Discovery search (name/spec/area/intent/language) | 1 | `agent.list` eligibility gate + client filters over canonical state; 25 component tests |
| Province/city/suburb filtering | 1 | CanonicalPlaceSelector (search scopes) + exact `findAgentsServingPlace`; province matches only exact province coverage (no silent widening) |
| Specialisations & property categories | 2 | Declared free-text facets/`propertyTypes` from agent profiles; no governed taxonomy yet (Agent Engine follow-up) |
| Profile info & public visibility | 1 | Approved-only allowlist DTO; governance fields excluded; contract suite (22 tests) |
| Agent microsites | 1 | Route, inventory, areas, about, contact, `applySeo`; 28 tests |
| Agency affiliations | 2 | Microsite resolves exactly-one current membership fail-closed; discovery DTO carries no agency (cards/results omit it) |
| Agent listings | 1 | Attribution + canonical eligibility via inventory queries (keyset paged) |
| Agent developments | 2 | Agent-attributed development listings surface as inventory; developer-brand developments remain the Developer Engine surface |
| Badges/recognition | 2/3/5 | Verified = approval-time flag (`server/db.ts` approve sets `isVerified=1`); label aligned to "Verified profile" (no PPRA FFC registry check exists — compliance follow-up). Experienced = declared years text only. Rising Star/Responsive/Recommended/Local Specialist/New-on-platform: **5** deferred by design, never fabricated |
| Contact & lead acquisition | 1 (code) | Consent dialog → `leads.create` → server custody resolution → acknowledgement; deep-link intent/context + `agent_discovery` provenance via existing fields |
| Lead routing & dashboard visibility | 1 (code) | Server-side custody incl. agency routing; `agent.getLeadsPipeline` + Agent Leads workspace read the same `leads` authority |
| Results pagination/filtering | 2 | Directory loads the full eligible list and filters client-side (MVP scale); microsite inventory is keyset-paged. Server-side directory pagination is a scalability follow-up |
| Loading/empty/error states | 1 | Tested in component suites; honest empty states verified in browser |
| Mobile responsiveness | 1 | Screenshot-verified at 390/320px across iterations |
| AuthN/Z & privacy | 1 | Public allowlists, fail-closed eligibility, consent/spam controls, no governance fields in public payloads (contract tests) |
| SEO/metadata | 2 | Microsite sets page SEO; `/agents` landing relies on global defaults (no page-specific title/description) — important follow-up |
| Neighbourhood guides | 1 | Published `CITY_GUIDES` routes/images reused; no parallel authority |
| Neighbourhood Insights / Agent Stories | 4 | No attributable editorial authority exists; sections are preview-only fixtures, hidden live (Editorial/Agent Engine dependency) |

Release blockers: none identified for merge. Important follow-ups:
specialisation taxonomy governance (Agent Engine), landing-page SEO
metadata, verified-flag semantics review (compliance), directory
pagination at scale, editorial authority for Insights/Stories
(editorial workflow), agency presence in discovery cards, exposure
analytics. Future: earned recognition once performance evidence exists.

Local backend note (unchanged): `:5000` down since the machine reboot
(stale local DB service PID preserved for review) — live-data journeys
are covered by disposable-DB contract/integration suites in CI and
labelled preview fixtures locally, not by a live local backend.

### Validation at closure

- Focused suites: Agents 25, discovery lib 29, microsite 28, enquiry
  dialog 7, homepage professionals 3, agent routes 5, public-profile
  contract 22 — all passing in the runs recorded for Iterations 6–8.
- `lint:check` 0 errors · `type-check` ✓ · `db:authority:check` ✓ ·
  production `build` ✓ (Iteration 8 code + verified-label fix
  re-verified with type-check; see PR CI for the authoritative run).
- Browser: progressive journeys, area/spec refinement, view-all/back,
  clear search, name search, empty state, profile (mocked harness),
  responsive widths — screenshots under `/tmp/opencode/agent-*-shots/`.

Git: branch pushed and PR opened per founder instruction (Iteration 8);
merge only on green required checks via the normal PR path.

---

## Iteration 9 — verification presentation decision (2026-12-14)

Founder decision: retain `agents.isVerified` as a future platform
capability, but there is currently **no production authority** that
independently verifies professional credentials and sets the flag
(approval sets `status` only; creation defaults the flag to 0).

Bounded correction applied:
- All customer-facing verification claims are gated to dev builds
  (`import.meta.env.DEV`): discovery-card verified lines/checks, the
  serving-rail badge, the Verified-agents discovery tab (hidden in
  production builds), and the microsite trust-strip/details rows.
  Labelled preview fixtures keep their illustrative badges.
- Trust-section copy now states the actual authority: agents are
  *approved* before they can receive enquiries. No surface implies
  independent credential verification.
- The `isVerified` field and its public projection are unchanged.

**Future opportunity — Professional Trust & Recognition System**
(own workstream, not this PR): define the verification event and its
evidence standard (e.g. identity + PPRA FFC check), an authorised admin
action that sets the flag with audit trail, then earned recognitions
only from governed evidence (Rising Star from enquiry outcomes,
Highly Responsive from response telemetry, Local Specialist from
sustained area activity, Client Recommended from verified reviews,
Community Contributor from approved insights, New on Property Listify
from an approved derived join-date classification). None of these may
be derived from listing volume, experience or subscription spend.
