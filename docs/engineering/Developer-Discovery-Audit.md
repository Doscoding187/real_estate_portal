# Developer Discovery Journey — Phase 0: Existing Directory Audit (living report)

_Last updated: 2026-12-15 · Status: **PHASE 1 IMPLEMENTED on feat/developer-discovery-20261215 (see Phase 1 section); awaiting founder preview approval before merge. Not merged/deployed.**_

Worktree: `/home/edwardspc/Desktop/Dev/worktrees/developer-discovery-audit-20261215`,
branch `docs/developer-discovery-audit-20261215` from `origin/main` `45434a44`
(PR #829 merged by founder after the Phase 1 pause — its API-sequencing
dependency is tracked on PR #829, not here). Synchronized to the canonical
vault (`/home/edwardspc/Property Listify OS/03 - Build and Technical/Engineering Reports/Developer-Discovery-Audit.md`).
No product code, schema or data changed. Local backend unavailable in this
environment (Database Authority untouched, not bypassed); visual evidence
distinguishes live-API-down states from labelled preview data (§7).

## 1. Plain-language summary

There is already a working **Developers Directory** at `/developers`
(Professionals → Developers in the top navigation, desktop menu confirmed
in `client/src/lib/publicNavigation.ts:796-805`). It is a competent
*listing page*, not yet a *discovery experience*:

- It has a dark hero with three inputs — developer-name search, canonical
  Area selector, "Developer reach" (brand tier) dropdown — a responsive
  card grid (logo/initials fallback, tier badge, head-office line,
  truncated About, up to three focus badges, "View projects" /
  "Developer profile" links), honest loading/error/empty states, and
  previous/next pagination.
- What it cannot do today is the core of the founder's objective: there is
  **no sector or specialisation filtering or matching**, no relevance or
  fairness logic (national order is simply newest-registered first;
  province order is busiest-first), name/tier/page state is **not in the
  URL** (only Area is), and a company with no published residential
  developments is invisible the moment a visitor picks an Area — however
  established it is nationally.
- Company profiles (`/developer/:slug`) exist and are solid (logo, verified/
  trusted badges from organisation approval, description, est. year,
  website, paginated published-project grid, claim CTA) — but the portfolio
  runs on *residential* eligibility, so a commercial developer's commercial
  work cannot appear there, and there is **no company-level enquiry**
  (enquiries only happen from a development page; the server-side
  company-lead capture exists but no client uses it).

Underneath, the identity model is sound and single: organisations →
memberships → one public catalogue publisher (brand) per organisation.
The gaps are taxonomy and matching, not identity. Recommendation: reuse
the Agent Discovery interaction model (URL-owned state, relevance-first
matching, facets derived from live data, fair rotation) on the existing
publisher authority — no new identity system needed (§8).

## 2. Navigation, routes and gates

| Path | Component | Gate |
| --- | --- | --- |
| Professionals menu → Developers | `publicNavigation.ts:796-805` (`professionals-developers`, `LAUNCH_READY`) | — |
| `/developers` | `DeveloperDirectoryPage.tsx` (`App.tsx:264-268`) | `HeldJourneyGate journey="developments"` — **released** (`shared/launchHeldJourneys.ts:5-8` holds only `plot_land`, `commercial`) |
| `/developer/:slug` | `DeveloperPublisherPage.tsx` (`App.tsx:270-274`), after `/developer/*` workspace boundary (`:257-261`) | same gate |
| `/developer/*` workspace | `DeveloperRoutes` (authenticated) | role-gated, separate surface |

URL helpers (`shared/developerDiscovery.ts`): `readDeveloperPlace` accepts
exactly one valid `canonicalPlaceId` and rejects retired text-geography
params (`province/city/suburb/location*` → invalid alert state);
`developerDiscoveryHref` preserves place across directory ↔ profile and
adds `#developments` for project anchors. Homepage engagements also link
here: `TopDevelopers` ("Explore All Developers" → `/developers`;
preview cards link to the *project search*, not profiles) and the homepage
Developers section is province-driven (§6.3).

## 3. Company identity authority (single, reusable)

- **Organisation** (`developerOrganisations`, `drizzle/schema/developerIdentity.ts:25-61`):
  company record — name/slug, description, logo, website, contacts,
  address/city/province (free text), single `category` enum
  (`residential|commercial|mixed_use|industrial`), `specializations` JSON,
  `status` (`pending|approved|rejected`), `isVerified`/`isTrusted` flags.
  Users join via memberships (roles owner→viewer). One user currently maps
  to one organisation in the registration flow (resubmission is explicit
  for rejected orgs, `server/developerRouter.ts:596-636`).
- **Public brand** (`cataloguePublishers`, `:95-153`): the discovery/profile
  projection. `authorityKind` is immutable and DB-check-enforced:
  `platform_reference` (no org, source attribution required) or
  `developer_first_party` (unique per org, org must be approved to be
  public — `publicPublisherAuthorityCondition`, `developerIdentityService.ts:538-549`).
  `publisherType` (`developer|marketing_agency|hybrid`), slug (unique),
  `logoUrl`, `about`, `foundedYear`, `headOfficeLocation`,
  `operatingProvinces` JSON, `propertyFocus` JSON, `brandTier`
  (`national|regional|boutique`, default `regional`), `isVisible`,
  `isContactVerified`, `websiteUrl`, `publicContactEmail`.
- **Developments** reference the publisher (`developments.cataloguePublisherId`);
  a publisher can have many developments across sectors — **one company
  identity genuinely serves all sectors** (no per-sector identity needed).
- **Legacy tables** (`developers`, `developer_brand_profiles`) are
  deliberately not depended on by runtime public paths (schema comment
  `:17-24`; remaining uses are scripts). No competing live authority.
- **Public visibility:** `isVisible=1` + authority condition above.
  Approval sets `developerOrganisations.isVerified=1`
  (`server/db.ts:4736`, `approveDeveloper`) — the profile "Verified
  developer" badge therefore means *admin-approved organisation*, not an
  external credential registry (mirrors the Agent Iteration-9 caveat;
  wording decision in §9). `brandTier` has no governed derivation — set at
  creation (default `regional`) / admin update, yet drives a directory
  filter and badge (§8 decision).
- **Zero-project companies:** nationally visible if approved/visible;
  **invisible in any Area-scoped search** (place matching requires ≥1
  eligible published development assigned there, `developerIdentityService.ts:681-714`).

## 4. Sectors & specialisations: declared vs demonstrated

| Layer | Values | Source | Used in matching today? |
| --- | --- | --- | --- |
| Development `developmentType` | `residential \| commercial \| mixed_use \| land` | each development record | Only via eligibility geography (commercial excluded; land gated) |
| Commercial classes | `office \| industrial_logistics \| retail` (+ asset kinds) | `shared/commercial-domain.ts:1` | No publisher linkage exists (`commercialAssets` has `createdByUserId` only — no publisher/org owner column) |
| Org `category` | `residential \| commercial \| mixed_use \| industrial` (single) | wizard single-select | **Not exposed** in public publisher DTOs examined |
| Declared specialisations → `propertyFocus` | wizard IDs: `residential, commercial, mixed-use, luxury, affordable, sustainable, renovation, industrial` (`PortfolioStep.tsx:26-75`; ≥1 required) | developer-declared at registration | Displayed (first 3 badges) — **never filtered/matched**; server accepts arbitrary strings |
| `operatingProvinces` | province *names* (strings), seeded from the single org `province` | developer-declared | **Not used** in matching (project-derived geography only) |
| Demonstrated experience | distinct `developmentType` over a publisher's *eligible* developments | derived server-side | Not computed/exposed; eligibility restricts it to residential + mixed-use (+land when released) |

Defects/gaps: no `retail` or `land` anywhere in declared vocabulary;
`mixed-use` (wizard) vs `mixed_use` (enums) inconsistency; free-form
server acceptance means stored `propertyFocus` may contain arbitrary
strings; commercial demonstrated experience is **inexpressible** today (no
publisher→commercial-asset link, and commercial developments are excluded
by `publicDevelopmentEligibilityConditions`).

## 5. Matching, ranking, fairness today

`cataloguePublisher.listPublishers` → `listPublicCataloguePublishers`
(`developerIdentityService.ts:666-813`):

- Filters: visibility/authority, optional `brandTier`, `authorityKind`,
  `isSubscriber`, name/head-office `LIKE` search, place/province scope as
  above. **No sector, specialisation, or focus filter exists.**
- Ordering: national/place = `createdAt DESC, id DESC` (newest *publisher
  registration* first — neither relevance nor fairness); province =
  `sellingNow DESC, activeDevelopments DESC, name ASC` (volume-biased,
  established-heavy). Pagination is offset/limit in SQL (province scope
  sorts/counts in memory first).
- Homepage province rail (`TopDevelopers`) reuses the province ordering;
  `listPublishersByPlace` (exact-place, count-ordered) has **no client
  consumer** found. `developer.searchDevelopers` is a thin wrapper over the
  same list query, unused by the client — legacy surface, not a second authority.
- No paid placement, ratings or responsiveness signals exist publicly —
  correctly absent; any fairness mechanism must be relevance/rotation-based
  like Agents (§6), not invented scores.

## 6. Comparison with Agent Discovery (PR #827)

| Pattern (Agents) | Developers today | Reuse verdict |
| --- | --- | --- |
| URL-owned canonical query state (`parse/buildAgentDiscoveryQuery`, back/forward safe) | Only `canonicalPlaceId` in URL; name/tier/page are local state lost on refresh/share | **Reuse the pattern** (new `developerDiscovery` client lib beside shared helpers) |
| Three-state progressive discovery (landing → in-page matching preview → full results; hero stays mounted) | Single-state paginated directory | **Reuse interaction model**, adapted: landing hero (sector/area finder) → matching preview (≤4 relevant companies) → full results |
| Relevance-first matching on declared facts (focus/specialisation/areas), facets counted from live data, capped | No sector/spec matching at all; `propertyFocus` displayed raw | Reuse facet-from-live-data approach over normalized declared + demonstrated sectors |
| Fair exposure: deterministic daily rotation for unfiltered grid; filtered keeps relevance order; honest caption | Newest-first (national) / busiest-first (province) | **Reuse rotation principle**; do not copy "early-career" semantics (no developer analogue without a governed signal) |
| Exact canonical-place coverage, no silent widening (province ≠ coverage) | Place requires eligible project *in* that exact place (stricter, derived) | Keep derived-project geography for *project-backed* claims; decide declared-area handling explicitly (§9) — do not silently widen |
| Professional cards (compact horizontal, verified line gated to real authority) | Vertical cards, tier badge, focus chips | Reuse compact-card hierarchy; verified wording must match developer authority (§3) |
| Profiles (`/agents/:slug` microsite) + consent enquiry → leads custody | Company profile exists (no enquiry CTA; claim→`/contact`) | Reuse profile structure; wire existing `cataloguePublisher.captureLead` (company-level, `cataloguePublisherRouter.ts:219`) into profile — server capability already exists, client consumer missing |
| Dev preview states (`?preview=populated\|sparse\|empty`, labelled) | Homepage developers section has them; **directory page has none** | Reuse preview machinery for the directory |
| Explicit sort (relevant/name/experienced) | None (implicit orders above) | Reuse: default relevant + explicit name sort; no popularity sort |

Agent-specific assumptions **not** to copy: service-intent (buy/sell/rent)
chips, experience bands, languages, agency affiliation, join-date signals.

Homepage/geography integrations today: `TopDevelopers` (province rail,
legacy-API fallback to national, preview mocks linking to project search),
directory Area selector, profile area selector with place-preserving
return links. No location-page developer rail consumer was found for
`listPublishersByPlace`.

## 7. Visual evidence

Local Vite (`:5179`, audit worktree `45434a44`); backend unavailable →
directory shots honestly show the real error state (filters still render):

- `desktop-developers-directory.png` — hero + name/Area/reach filters +
  "could not be loaded / Try again" (API down), desktop.
- `mobile-developers-directory.png` — same, mobile (filters stack).
- `desktop-homepage-developers-preview.png` — homepage Developers section
  in **labelled Populated preview** (sample brands/counts; preview data,
  not live inventory).

The directory has no preview-state support of its own, so populated card
design could not be captured live; card markup was inspected in code
(Directory `:186-271`) and via homepage preview cards. No Database
Authority bypass was attempted.

## 8. Recommended minimum Phase 1 scope (no identity/schema change)

1. **URL-owned discovery state** for `/developers`: `canonicalPlaceId`,
   sector(s), search, tier, page — parse/build helpers mirroring Agents,
   back/forward + shareable links, place preserved to/from profiles.
2. **Sector + specialisation matching (server):** extend
   `listPublicCataloguePublishers` with optional sector/specialisation
   filters matched against (a) normalized declared `propertyFocus`
   (accept `mixed-use`≡`mixed_use`) and (b) demonstrated sectors from
   eligible developments; return per-company sector facts (declared vs
   demonstrated kept distinct in DTO + UI labelling). Deterministic
   relevance order for filtered results; daily-rotation fair order for
   the unfiltered grid with honest caption; optional explicit name sort.
   Zero-project approved companies remain in national/sector results and
   are excluded only from *place-project* claims (labelled as such).
3. **Directory experience:** Agent-style landing hero (sector + canonical
   area finder) → in-page matching preview (≤4 relevant companies,
   "View all N matching developers") → full results (existing card grid,
   pagination or load-more), facet chips counted from live results,
   clear-search, honest empty/loading/error states, page SEO metadata,
   and `?preview=populated|sparse|empty` support (labelled, production-safe).
4. **Profile enquiry:** wire existing company-level
   `cataloguePublisher.captureLead` into the profile (consent dialog
   pattern from `DevelopmentLeadDialog`/agent enquiry) without touching
   development/unit lead routing or the residential eligibility boundary.
   Commercial portfolio display stays **out** until a commercial
   publisher-linkage authority is designed (founder decision §9).

Explicitly deferred: new taxonomy governance/identity work, `brandTier`
derivation, commercial demonstrated-experience joins, paid placement,
verification-registry claims.

## 9. Product decisions requiring founder approval

1. **Sector taxonomy:** canonical sector list + labels — proposal:
   Residential, Commercial (Office/Industrial-logistics/Retail as
   sub-classes when data exists), Mixed-use, Land — and how declared
   `propertyFocus` values (`luxury/affordable/sustainable/renovation`)
   are treated (specialisation facets vs dropped).
2. **Declared vs demonstrated:** show both (labelled) or demonstrated-only?
   Recommended: filter on either, display demonstrated sectors with project
   counts and declared specialisations as stated interests.
3. **Place visibility for zero-project companies:** national/sector-visible
   but excluded from area results (current derived rule), vs declared
   `operatingProvinces` (currently free-text names) also qualifying —
   recommended: keep derived-only for area claims; do not widen silently.
4. **Default ordering:** relevance/rotation fairness (Agents model) vs
   newest-first (current national). Recommended: rotation for unfiltered,
   relevance for filtered, explicit name sort optional.
5. **Verified badge wording:** profile currently shows "Verified developer"
   from org approval flag. Recommended: align to approval truth
   (e.g. "Approved developer") unless a registry authority is defined.
6. **`brandTier` fate:** keep as declared reach filter, derive from
   operating footprint, or retire — it is currently ungoverned yet
   filterable/badged.
7. **Company enquiry destination:** publisher-leads inbox (existing
   `publisherLeadService` custody) vs generic contact — recommended:
   publisher custody via existing `captureLead`.

## 10. Acceptance & regression test plan (Phase 1)

- Directory: URL round-trip (place/sector/search/tier/page), back/forward,
  share links; sector filter matches declared-only, demonstrated-only, and
  multi-sector companies in one identity; `mixed-use`≡`mixed_use`
  normalization; unknown specialisation strings fail closed (never facets).
- Fairness/order: unfiltered rotation deterministic per day + caption;
  filtered relevance stable; explicit name sort; pagination without
  duplicates/gaps; zero-project approved company visible nationally,
  absent from place-project claims.
- States: loading skeletons, honest empty (per-filter copy), error with
  retry preserving filters, invalid-place alert; preview
  populated/sparse/empty labelled and unreachable in production builds.
- Boundaries: place scope never widens (exact canonical membership);
  commercial/land developments never leak into residential project
  surfaces via profiles; profile projects remain eligibility-gated;
  company enquiry routes to publisher custody with consent/honeypot.
- Regression: existing suites — `developerDirectoryPlace`,
  `developerProvinceScope`, `DeveloperPublicJourney`,
  `cataloguePublisherMutationPolicy`, directory/profile component tests —
  plus new lib tests (URL state, facets, rotation, sector matching)
  mirroring `agentDiscovery.test.ts` structure.
- Visual: desktop + mobile screenshots of landing/preview/results and
  profile enquiry; 0px horizontal overflow; 44px targets.

## 11. Limitations of this audit

Backend + Database Authority unavailable locally: no live publisher counts,
no populated directory capture (error-state + homepage preview only), and
`propertyFocus`/`operatingProvinces` stored-value quality could not be
sampled. All behavioural claims above are code-traced with file/line
references; counts/orderings should be re-verified on the canonical
preview stack during Phase 1.

## Next objective

Founder decisions (§9), then Phase 1 implementation per §8 in a fresh
worktree. **Stop here until approved.**

---

# Phase 1 — Developer Engine integration & authority alignment (2026-12-15)

_Status: **implemented on `feat/developer-discovery-20261215`; founder approval required before merge. Not merged/deployed.**_

Founder architectural clarification applied throughout: Developer Discovery
is a Developer Engine capability consuming engine facts; it owns only
search state, matching, facets, ordering, pagination and presentation.
No discovery-owned business data, identity, taxonomy or lead system added.

## Capability alignment matrix

| Capability | Availability | Authoritative source (owner) | Discovery use |
| --- | --- | --- | --- |
| Company identity (org, memberships, public publisher brand) | Available · authoritative | `developerOrganisations` + memberships + `cataloguePublishers` (unique first-party publisher per org) | Directory/profile consume as-is |
| Approval & visibility | Available · authoritative | org `status` + publisher `isVisible` + authority condition; approval sets `isVerified` (`db.ts approveDeveloper`) | Gates directory/profile; badge wording = approval truth |
| Entitlement (launch access) | Available · authoritative (project eligibility only) | subscription check inside `publicDevelopmentEligibilityConditions` | Directory visibility intentionally lighter (approved org); documented divergence |
| Declared sectors/specialisations | Partially supported | registration wizard vocab (8 IDs incl. `mixed-use`) → `propertyFocus`; org single `category`; server accepts free strings | Normalized matching + facets; taxonomy governance remains an **engine follow-up** (no discovery-owned taxonomy) |
| Demonstrated residential/mixed portfolio | Available · authoritative | eligible developments (`publicDevelopmentEligibilityConditions`) via Listing Engine | Place matching, `demonstratedSectors`, profile projects |
| Demonstrated commercial/industrial/retail | **Not implemented (engine)** | `commercialAssets` carries `createdByUserId` only — no publisher linkage | Declared commercial/industrial supported for matching; demonstrated commercial honestly absent — **engine integration outstanding**, no competing Discovery model created |
| Land demonstrated | Partially supported | eligibility land branch (vertical-gated) | Matched when present; never inferred |
| Operating areas (declared) | Partially supported / disconnected | `operatingProvinces` province-name strings (admin/registration maintained) | **Not** used for matching (canonical derived geography only); recorded engine gap |
| Profile maintenance (logo/about/contacts/website/focus/provinces/tier) | Available but disconnected | super-admin publisher dialog + registration wizard; no first-party dashboard settings surface found | Discovery reflects canonical fields; no directory-owned editing added |
| Brand tier | Partially supported | admin-set/default `regional`; no derivation | Existing filter/badge retained unchanged |
| Company enquiry | Available but disconnected → **now connected** | `cataloguePublisher.captureLead` → `publisherLeadService`/`capturePublicLead` custody | Profile dialog wires the existing service; development/unit leads unchanged |
| Discovery search/facets/order/preview | Discovery-owned (new) | `client/src/lib/developerDiscovery.ts` + directory page | URL-owned state, sector/spec facets, relevance/rotation ordering |

## What Phase 1 changed (bounded)

- Server (`listPublicCataloguePublishers` + router): optional `sector`,
  `specialization`, `sort` filters. Sector matches declared `propertyFocus`
  (exact-token, normalized incl. `mixed-use`≡`mixed_use`) **or** demonstrated
  eligible developments; specialisation matches declared focus only.
  Returns `demonstratedSectors` per publisher. Ordering: explicit
  name/recent; relevant = demonstrated-first when sector-filtered, daily
  deterministic rotation when nationally unfiltered (fair exposure),
  createdAt for place-scoped lists; province ordering preserved.
- Client: URL-owned directory state (place/sector/specialisation/search/
  tier/sort/page) with back/forward + shareable links and write-back
  guard; sector + sort controls; specialisation facet chips counted from
  live data; applied-filter chips + clear-search (place preserved);
  demonstrated-sector badges + published-project counts on cards;
  labelled `?preview=populated|sparse|empty` directory states.
- Profile: "Send enquiry" dialog → existing `captureLead` custody
  (consent, honeypot, idempotent capture id) with publisher identity intact.

Sync evidence: server filter tests (developerDirectoryPlace sector case:
declared JSON-token + demonstrated EXISTS, returned demonstrated sectors),
client lib tests (URL round-trip, normalization, facets, preview matching),
journey tests (sector URL write, preview without live queries, enquiry
payload custody, place preservation), province ordering regression preserved.
Runtime limitation: local backend/DB Authority unavailable — live counts
unverified; contract/unit evidence + labelled previews stand in.

Next: founder preview approval → merge (API included in same PR; sequence
with production API deploy per PR #829 lesson). Engine follow-ups recorded
above (taxonomy governance, commercial publisher linkage, declared-area
canonicalization, first-party profile maintenance surface).

---

# V4 founder-approved design implementation (local, pre-approval)

_Status: **implemented locally in the Phase 1 worktree; NOT committed/pushed pending founder visual approval (mandate §12 gate).**_

Replaces the Phase 1 directory presentation with the approved V4
experience (Agents-consistent light photographic hero, intention tiles,
bounded company collection, photographic sector tiles, residential
launches carousel reusing the approved project-card design, province
tiles, new-to-Property-Listify from genuine `createdAt`, genuine research
guides, acquisition CTA to `/advertise/sell/developers`). Three-state
progressive discovery: landing (A) → contextual matching in place (B) →
full results via `mode=results` (C), all criteria URL-owned with Back
preserving search. Developer Reach tier removed from public UI/badges.

Authority boundaries honoured: Showcase, Building-Next and Stories render
**only** in labelled dev previews (no ready directory placement/editorial
authority — billboard engine is location-targeted); Retail tile matches
through declared Commercial with on-page disclosure; commercial
demonstrated portfolio remains an engine gap (declared-only matching).
Basic SEO (title/description/canonical via Helmet) added; no thin
generated pages.

Evidence: focused suites green (lib URL/facets, journey incl. sector URL
write, preview isolation, enquiry custody; server sector filter +
demonstrated sectors; province ordering preserved). Screenshots:
`docs/engineering/assets/developer-discovery-v4/` (landing, contextual
matching, full results, mobile). Local backend unavailable — live shots
show honest states; populated shots are labelled preview data.

Next: founder visual approval → commit, push, full CI on final candidate.

---

# V4.1 founder visual refinement (local, pre-approval)

_Status: **implemented locally on top of PR #830 head `d8ecb1b7`; NOT committed/pushed pending founder visual approval (mandate §12 gate).**_

Bounded presentation correction only; backend/engine integration unchanged.
Hero restored to V4 composition (copy left, residential/commercial/industrial
photographic collage right, full-width finder bar below — no squeezed
column). Intentions are one compact row on desktop (swipeable snap row on
narrower widths) with an expandable contextual-pathway panel; every pathway
lands on a functional destination. Showcase rebuilt as split billboard
(info left, imagery right, synced prev/next + dots) with sector-appropriate
facts — preview fixtures only (billboard engine is location-targeted; no
directory placement authority yet). Launches preview imagery curated
residential-only. "Trending in South African development" preview-only
editorial cards placed after locations. Guides wrapped in the common page
container (fixes full-bleed `.home-section` overflow outside the homepage
canvas). Root `overflow-x-clip` guard; measured 0px page overflow at
1440/768/390. Screenshots: `docs/engineering/assets/developer-discovery-v4/`
(full-page desktop + mobile, showcase-after-next sync verified in DOM).
Focused journey/lib tests green after corrections. V4.1 HTML reference was
not present on this machine; implementation follows the mandate text + V4.

Next: founder visual approval → commit/push + full CI on final candidate.

---

# V4.1 founder visual refinement (local, pre-approval)

_Status: **implemented locally on top of PR #830 head `d8ecb1b7`; NOT committed/pushed pending founder visual approval.**_

Bounded presentation correction only (backend/engine integration unchanged):
hero restored to V4 composition (copy left, residential/commercial/industrial
collage right, full-width finder bar beneath, name search included);
intentions are one compact desktop row (swipeable snap-row below lg) with an
expandable contextual-pathway panel whose actions are all functional;
showcase rebuilt as split billboard (info left with icon fact line,
description and feature chips; rounded inset imagery right with side arrows
and dots; info+imagery sync; 5s auto-rotation pausing on hover/focus);
latest launches keep residential inventory with curated residential preview
imagery, joined by a real mixed-use launches section (same project
authority) and preview-only Commercial/Industrial launch sections (no
publisher linkage exists — sector-appropriate facts only, labelled);
"Behind the development" spotlight (real first launch's developer-authored
description in production, labelled sample in preview); "Trending in South
African development" preview-only editorial cards after locations; guides
wrapped in the common page container (fixes full-bleed `.home-section`
outside the homepage canvas); root overflow guard (0px overflow measured at
1440/768/390). Screenshots: `docs/engineering/assets/developer-discovery-v4/`
(full-page desktop/mobile, showcase + next-campaign sync, launches, mixed).
Focused journey/lib tests green after corrections. V4.1 HTML was not present
on this machine; implemented from the mandate spec against approved V4.

Next: founder visual approval → commit, push, full CI on final candidate.

Founder V4.1 follow-up (same local gate): finder bar rebalanced with the
Developer name field removed (name search remains via full-results URL
state), showcase image inset rounder with side arrows on the image, taller
artwork, single-line icon facts, fuller description + feature chips and 5s
auto-rotation (pause on hover/focus); launches are separate carousels
(Residential and Mixed-use on real inventory, Commercial and Industrial
preview-only with matched card sizing); Behind-the-development spotlight
added; em dashes removed from page copy. Still uncommitted pending approval.

---

# Part B — Functional verification (V4.1 gate, 2026-12-16)

_Search bar corrected to the approved unified component (one rounded
container, aligned labels/values, dividers, borderless desktop fields,
aligned Find button, quick-discovery chips beneath; sidebar fields in
results remain bordered by design). No commit/push pending approval._

Status key: **V**isually implemented · **C**onnected to authority ·
**T** verified by automated tests · **B** blocked (live runtime unavailable) ·
**N**ot implemented. Source-traced + component/contract tests; live DB
verification blocked (backend/DB Authority unavailable, not bypassed).

| Journey / section | Authority | Status | Evidence / notes |
| --- | --- | --- | --- |
| Onboarding → public eligibility | org approval (`status`, `isVerified` on approve) + publisher visibility/authority condition | V·C·T | Pending/rejected excluded by `publicPublisherAuthorityCondition`; one publisher per org (unique index); zero-project approved companies appear nationally |
| Profile synchronisation | `cataloguePublishers` + org fallbacks, read live per query (no server cache; facets query 5-min client stale only) | V·C·T | No directory-owned copies; admin/registration changes reflect on next fetch |
| Name search | server `LIKE` on name/head-office | V·C·T | Sidebar/results only (by founder design) |
| Canonical location | place-assigned eligible developments (exact canonical membership) | V·C·T | Declared `operatingProvinces` and head-office text are **not** coverage proof and are not matched |
| Sector matching | declared `propertyFocus` (normalized) OR demonstrated eligible `developmentType` | V·C·T | Mocked-SQL contract tests; commercial/industrial demonstrated = declared-only (honest) |
| Specialisation matching | declared focus exact-token, combined AND with sector (cannot cross sectors) | V·C·T | Facet counts derive from recent-100 fetch (see P2-2) |
| Fair ordering / pagination | server daily rotation (unfiltered), demonstrated-first (sector), province preserved; URL page | V·C·T | Midnight rotation boundary can drift between pages (P3) |
| Intention tiles (6) | residential/commercial sector filters, launches/locations anchors, clear+collect | V·C·T | All destinations functional; no invented classifications or return claims |
| Sector tiles (6) | same sector authority (Retail via declared Commercial, disclosed on-page) | V·C·T | Retail has no distinct declared/demonstrated source today |
| Showcase billboard | — (location-targeted engine only) | V·B/**N** production | Preview fixtures only, labelled paid-placement preview; absent in production |
| Residential + mixed-use launches | Listing Engine via `searchDevelopments` + publication eligibility | V·C·T/B | Approved project card; province rollup; unpublished excluded server-side; live counts blocked |
| Commercial/industrial launches | — (no publisher linkage) | V·**N** | Preview-only labelled concepts; absent in production |
| Building-next / Trending / Stories | — (no editorial authority) | V·**N** | Preview-only labelled concepts; absent in production |
| Locations (9 provinces) | Canonical Place Authority + derived matching | V·C·T | No counts/coverage fabricated |
| New to Property Listify | publisher `createdAt` (genuine activation record) | V·C·T | 90-day window over recent-100 fetch (P2-3); wording truthful (not "emerging") |
| Guides | `CITY_GUIDES` + `/services/guides` (genuine routes) | V·C | Aligned in common container; one card links to homepage insights anchor |
| Company enquiry | `cataloguePublisher.captureLead` → `capturePublicLead` custody | V·C·T/B | Consent+honeypot+rate-limit+idempotent capture id server-side; live delivery **blocked** (no submission made). P2: dialog toasts success on capture even if email delivery later fails (lead remains captured) |
| Profile navigation/return | `/developer/:slug` + place-preserving hrefs | V·C·T | Browser back preserves full criteria; explicit Back link preserves place only (P3) |
| SEO | Helmet title/description/canonical (`toAbsoluteUrl`) | V·C | Client-side only; prerendering is the known platform follow-up (P3) |

## Findings (MVP classification)

- **P0:** none found.
- **P1:** none confirmed in code. Live end-to-end verification remains
  **blocked** (backend/DB Authority unavailable) — not a product defect,
  but launch sign-off needs one funded live pass (directory populated,
  enquiry delivery into workspace, launch carousels with real inventory).
- **P2:** (1) enquiry success feedback overstates email delivery when only
  capture succeeded — surface `delivered` state in Phase 1.1; (2) facet
  counts from recent-100 subset, can understate at scale — server facet
  aggregation follow-up; (3) New-to window also bounded by recent-100;
  (4) declared operating areas unused (engine gap, by design); commercial
  demonstrated linkage absent (engine gap, by design).
- **P3:** midnight rotation pagination drift; profile Back link drops
  sector/search criteria (browser back does not); "Verified developer"
  wording vs internal approval semantics; client-only SEO.

## Production-ready vs preview-only

Production: hero/finder, intentions, collection, sector tiles, residential
+ mixed-use launches, locations, new-to (when data exists), guides,
acquisition, profiles, enquiries. Preview-only: Showcase, Commercial +
Industrial launches, Building-next/Trending, Stories — all labelled,
production-absent.

Next: founder approval → commit/push + full CI on final candidate.

---

# Final bounded corrections (2026-12-16, founder-approved §1–4)

_Status: **ready to commit/push to PR #830 on founder delivery instruction; merge/deploy still separate approvals.**_

1. **Declared operating coverage:** `operatingProvinces` values now resolve
   through Canonical Place Authority (active province names, shared
   `normalizePlaceQuery`, ambiguity fails closed). Only province-scope
   Places gain declared matches; city/suburb scope and the homepage
   province rail remain project-derived. No schema change.
2. **Enquiry accuracy:** dialog distinguishes captured vs delivered from the
   custody result (`delivered` flag); captured-not-delivered copy says the
   enquiry was received and saved, never claims email delivery.
3. **Sector+specialisation correctness:** combined filters now require
   *demonstrated* sector evidence (eligible projects of that sector) plus
   declared specialisation; declared-only sector+spec combinations no
   longer match, and sectors with no demonstrated source (industrial)
   match nothing combined. Regression-tested at SQL level.
4. **Counts honesty:** facet chips/selects no longer display recent-100
   subset counts as platform totals (counts removed from presentation;
   ordering/cap retained internally for facet ranking).

Live verification remains blocked (no backend/DB Authority in this
environment): one funded live pass after API deployment from merged main
(populated directory, enquiry delivery into workspace, launch carousels
with real inventory) closes Part B §8/§5 items.

---

# Developer Brand Experience V2 (local, pre-approval)

_Status: **implemented locally in `feat/developer-brand-experience-20261217` based on PR #830 head `c1207090`; NOT committed/pushed pending founder visual approval.**_

Profile becomes a company microsite on existing authorities only: navy
brand hero (logo/initials, sectors, declared provinces, Explore/Contact/
Share, factual approval line — Verified/Trusted badges removed); genuine
featured-project imagery attributed by caption, brand panel when no
eligible project exists; synchronised featured showcase (single project
static, none omitted); About with defined at-a-glance facts (established,
eligible published count from server facts, demonstrated sectors, declared
provinces); portfolio on existing eligible inventory with status chips
(All/Selling now/Coming soon/Sold out — sold-out never labelled completed),
canonical place filter, conditional bedroom/price filters only when the
portfolio supports them, approved project cards with save-to-device;
declared vs demonstrated locations distinguished; contact section reusing
PR #830 enquiry custody; sticky profile nav and mobile bottom action bar;
Organization structured data (replaces RealEstateAgent). Server adds only
`getPublicPublisherProfileFacts` (eligible count, demonstrated sectors,
demonstrated/declared province labels) merged into the existing profile
response — no schema change. Preview fixtures cover established
residential, commercial/industrial declared-only, and zero-project
companies; production ignores preview params. Screenshots:
`docs/engineering/assets/developer-brand-v2/`. Focused journey/server
tests green; full gates repeat at approval commit stage.

Next: founder visual approval → commit/push on this branch + full CI.

---

# Developer Brand Experience V3 visual correction (local, pre-approval)

_Status: **implemented locally in `feat/developer-brand-experience-20261217` (based on PR #830 head `c1207090`, preserved untouched); NOT committed/pushed pending founder visual approval.**_

Bounded presentation redesign of `/developer/:slug` only; all backend facts,
enquiry custody, eligibility and filtering logic preserved. Company-first
editorial composition per approved V3 reference: Property Listify host nav,
distinct sticky company website nav, immersive full-width hero (genuine
featured-project photography captioned by project, or designed brand panel
when no eligible project exists), synchronised featured showcase (dark
editorial panel, side arrows on image, dots), editorial About with hairline
facts (no dashboard stat cards, no Verified/Trusted badges — factual
"Company profile approved by Property Listify" line only), curated
borderless portfolio on cream with status/area/bedroom/price filters only
where supported, Where-we-develop hairline rows distinguishing declared vs
demonstrated provinces, dark contact section reusing PR #830 enquiry
custody, mobile bottom action bar. Adaptive: zero-project companies omit
showcase/portfolio filters/empty stats and empty nav destinations.
Organization structured data retained. Screenshots:
`docs/engineering/assets/developer-brand-v3/` (cedar/harbour/highveld,
desktop + mobile, 0px overflow). Focused journey tests green after
intentional heading/badge expectation updates.

Next: founder visual approval → commit/push on this branch + full CI.

V4.1 correction (same gate): unified finder bar (Location/Property type/Bedrooms/Budget/Explore matching developments) overlapping the hero base, shown only for portfolios of 3+; showcase rotation offset so the hero project is not repeated first; editorial borderless portfolio cards with status chips and underline discovery links; destination tiles from demonstrated provinces (first genuine project image per province, click filters portfolio); declared-only provinces remain hairline rows; sector-adaptive contact topics preset the existing enquiry message; zero-project profiles omit finder/filters/zero stats and empty nav destinations. Screenshots in `docs/engineering/assets/developer-brand-v3/`.

---

# Developer Brand Experience V4 — independent brand storefront (founder-approved delivery)

_Status: **founder visual approval granted 2026-12-17. Delivery candidate on `feat/developer-brand-experience-20261217`, based on accepted dependency PR #830 / `c120709021898f338bdb44b694022ae2b1966a3b` (merged to main as `235e4cb36b51270bc8c828fbd68d8b438d78a18c`). PR #830 remains under its coordinated frontend/API release hold; this work inherits that hold and must not be merged or deployed without separate authorisation.**_

Bounded redesign of `/developer/:slug` that supersedes the V3/V4.1 composition while keeping every existing authority intact (canonical Place selection, public eligibility, enquiry custody, save-to-device, approved imagery, no schema or data change).

- **Independent brand hero:** navy company hero with company positioning, approved/demonstrated facts in a three-column stats line, logo/initials fallback, and the company's own supplied brand image (preview placeholder when no approved company image exists) in a standalone brand panel captioned as sample/portfolio. The hero no longer shares imagery with the spotlight. Fixed site-header offset and sticky company-nav offset corrected across breakpoints.
- **Hosted company nav:** sticky company website bar (logo/monogram, section links, Share, Get in touch) with mobile-safe layout and anchor scroll offsets clearing both headers.
- **Unified finder:** single location/property type/bedrooms/budget bar shown only where the portfolio supports those options; canonical Place selection; scrolls and filters in place.
- **Independent spotlight:** project carousel with image-left / forest panel-right, side arrows, dots, keyboard/ARIA labels, and rotation ordering that does not repeat the hero project.
- **Editorial About:** company description, sector tags, head-office line, approved about imagery, and a factual stats card. Company-stated and eligible-on-Property-Listify counts are explicitly disclaimed.
- **Sector-adaptive portfolio:** tabs only where multiple sectors exist (Cedar: All/Residential/Mixed-use; Harbour commercial-only: no sector tabs and no bedroom/price controls), canonical location, status, bedroom and price filters only when supported, active-filter chip, reset, honest invalid/empty/no-match/error/loading states, and existing approved cards with save.
- **Two-column regional discovery:** stacked province buttons (published first, declared-only distinguished), province guide image banner, city and locality drill-down, live counts, region mini-cards with brand-adaptive imagery, honest declared-only panel, and `View all developments in {area}` applying the region/area filter to the portfolio.
- **Preview-only stories and contact:** editorial stories section rendered only from fixture data (labelled Preview data, no editorial engine), then dark contact section with sector-adaptive topic buttons presetting the existing enquiry message. Preview enquiry/saving stay disabled.
- **Server (additive only):** `listPublicDevelopments` projects `developmentType` and unit `structuralType`/`unitSize` for existing approved imagery and size facts; `getPublicPublisherProfileFacts` adds `demonstratedPlaces` (province/city/locality Place IDs and labels) from the canonical Place search projection. No schema, migration, eligibility or authority changes.
- **Preview fixtures:** clearly isolated Cedar (6 projects across Gauteng/Western Cape, residential/mixed-use), Harbour (commercial-only, declared industrial, KwaZulu-Natal/Gauteng) and Highveld (zero projects, declared-only Gauteng); production ignores preview params.
- **Verification:** focused Vitest suite 41/41 across 5 files (21 client journey tests including independent hero/spotlight, sector tabs, province→city→locality drill-down + portfolio apply, Harbour commercial-only filters/topics, Highveld zero-project state, no em dashes across previews; 20 server contract tests), `pnpm type-check` clean, `pnpm lint:check` 0 errors (pre-existing warnings only), `pnpm build` succeeded, `schema:sanity` and Place admission/URL checks passed. Playwright desktop 1440x1000 and mobile 390x844 evidence in `docs/engineering/assets/developer-brand-v4/` (cedar desktop/mobile, harbour desktop, highveld desktop, full-page and section captures); 0 console/page errors, 0px mobile overflow. Preview verification was local only and is not represented as live integration verification. Production was unavailable — no live/API, database or deployment checks performed.
- **Remaining production verification (consolidated launch-readiness session):** live populated developer profile against the deployed API; real enquiry delivery into the publisher workspace; live verification of demonstrated/declared geography and commercial eligibility; production isolation of preview parameters and preview-only stories.

Next: commit/push on this branch, open PR with explicit PR #830 dependency, and run full required CI. Do not merge or deploy without separate authorisation.
