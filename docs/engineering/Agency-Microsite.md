# Agency Microsite — living report

_Last updated: 2026-12-18 · Status: **FOUNDER ACCEPTED — IMPLEMENTATION COMMITTED AND PUSHED FOR PR REVIEW. Merge, production deployment and protected-branch changes remain separate decisions pending required review/CI and founder merge approval. D-007 production unavailability remains.**_

## Objective

Implement the founder-approved hybrid Agency Microsite design (Concept B editorial
foundation + Concept A commercial/structural elements) on the existing Agency Engine
and public `/agencies/:slug` route. The microsite gives agencies a brand, marketing
and customer-acquisition presence driven by canonical authorities only.

## Worktree, base and dependency

- Worktree: `/home/edwardspc/Desktop/Dev/worktrees/agency-microsite-20261218`
- Branch: `feature/agency-microsite-mvp-20261218`
- Base: `origin/main` at `b873c6a5` (fetched 2026-12-18).
- Dependency verified: Agency Discovery PR #832 (`feature/agency-discovery-experience`,
  commit `96e41da0`) is **merged** into `origin/main` at `279a5055`. No unmerged
  dependency or conflicting workstream needed coordination.
- Control worktree `/mnt/data/real_estate_portal` was not modified (left on `818f94b8`).

## Implemented functionality

- **Microsite page** (`/agencies/:slug`, replaces `AgencyProfile.tsx`):
  - Editorial sticky-header brand hero using canonical agency name, logo (branding
    logo or agency logo with monogram fallback), supported tagline, office location,
    joined year and a **service-adapted primary CTA** (valuation → sales → letting →
    generic enquiry). Hero photography uses the newest eligible published listing; a
    brand-token editorial fallback is used when no inventory exists. "Just listed"
    promotion appears only when genuine published inventory exists.
  - Structured factual credibility strip: verified agency, joined-on-Property-Listify
    year, current listed team count, covered-area count; each item omitted when
    unavailable. No ratings, sales volumes or invented achievements.
  - One unified portfolio: For sale / To rent with canonical property-type filters
    (canonical public taxonomy, extended only by declared specialisations), 4-up
    desktop cards, responsive mobile cards, honest loading/error/empty states, and
    "View all properties" → `/agencies/:slug/properties`.
  - Agency story from the genuine description only (hero/story split avoids repeating
    the opening paragraph). No testimonials, quotes, values or history invented.
  - Services from `profile.services` with bounded catalogue descriptions, declared
    specialisations, self-declared disclosure, and conditional seller/landlord
    acquisition panels. "Request a valuation" appears only when the agency declares
    property valuations; sales-only agencies get "Discuss selling your property".
    Enquiries open the existing consent-aware `AgencyProfileEnquiryDialog` with
    Selling or Letting intent preset.
  - Team from canonical public memberships: arch portrait cards, role,
    specialisation, areas, and functional `/agents/:slug` links. Section omitted when
    no public team; no invented personal quotes.
  - Two-column geographic explorer from canonical coverage (`coverageAreas`):
    operating-area list, per-area inventory query (`canonicalPlaceId`, limit 24),
    regional photography from that area's published listings with brand fallback,
    derived suburb/place selectors that filter both properties and agents, distinct
    **Explore properties** (carries `canonicalPlaceId` to the agency property search)
    and **Meet our agents** actions, honest empty/error/loading states. Preserves the
    explicit agency-declared empty-coverage state and the team-derived fallback rules
    and disclosures.
  - Contact close with the four customer journeys (Buying, Selling, Renting, Letting)
    opening the existing consent-aware enquiry dialog with the matching canonical
    intent, service-adapted primary CTA, general enquiry, share, and only the agency's
    actual phone/email/website/office location.
  - Optional Journal module renders **only in dev preview fixtures**; production has
    no agency editorial authority yet, so the module is omitted (no new CMS).
  - SEO metadata via `applySeo` for `/agencies/:slug` and `/agencies/:slug/properties`.
- **Agency-scoped property search** (`/agencies/:slug/properties`): real agency
  inventory search via `agency.getPublicInventoryPageForAgency` with listing intent,
  canonical area, canonical property type, sort, cursor pagination, empty state and
  clear-filters; property cards link to canonical `/property/:id` detail pages.
- **Branding adaptability**: resolves enabled `agencyBranding` values via new
  allowlisted `agency.getPublicBrandingForAgency` procedure
  (`findPublicAgencyBrandingBySlug`). CSS tokens (`--ams-brand`, `--ams-brand-hover`,
  `--ams-brand-on`, `--ams-brand-text`, `--ams-secondary`, `--ams-brand-soft`) drive
  the single microsite system; invalid colours fall back to the platform default and
  WCAG AA contrast is enforced in `resolveAgencyBrand`.
- **Server additions (additive, no schema/migration change)**:
  - `getPublicBrandingForAgency` public procedure + service helper (allowlisted
    enabled branding only; null for ineligible/unbranded agencies).
  - Optional `propertyType` filter on `getPublicInventoryPageForAgency` /
    `pagePublicInventoryForAgency` using the canonical public property taxonomy.
- **Enquiry dialog**: `AgencyProfileEnquiryDialog` gained optional `initialIntent`
  (defaults to `general`); lead payload, consent, custody, source and CRM routing are
  unchanged.
- **Self-contained typography**: OFL Fraunces/Karla woff2 assets under
  `client/public/fonts/agency-microsite/` with licence files; scoped `@font-face`.
