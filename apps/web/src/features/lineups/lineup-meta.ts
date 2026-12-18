import type { GrenadeKind, MapLevel } from '@pika-tactics/tactical-engine';
import type { GrenadeType, LineupSummary, MapFloor } from '@/lib/api-types';
import { GRENADE_STYLE } from '../board/palette';

export const GRENADE_TYPES: readonly GrenadeType[] = [
  'SMOKE',
  'FLASH',
  'HE',
  'MOLOTOV',
  'INCENDIARY',
  'DECOY',
];

/** Grenade du Tactical Board correspondant au type de lineup (feu = molotov). */
export const BOARD_KIND: Record<GrenadeType, GrenadeKind> = {
  SMOKE: 'smoke',
  FLASH: 'flash',
  HE: 'he',
  MOLOTOV: 'molotov',
  INCENDIARY: 'molotov',
  DECOY: 'decoy',
};

export function grenadeStyle(type: GrenadeType) {
  return GRENADE_STYLE[BOARD_KIND[type]];
}

export const floorToLevel = (floor: MapFloor): MapLevel => (floor === 'LOWER' ? 'lower' : 'main');
export const levelToFloor = (level: MapLevel): MapFloor => (level === 'lower' ? 'LOWER' : 'MAIN');

/** État de vérification affiché : « ne fonctionne plus » > « à revérifier » > déclaré. */
export type EffectiveVerification = 'UNVERIFIED' | 'VERIFIED' | 'BROKEN' | 'OUTDATED';

export function effectiveVerification(lineup: LineupSummary): EffectiveVerification {
  if (lineup.verification.status === 'BROKEN') return 'BROKEN';
  if (lineup.verification.outdated) return 'OUTDATED';
  return lineup.verification.status;
}

export const VERIFICATION_TONE: Record<
  EffectiveVerification,
  'success' | 'accent' | 'danger' | 'neutral'
> = {
  VERIFIED: 'success',
  OUTDATED: 'accent',
  BROKEN: 'danger',
  UNVERIFIED: 'neutral',
};
