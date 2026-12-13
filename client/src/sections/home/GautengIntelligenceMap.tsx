import { useState } from 'react';

import {
  GAUTENG_MAP_BOUNDS,
  GAUTENG_MUNICIPALITIES,
  type GautengMunicipality,
} from '@/pages/home/gautengMunicipalities';

/**
 * Interactive Gauteng municipal map (Mandate C geographic intelligence).
 *
 * Real OSM boundary polygons (simplified, ODbL — see gautengMunicipalities.ts),
 * rendered as one SVG. Regions are individually selectable by pointer and
 * keyboard; hover/focus brightens a region, selection fills it in brand blue.
 * This is display geometry only: selection resolves to existing canonical
 * places/guides in the parent, never to coordinates as a search key.
 */

function ringToPath(ring: Array<[number, number]>): string {
  return ring.map(([lon, lat], index) => `${index === 0 ? 'M' : 'L'}${lon},${-lat}`).join(' ') + ' Z';
}

export function GautengIntelligenceMap({
  selectedId,
  onSelect,
  className = '',
  labelledBy,
}: {
  selectedId: string;
  onSelect: (municipality: GautengMunicipality) => void;
  className?: string;
  labelledBy?: string;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [minLon, minLat, maxLon, maxLat] = GAUTENG_MAP_BOUNDS;
  const pad = 0.06;
  const viewBox = `${minLon - pad} ${-(maxLat) - pad} ${maxLon - minLon + pad * 2} ${maxLat - minLat + pad * 2}`;

  return (
    <svg
      viewBox={viewBox}
      className={className}
      role="group"
      aria-labelledby={labelledBy}
      aria-label="Interactive map of Gauteng municipalities"
      preserveAspectRatio="xMidYMid meet"
    >
      {GAUTENG_MUNICIPALITIES.map(municipality => {
        const selected = municipality.id === selectedId;
        const hovered = hoveredId === municipality.id;
        const fill = selected ? '#2774AE' : hovered ? '#a8cdea' : '#d7e7f4';
        return (
          <path
            key={municipality.id}
            d={ringToPath(municipality.ring)}
            fill={fill}
            stroke={selected ? '#ffffff' : '#ffffff'}
            strokeWidth={0.018}
            strokeLinejoin="round"
            tabIndex={0}
            role="button"
            aria-label={`${municipality.name} — ${municipality.classification}`}
            aria-pressed={selected}
            className="cursor-pointer outline-none transition-[fill] duration-150 focus-visible:stroke-[#0f4c81]"
            onClick={() => onSelect(municipality)}
            onMouseEnter={() => setHoveredId(municipality.id)}
            onMouseLeave={() => setHoveredId(null)}
            onFocus={() => setHoveredId(municipality.id)}
            onBlur={() => setHoveredId(null)}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onSelect(municipality);
              }
            }}
          >
            <title>{`${municipality.name} — ${municipality.classification}`}</title>
          </path>
        );
      })}
    </svg>
  );
}
