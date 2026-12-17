# Agency Discovery — living report

_Last updated: 2026-12-17 · Status: **LOCAL CANDIDATE COMMITTED FOR PUSH — not merged or deployed. Founder visual acceptance and integration/push approval received. Local exact-target DB verification cycle completed. D-007 production unavailability remains.**_

## Objective

Build Agency Discovery as a public customer acquisition experience connected to
the existing Agency Engine: canonical agency discovery, shareable public
agency storefronts, current team and public inventory, and standalone agency
enquiries through the existing lead infrastructure without parallel identity,
membership, subscription, publication, geography or lead authorities.

## Worktree and base

- Worktree: `/home/edwardspc/Desktop/Dev/worktrees/agency-discovery-20261216`
- Branch: `feature/agency-discovery-experience`
- Base/head: `45434a44` (`origin/main` at continuation start); branch rebased onto `origin/main` (`235e4cb3`) before push.
- Founder visual acceptance and integration/push approval received on the local preview. No merge, deployment or production DB operation performed.

## Implemented authority and surfaces

- **Public eligibility:** shared `agencyPublicEligibilityService` predicate
  (verification, usable name/slug, canonical paid Agency Launch Access via
  billing authority, commercial activation policy) used by discovery, profile,
  sitemap, agent affiliation and direct agency lead custody. Legacy
  `agencies.subscriptionStatus` columns are not authority. Discovery settings
  now distinguish missing identity from missing verification.
- **Coverage and declarations:** agency-declared canonical coverage is
  authoritative (`discovery_coverage_state = configured`, including explicit
  empty coverage); team-derived coverage from current enquiry-eligible members
  is the interim fallback. Both discovery cards and profiles resolve coverage
  through canonical Place Authority. Free-text office city/province is shown
  as office location and is never used as coverage or agency-name search.
- **Bounded catalogue:** shared service/specialisation taxonomy
  (`shared/agencyDiscoveryCatalogues.ts`), management behind own-agency admin
  or explicit super-admin target, self-declared labelling, honest empty states.
- **Additive schema (already present in worktree):** `0219` coverage state,
  `0220–0222` bounded service-area/service/specialisation tables, manifest and
  canonical model inventory updated, `runtimeGrant0222Plan.ts` prepared as
  offline-only delta. No schema change or DB operation was added in this
  continuation.
- **Public DTOs:** explicit allowlists for discovery cards, profiles, team and
  inventory; current canonical membership only; no billing/commercial/admin
  fields; inventory passes the public-property eligibility and publication
  authority, supporting agency-owned unassigned listings; property public
  identity now includes `organizationSlug` for reliable agency profile links.
- **Standalone agency enquiries:** reuse `leads.create`/capture/custody with
  consent, request id, rate limiting, idempotency, persistence before optional
  email failure, admin notification and Agency CRM custody. Agency custody now
  requires the same public eligibility/profile identity as discovery.
- **Public endpoint containment:** anonymous `agency.getById`/`getBySlug`
  return allowlisted public DTOs or null; raw rows remain privileged-only.
- **Discovery UX:** `/agencies` default landing, contextual preview retaining
  landing, explicit results mode, shareable URL criteria (including supported
  classification), canonical place picker, applied-filter chips with removal,
  name-only search, coverage-only province matching, fair daily rotation,
  honest loading/error/empty states with retry, bounded needs/stories/showcase
  sections, SEO metadata, and responsive desktop/mobile evidence.
- **Agency storefront:** `/agencies/:slug` identity/logo/description, office
  location separated from coverage, declarations, honest empty coverage/team/
  inventory states, current eligible team, sale/rent/area/sort inventory with
  pagination, share, direct enquiry with General/Buying/Selling/Renting/Letting
  intent captured in the existing lead message, and distinct query-error retry.
- **Cross-engine integration:** footer and Professionals navigation links,
  homepage agency cards using shared fair rotation and honest error state,
  canonical suburb agency recommendations with honest error state, current
  agency affiliation on agent profiles, agency links from public property
  agent/listing surfaces where attribution provides a slug, sitemap entries,
  product-surface ownership and route boundaries.

