# Research & guides (homepage section 11, Mandate C)

Component: `client/src/sections/home/ResearchGuidesSection.tsx` · Area guides: `client/src/lib/cityGuides.ts`

## 1. Why this section exists

**Mandate C (2026-12-13, founder-review candidate):** an editorial module in the Square Yards research pattern — image-led cards with category chips — placed between Market insights and Why Property Listify. It gives the homepage a knowledge surface without inventing a publishing programme: every card links to an existing guide, area page or the insights section itself.

## 2. What it shows

- Eyebrow "Research & guides", heading "Guides and area knowledge".
- Three tabs — Area guides, Buying & renting, Market knowledge — each with three image cards (photo, category chip, title, two-line excerpt, "Read more" cue; the whole card is one link).
- Area-guide cards resolve their hrefs from `CITY_GUIDES` (Johannesburg, Sandton, Cape Town today), so they always point at real guide pages. Buying/renting cards link to the services guides library; market-knowledge cards link to the insights heading on this page, `/new-developments`, and `/south-africa`.
- No figures or statistics are stated in this section — numbers belong to Market insights and its verified data rules.
