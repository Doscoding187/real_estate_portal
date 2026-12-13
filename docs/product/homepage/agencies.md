# Agencies (homepage section 7, Mandate C)

Component: `client/src/sections/home/ProfessionalsSection.tsx` (`AgenciesSection`) · Destination: `/agencies`

## 1. Why this section exists

**Mandate C (2026-12-13, founder-review candidate; founder direction: agencies are a distinct client type from estate agents, with their own section):** agency businesses get brand visibility separate from individual practitioners, between Developers and Estate agents.

## 2. What it shows

- Eyebrow "Find an agency", heading "Agencies in {province}", one-line team context.
- **Live state is intentionally honest-empty today:** there is no public homepage agencies feed — the `agency.*` procedures are workspace-scoped, and `/agencies` is an explanatory landing page. The section therefore renders the standard empty state ("Agency profiles will appear here as agencies join Property Listify.") with a "Browse agencies" action to the real destination, rather than inventing agency cards.
- **Integration dependency (recorded, not built here):** a public, eligibility-filtered agencies-for-discovery query (the agency equivalent of `agent.list`'s public directory projection) before live agency brand cards can render. No backend was added under Mandate C.
- **Development preview (`?preview=populated|sparse`):** labelled sample agency cards demonstrate the intended composition. Dev builds only; production builds never render them.

**Mandate C iteration 2 (2026-12-13, founder direction):** agency cards are logo-first — a wide brand tile (logo image when present, initials otherwise) leads the card, followed by location and a stat row (agents, homes for sale, homes to rent) in preview data. Live rendering remains the honest empty state until a public agencies feed exists; the card composition (including stats) is demonstrated only in dev preview states.
