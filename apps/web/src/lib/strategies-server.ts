import 'server-only';
import { apiServerFetch } from './api-server';
import type { MapSummary, StrategySummary, TeamSummary } from './api-types';

export interface StrategySpace {
  key: string;
  kind: 'personal' | 'team';
  team: TeamSummary | null;
  canCreate: boolean;
  strategies: StrategySummary[];
}

/**
 * Bibliothèque accessible : stratégies personnelles + celles de chaque équipe
 * lisible. L'API applique les droits (brouillons masqués selon le rôle).
 */
export async function loadLibrary(): Promise<{ spaces: StrategySpace[]; maps: MapSummary[] }> {
  const [{ teams }, { strategies: personal }, { maps }] = await Promise.all([
    apiServerFetch<{ teams: TeamSummary[] }>('/api/v1/teams'),
    apiServerFetch<{ strategies: StrategySummary[] }>('/api/v1/users/me/strategies'),
    apiServerFetch<{ maps: MapSummary[] }>('/api/v1/maps'),
  ]);
  const readable = teams.filter((team) => team.myPermissions.includes('team.strategies.view'));
  const teamLists = await Promise.all(
    readable.map((team) =>
      apiServerFetch<{ strategies: StrategySummary[] }>(
        `/api/v1/teams/${encodeURIComponent(team.slug)}/strategies`,
      ),
    ),
  );
  return {
    maps,
    spaces: [
      { key: 'personal', kind: 'personal', team: null, canCreate: true, strategies: personal },
      ...readable.map((team, index) => ({
        key: `team:${team.slug}`,
        kind: 'team' as const,
        team,
        canCreate: team.myPermissions.includes('team.strategies.edit'),
        strategies: teamLists[index]?.strategies ?? [],
      })),
    ],
  };
}

export function recentStrategies(spaces: StrategySpace[], limit: number): StrategySummary[] {
  return spaces
    .flatMap((space) => space.strategies)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, limit);
}
