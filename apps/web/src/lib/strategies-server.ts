import 'server-only';
import { apiServerFetch } from './api-server';
import type { MapSummary, PlaybookSummary, StrategySummary, TeamSummary } from './api-types';

export interface StrategySpace {
  key: string;
  kind: 'personal' | 'team';
  team: TeamSummary | null;
  canCreate: boolean;
  strategies: StrategySummary[];
  playbooks: PlaybookSummary[];
}

/**
 * Bibliothèque accessible : stratégies personnelles + celles de chaque équipe
 * lisible. L'API applique les droits (brouillons masqués selon le rôle).
 */
export async function loadLibrary(): Promise<{ spaces: StrategySpace[]; maps: MapSummary[] }> {
  const [{ teams }, { strategies: personal }, { maps }, { playbooks: personalPlaybooks }] =
    await Promise.all([
      apiServerFetch<{ teams: TeamSummary[] }>('/api/v1/teams'),
      apiServerFetch<{ strategies: StrategySummary[] }>('/api/v1/users/me/strategies'),
      apiServerFetch<{ maps: MapSummary[] }>('/api/v1/maps'),
      apiServerFetch<{ playbooks: PlaybookSummary[] }>('/api/v1/users/me/playbooks'),
    ]);
  const readable = teams.filter((team) => team.myPermissions.includes('team.strategies.view'));
  const teamLists = await Promise.all(
    readable.map((team) => {
      const base = `/api/v1/teams/${encodeURIComponent(team.slug)}`;
      return Promise.all([
        apiServerFetch<{ strategies: StrategySummary[] }>(`${base}/strategies`),
        apiServerFetch<{ playbooks: PlaybookSummary[] }>(`${base}/playbooks`),
      ]);
    }),
  );
  return {
    maps,
    spaces: [
      {
        key: 'personal',
        kind: 'personal',
        team: null,
        canCreate: true,
        strategies: personal,
        playbooks: personalPlaybooks,
      },
      ...readable.map((team, index) => ({
        key: `team:${team.slug}`,
        kind: 'team' as const,
        team,
        canCreate: team.myPermissions.includes('team.strategies.edit'),
        strategies: teamLists[index]?.[0].strategies ?? [],
        playbooks: teamLists[index]?.[1].playbooks ?? [],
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
