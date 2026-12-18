import { describe, expect, it } from 'vitest';
import {
  canAssignTeamRole,
  canManageMember,
  platformRoleHas,
  TEAM_PERMISSIONS,
  teamPermissionsFor,
  teamRoleHas,
} from './permissions';
import { TEAM_ROLES } from './roles';

describe('permissions de plateforme', () => {
  it('un utilisateur standard n’a aucune permission d’administration', () => {
    expect(platformRoleHas('USER', 'admin.access')).toBe(false);
    expect(platformRoleHas('USER', 'admin.users.read')).toBe(false);
  });
  it('un modérateur accède à la modération mais pas aux rôles', () => {
    expect(platformRoleHas('MODERATOR', 'moderation.reports.manage')).toBe(true);
    expect(platformRoleHas('MODERATOR', 'admin.roles.manage')).toBe(false);
    expect(platformRoleHas('MODERATOR', 'admin.users.ban')).toBe(false);
  });
  it('un administrateur possède toutes les permissions', () => {
    expect(platformRoleHas('ADMIN', 'admin.roles.manage')).toBe(true);
  });
});

describe('permissions d’équipe', () => {
  it('seul l’OWNER peut supprimer l’équipe ou transférer la propriété', () => {
    for (const role of TEAM_ROLES) {
      expect(teamRoleHas(role, 'team.delete')).toBe(role === 'OWNER');
      expect(teamRoleHas(role, 'team.ownership.transfer')).toBe(role === 'OWNER');
    }
  });
  it('l’OWNER possède l’ensemble du catalogue', () => {
    expect(teamPermissionsFor('OWNER').sort()).toEqual([...TEAM_PERMISSIONS].sort());
  });
  it('tout membre peut consulter l’équipe et ses stratégies', () => {
    for (const role of TEAM_ROLES) {
      expect(teamRoleHas(role, 'team.view')).toBe(true);
      expect(teamRoleHas(role, 'team.strategies.view')).toBe(true);
    }
  });
  it('joueurs et remplaçants ne modifient ni l’équipe ni les membres', () => {
    for (const role of ['PLAYER', 'SUBSTITUTE'] as const) {
      expect(teamRoleHas(role, 'team.update')).toBe(false);
      expect(teamRoleHas(role, 'team.members.manage')).toBe(false);
      expect(teamRoleHas(role, 'team.strategies.edit')).toBe(false);
    }
  });
});

describe('attribution de rôles', () => {
  it('interdit d’attribuer OWNER et les rôles supérieurs ou égaux', () => {
    expect(canAssignTeamRole('OWNER', 'OWNER')).toBe(false);
    expect(canAssignTeamRole('MANAGER', 'MANAGER')).toBe(false);
    expect(canAssignTeamRole('MANAGER', 'COACH')).toBe(true);
    expect(canAssignTeamRole('OWNER', 'MANAGER')).toBe(true);
    expect(canAssignTeamRole('COACH', 'PLAYER')).toBe(false);
  });

  it('gestion d’un membre : rang strictement supérieur, jamais le propriétaire', () => {
    expect(canManageMember('OWNER', 'MANAGER')).toBe(true);
    expect(canManageMember('MANAGER', 'COACH')).toBe(true);
    expect(canManageMember('MANAGER', 'MANAGER')).toBe(false);
    expect(canManageMember('COACH', 'PLAYER')).toBe(false);
    expect(canManageMember('OWNER', 'OWNER')).toBe(false);
  });
});
