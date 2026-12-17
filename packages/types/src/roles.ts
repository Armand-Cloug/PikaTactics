/**
 * Rôles d'autorisation.
 *
 * Deux niveaux indépendants :
 * - rôle de plateforme (global) : USER, MODERATOR, ADMIN ;
 * - rôle d'équipe (par appartenance) : OWNER → SUBSTITUTE.
 *
 * Les rôles in-game (IGL, Entry, AWPer…) sont des informations tactiques,
 * jamais des rôles d'autorisation. Ils sont définis dans `IN_GAME_ROLES`.
 */
export const PLATFORM_ROLES = ['USER', 'MODERATOR', 'ADMIN'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const TEAM_ROLES = [
  'OWNER',
  'MANAGER',
  'COACH',
  'ANALYST',
  'IGL',
  'PLAYER',
  'SUBSTITUTE',
] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

export const IN_GAME_ROLES = [
  'IGL',
  'ENTRY',
  'AWPER',
  'SUPPORT',
  'LURKER',
  'ANCHOR',
  'FLEX',
] as const;
export type InGameRole = (typeof IN_GAME_ROLES)[number];

export const SIDES = ['T', 'CT'] as const;
export type Side = (typeof SIDES)[number];
