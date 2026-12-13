# Property tools & services (homepage section 5, Mandate C)

Component: `client/src/sections/home/ToolsServicesSection.tsx`

## 1. Why this section exists

**Mandate C (2026-12-13, founder-review candidate):** a compact audience-tabbed shortcut module in the Square Yards "Everything you Need at One Place" pattern. It makes the wider ecosystem (search, areas, agents, services, directories) navigable at a glance between Browse by category and Developers, without repeating the full Why Property Listify explanation further down.

## 2. What it shows

- Eyebrow "Tools & services", heading "Everything you need for your property journey", and the Discover · Decide · Do supporting line.
- Three audience tabs — Home seekers, Owners & sellers, Professionals — each showing six icon tiles. A tile is one real link with an icon chip, a label, and a one-line description. Tabs are true 44px targets with `tab`/`tabpanel` roles.
- Every destination is an existing route: buy/rent search, new developments, shared living, area exploration, agent and agency directories, the advertise/set-up journeys, property services and the services guides library. Held journeys keep their existing gates; nothing here claims an unreleased capability is available.
- This section is navigation, not data: it has no loading or empty state.