- **Dev-only preview fixtures**: 4 fictional agencies (established, rental-focused,
  small independent, newly onboarded) with branding, inventory, team, coverage and
  journal assets; isolated under `import.meta.env.DEV` and labelled with the existing
  preview banner.

## Verification evidence (local)

- **Type check:** `pnpm check` — passed.
- **Focused client suites:** `AgencyMicrosite.test.tsx` + `agencyMicrosite.test.ts`
  **30/30**; plus cross-engine regression suites (Agency Discovery, Agencies,
  public navigation, Professionals, SuburbAgencies, PropertyAgentProfileCard,
  AgentMicrosite) **176/176** across 9 files.
- **Focused server suites:** `agencyPublicProfileService.contract`,
  `contract.agency-public-containment`, `publicLeadCustodyService.contract`,
  `publicLeadCaptureService.contract`, `contract.agency-discovery-management`,
  `agencyDiscoveryManagementService.contract` **123/123** across 6 files (CRM lead
  custody/capture routing unchanged; new branding and property-type cases added).
- **Lint:** targeted ESLint on all changed/new files — **0 errors** (existing `any`
  warnings only); `pnpm build` (production Vite build) — passed, fonts emitted to
  `dist/public/fonts/agency-microsite/`.
- **Browser verification (local dev preview, mock API `:5000`):**
  - No horizontal overflow and 0 console/page errors at 1440×900 and 390×844 for all
    five scenarios (populated, rental-focused, sparse, newly onboarded, properties
    search): `docs/engineering/assets/agency-microsite/preview-report.json`.
  - axe-core 4.12.1: **0 violations** on populated desktop/mobile, newly onboarded
    desktop and agency properties search desktop after contrast/heading/skip-link
    fixes.
  - Functional browser checks: sale/rental tabs, property-type chips, region and
    suburb filtering (Bryanston → one property + one agent; Explore link carries
    `canonicalPlaceId`), enquiry dialog preset intents (Selling/Letting/Buying),
    properties search pre-filtering and clear-filters, rental-first preview default
    tab and letting CTA.
  - Screenshots: `docs/engineering/assets/agency-microsite/` (populated desktop/mobile
    full + top, rentals tab, areas Bryanston filter, selling enquiry dialog,
    rental-focused, sparse, new agency, properties search desktop/mobile).
- **Dev preview URLs (currently running; restart commands below):**
  - `/agencies/preview-northpoint-realty?preview=populated`
  - `/agencies/preview-urban-nest-properties?preview=populated` (rental-focused)
  - `/agencies/preview-karoo-country-collective?preview=sparse` (small independent)
  - `/agencies/preview-new-agency?preview=empty` (newly onboarded, no inventory/team)
  - `/agencies/preview-northpoint-realty/properties?preview=populated`
  - Add `&contact=1` to auto-open the enquiry dialog.
  - Restart: `VITE_API_URL=http://localhost:5000 VITE_DEPLOY_ENV=development pnpm exec vite --port 3010` and `node scripts/preview/mock-api.mjs`.

## Limitations and launch blockers

- **D-007 production unavailable:** no production deploy, DNS, credential or database
  verification. No live end-to-end database write for CRM delivery; agency lead
  routing is verified through the existing custody/capture contract suites plus
  component payload assertions (no DB mutation was authorised).
- **No fresh GitHub CI run:** worktree is uncommitted pending founder acceptance; the
  required PR CI (and isolated CI database jobs) remain for the push pipeline.
- **Editorial module:** agency-specific publishing authority does not exist; Journal
  is preview-fixture only and omitted in production rather than adding a CMS.
- **Agency photography/quotes/achievements:** no canonical agency cover photography,
  personal quote or achievements authority; the microsite uses published listing
  photography with brand-token fallbacks, team specialisations (not quotes) and
  factual DTO-derived trust facts only.
- **Sitemap:** existing `/agencies/:slug` inclusion is preserved; the new
  `/agencies/:slug/properties` route is discoverable via internal links and is not
  added to the static sitemap in this change.
- **Preview fixtures are fictional and dev-only:** never reachable in production
  builds (`import.meta.env.DEV` guards).

## Founder acceptance (2026-12-18)

- Founder approved the implemented Agency Microsite visual direction and
  presentation for MVP as commercially suitable to proceed; no further visual
  refinement cycle is required.
- The two additive server changes (`getPublicBrandingForAgency` and the canonical
  `propertyType` inventory filter) are accepted in principle, subject to existing
  review and CI safeguards.
- Authorised in this cycle within this worktree/branch: refresh `origin/main`,
  review the diff, confirm preview isolation, commit, push, open the PR, and run
  the complete required CI workflow (including isolated database verification).
  No new migrations, shared database mutations, credential changes, production
  deployment, protected-branch modifications or merge were authorised.

## Database-backed verification

- Local disposable worktree database service (`127.0.0.1:3307`, exact worktree
  ownership) was recovered from stale PID metadata and started for local
  verification. No migration or data mutation was run locally.
- Authoritative isolated database verification runs in PR CI on fresh MySQL 8.4
  services with isolated CI identities: **DB Contract Verification** (static
  authority gates, fresh canonical migrations, consumer contract, credential
  boundary verification, schema congruency, `db:verify:ci`) and **Unit &
  Integration Tests** (isolated DB prepare/verify + full client/server suites).
  Results are recorded on the pull request checks.
- Local static database gates: `db:authority:check`, `db:authority:lifecycle`,
  `schema:sanity`, `test:db-authority:static` (**905/905**) — all passed.

## Next objective

Observe the required PR CI checks to green, return the PR link, commit SHA, CI
results and merge readiness to the founder, and await founder merge approval.

