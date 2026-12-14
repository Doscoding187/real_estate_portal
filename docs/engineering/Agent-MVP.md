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

## 2026-12-14 — EFT review integrity (local candidate only)

**Unmerged, no PR or deployment.** Branch `fix/agent-eft-20261214`, source
`9f88e6f4` on fetched origin/main `b53f8e99`. Preserve R499 / 90 days
and the existing finance gate. Prevent a payment review from leaving an
agent with no balance to pay and no active term.

- P1 reproduced in mocked service review. A partial decision could accept
  the entire balance. Reject it before verification so finance can approve
  the correct amount explicitly. Genuine short payments stay partial.
- P1 reused non-notice payment references could change before failed review.
  Write the explicit reference with verification under the existing lock.
  An idempotent review result now signals conflict to the recording caller
  without logging another receipt. Invalid calendar dates fail validation.
- Verified 53 tests across recordLaunchPaymentByReference, locationBillboardBilling
  and billing.provider-independent.contract on the updated base. Mocked
  storage and simulated replay only. No live mail, settlement, SQL changes,
  migration or seed. Database Authority status reported disposable-worktree,
  application not-ready. Authority review was performed after initial edits.
- Next prove two reviewers, partial then exact remainder, notice/reference
  races, rollback and one entitlement against authorized isolated data.
  The recording audit still follows the review transaction. Do not infer
  exactly-once processing for separate deposits. No pricing decision needed.
  D-007 and operator approvals still apply.
- Static checks passed: pnpm run lint:tsnocheck-baseline, pnpm run lint:check
  (warnings, initiated before origin advanced), final changed-file ESLint,
  pnpm run type-check and git diff --check. Repeat full lint on a stable
  candidate before push. No browser or database integration suite run.

## 2026-12-14 — Payment to productive workspace, verification candidate

Branch `fix/agent-eft-20261214`, origin/main 818f94b8 incorporated by
9509e0b8. Local only, no push, PR, integration or deploy. This supersedes
the earlier post-transaction receipt limitation. Database Authority consumer
review, status, service check and identity plan preceded edits. Exact owned
disposable target listify_wt_agent_eft_20261214_7e129db35edf on 3307,
service available, application not ready. No provisioning or data change.

- 032df1ed writes the by-reference recording audit inside locked settlement,
  using the reviewer and confirmed date. Keeps preparation separate. Mocked
  receipt failure propagates. Separate deposits still need reconciliation.
- 2267677d corrects the shared package and dialog payment panel. A R100
  credit leaves R399 payable even after reissue. Withhold transfer instructions
  on inconsistent amounts. Ten new client cases failed before correction.
- Candidate 2267677d passed pnpm run lint:tsnocheck-baseline, pnpm run
  type-check, pnpm run lint:check (warnings), git diff --check origin/main HEAD.
  Sequential rerun after interrupted checks. Vitest client PlanGateDialog and
  AgentPackageSelection 57 passed. Server recordLaunchPaymentByReference,
  locationBillboardBilling, billing.provider-independent.contract and S4
  55 passed, 22 DB cases skipped. Chromium isolated sample panel at 390 and
  1280 px showed the balance or blocked state without horizontal overflow.
  No complete browser journey, real bank or provider verification.
- Pending Edward via Chief of Staff: worktree creation, both local identity
  phases and grants, reviewed fresh migrations through 0218, synthetic legal,
  account and billing fixtures with scoped cleanup. No shared target.
  After authority verification run pnpm test:authority -- --config
  vitest.server.config.ts server/__tests__/commercial-launch-access-s4.integration.test.ts
  -t "agent EFT reconciliation" and require execution, not skip. Prove late
  rollback, one receipt per deposit, winning reviewer and a single 90-day
  term under competing approvals. Founder payment UI review before push.
  Recheck integrated B04 after clearance. D-007 still blocks live release.
