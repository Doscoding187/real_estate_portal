# Agency Discovery Development-Preview Imagery

**Preview-only assets.** Files under `client/preview-assets/agency-discovery/`
are temporary visual-review material for `/agencies?preview=...` in local
development. They are served only by the development-only Vite middleware at
`/preview/agency-discovery/*` and are never copied into production builds.
They are fictional agency/editorial fixtures and must not be treated as live
agency records, real property listings, paid bookings or production customer
content. The preview parser also forces `live` in production builds, so these
branches are unreachable there.

## Original / project assets

- Fictional agency logos under `brands/` are original SVG marks generated for
  this preview. Any resemblance to a real agency is coincidental.
- Portrait, property and city imagery reused from the repository's existing
  preview collections (`/assets/agent-discovery-hero.webp`,
  `/properties/property-detail-preview-v1/*`, and
  `/images/city-guides-v1/cape-town-hero.webp`) is project-supplied preview
  material already present in this repository.

## Unsplash photographs

The following photographs were downloaded from `images.unsplash.com` on
2026-12-17 and are used under the [Unsplash License](https://unsplash.com/license)
(commercial use permitted; attribution recorded for provenance). Source URLs
use the repository's existing attribution convention:
`https://unsplash.com/photos/<photo-id>`.

| Preview usage                                  | Local asset(s)                                               | Unsplash photo id            |
| ---------------------------------------------- | ------------------------------------------------------------ | ---------------------------- |
| Mobile hero property background                | `heroes/agency-mobile-property.webp`                         | `1600585154340-be6161a56a0c` |
| Team editorial hero (right card)               | `heroes/agency-team-editorial.webp`                          | `1573497161161-c3e73707e25c` |
| Team editorial hero (right card)               | `heroes/agency-team-editorial.webp`                          | `1519085360753-af0119f7cbe7` |
| Office portrait hero / signature references    | `heroes/agency-office-portrait.webp`                         | `1590650153855-d9e808231d41` |
| Founder story                                  | `stories/founder-spotlight.webp`                             | `1573497491765-dccce02b29df` |
| Emerging agency story (consultation)           | `stories/emerging-agency.webp`                               | `1573497491208-6b1acb260507` |
| Agency Showcase brand campaign                 | `showcase/brand-campaign.webp`                               | `1557804506-669a67965ba0`    |
| Grow Your Agency panorama                      | `grow/agency-growth.webp`                                    | `1568992687947-868a62a9f521` |
| Northpoint Realty cover                        | `covers/northpoint.webp`                                     | `1600585154340-be6161a56a0c` |
| Urban Nest Properties cover                    | `covers/urban-nest.webp`                                     | `1545324418-cc1a3fa10c00`    |
| Summit Real Estate cover                       | `covers/summit.webp`                                         | `1570129477492-45c003edd2be` |
| Coastal Haven Properties cover                 | `covers/coastal-haven.webp`                                  | `1564013799919-ab600027ffc6` |
| Horizon Commercial cover                       | `covers/horizon-commercial.webp`                             | `1486406146926-c627a92ad1ab` |
| Karoo & Country cover                          | `covers/karoo-country.webp`                                  | `1500382017468-9049fed747ef` |
| Vela New Developments cover / portfolio thumb  | `covers/vela-developments.webp`, `showcase/portfolio-1.webp` | `1600596542815-ffad4c1539a9` |
| Legacy & Co. cover                             | `covers/legacy-co.webp`                                      | `1568605114967-8130f3a36994` |
| Buying intent tile                             | `tiles/buying.webp`                                          | `1560518883-ce09059eeffa`    |
| Selling intent tile                            | `tiles/selling.webp`                                         | `1580587771525-78b9dba3b914` |
| Finding rental intent tile                     | `tiles/finding-rental.webp`                                  | `1560184897-ae75f418493e`    |
| Letting intent tile                            | `tiles/letting.webp`                                         | `1554995207-c18c203602cb`    |
| Commercial intent tile                         | `tiles/commercial.webp`                                      | `1497366811353-6870744d04b2` |
| New developments intent tile / portfolio thumb | `tiles/new-developments.webp`, `showcase/portfolio-2.webp`   | `1613490493576-7fde63acd811` |
| Property portfolio campaign hero               | `showcase/portfolio-main.webp`                               | `1512917774080-9991f1c4c750` |
| Property portfolio campaign thumb              | `showcase/portfolio-2.webp`                                  | `1600047509807-ba8f99d2cdde` |
