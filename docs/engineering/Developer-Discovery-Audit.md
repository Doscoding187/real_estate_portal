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
