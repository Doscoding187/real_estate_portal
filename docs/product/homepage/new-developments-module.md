# Newly launched developments (homepage section 4, Mandate C)

Component: `client/src/sections/home/NewDevelopmentsModule.tsx` · Server: `properties.searchDevelopments` (`server/routers.ts`) → `publicDevelopmentSearchService`, the same authority as `/new-developments`.

## 1. Why this section exists

**Mandate C (2026-12-13, founder-review candidate):** a compact, tinted promotional module between Market insights and Browse by city/category (position 4), in the Square Yards "Newly launched projects" pattern. It breaks up the repetition of full-sized carousels with smaller horizontal project cards on a distinct light-blue ground, and gives freshly launched projects a merchandising moment without displacing the Developers brand section further down.

## 2. What it shows

- Eyebrow "Newly launched", heading "Newly launched developments", one line of province context. "View all developments" button → the live developments search scoped to the selected province (`buildDevelopmentsSearchUrl`).
- Up to six horizontal cards in a snap-scrolling row: project image (or a building glyph when none), amber ribbon ("Selling now" only when the project status is selling, otherwise "New development"), name, location labels, "From {price}" (or "Price on enquiry" when the server returns no price), bedroom-range line, and an "Explore project" link to the project's own canonical route. The whole card is one link.
- Cards link to real project pages from the public search; nothing is fabricated in live rendering.

## 3. States

1. **Loading:** the panel renders with no cards (the query resolves quickly; no skeleton row today).
2. **Empty:** one honest line — "New projects in {province} will appear here as developers launch them." — plus a "Browse developments" link.
3. **Development preview (`?preview=populated|sparse`):** labelled sample projects ("Preview data" badge) linking to `/new-developments`. Dev builds only; production always queries live data.
