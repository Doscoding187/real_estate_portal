# Estate agents (homepage section 8, Mandate C)

Component: `client/src/sections/home/ProfessionalsSection.tsx` (`AgentsSection`) · Server: `agent.list` public directory, the same source as `/agents`.

## 1. Why this section exists

**Mandate C (2026-12-13, founder-review candidate; founder direction: agents and agencies are separate client types and separate sections):** individual property practitioners get their own discovery section between Agencies and Explore by area, so consumers meet the person who will handle their move.

## 2. What it shows

- Eyebrow "Find an estate agent", heading "Estate agents serving {province}" (the shared homepage province), one line of practitioner context.
- Up to four live agent cards from the public directory: photo or initials avatar, name, specialisation (or role), first coverage area, experience chip when known. The whole card links to the agent's public presence (`/agents/{slug}`).
- "Browse all agents" → `/agents` (the full directory, where area-scoped enquiry-eligible agents are resolved server-side).

## 3. States

1. **Loading:** four skeleton cards.
2. **Empty:** "Agent profiles will appear here as estate agents join Property Listify." with a "Browse agents" action. An error is treated as empty for this merchandising row — the directory itself remains reachable.
3. **Development preview (`?preview=populated|sparse`):** labelled sample agents. Dev builds only.

**Mandate C iteration 2 (2026-12-13, founder direction):** agent cards use a large photo tile (80px, rounded) so faces read clearly, with initials fallback. Live data and destinations unchanged.
