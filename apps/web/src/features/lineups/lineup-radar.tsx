'use client';

import { cn } from '@pika-tactics/ui';
import type { MouseEvent } from 'react';
import type { GrenadeType, LineupPoint, MapDetail, MapFloor, MapSummary } from '@/lib/api-types';
import { MapThumbnail } from '../strategies/map-thumbnail';
import { grenadeStyle } from './lineup-meta';

const SIZE = 1024;

/**
 * Radar d'une lineup : position de lancer, point d'impact et trajet tracé en
 * ligne droite. Ce trait relie deux points : ce n'est pas une trajectoire
 * simulée (la légende le dit toujours, ADR 0017).
 */
export function LineupRadar({
  map,
  grenade,
  throwPoint,
  landing,
  floor,
  picking = null,
  onPick,
  labels,
  className,
  compact = false,
}: {
  map: MapSummary | MapDetail;
  grenade: GrenadeType;
  throwPoint: LineupPoint;
  landing: LineupPoint;
  floor: MapFloor;
  picking?: 'throw' | 'landing' | null;
  onPick?: (point: { x: number; y: number }) => void;
  labels: { throw: string; landing: string };
  className?: string;
  /** Vignette : marqueurs plus gros, sans étiquettes. */
  compact?: boolean;
}) {
  const lower = 'lower' in map && floor === 'LOWER' ? map.lower : null;
  const shown = { ...map, background: floor === 'LOWER' ? lower : map.background };
  const style = grenadeStyle(grenade);
  const showThrow = throwPoint.floor === floor;
  const showLanding = landing.floor === floor;
  const scale = compact ? 1.6 : 1;

  function handleClick(event: MouseEvent<SVGSVGElement>) {
    if (!picking || !onPick) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * SIZE;
    const y = ((event.clientY - rect.top) / rect.height) * SIZE;
    onPick({
      x: Math.round(Math.min(SIZE, Math.max(0, x)) * 10) / 10,
      y: Math.round(Math.min(SIZE, Math.max(0, y)) * 10) / 10,
    });
  }

  return (
    <div className={cn('tactical-grid relative aspect-square overflow-hidden bg-bg', className)}>
      <MapThumbnail map={shown} />
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className={cn('absolute inset-0 size-full', picking ? 'cursor-crosshair' : '')}
        onClick={handleClick}
        role="img"
        aria-label={`${labels.throw} → ${labels.landing}`}
      >
        <defs>
          <marker
            id="lineup-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M0,0 L10,5 L0,10 z" fill="#f59e0b" />
          </marker>
        </defs>
        {showThrow && showLanding ? (
          <line
            x1={throwPoint.x}
            y1={throwPoint.y}
            x2={landing.x}
            y2={landing.y}
            stroke="#f59e0b"
            strokeWidth={4 * scale}
            strokeDasharray={`${14 * scale} ${10 * scale}`}
            markerEnd="url(#lineup-arrow)"
            opacity={0.9}
          />
        ) : null}
        {showLanding ? (
          <g>
            <circle
              cx={landing.x}
              cy={landing.y}
              r={style.radius * 1.4 * scale}
              fill={style.fill}
              stroke={style.stroke}
              strokeWidth={4 * scale}
            />
            <text
              x={landing.x}
              y={landing.y}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={22 * scale}
              fontWeight={700}
              fill="#0b0f14"
              stroke={style.stroke}
              strokeWidth={1}
            >
              {style.letter}
            </text>
          </g>
        ) : null}
        {showThrow ? (
          <g>
            <circle
              cx={throwPoint.x}
              cy={throwPoint.y}
              r={14 * scale}
              fill="#0b0f14"
              stroke="#f59e0b"
              strokeWidth={5 * scale}
            />
            <circle cx={throwPoint.x} cy={throwPoint.y} r={5 * scale} fill="#f59e0b" />
          </g>
        ) : null}
        {!compact && showThrow ? (
          <RadarLabel x={throwPoint.x} y={throwPoint.y + 34} text={labels.throw} />
        ) : null}
        {!compact && showLanding ? (
          <RadarLabel x={landing.x} y={landing.y - style.radius * 1.4 - 18} text={labels.landing} />
        ) : null}
      </svg>
    </div>
  );
}

function RadarLabel({ x, y, text }: { x: number; y: number; text: string }) {
  const clampedX = Math.min(SIZE - 90, Math.max(90, x));
  const clampedY = Math.min(SIZE - 16, Math.max(24, y));
  return (
    <text
      x={clampedX}
      y={clampedY}
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={26}
      fontWeight={700}
      fill="#f8fafc"
      stroke="#0b0f14"
      strokeWidth={6}
      paintOrder="stroke"
      style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}
    >
      {text}
    </text>
  );
}
