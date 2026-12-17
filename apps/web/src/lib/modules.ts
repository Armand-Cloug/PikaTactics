import type { PlatformPermission } from '@pika-tactics/types';

/**
 * Registre des modules de navigation. `availableIn` = version de livraison
 * prévue : un module non livré est affiché comme tel, sans lien ni page.
 */
export type ModuleKey =
  | 'dashboard'
  | 'tacticalBoard'
  | 'playbook'
  | 'utilityLab'
  | 'economy'
  | 'analytics'
  | 'teams'
  | 'training'
  | 'matches'
  | 'community'
  | 'academy'
  | 'admin';

export type ModuleGroup = 'workspace' | 'team' | 'progress' | 'community' | 'platform';

export interface ModuleDefinition {
  key: ModuleKey;
  group: ModuleGroup;
  icon: string;
  href?: string;
  /** Version de livraison prévue ; absent = disponible. */
  plannedFor?: string;
  requires?: PlatformPermission;
}

export const MODULES: readonly ModuleDefinition[] = [
  { key: 'dashboard', group: 'workspace', icon: 'layout-dashboard', href: '/dashboard' },
  { key: 'tacticalBoard', group: 'workspace', icon: 'map', plannedFor: 'v0.2' },
  { key: 'playbook', group: 'workspace', icon: 'book-open', plannedFor: 'v0.2' },
  { key: 'utilityLab', group: 'workspace', icon: 'flame', plannedFor: 'v0.5' },
  { key: 'economy', group: 'workspace', icon: 'coins', plannedFor: 'v0.6' },
  { key: 'teams', group: 'team', icon: 'users', href: '/teams' },
  { key: 'training', group: 'team', icon: 'calendar-check', plannedFor: 'v0.8' },
  { key: 'matches', group: 'team', icon: 'swords', plannedFor: 'v0.8' },
  { key: 'analytics', group: 'progress', icon: 'chart-line', plannedFor: 'v0.7' },
  { key: 'academy', group: 'progress', icon: 'graduation-cap', plannedFor: 'v0.9' },
  { key: 'community', group: 'community', icon: 'globe', plannedFor: 'v0.9' },
  { key: 'admin', group: 'platform', icon: 'shield', href: '/admin', requires: 'admin.access' },
];

export const MODULE_GROUPS: readonly ModuleGroup[] = [
  'workspace',
  'team',
  'progress',
  'community',
  'platform',
];

export function visibleModules(permissions: readonly PlatformPermission[]): ModuleDefinition[] {
  return MODULES.filter((module) => !module.requires || permissions.includes(module.requires));
}
