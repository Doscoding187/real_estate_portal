# New Developments Customer Journey — Phase 0: Homepage Discovery Audit (living report)

_Last updated: 2026-12-15 · Status: **PHASE 1 + FOUNDER VISUAL-REVIEW CORRECTION implemented on PR #829 (see correction section below); awaiting founder approval of revised visuals before merge. Not merged, not deployed; production API remains unavailable (D-007).**_

This file is the living record for the New Developments Customer Journey
workstream (Phase 0 audit + Phase 1 implementation). It is synchronized to
the canonical founder Obsidian vault
(`/home/edwardspc/Property Listify OS/03 - Build and Technical/Engineering Reports/New-Developments-Discovery-Audit.md`)
by `scripts/sync-engineering-report.sh`. (Phase 0 was briefly also synced to
`/mnt/data/Edward CEO Vault` in error; that copy was removed and the
Property Listify OS vault above is canonical.) Repository copy is
authoritative; never edit the vault copy independently.

- Phase 0 worktree (preserved evidence, uncommitted):
  `/home/edwardspc/Desktop/Dev/worktrees/new-developments-audit-20261215`,
  branch `docs/new-developments-audit-20261215`, from `origin/main` `25bb0e68`.
- Phase 1 worktree: `/home/edwardspc/Desktop/Dev/worktrees/new-developments-discovery-20261215`,
  branch `feat/new-developments-discovery-20261215`, from `origin/main` `25bb0e68`.
  (PR #828). Audit baseline evidence was gathered on local `main` `818f94b8`;
  every cited homepage/server file is byte-identical between `818f94b8`,
  `origin/main` at PR #827 (`7e230665`) and `25bb0e68` (verified by
  `git diff` over all mandated paths — empty), so line references hold at
  the current baseline.
- No product code changed. No migrations, deploys, merges, database writes
  or Commercial/Shared Living changes were made.

## 1. Executive summary (plain language)

The founder's observation is accurate, and it is structural in the code —
not a styling accident. The section directly under the hero
(`HomeTrendingSection`) has three behaviours:

- **Buy / Rent:** eyebrow "Explore property", heading naming the province
  ("Homes for sale in Gauteng"), the nine province pills, a card carousel,
  loading/error/empty states, and a "View all homes … in {province}" link.
- **New Developments:** the section returns early with only a heading and a
  single "Browse new developments in {province}" box whose button leaves
  the rail entirely for the project directory. No pills, no carousel, no
  property cards.
- **Shared Living / Commercial / Plots & Land:** heading plus one handoff
  button to that journey's own page.

The encouraging finding: **new-development house types already render as
cards inside the Buy and Rent rail**, using the exact `SimpleHomeListingCard`
founder wants. The server already supports a development-only, unit-type
version of the same query (one card per available house type, province
scoped, photo/price/availability gated, residential-only), and that mode is
already contract-tested. So the fix is a small, contained wiring change —
not a new card system, not a new backend, not a new homepage architecture.

Four product decisions need the founder before implementation: (1) whether
the New Developments rail shows homes **for sale, to rent, or both**
(the server query is single-transaction; mixing both would need new work);
(2) whether **mixed-use** developments' homes appear (today the unit-type
path is residential-only); (3) where **"View all new homes"** should land
(no dedicated page exists today — the project directory is a different
thing and must stay separate); (4) whether a **per-development cap** should
stop one development filling all ten rail slots. Implementation should
**stop and await founder approval** on these (§7).

## 2. Baseline and environment (mandate A)

