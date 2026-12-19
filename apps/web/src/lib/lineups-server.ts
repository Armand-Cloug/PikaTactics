import 'server-only';
import { idSchema } from '@pika-tactics/validation';
import { notFound } from 'next/navigation';
import { ApiRequestError, apiServerFetch } from './api-server';
import type { LineupDetail, LineupSummary, MapSummary, TeamSummary } from './api-types';

export interface LineupSpaceInfo {
  key: string;
  label: string | null;
  url: string;
  teamSlug: string | null;
  canCreate: boolean;
  /** Publication dans le Community Hub (personnel, ou propriétaire / manager de l'équipe). */
  canShare: boolean;
}

/** Espaces de l'Utility Lab : personnel + chaque équipe lisible (droits appliqués par l'API). */
export async function loadLineupSpaces(): Promise<{
  spaces: LineupSpaceInfo[];
  maps: MapSummary[];
}> {
  const [{ teams }, { maps }] = await Promise.all([
    apiServerFetch<{ teams: TeamSummary[] }>('/api/v1/teams'),
    apiServerFetch<{ maps: MapSummary[] }>('/api/v1/maps'),
  ]);
  return {
    maps,
    spaces: [
      {
        key: 'personal',
        label: null,
        url: '/api/v1/users/me/lineups',
        teamSlug: null,
        canCreate: true,
        canShare: true,
      },
      ...teams
        .filter((team) => team.myPermissions.includes('team.strategies.view'))
        .map((team) => ({
          key: `team:${team.slug}`,
          label: team.name,
          url: `/api/v1/teams/${encodeURIComponent(team.slug)}/lineups`,
          teamSlug: team.slug,
          canCreate: team.myPermissions.includes('team.strategies.edit'),
          canShare: team.myPermissions.includes('team.community.publish'),
        })),
    ],
  };
}

export async function loadLineups(url: string): Promise<LineupSummary[]> {
  return (await apiServerFetch<{ lineups: LineupSummary[] }>(url)).lineups;
}

export async function loadLineup(id: string): Promise<LineupDetail> {
  if (!idSchema.safeParse(id).success) notFound();
  try {
    return await apiServerFetch<LineupDetail>(`/api/v1/lineups/${encodeURIComponent(id)}`);
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 400)) {
      notFound();
    }
    throw error;
  }
}
