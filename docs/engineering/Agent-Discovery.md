# Agent Discovery Engine — `/agents` (living report)

_Last updated: 2026-12-14 · Status: **LOCAL CHECKPOINT — implemented and verified locally; NOT pushed, no PR. Founder preview inspection and explicit approval required before push/PR/merge (Founder Preview Approval rule, `AGENTS.md`). Not deployed to production (D-007).**_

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