| Check | Result (2026-12-15) |
| --- | --- |
| Authoritative checkout | `/mnt/data/real_estate_portal`, branch `main`, HEAD `818f94b8` (PR #824), clean working tree |
| Remote main | `origin/main` = `25bb0e68` (PR #828); PR #827 merge commit `7e230665` (Agent Discovery) confirmed present, parents `d46c79d7` + `a066ffbf` |
| Local vs remote | Local `main` is **35 commits behind** `origin/main`, 0 ahead. PRs #825–#828 touch no homepage, hero, trending, development-search or province files (verified `git diff` empty over all mandated paths across both gaps), so the audit evidence is valid at the current baseline |
| Frontend (local) | Vite running on `:5173` from the authoritative checkout (HTTP 200). Default config port is 3009 with `/api` proxy to `localhost:5000` (`vite.config.ts:84,216-227`) |
| Backend (local) | **Not running** — nothing listens on 5000/3000/3001/4000/8000. The running frontend therefore cannot reach any API; Buy/Rent rail shows its honest error state (see §3 screenshots) |
| Database Authority | MySQL 8.0 instance running on `127.0.0.1:3307` (datadir `/var/tmp/property-listify-1000/mysql-3307`), but `scripts/databaseAuthorityStatus.ts` **correctly refuses** read-only access: _"Database credential role refused: clean-main-local read-only access requires clean main at current origin/main."_ Limitation reported, **not bypassed**: no local inventory counts, no live-query verification of how many eligible unit types exist per province. Live-population questions are therefore unverified (§11) |
| Production | Shopfront `https://www.propertylistifysa.co.za` HTTP 200; API `api.propertylistifysa.co.za` **no response** (Azure subscription/billing `Disabled`, D-007). No production deploy, DB, DNS or certificate work attempted |

## 3. Homepage visual audit (mandate B)

Method: headless Chromium (Playwright) against the local Vite frontend
(`http://localhost:5173`) at 1440×1000 (desktop) and 390×844 (mobile) for
`?intent=buy|rent|developments|shared_living|commercial`, plus
`?preview=populated` variants. Colour/error caveat: with no local backend,
the Buy/Rent rail renders its real error state ("Property could not be
loaded") — structure, pills and headings are genuine; carousel **cards**
are shown via the labelled dev preview state, never represented as live
data. Screenshots are stored in
`docs/engineering/assets/new-developments-audit/`:

- `desktop-buy-live-rail-api-unavailable.png` — Buy: eyebrow, province
  heading, nine pills, error box (API unavailable locally).
- `desktop-buy-preview-populated.png` — Buy preview: pills + labelled
  sample cards ("PREVIEW DATA" badge) in the carousel.
- `desktop-new-developments-live.png` — New Developments (live): heading
  only, no eyebrow, **no pills**, single browse box + "View developments".
- `desktop-new-developments-preview-populated.png` — **identical empty
  box in preview**: the preview state cannot populate this tab (finding F11).
- `desktop-commercial-handoff-reference.png` — Commercial: heading +
  handoff button (reference only; unchanged by this workstream).
- `mobile-buy-hero.png` / `mobile-new-developments-hero.png` — mobile hero:
  Buy has the single-line location input and four filters; New Developments
  swaps to a labelled "Area" selector and two filters (Development type,
  Availability).
- `desktop-rent-hero.png`, `desktop-shared-living-hero.png` — Rent and
  Shared Living hero states for comparison.

Precisely what changes per tab:

| Element | Buy | Rent | New Developments | Shared Living | Commercial |
| --- | --- | --- | --- | --- | --- |
| Hero location input | `LocationAutosuggest` single-line input | same | **`CanonicalPlaceSelector` labelled "Area"** (`EnhancedHero.tsx:1006-1014`) | autosuggest | autosuggest |
| Hero filters | Type, Price range, Bedrooms, Bathrooms | Type, Monthly budget | **Development type (Residential/Mixed use), Availability** only (`:288-317`) | Market, Monthly rent | Size, Monthly occupancy, Availability, Parking |
| Search submits to | Buy results (`buildBuySearchUrl`) | Rent results | Project directory `/new-developments` (`buildDevelopmentsSearchUrl`, `:726-737`) | `/shared-living` | Commercial journey |
| Section eyebrow "Explore property" | ✅ | ✅ | ❌ | ❌ | ❌ |
| Heading form | "Homes for sale in {province}" | "Rental properties in {province}" | "New developments" (**no province**) | journey wording | journey wording |
| Province pills | ✅ | ✅ | ❌ | ❌ | ❌ |
| Carousel of cards | ✅ (listings + unit types mixed) | ✅ | ❌ | ❌ | ❌ |
| Loading / error / empty states | ✅ all three | ✅ | ❌ (static box) | ❌ | ❌ |
| Footer link | "View all homes for sale in {province}" | "…to rent…" | (box button) "View developments" → directory | handoff button | handoff button |

Responsiveness itself is **not** the problem: `HomeDesktopView.tsx` and
`HomeMobileView.tsx` are identical except `data-home-viewport`, and the
same `HomeTrendingSection` serves both. The divergence is entirely inside
`HomeTrendingSection`'s tab branching (§4).

## 4. Confirmed findings (mandates C–F; file:line)

**F1 — New Developments early-returns before the rail.**
`client/src/sections/home/HomeTrendingSection.tsx:196-217`: when
`activeHeroTab === 'developments'` the component returns a section with
heading/subtitle and a `SectionEmptyState` ("Browse new developments in
{selectedProvince}.", action → `buildDevelopmentsSearchUrl`). No
`ProvincePills` (rendered at `:255`/`:326` only in preview/live paths), no
carousel, no cards, no "View all" footer. Heading loses the province
suffix because `isListingTab` (`:174`) gates `${titleBase} in
${selectedProvince}` (`:175-180`); copy exists at `TAB_COPY.developments`
(`:103-106`: "New developments" / "Browse the types of home available in
new developments.").

**F2 — No query runs for New Developments.** `:182-193` — comment:
"Only Buy and Rent run a query." `useTrendingRailQuery` is called with
`enabled: isListingTab`; `useTrendingRailQuery.ts:74-101` otherwise fetches
the blended trending query (`sortOption:'trending'`, `requirePhoto:true`,
`developmentResultShape:'unit_type'`, limit 10 at `:45`).

**F3 — Unit-type cards already work inside Buy/Rent.** `:391-433` renders
`item.unitType` through the same `SimpleHomeListingCard` frame as listings:
badge "New development", `pricePrefix="From"`, `unitTypeDetails()` size/
beds/baths then parking-else-stand (`:49-86`), location
"{development} · {area}", device-only heart (`useSavedUnitTypes`,
`:417-429`). `SimpleHomeListingCard.tsx` needs no change; it already
supports `detailItems`, `secondaryBadgeLabel` (`:39-41,137-141`, currently
used for availability by `LocationTrendingFeedSection.tsx:188`) and
`pricePrefix:'From'`.

**F4 — Server development-only unit search exists and is tested.**
`server/routers.ts:272-339` (`properties.searchPublicInventory`, strict
input incl. `listingSource:'development'`, `developmentResultShape`,
`requirePhoto`, `sortOption:'trending'`) →
`server/services/publicSearchService.ts`: `manualEnabled =
input.listingSource !== 'development'` (`:521`), unit-shape gating
(`:525-535`), chunked eligible-development read capped at
`UNIT_TYPE_DEVELOPMENT_BOUND = 200` (`:41`, `:582-626`),
`developmentUnitTypeCards()` projection (`:607-625`), trending mixing via
`mixListingsAndUnitTypes` (`:657-669`; with no manual source it returns the
unit cards in development-search order). Contract coverage:
`server/services/__tests__/publicSearchService.contract.test.ts:821`
("development-only unit search orders units by price across developments",
input `{listingSource:'development', developmentResultShape:'unit_type'}`),
`:805` (zero manual source), `:403-417` (unit-type shape vs whole-development).

**F5 — Residential boundary is enforced on the unit path.**
`buildDevelopmentSearchInput` (`publicSearchService.ts:200-205`) maps
propertyType `plot→land`, `commercial→commercial`, **everything else →
`residential`**; the development search then applies exact
`eq(developments.developmentType, …)`
(`server/services/publicDevelopmentSearchService.ts:383-384`) and the
shared filter exact-matches (`shared/publicDevelopmentSearch.ts:526`).
Consequence: **mixed-use developments are excluded from the unit-type
path** even though the hero filter, `/new-developments` directory and
homepage project module all offer/include mixed-use (§7 decision).

**F6 — Commercial cannot leak (triple lock).** (i) Eligibility SQL:
`ne(developments.developmentType,'commercial')` and land deferred unless
the land vertical is available (`server/services/publicDevelopmentEligibility.ts`,
`publicDevelopmentEligibilityConditions`); commercial input is rejected at
both procedures (`server/routers.ts:319-325` for inventory, `:366-370`
for developments) and in the service (`publicSearchService.ts:401-403`,
`publicDevelopmentSearchService.ts:332-334`). Commercial inventory's live
authority is Asset→Space→Availability leasing. **No change recommended.**

**F7 — Publication/eligibility gate (already authoritative).** SQL
conditions require `isPublished=1`, `approvalStatus='approved'`, exactly
one accepted/reviewed canonical site Place, visible publisher with valid
custody (platform-reference source attribution, or first-party with
approved organisation + active operator + paid Launch Access — fails
closed when that product is not enabled), ≥1 active unit type, no active
supersession, transaction `for_sale|for_rent`
(`publicDevelopmentEligibilityConditions`; mirrored in
`evaluatePublicDevelopmentEligibility`).

**F8 — Card-level eligibility.** `server/services/developmentUnitTypeCards.ts`:
transaction must match listingType (`:139-140`); `availabilityState ===
'available'` only (`:150`) — per `shared/publicDevelopmentSearch.ts:378-415`
that requires known inventory (`totalUnits > 0` and available count
stated) with available > 0, so **stock-unstated unit types produce no
card**; positive transaction-aware price, required (`:151-152`; sale =
`basePriceFrom`, rent = `monthlyRentFrom` at `shared/...:369-375`);
`requirePhoto` accepts unit gallery else development gallery (`:153-157`).
Card `href` is server-built `` `${canonicalRoute}/unit/${id}` `` (`:168`)
→ `/development/:slug/unit/:unitId` (`client/src/App.tsx:503`) →
`DevelopmentUnitDetailPage` → unit-scoped `DevelopmentLeadDialog`
enquiries (`DevelopmentUnitDetailPage.tsx:929,936-937`). Reuse verbatim.

**F9 — Unit-type classification is parent-inferred on the card.**
Card `propertyType` is derived from the parent development type
(land→`plot`, commercial→`commercial`, else `house`)
(`developmentUnitTypeCards.ts:182-187`). The unit row's **own**
`structuralType` is selected (`publicDevelopmentSearchService.ts:445,494`),
carried on `unitType.structuralType` (`developmentUnitTypeCards.ts:225`)
and used for property-type filtering (`:72-77,108-112`), but the client
type omits it (`useTrendingRailQuery.ts:29-42`) and the rail deliberately
does not display it (`HomeTrendingSection.tsx:407-409`). **Do not display
`card.propertyType` for unit cards in the New Developments rail.**

**F10 — Hero divergence + stale-filter risk.** New Developments hero:
separate `developmentPlace` state (`EnhancedHero.tsx:587`), submit requires
its canonical place (`:619-620`), filters are project-search filters
(type residential/mixed-use, status; `:288-317`, commercial/land excluded
by design per `:297-299`). `runSearch` (`:726-737`) also forwards
`filters.priceMin/priceMax`, which the New Developments UI never sets —
but filters are shared across tabs and **never reset on tab switch**
(`selectJourney` `:674-688`), so a Buy price range chosen earlier silently
constrains the developments search. Pre-existing; Phase 1 must at minimum
not inherit hero filters into the rail query, and should flag the hero
carry-over for a founder decision.

**F11 — Preview cannot show the New Developments rail.** The preview
branch (`HomeTrendingSection.tsx:238-286`, `?preview=populated|sparse`,
badged `PreviewDataBadge`, dev-only per `devHomepagePreview.tsx:15-23,79`)
sits **after** the developments early-return (`:196`), and its mocks are
listing-shaped (`devPreviewListings`, no `unitType`). Screenshot-confirmed:
`?intent=developments&preview=populated` renders the same empty box.
Buy/Rent preview is correctly labelled sample data and must never be
presented as live inventory.

**F12 — Handoff tabs are intentional today.** Commercial, Shared Living,
Plots & Land render heading + single handoff link
(`HomeTrendingSection.tsx:133-137,219-234`) and run no query. Shared Living
is explicitly out of scope for this workstream; Commercial is reference
only and must not change.

**F13 — No "View all new homes" destination exists.** Buy/Rent footer uses
`buildTransactionalGeographyHref` (`:296-302,487-494`), whose journey type
is `'buy'|'rent'` only (`client/src/lib/geographySearchHandoff.ts:14,95-99`).
Options (§7): (a) results pages with `listingSource=development` — contracts
already allow it (`shared/buySearchContract.ts:25`,
`shared/rentSearchContract.ts:23`; threading at
`client/src/lib/heroJourneySearch.ts:170-210,235-253`;
`client/src/pages/SearchResults.tsx:226` always requests `unit_type`
shape) — but the landing page is branded Buy/Rent results; (b) a unit/homes
mode on `/new-developments` — today `DevelopmentsDemo.tsx` is project-only
(`searchDevelopments` at `:249`, nested `unitTypes` at `:772`); (c) reuse
the directory URL — conflates homes with projects, against founder
direction. **Founder decision required.**

**F14 — Project discovery is a separate, always-on module.**
`NewDevelopmentsModule` renders below the rail on both views regardless of
tab (`HomeDesktopView.tsx:49`, `HomeMobileView.tsx:49`): `for_sale` only,
no `developmentType` filter (mixed-use included), project cards linking to
`canonicalRoute` (`NewDevelopmentsModule.tsx:49-69`), "View all
developments" → `buildDevelopmentsSearchUrl` (`:87,140`). Keep separate
from the unit rail; watch heading duplication ("New developments" rail vs
"Newly launched developments" module).

**F15 — Older-API fallback needs its own New Developments rule.**
`useTrendingRailQuery.ts:3-7,48,78-123`: on tRPC `BAD_REQUEST` (older API
rejecting `trending`/`requirePhoto`/`developmentResultShape`) the rail
falls back to `listingSource:'manual'` — listings only. That fallback is
wrong for a development-only rail (would show manual homes under a New
Developments heading). Phase 1 must define: development mode + legacy API
⇒ honest empty/handoff state, never manual listings. Session-level legacy
flag (`:48`) means one probe decides for the whole session.

**F16 — Transaction axis is unresolved (key product decision).**
`searchPublicInventory` requires `listingType: sale|rent` (absent ⇒
`'unavailable'` result, `publicSearchService.ts:416-422`) and derives the
development transaction from it (`:199`). The hero New Developments journey
has no sale/rent axis (its search goes to the project directory, which does
filter `for_sale|for_rent` at `DevelopmentsDemo.tsx:231-234`). A mixed
sale+rent rail would need two queries blended client-side — explicitly
against the server contract comment ("the client cannot blend
independently paginated sources", `server/routers.ts:268-270`) — or a
server extension. Sale-only, rent-only, sub-toggle, or server extension:
**founder decision required (§7).**

**F17 — Documentation conflicts.** `docs/product/homepage/trending-properties.md:24`
prescribes whole-development cards under New Developments ("Developments
themselves (one card per development)") — directly contrary to the
founder's updated direction — and `:80` is stale ("shows the 'launching
soon' empty state"; code shows a directory CTA since release). `:40`
per-development cap proposal (≤2/development, ≤4/10) is **not implemented**
(`mixListingsAndUnitTypes`, `developmentUnitTypeCards.ts:244-277`, has no
per-development cap) — resurfaces as a decision for a development-only rail
(one development's house types could fill all 10 slots).
`new-developments-module.md` (project module) remains accurate and unaffected.

**F18 — An existing test asserts the old behaviour.**
`HomeTrendingSection.test.tsx:170-184` asserts New Developments shows no
province pills, runs no query and links to `/new-developments`. The
founder-approved change deliberately replaces this test (§8).

**F19 — Paid-placement architecture must be preserved, not built.**
The rail is the documented future paid-placement surface
(`trending-properties.md:10-15,55`): ~10 cards/province/journey, organic
trending order today (`sortOption:'trending'`; server score in
`propertySearchService`, manual source; development source ordered
`date_desc` under trending at `publicSearchService.ts:212-215`). No
placement/promoted fields exist in the inventory input today
(`server/routers.ts:272-339`). Phase 1 must reuse the same query/ordering
path so future placements slot into one authority; no monetisation work.

**F20 — Province authority is single and canonical.**
Pills are names mapped to canonical province place ids
(`client/src/lib/homeProvinceOptions.ts:14-30`); one session province
drives the whole page (`client/src/lib/useHomeProvince.ts`, sessionStorage
`pl.home.province`, default Gauteng); server resolves province scope
(`publicSearchService.ts:510-511`) and development rollup to member
localities (`publicDevelopmentSearchService.ts:365-378`). Tab switches push
`/?intent=<key>` history entries (`Home.tsx:44-68`,
`publicNavigation.ts:410-415`), so back/forward restores tab + province.
No new province mechanism needed.

**F21 — Companies are already separate.** `/developers` directory and
`/developer/:slug` profiles (`TopDevelopers.tsx:29,153`) and the homepage
Developers section already exist; nothing in this workstream touches them.

## 5. Current architecture and data flow

```
Home.tsx (?intent=<journey>, session province)
└─ HomeSearchProvider (journey = URL intent)          HomeSearchContext.tsx
   ├─ EnhancedHero (tabs, per-journey filters/search)  EnhancedHero.tsx
   └─ HomeTrendingSection (section 2, under hero)
      ├─ buy|rent ── useTrendingRailQuery (blended)
      │     └─ properties.searchPublicInventory ── publicSearchService
      │           ├─ manual listings (propertySearchService, trending score)
      │           └─ development unit types (publicDevelopmentSearchService
      │              → projectPublicDevelopmentFacts → developmentUnitTypeCards)
      │           ⇒ mixed by mixListingsAndUnitTypes (3:1 interleave, capped 10)
      ├─ developments ── EARLY RETURN: browse box → /new-developments
      │     (buildDevelopmentsSearchUrl, province place id)
      ├─ commercial|shared_living|plot_land ── handoff button, no query
      └─ preview states (dev only) — Buy/Rent listing mocks, badged
   └─ NewDevelopmentsModule (section 4, always) ── searchDevelopments (for_sale)
         ⇒ project cards → /development/:slug ; "View all developments" → directory
```

Destinations: unit card → `/development/:slug/unit/:unitId` (enquiry on
that page); project card/module → `/development/:slug`; directory →
`/new-developments` (`DevelopmentsDemo`, project search with
type/status/transaction/price filters); companies → `/developers`,
`/developer/:slug`. Hero New Developments search → directory with
place/type/status/price. Buy/Rent hero search → transactional results
(which themselves already request `unit_type` shape and can filter
`listingSource=development`).

## 6. Components and authorities to reuse (no duplicates)

| Need | Reuse | Reference |
| --- | --- | --- |
| Rail shell, pills, carousel, states | `HomeTrendingSection` existing live path (remove ND early-return only) | `HomeTrendingSection.tsx:313-502` |
| Card | `SimpleHomeListingCard` incl. existing unit branch | `HomeTrendingSection.tsx:391-433` |
| Query | `useTrendingRailQuery` extended with a source/mode option; server needs **no change** | `useTrendingRailQuery.ts:74-89` |
| Inventory authority | `properties.searchPublicInventory` with `{listingSource:'development', developmentResultShape:'unit_type', requirePhoto:true, sortOption:'trending', canonicalPlaceId:<province>}` | `publicSearchService.ts:521-669` (tested `:821`) |
| Province | `ProvincePills` + `homeProvincePlaceId` (already used by ND box) | `ProvincePills.tsx`, `homeProvinceOptions.ts:28` |
| Save heart | `useSavedUnitTypes` device-only (consistent with Buy/Rent today) | `savedUnitTypes.ts:1-10` |
| Preview | `devHomepagePreview` states + badge (extend mocks if founder wants preview coverage) | `devHomepagePreview.tsx:15-23,79` |
| Project module/directory/companies | Unchanged | §4 F14/F21 |

Explicitly **not** to build: a second card component, a second homepage
section for ND homes, a client-side second query blended with listings
for the ND rail, any Commercial change, any migration.

## 7. Product decisions requiring founder approval

1. **Transaction (F16):** for-sale only / for-rent only / both (needs
   sub-toggle UI or server extension — larger scope). _Audit recommendation:
   for-sale for Phase 1 (matches the project module and hero emphasis),
   with the copy saying "for sale" honestly; revisit rent once inventory
   exists. But this is the founder's call._
2. **Mixed-use (F5):** include mixed-use developments' homes in the ND rail
   (requires unit-path developmentType change in `publicSearchService`),
   or residential-only for Phase 1 (zero server change)?
3. **View All New Homes destination (F13):** (a) Buy/Rent results filtered
   `listingSource=development` (exists today; branding tension),
   (b) new homes mode on `/new-developments` (extra Phase 1 scope),
   (c) project directory (not recommended — conflates homes/projects).
   _Recommendation: (a) for Phase 1 with explicit "new homes" copy, (b) as
   follow-up if founder wants a dedicated surface._
4. **Per-development cap (F17):** none (pure server order) vs cap e.g. 2–3
   house types per development within the 10-card rail?
5. **Heading/copy:** "New developments in {province}" + eyebrow retained?
   And how to distinguish from the "Newly launched developments" module
   immediately below (F14)?
6. **Legacy-API behaviour (F15)** and **account-level unit saving**
   (device-only today; migration 0198 noted in `trending-properties.md:34`
   — recommend deferring account sync out of Phase 1).
7. **Hero stale price filters (F10)** and unstable-stock sparsity (F8):
   accept silently-empty provinces where developers haven't stated stock,
   or surface an explanatory empty state pointing to the project directory?

## 8. Minimal recommended implementation scope (Phase 1, pending approval)

Client-only; no server, schema, hero-journey or Commercial changes:

1. `HomeTrendingSection.tsx`: delete the developments early-return; treat
   developments as a rail journey (eyebrow, province-named heading, pills,
   carousel, existing loading/error/empty blocks with ND copy, footer
   link per decision 3). Empty state keeps a secondary action to the
   project directory so project discovery remains one click away.
2. `useTrendingRailQuery.ts`: add mode option; development mode sends
   `listingSource:'development'` + chosen `listingType` (§7.1); legacy
   fallback for development mode shows the ND empty/handoff state, never
   manual listings (F15). Buy/Rent calls unchanged.
3. Preview (optional but recommended): labelled unit-type mocks for the ND
   tab under `?preview=populated|sparse` reusing `SimpleHomeListingCard`
   with badge "New development" and disabled-save toast (F11).
4. Docs: correct `trending-properties.md:24,80` (+ cap/decision records).
5. Tests (§9): replace the F18 test; add ND-mode query, pills, province
   switching, states, residential isolation (client assertion that source
   param is sent; server isolation already contract-tested).

Files likely to change: `client/src/sections/home/HomeTrendingSection.tsx`,
`client/src/sections/home/useTrendingRailQuery.ts`, their tests,
`client/src/pages/home/devHomepagePreviewData.ts` (preview mocks, optional),
`docs/product/homepage/trending-properties.md`. Possibly
`client/src/lib/heroJourneySearch.ts` only if decision 3(a) needs a named
builder.

## 9. Regression and acceptance test plan (mandate G)

Existing coverage relied on: Buy/Rent rail behaviour, pills, province-id
mapping, loading/error/empty, unit card + device-save
(`HomeTrendingSection.test.tsx`, `.deviceSave.test.tsx`,
`useTrendingRailQuery.test.tsx` incl. legacy fallback `:64-115`,
`EnhancedHero.journey-selection.test.tsx:390,469`, server contracts
`publicSearchService.contract.test.ts` incl. `:805,:821`, trending-input
contract, development card data-flow).

Phase 1 acceptance additions:

- ND tab: pills present with selected pressed; heading includes province;
  query sent with `listingSource:'development'`, `unit_type`, province
  place id; **no manual listings possible** (mock-assert source param +
  server contract already proves source isolation).
- Province switching on ND tab re-queries and updates heading/footer;
  tab switching Buy→ND→Rent→ND preserves province and browser history
  (`?intent=` back/forward, `Home.tsx:44-68`).
- States: skeleton → cards (unit mocks/live fixture), error with retry,
  empty with directory secondary action; failed-image cards dropped
  (existing behaviour `:290-293`).
- Unit card: badge "New development", "From" price, details order
  parking→stand→none, href = server unit href, heart device-save with
  toast and no sign-in prompt, no `propertyType` displayed (F9).
- Residential isolation: commercial/mixed-use/land fixtures never render
  (server-side guaranteed per F5/F6; client test asserts request shape).
- Preview isolation: `?preview=populated` ND cards badged, save disabled,
  production build cannot activate preview (`devHomepagePreview.tsx:79`).
- Legacy API: simulated `BAD_REQUEST` on ND mode ⇒ ND empty/handoff, Buy
  mode still falls back to manual as today; session flag not poisoned.
- Desktop + mobile carousel: same `basis-[77%]/[64%]/1/2/1/4`
  (`HomeTrendingSection.tsx:388`), chevrons ≥lg, swipe on touch.
- Buy/Rent regression: blended query unchanged (assert no `listingSource`
  regression), View-all hrefs unchanged, project module and Commercial /
  Shared Living handoffs untouched.
- Performance: ND tab issues exactly one inventory query (React Query key
  per province+mode); no duplicate fetch alongside Buy query; server
  chunk bound 200 developments respected (existing warn flag
  `unitTypeDevelopmentBoundApplied`, `publicSearchService.ts:599-605` —
  confirm acceptable silent truncation or surface in follow-up).
- Paid-placement readiness (F19): ND mode uses same `trending` sort +
  limit-10 path; no placement fields added; ordering authority unchanged.

## 10. Missing connections and defects summary

- **Missing:** ND rail rendering + ND-mode query wiring (F1/F2/F4);
  "View all new homes" destination (F13); ND preview mocks (F11);
  legacy-API ND rule (F15); transaction axis (F16).
- **Defects/risks found:** preview unreachable for ND tab (F11); hero
  hidden price-filter carry-over across tabs (F10); stale/contradictory
  product doc (F17); test enshrining old behaviour (F18); silent
  stock-unstated exclusion may make provinces look empty (F8 — product
  honesty copy decision §7.7).

## 11. Environment limitations and unverified assumptions

- Local backend down and Database Authority refusing access (local `main`
  35 behind `origin/main`, §2): **live eligible inventory per province,
  real photo/price/availability pass rates, and warm-cache behaviour are
  unverified.** Phase 1 verification needs the canonical preview stack
  (frontend + backend + DB Authority on a clean `origin/main` worktree)
  per the Mandate C pattern, or founder-approved local equivalents.
- Screenshots: local dev frontend only; Buy/Rent "live" shots show the
  real error state (API down) and populated shots are labelled preview
  data. Production shopfront (200) serves an API-less build and was not
  used as evidence; production API no-response per D-007.
- Line references verified against `818f94b8` working tree and confirmed
  identical at `origin/main` (`25bb0e68`) for all cited paths.
- Assumption (to confirm at implementation): React Query default
  client caching makes tab flip-back cheap; no `staleTime` is set in
  `useTrendingRailQuery` today — verify against the app query client
  defaults before relying on it.

## Next objective (Phase 0, superseded by Phase 1 below)

Founder review of §7 decisions. On approval, implement §8 in a fresh
task-owned worktree/branch off `origin/main`, verify on the canonical
preview stack, and return for founder preview approval before any
push/PR (Founder Preview Approval rule). **Stop here until then.**

## Verification evidence (this audit)

- `git fetch`; `git log`/`git show 7e230665` (PR #827 merge confirmed);
  `git diff main..origin/main` over mandated paths = empty at both gaps.
- `scripts/databaseAuthorityStatus.ts` refusal captured verbatim (§2).
- Port/process/curl probes: `:5173` 200, `:5000` refused, production
  shopfront 200 / API no-response.
- Playwright captures (desktop/mobile × 5 tabs + 2 preview states) listed
  in §3; screenshots viewed and transcribed above.
- File-by-file reads: all mandate-C components, `publicSearchService`,
  `publicDevelopmentSearchService`, `developmentUnitTypeCards`,
  eligibility, shared projection, routers, URL builders, routes,
  preview machinery, docs under `docs/product/homepage/`, and the test
  suites named in §9.

---

# Phase 1 — Homepage Discovery Alignment (2026-12-15)

_Status: **implemented in `feat/new-developments-discovery-20261215`; founder
preview approval required before merge (Founder Preview Approval rule). Not
merged, not deployed.**_

## Founder-approved decisions implemented

Residential development homes **for sale** only; individual unit types, not
projects, in the section under the hero; commercial/land/mixed-use strictly
excluded; project module/directory unchanged; existing card + carousel +
10-card limit; no per-development cap yet; device-local unit favourite
retained; account saving, monetisation, mixed-use and rental developments
deferred; Shared Living/Commercial/Plots & Land untouched.

## What changed (client only, no backend/migrations)

- `HomeTrendingSection.tsx`: New Developments now renders the Buy/Rent
  discovery shell — "Explore property" eyebrow, "New homes for sale in
  {province}", "Discover brand-new homes in residential developments.",
  province pills, carousel, skeleton/error/empty states. Empty/error copy
  and CTAs point at the project directory (`buildDevelopmentsSearchUrl`)
  and are labelled "Browse developments". Defence-in-depth filter drops
  any non-unit card in this tab. Footer: "View all new homes in
  {province}" → buy results with `listingSource=development` preserved in
  the URL (existing governed buy contract; refresh/filter-safe).
- `useTrendingRailQuery.ts`: new `source: 'development'` mode sends
  `listingSource:'development'` (blended Buy/Rent input byte-identical).
  On a legacy API (tRPC `BAD_REQUEST`) development mode returns
  `legacyUnavailable` — the section shows "New homes are temporarily
  unavailable" + directory link, distinct from both the error state and a
  genuinely empty province; the manual fallback query is disabled in this
  mode and manual listings can never render.
- `EnhancedHero.tsx` (finding F10): New Developments search no longer
  forwards or is blocked by the invisible shared Buy price range; only its
  visible filters (type, status) travel. Buy/Rent behaviour unchanged.
- `devHomepagePreviewData.ts` + section preview branch: `?preview=populated|sparse`
  now renders labelled sample **unit types** for the ND tab through the same
  unit-card rendering (badge "New development", "From" price, development ·
  area, favourite labels); `?preview=empty` shows the ND empty state.
  Preview hearts only toast — no saved records. Production cannot activate
  preview states (unchanged guard).
- `docs/product/homepage/trending-properties.md`: ND row/status/history
  updated to the founder's revised direction.
- Unit classification: display omitted (no `propertyType` on unit cards),
  per F9. Server eligibility, pricing, stock, photo and geography rules
  unchanged (no server files touched).

## Verification evidence

- Focused tests: `HomeTrendingSection`, `HomeTrendingSection.deviceSave`,
  `useTrendingRailQuery`, `EnhancedHero.journey-selection` — **57 passed**,
  incl. new tests: ND shell + development-only query params, View All
  `listingSource=development`+province, manual-card exclusion, legacy
  unavailable (section + hook; manual query never enabled in dev mode),
  ND preview populated/sparse/empty with no localStorage save, hero
  price-filter non-carryover. The obsolete handoff-only test was replaced
  (not deleted coverage).
- Wider run: all `client/src/sections/home/` suites +
  `publicSearchService.contract` + trending-input contract +
  `buySearchContract` — **134 passed**.
- Pre-push gates per `docs/development/pr-validation-before-push.md`:
  `pnpm run lint:tsnocheck-baseline`, `pnpm run lint:check`,
  `pnpm run type-check`, `git diff --check` — results recorded in the PR.
- Screenshots (local Vite `:5178` on this worktree; labelled preview data
  where populated, live shots show the honest local-API-down error state):
  `docs/engineering/assets/new-developments-phase1/` —
  `desktop-nd-preview-populated.png`, `desktop-nd-live.png`,
  `desktop-nd-preview-empty.png`, `desktop-buy-preview-populated.png`
  (Buy unchanged), `mobile-nd-preview-populated.png` (card + facts + peek),
  `mobile-nd-live.png`. DOM checks: 9 province pills and
  "New homes for sale in Gauteng" on desktop+mobile; carousel present in
  populated preview.
- Founder preview: `pnpm exec vite --port 5178` in this worktree →
  `http://localhost:5178/?intent=developments&preview=populated` (also
  `?preview=sparse|empty`; compare `?intent=buy`). Local backend/DB
  Authority remain unavailable (Phase 0 §2), so live-inventory rendering
  is verified by contract tests + preview, **not** claimed live.

## Remaining limitations (by launch priority)

- **P1 — live inventory unverified locally:** backend + Database Authority
  unavailable in this environment (D-007 class); eligible-unit counts per
  province and photo/price pass rates need the canonical preview stack or
  restored production. Server authority itself is unchanged and
  contract-tested in CI.
- **P2 — deferred by founder decision:** rental developments, mixed-use
  inclusion, account-level unit saving (migration 0198 path), dedicated
  new-homes directory mode, per-development caps, paid placements.
- **P3 — follow-ups:** surface `unitTypeDevelopmentBoundApplied`
  truncation honestly if a province exceeds 200 eligible developments;
  hero filter-state sharing beyond price (other invisible filters remain
  journey-scoped by their own composers).

## Next objective

Founder preview inspection + approval, then merge decision. Do not merge
or deploy without explicit founder authorization.

---

# Phase 1 correction — founder visual review (2026-12-15)

_Status: **implemented on PR #829 branch; awaiting founder approval of revised visuals. Not merged/deployed.**_

Founder clarification: consistency = visual framework, not identical card
content. Buy/Rent = individual properties (unit types mixed in, unchanged).
New Developments = **entire residential developments, one card per
development**, from the project-level authority
(`properties.searchDevelopments`: residential, `for_sale`, newest first,
10-card limit). Commercial/land/mixed-use remain excluded server-side; no
backend/migration changes; Newly Launched module unchanged; hero
price-filter fix preserved.

Changes:

- `useDevelopmentRailQuery.ts` (new): project query + `developmentPriceLabel`
  (true range only when bounds differ; single price otherwise) +
  `developmentFactItems` (authoritative bedroom range + developer-stated
  highlights verbatim, deduped/capped; no invented configuration — structural
  type is not exposed by the public developments router, so unstated facts
  are omitted).
- `HomeTrendingSection.tsx`: heading "New developments in {province}",
  subtitle "Explore residential developments and discover your next home.",
  footer "View all developments in {province}" → directory
  (`developmentType=residential&transactionType=for_sale`, province
  preserved; builder gained the optional `transactionType` refinement).
  Project cards link to `canonicalRoute`; heart reuses the existing
  device-local whole-development save (`pl.savedDevelopments.v1`, directory
  behaviour) — no unit-type identity, no new persistence.
  `useTrendingRailQuery` restored byte-identical to `origin/main` (Buy/Rent
  literally untouched; Phase 1 unit-mode code removed).
- `SimpleHomeListingCard.tsx`: additive `titleFirst` + `priceRangeLabel`
  (name primary heading, smaller price line below; facts row wraps for
  project cards only). Defaults render Buy/Rent/unit cards exactly as before.
- Preview: labelled sample **developments** (populated/sparse/empty) with
  configuration-matched imagery (no office imagery for houses); saving
  disabled in preview.

Evidence: focused suites 78 passed (section incl. project shell/query/
ViewAll scope/save-identity/empty/error/preview ×3, device-save, trending
hook, development hook incl. price/facts helpers, card hierarchy, hero incl.
price non-carryover, heroJourneySearch intent round-trip, Home journey).
Screenshots: `docs/engineering/assets/new-developments-correction/`
(desktop + mobile populated preview, desktop live error state, Buy
populated unchanged). Full CI on the correction commit recorded on PR #829.

Limitations unchanged: live inventory unverified locally (no backend/DB
Authority; D-007); rental/mixed-use/account-saving/caps/monetisation deferred.
Next: founder approval of revised visuals, then merge decision.

---

# Phase 1 final refinement — card design (2026-12-15)

_Status: **implemented on PR #829; awaiting founder approval of final preview. Not merged/deployed.**_

Founder-approved final project-card design: classification badge (icon +
stated classification, generic fallback) top-left, name 14px → price range
13px → location, divider, fixed two-row facts (offerings max two named +
"+N more", then overall bedroom range), reserved row space so every card
keeps identical height (verified: facts area 46px on all five preview cards,
desktop + mobile).

Authoritative data notes:

- Offerings derive from eligible units (available + priced) and their own
  `structuralType` values (shared `STRUCTURAL_TYPES` taxonomy; deterministic
  order Apartments → Houses → Townhouses → Duplexes with distinct shared
  icons in `propertyFactIcons`). Cluster homes have no distinct structural
  value and are **not** guessed. Bedroom range derives from the same eligible
  units.
- **API change (flagged):** `structuralType` was already produced by
  `publicDevelopmentSearchService` under `includeUnitSize`, but the public
  `searchDevelopments` router input was strict without the field. Smallest
  coherent fix implemented: one additive optional `includeUnitSize` boolean
  on that procedure (no service change, no migration). Without it, offerings
  could only be inferred from names/highlights, which the mandate forbids.
- Classification badge: exact-match (case-insensitive) against developer-
  stated highlights only (Security/Lifestyle/Eco/Golf/Country estate,
  Residential complex, Retirement village); otherwise generic badge.
- Shared icons extended in `propertyFactIcons.ts`
  (`DEVELOPMENT_OFFERING_ICONS`, `DEVELOPMENT_CLASSIFICATION_ICONS`) for reuse.

Card: additive `titleFirst` typography (14px name / 13px price / 10px badge),
`badgeIcon`, and `factRows` (fixed two-row area, reserved empty rows,
"+N more"). Buy/Rent rendering paths unchanged. Preview now demonstrates
apartment-only, houses-only, apartments+houses, 3+ types (long name), and
missing-information developments with configuration-matched imagery.

Screenshots: `docs/engineering/assets/new-developments-final/` (desktop +
mobile populated preview, Buy populated unchanged). Focused tests incl.
hook helpers, card hierarchy/fact-rows, section badges/offerings/save,
preview scenarios, hero, and the router contract case — see PR #829.
Next: founder approval of final preview, then merge decision.
