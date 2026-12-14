# Hero and journey tabs (homepage section 1)

Component: `client/src/components/EnhancedHero.tsx` · Tab rules: `client/src/lib/publicNavigation.ts` · Journey pages: `client/src/pages/JourneyComingSoonPage.tsx`, `client/src/pages/JourneyHeldPage.tsx`

## 1. Why this section exists

The first thing a visitor meets: what are you looking for, and where. One tab per journey, each changing the search wording and filters, so the visitor never has to guess where a section lives.

## 2. What it shows

Seven tabs on every build, in this order: **Buy · Rent · New Developments · Shared Living · Commercial · Plots & Land · Find an Agent**. Each tab changes the placeholder, the filters and where the search goes. Find an Agent goes straight to `/agents`.

| Tab                                     | Search goes to                                                                                                                                                                                                                                  |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Buy, Rent                               | the property search results                                                                                                                                                                                                                     |
| New Developments                        | `/new-developments` (public; empty state until developments are listed)                                                                                                                                                                         |
| Shared Living, Commercial, Plots & Land | their own page (`/shared-living`, `/commercial`, `/plots-and-land`), search kept in the web address. Today each shows the designed empty state ("No shared living rooms are listed yet." and so on) with "Contact us" and a link to home search |
| Find an Agent                           | `/agents`                                                                                                                                                                                                                                       |

## 3. States

- On a phone the seven tabs sit in one row that scrolls sideways. A soft fade at the edge shows that more tabs exist, and the chosen tab scrolls into view. Tabs are at least 44 px tall.
- A tab for a journey with nothing listed still works: the visitor reaches a page with an honest empty state, never an error and never a dead end.

## 4. Rules

- **Tab-only switch.** Showing a tab does not release the journey in the menu or footer. The hero uses `isHomepageHeroTabVisible` / `isHomepageHeroTabEnabled`; the menu and footer use `isPublicHeroJourneyReleased`. `LAUNCH_HELD_JOURNEYS` (Shared Living, Commercial, Plots & Land) still keeps those three out of the menu and footer.
- **New Developments is public** (removed from `LAUNCH_HELD_JOURNEYS`, added to the hosted baseline). Nothing is seeded; every place that lists developments shows its empty state.
- Pages for held journeys are built by `JourneyComingSoonPage` (add an entry to `COMING_SOON_JOURNEYS` to reuse it). They are not indexed by search engines while there is no inventory. Detail addresses (`/shared-living/:slug`, `/commercial/:slug`, `/land/:slug`) show a plain not-found state with a link back.
- Plots & Land stays switched off as a product (`shared/landLaunchPolicy.ts` is unchanged); only its page wording changed.
- Plain language in all visible text.

## 5. Current implementation status (2026-11-12)

| Rule                                                                 | Status                                             |
| -------------------------------------------------------------------- | -------------------------------------------------- |
| Seven tabs on hosted builds                                          | Built                                              |
| Empty-state pages for the three held journeys                        | Built (hosted builds; Plots & Land on every build) |
| Mobile fade and scroll-into-view                                     | Built                                              |
| New Developments search wording ("Project Place", "approved Places") | Not changed; shared with other pages               |

## 6. History

- **2026-11-12 (card 49):** owner decided all seven tabs show on hosted builds, New Developments becomes public, and the three other journeys get empty-state pages instead of "This section is not available yet".

**Mandate C update (2026-12-13, founder-review candidate, not yet approved for integration):** headline is now "South Africa's smart property platform" with ecosystem supporting copy ("Discover homes, new developments and areas. Decide with trusted agents, developers and market insight — all in one connected property ecosystem."). Journey tabs are true 44px targets (`min-h-[44px]`; rem-based `min-h-11` renders ~39px under the clamped root font size). A helper line ("Start typing, then choose a suggestion to search.") appears when a journey is selected but no place is chosen yet, so the disabled Search button no longer reads as broken. Journey destinations, URL building and Place authority are unchanged.

**Mandate C iteration 2 (2026-12-13, founder direction):** supporting copy is now "Empowering every property journey, connecting people/properties/professionals/services in one ecosystem" with the final word rolling between the four ecosystem nouns in brand colours (soft rise/fade loop, sr-only full list, static under reduced motion). This replaces the iteration-1 Discover/Decide sentence. Headline unchanged.

**Mandate C iteration 3 (2026-12-13, founder direction):** supporting copy is now "Connecting people, properties, professionals and services in one ecosystem — empowering every property journey." The rolling word cycles people → properties → professionals → services inside that sentence (brand colours, grid-stacked so the line never jumps, sr-only full list, static under reduced motion). This broader ecosystem positioning (consumers, owners, agents, agencies, developers, service providers, financial institutions) matches the company philosophy Discover · Decide · Do and promise Connect · Operate · Grow, without narrowing the product to buying and renting or promising unsupported services.

**Mandate C iteration 3 (2026-12-13, founder direction):** supporting copy reordered to "Connecting people, properties, professionals and services in one ecosystem — empowering every property journey." The rolls word now sits inside "Connecting ...", cycling the same four nouns.

**Mandate C iteration 3 refinement (2026-12-13):** the slot reserves the longest word's width with every word left-aligned from a fixed start point (stationary halo dot, small gap after "connecting"), words revolving upward cylinder-style with no layout shift and no trailing full stop, so shorter words never appear centred in the slot.
