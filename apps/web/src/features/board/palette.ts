import type { BoardColor, GrenadeKind, Side } from '@pika-tactics/tactical-engine';

/** Couleurs du tableau (alignées sur packages/ui/src/tokens.css). */
export const BOARD_COLORS: Record<BoardColor, string> = {
  amber: '#f59e0b',
  ct: '#3b82f6',
  t: '#ea8a1e',
  white: '#f1f5f9',
  red: '#ef4444',
  green: '#22c55e',
  violet: '#8b5cf6',
};

export const SIDE_COLORS: Record<Side, string> = { CT: '#3b82f6', T: '#d97706' };

export const SURFACE = {
  bg: '#0b0f14',
  bg2: '#151c25',
  raised: '#1c2632',
  line: '#2a3747',
  lineStrong: '#3a4b60',
  fg: '#f1f5f9',
  fg2: '#94a3b8',
  accent: '#f59e0b',
} as const;

/** Rendu des grenades : couleurs et lettre (l'information n'est jamais portée par la seule couleur). */
export const GRENADE_STYLE: Record<
  GrenadeKind,
  { radius: number; fill: string; stroke: string; letter: string }
> = {
  smoke: { radius: 30, fill: 'rgba(203,213,225,0.38)', stroke: '#cbd5e1', letter: 'S' },
  flash: { radius: 16, fill: 'rgba(255,255,255,0.55)', stroke: '#ffffff', letter: 'F' },
  molotov: { radius: 24, fill: 'rgba(239,68,68,0.32)', stroke: '#f97316', letter: 'M' },
  he: { radius: 18, fill: 'rgba(239,68,68,0.14)', stroke: '#ef4444', letter: 'HE' },
  decoy: { radius: 12, fill: 'rgba(148,163,184,0.2)', stroke: '#94a3b8', letter: 'D' },
};
