# Agent Operating Engine — MVP Journey (living report)

_Last updated: 2026-12-12 · Status: **merged to main (PR #817); local acceptance passed; production not deployed**_

This file is the authoritative engineering record for the Agent MVP
workstream. It is synchronized to the founder's Obsidian vault
(`03 - Build and Technical/Engineering Reports/Agent-MVP.md`) by
`scripts/sync-engineering-report.sh`. Update this file at material
milestones; never edit the vault copy independently.

## Objective

A real estate agent can discover Property Listify, register, verify,
complete onboarding, buy R499 Launch Access (90 days, manual EFT today;
Ozow primary once approved), publish listings, and receive/manage enquiries.

## Current state

- **Branch:** `feat/agent-mvp-journey-20261212` (base `cf132d78`), **merged**
  via PR https://github.com/Doscoding187/real_estate_portal/pull/817
  (merge commit `d89b1313`, full CI green). Canonical preview refreshed to
  merged main and verified healthy. Production untouched.
- **Acceptance DB (disposable, preserved):**
  `listify_wt_agent_mvp_20261212_e854b819d17b`, head
  `0218_sl_place_publication_lifecycle.sql`, schema-congruent.
- **Legal:** bundle `property-listify-legal-2026-11-07.1` (founder-approved
  2026-11-07) installed and verified active on the acceptance DB only.
  Production installation remains a separate governed release act.
- **Production:** still unavailable (Azure billing/subscription Disabled,
  D-007). Nothing in this workstream changed production.

## Completed implementation

- Funnel: registration intent preserved through verification (`next`
  carried + validated), role-selection/catalog/capability CTAs land on
  registration, duplicate/unverified recovery, package-selection Exit
  logs out, preparation copy corrected.
- Email: deployed registration fails closed before account creation when
  transactional email is unconfigured (no stranded accounts); honest
  local delivery mode surfaced.
- Commercial authority: single runtime activation policy for all public
  surfaces and agency billing (compile-time flag removed as authority).
- Legacy `subscriptionRouter` fake-success stubs fail closed.
- Onboarding: persisted step restored; unsaved-skip guard; exit warning.
- Directory/microsite: enquiry-eligibility aligned (completeness +
  paid entitlement via one shared loader); microsite exposes
  `acceptingEnquiries`.
- Dashboard: dead Integrations tab removed; account notifications work
  before activation (lead content stays gated server-side).
- Leads: agency-only enquiries now notify agency admins in-transaction
  + agency mailbox email; rent `maxBathrooms` threaded to the engine.
- Database Authority: legal-release operations bound to local roles;
  migration-role legal-table installer grants declared in the account
  plan + `identity:grant-align` for existing worktrees.
- Test harness: ple-reviewer fixture runs as demo-seed (runtime);
  B04 runtime passes Redis URL through; B04 spec aligned to current UI
  (legal checkboxes, notice flow, finance dialog, location combobox,
  lead workspace, expiry semantics).

## Verification evidence (2026-12-12, acceptance DB)

- Search-to-Lead scenario prepare/verify: PASS (discovery, enquiry
  custody, tenant isolation, negative fixtures excluded).
- B04 Playwright (authority wrapper): **2 passed** — full journey
  registration → legal → verify (governed sink) → onboarding → approval
  → invoice → EFT notice → finance approval → 90-day entitlement →
  sale+rental listings → approval/publication → discovery → enquiry →
  lead follow-up → expiry locking; second test: unentitled draft gate +
  cross-account isolation.
- Live API probes: legal endpoint serves approved bundle; register 201
  + duplicate 409; verify redirects to intended `next`; onboarding step
  persists (1→4); agency-only enquiry notifies agency admin.
- Mobile viewports (390×844): acquisition, agent landing, registration render.
- CI-equivalent gates: type-check, lint baseline + check, diff check pass.
  Focused suites: ~380 tests across auth, commercial, leads, profiles,
  dashboard during development. Full PR CI: all checks pass (incl.
  Unit & Integration Tests, 29m27s) after review corrections for
  `emailDelivery` assertions, membership-scoped enquiry eligibility,
  and wizard restore cursor.

## Decisions and boundaries

- Launch Access unchanged: Agent R499 / Agency R999 / Developer R1,499,
  90 days, no auto-renewal, not VAT registered at Nov-2026 approval.
- Refunds per approved Terms (full refund pre-activation by default;
  individual assessment after; no blanket no-refunds).
- Ozow: intended primary channel after merchant approval; requires a
  **new** legal version + approval before go-live. No Ozow code, schema
  migration, or credentials in this candidate.
- October customer-copy draft is historical; November bundle supersedes
  it for legal wording (see clarification in that file).

## Remaining blockers / next objective

- PR #817 merged 2026-12-12; canonical preview runs merged main.
  Next: production recovery workstream (Azure billing, legal
  installation on production targets, Resend config, `PAID_MVP_*`
  arming, real EFT details) — all founder/operator acts, not code.
- Ozow staging integration once merchant approval lands.
- Deferred P2/P3: invoice PDF, file-proof UI (notice-only today),
  browser-recovery media-token expiry, lead-email retry, historical
  router retirement, SEO depth.