## Visual refinement (development preview)

- Isolated preview-only assets live under `client/preview-assets/agency-discovery/`
  and are served only by a `vite` development middleware at
  `/preview/agency-discovery/*`; production builds do not copy them.
  Provenance/licensing is recorded in `ATTRIBUTION.md` beside the assets.
- Added three hero compositions (team editorial main, office portrait,
  signature advisor), dedicated mobile hero photography, eight fictional
  agency logos and cover images, six distinct customer-intent photographs,
  three editorial story images, brand and portfolio campaign compositions,
  and a compact panoramic Grow Your Agency banner.
- Preview keeps illustrative classifications, ratings and statistics clearly
  labelled and inert; live production still exposes only supported claims and
  the existing location-billboard authority/fallback.
- Founder visual acceptance evidence: `/tmp/opencode/agency-visual-acceptance/`
  (`01`–`20` screenshots + `report.json`), current preview
  `http://localhost:3010/agencies?preview=populated`.

## Focused verification

- Client focused suites: **139/139** (discovery, profile, homepage, suburb,
  navigation, billboard, settings workspace), **74/74** additional cross-engine
  suites (Agents, AgentMicrosite, product-surface boundary, suburb guide,
  agent public profile) and **44/44** final intent/attribution/CRM/routing
  checks; new intent, filter-chip, retry, empty-state, rotation and
  classification-persistence tests included.
- Server focused suites: **193/193** across eligibility/discovery/profile,
  management, custody, capture, property eligibility/DTO, agent affiliation,
  containment, sitemap, lead visibility and honeypot contracts.
- Database-authority static gate: **905/905 passed** (81 files) after updating
  the frozen-0197 test root for the three later additive agency tables.
- Other CI static gates: `lint:tsnocheck-baseline` passed; `lint:check` passed
  with 0 errors (18,431 pre-existing warnings); `type-check` passed; `pnpm
  build` passed; `db:authority:check`, `db:authority:lifecycle`, `schema:sanity`,
  Place admission/boundary/neutrality/URL checks passed.
- Preview: `http://localhost:3010/agencies?preview=populated` (local mock API
  `:5000`); screenshots in `/tmp/opencode/agency-redesign-shots/` — 0px
  horizontal overflow, 0 console/failed-request errors across desktop/mobile
  populated/sparse/empty/contextual/results captures.

## Skipped or blocked

- Exact-target local DB verification cycle (disposable worktree DB
  `mysql://127.0.0.1:3307/listify_wt_agency_discovery_20261216_a4f5d7c8a3ba`,
  schema head `0222_create_agency_specialisations.sql`):
  - `db:places:prepare-national` + `db:places:verify-national` passed — 17,664
    places across all 9 provinces, 0 identity drift, 17,655 containment edges.
  - `db:foundation:prepare` + `db:foundation:verify` passed — canonical launch
    foundation v1 verified.
  - `db:scenario:prepare` + `db:scenario:verify` (test runtime) passed —
    search-to-lead v8 acceptance, custody, negative-eligibility and rental
    scenarios verified.
  - Service stale PID metadata was recovered via `db:authority:service:recover`
    before verification; `db:authority:status` reports exact target ownership,
    schema-congruent, manifest-head-ready and Application Readiness `ready`.

## Skipped or blocked

- Fresh GitHub CI jobs requiring isolated CI database identities (migration
  apply/consumer contract and full server test job) remain for the PR pipeline;
  the local exact-target verification above was completed under the existing
  authorization, not as a substitute for required GitHub checks.
- Production remains unavailable (D-007); no deploy or production verification.
- Preview fixtures remain dev-only fictional labelled content; billboard
  sponsorship uses the existing location-billboard authority and fallback.

## Decisions requiring founder review

- None pending for integration/push; service/specialisation catalogue and
  additive schema remain as approved. Merge/deploy still requires PR review and
  green CI.

## Next objective

Open PR for `feature/agency-discovery-experience`, run and observe required
GitHub CI checks, and keep merge separate from D-007 production recovery.
