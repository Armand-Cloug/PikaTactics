import type { PlatformRole, TeamRole } from './roles';

/**
 * Catalogue des permissions. Source unique partagée par l'API (contrôle),
 * le service collaboratif (contrôle) et le frontend (affichage uniquement).
 *
 * Le frontend n'utilise ces règles que pour masquer des actions : seule
 * l'API fait autorité.
 */
export const PLATFORM_PERMISSIONS = [
  'admin.access',
  'admin.users.read',
  'admin.users.ban',
  'admin.roles.manage',
  'admin.audit.read',
  'admin.referential.manage',
  /** Intégrations externes (Leetify) : état, vérification de clé, purge du cache. */
  'admin.integrations.manage',
  'moderation.reports.manage',
  'moderation.content.manage',
] as const;
export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

export const TEAM_PERMISSIONS = [
  'team.view',
  'team.update',
  'team.delete',
  'team.ownership.transfer',
  'team.members.view',
  'team.members.manage',
  'team.invitations.manage',
  'team.rosters.manage',
  'team.strategies.view',
  'team.strategies.edit',
  'team.strategies.publish',
  'team.training.manage',
  'team.matches.manage',
  /** Publier dans la communauté et gérer les publications de l'équipe (ADR 0021). */
  'team.community.publish',
] as const;
export type TeamPermission = (typeof TEAM_PERMISSIONS)[number];

const PLATFORM_MATRIX: Record<PlatformRole, readonly PlatformPermission[]> = {
  USER: [],
  MODERATOR: ['admin.access', 'moderation.reports.manage', 'moderation.content.manage'],
  ADMIN: PLATFORM_PERMISSIONS,
};

const VIEW: readonly TeamPermission[] = ['team.view', 'team.members.view', 'team.strategies.view'];
const STAFF: readonly TeamPermission[] = [
  ...VIEW,
  'team.strategies.edit',
  'team.strategies.publish',
  'team.training.manage',
  'team.matches.manage',
];

const TEAM_MATRIX: Record<TeamRole, readonly TeamPermission[]> = {
  OWNER: TEAM_PERMISSIONS,
  MANAGER: [
    ...STAFF,
    'team.update',
    'team.members.manage',
    'team.invitations.manage',
    'team.rosters.manage',
    'team.community.publish',
  ],
  COACH: [...STAFF, 'team.rosters.manage'],
  ANALYST: [...VIEW, 'team.strategies.edit'],
  IGL: [...VIEW, 'team.strategies.edit', 'team.strategies.publish'],
  PLAYER: VIEW,
  SUBSTITUTE: VIEW,
};

export function platformRoleHas(role: PlatformRole, permission: PlatformPermission): boolean {
  return PLATFORM_MATRIX[role].includes(permission);
}

export function platformPermissionsFor(role: PlatformRole): PlatformPermission[] {
  return [...PLATFORM_MATRIX[role]];
}

export function teamRoleHas(role: TeamRole, permission: TeamPermission): boolean {
  return TEAM_MATRIX[role].includes(permission);
}

export function teamPermissionsFor(role: TeamRole): TeamPermission[] {
  return [...TEAM_MATRIX[role]];
}

/**
 * Un membre ne peut attribuer que des rôles strictement inférieurs au sien,
 * et seul l'OWNER peut transférer la propriété (route dédiée).
 */
const TEAM_ROLE_RANK: Record<TeamRole, number> = {
  OWNER: 100,
  MANAGER: 80,
  COACH: 60,
  ANALYST: 40,
  IGL: 40,
  PLAYER: 20,
  SUBSTITUTE: 10,
};

export function canAssignTeamRole(actor: TeamRole, target: TeamRole): boolean {
  if (target === 'OWNER') return false;
  return (
    teamRoleHas(actor, 'team.members.manage') && TEAM_ROLE_RANK[actor] > TEAM_ROLE_RANK[target]
  );
}

/**
 * Gérer un membre (changer son rôle, le retirer) : permission de gestion des
 * membres et rang strictement supérieur au sien. Le propriétaire n'est jamais
 * géré ainsi (transfert de propriété dédié).
 */
export function canManageMember(actor: TeamRole, target: TeamRole): boolean {
  if (target === 'OWNER') return false;
  return (
    teamRoleHas(actor, 'team.members.manage') && TEAM_ROLE_RANK[actor] > TEAM_ROLE_RANK[target]
  );
}
