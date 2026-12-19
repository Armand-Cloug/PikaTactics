'use client';

import { cn } from '@pika-tactics/ui';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { MapDetail, MapFloor } from '@/lib/api-types';
import { MapThumbnail } from '../strategies/map-thumbnail';

const SIZE = 1024;

export interface MapZone {
  x: number;
  y: number;
  radius: number;
}

/**
 * Radar d'une question : repère éventuel, point choisi, zones acceptées
 * (après la réponse). Au clavier : flèches pour déplacer le point, par pas de
 * 16 unités (64 avec Maj).
 */
export function MapTarget({
  map,
  floor,
  marker,
  picked,
  zones,
  onPick,
  label,
  correct,
  className,
}: {
  map: MapDetail;
  floor: MapFloor;
  marker: { x: number; y: number } | null;
  picked: { x: number; y: number } | null;
  zones?: readonly MapZone[];
  onPick?: (point: { x: number; y: number }) => void;
  label: string;
  /** Résultat affiché : couleur du point choisi. */
  correct?: boolean | null;
  className?: string;
}) {
  const background = floor === 'LOWER' ? map.lower : map.background;
  const shown = { ...map, background };
  const clamp = (value: number) => Math.round(Math.min(SIZE, Math.max(0, value)) * 10) / 10;

  function handleClick(event: MouseEvent<SVGSVGElement>) {
    if (!onPick) return;
    const rect = event.currentTarget.getBoundingClientRect();
    onPick({
      x: clamp(((event.clientX - rect.left) / rect.width) * SIZE),
      y: clamp(((event.clientY - rect.top) / rect.height) * SIZE),
    });
  }

  function handleKey(event: KeyboardEvent<SVGSVGElement>) {
    if (!onPick) return;
    const step = event.shiftKey ? 64 : 16;
    const base = picked ?? { x: SIZE / 2, y: SIZE / 2 };
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    onPick({ x: clamp(base.x + move[0]), y: clamp(base.y + move[1]) });
  }

  const pickedColor = correct === true ? '#22c55e' : correct === false ? '#ef4444' : '#f59e0b';
  return (
    <div
      className={cn(
        'tactical-grid relative aspect-square overflow-hidden rounded-md border border-line bg-bg',
        className,
      )}
    >
      <MapThumbnail map={shown} />
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className={cn(
          'absolute inset-0 size-full',
          onPick
            ? 'cursor-crosshair focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
            : '',
        )}
        onClick={handleClick}
        onKeyDown={handleKey}
        tabIndex={onPick ? 0 : undefined}
        role={onPick ? 'application' : 'img'}
        aria-label={label}
      >
        {zones?.map((zone, index) => (
          <circle
            key={index}
            cx={zone.x}
            cy={zone.y}
            r={zone.radius}
            fill="rgba(34,197,94,0.18)"
            stroke="#22c55e"
            strokeWidth={4}
            strokeDasharray="12 8"
          />
        ))}
        {marker ? (
          <g>
            <circle
              cx={marker.x}
              cy={marker.y}
              r={22}
              fill="rgba(59,130,246,0.25)"
              stroke="#3b82f6"
              strokeWidth={5}
            />
            <circle cx={marker.x} cy={marker.y} r={6} fill="#3b82f6" />
          </g>
        ) : null}
        {picked ? (
          <g>
            <line
              x1={picked.x - 18}
              y1={picked.y}
              x2={picked.x + 18}
              y2={picked.y}
              stroke={pickedColor}
              strokeWidth={5}
            />
            <line
              x1={picked.x}
              y1={picked.y - 18}
              x2={picked.x}
              y2={picked.y + 18}
              stroke={pickedColor}
              strokeWidth={5}
            />
            <circle
              cx={picked.x}
              cy={picked.y}
              r={10}
              fill="none"
              stroke={pickedColor}
              strokeWidth={4}
            />
          </g>
        ) : null}
      </svg>
    </div>
  );
}
