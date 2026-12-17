import { MAPS, type MapDefinition } from '@pika-tactics/cs2-data';
import type { MapSummary } from '@/lib/api-types';

const ZONE_COLORS: Record<MapDefinition['zones'][number]['type'], string> = {
  bombsite: 'rgba(245,158,11,0.35)',
  'ct-spawn': 'rgba(59,130,246,0.35)',
  't-spawn': 'rgba(217,119,6,0.35)',
  area: 'rgba(148,163,184,0.12)',
};

const points = (polygon: readonly (readonly [number, number])[]) =>
  polygon.map(([x, y]) => `${x},${y}`).join(' ');

/** Vignette : radar importé, ou dessin vectoriel d'une carte intégrée. */
export function MapThumbnail({ map }: { map: MapSummary }) {
  if (map.background) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={map.background.url}
        alt=""
        width={map.background.width}
        height={map.background.height}
        loading="lazy"
        className="size-full object-contain"
      />
    );
  }
  const definition = MAPS.find((candidate) => candidate.id === map.slug);
  if (!definition) return null;
  return (
    <svg viewBox="0 0 1024 1024" className="size-full" aria-hidden>
      <polygon
        points={points(definition.outline)}
        fill="#151c25"
        stroke="#3a4b60"
        strokeWidth={6}
      />
      {definition.callouts.map((callout) => (
        <polygon
          key={callout.id}
          points={points(callout.polygon)}
          fill="#1c2632"
          stroke="#2a3747"
          strokeWidth={4}
        />
      ))}
      {definition.zones.map((zone) => (
        <polygon key={zone.id} points={points(zone.polygon)} fill={ZONE_COLORS[zone.type]} />
      ))}
    </svg>
  );
}
