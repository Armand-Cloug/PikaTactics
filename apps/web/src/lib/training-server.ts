import 'server-only';
import { idSchema } from '@pika-tactics/validation';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { ApiRequestError, apiServerFetch } from './api-server';
import type {
  AgendaEvent,
  EconomyScenarioSummary,
  LineupSummary,
  MapSummary,
  MatchDetail,
  MatchSummary,
  MemberProgress,
  ObjectiveDetail,
  ObjectiveView,
  PlaybookSummary,
  RosterView,
  StrategySummary,
  TeamMemberView,
  TeamProgress,
  TeamSummary,
  TrainingExerciseView,
  TrainingSessionDetail,
  TrainingSessionSummary,
} from './api-types';

/** Équipe vue du Training & Match Center : droits reflétés (appliqués par l'API). */
export interface EventTeam {
  slug: string;
  name: string;
  tag: string | null;
  canManageTraining: boolean;
  canManageMatches: boolean;
  /** Publication d'exercices dans le Community Hub (propriétaire, manager). */
  canShare: boolean;
}

const team = (slug: string) => `/api/v1/teams/${encodeURIComponent(slug)}`;

/** Chargements dédupliqués par requête (métadonnées et page partagent le résultat). */
export const loadEventTeams = cache(async (): Promise<EventTeam[]> => {
  const { teams } = await apiServerFetch<{ teams: TeamSummary[] }>('/api/v1/teams');
  return teams.map((entry) => ({
    slug: entry.slug,
    name: entry.name,
    tag: entry.tag,
    canManageTraining: entry.myPermissions.includes('team.training.manage'),
    canShare: entry.myPermissions.includes('team.community.publish'),
    canManageMatches: entry.myPermissions.includes('team.matches.manage'),
  }));
});

/** Équipe choisie par `?team=` parmi celles de l'utilisateur, sinon la première. */
export function pickTeam(teams: EventTeam[], requested: unknown): EventTeam | null {
  return (
    (typeof requested === 'string' && teams.find((entry) => entry.slug === requested)) ||
    teams[0] ||
    null
  );
}

export async function loadAgenda(from: Date, to: Date, teamSlug?: string): Promise<AgendaEvent[]> {
  const query = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
  if (teamSlug) query.set('team', teamSlug);
  return (await apiServerFetch<{ events: AgendaEvent[] }>(`/api/v1/users/me/agenda?${query}`))
    .events;
}

async function orNotFound<T>(id: string, load: () => Promise<T>): Promise<T> {
  if (!idSchema.safeParse(id).success) notFound();
  try {
    return await load();
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 400)) {
      notFound();
    }
    throw error;
  }
}

export const loadSession = cache((id: string): Promise<TrainingSessionDetail> =>
  orNotFound(id, () =>
    apiServerFetch<TrainingSessionDetail>(`/api/v1/training-sessions/${encodeURIComponent(id)}`),
  ),
);

export const loadMatch = cache((id: string): Promise<MatchDetail> =>
  orNotFound(id, () => apiServerFetch<MatchDetail>(`/api/v1/matches/${encodeURIComponent(id)}`)),
);

export function loadObjective(slug: string, id: string): Promise<ObjectiveDetail> {
  return orNotFound(id, () =>
    apiServerFetch<ObjectiveDetail>(`${team(slug)}/objectives/${encodeURIComponent(id)}`),
  );
}

export async function loadSessions(
  slug: string,
  query: { from?: string; to?: string; limit?: number } = {},
): Promise<TrainingSessionSummary[]> {
  const params = new URLSearchParams();
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  params.set('limit', String(query.limit ?? 50));
  return (
    await apiServerFetch<{ sessions: TrainingSessionSummary[] }>(
      `${team(slug)}/training-sessions?${params}`,
    )
  ).sessions;
}

export async function loadMatches(
  slug: string,
  query: { from?: string; to?: string; limit?: number } = {},
): Promise<MatchSummary[]> {
  const params = new URLSearchParams();
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  params.set('limit', String(query.limit ?? 50));
  return (await apiServerFetch<{ matches: MatchSummary[] }>(`${team(slug)}/matches?${params}`))
    .matches;
}

export async function loadMembers(slug: string): Promise<TeamMemberView[]> {
  return (await apiServerFetch<{ members: TeamMemberView[] }>(`${team(slug)}/members`)).members;
}

export async function loadRosters(slug: string): Promise<RosterView[]> {
  return (await apiServerFetch<{ rosters: RosterView[] }>(`${team(slug)}/rosters`)).rosters;
}

export async function loadExercises(slug: string): Promise<TrainingExerciseView[]> {
  return (await apiServerFetch<{ exercises: TrainingExerciseView[] }>(`${team(slug)}/exercises`))
    .exercises;
}

export async function loadObjectives(slug: string): Promise<ObjectiveView[]> {
  return (await apiServerFetch<{ objectives: ObjectiveView[] }>(`${team(slug)}/objectives`))
    .objectives;
}

export function loadTeamProgress(slug: string, timeZone: string): Promise<TeamProgress> {
  return apiServerFetch<TeamProgress>(
    `${team(slug)}/progress?timeZone=${encodeURIComponent(timeZone)}`,
  );
}

export function loadMemberProgress(slug: string, memberId: string): Promise<MemberProgress> {
  return orNotFound(memberId, () =>
    apiServerFetch<MemberProgress>(
      `${team(slug)}/progress/members/${encodeURIComponent(memberId)}`,
    ),
  );
}

/** Ressources de l'équipe utilisables dans un plan de séance ou une préparation de match. */
export interface TeamResources {
  strategies: StrategySummary[];
  lineups: LineupSummary[];
  playbooks: PlaybookSummary[];
  exercises: TrainingExerciseView[];
  scenarios: EconomyScenarioSummary[];
}

export async function loadTeamResources(slug: string): Promise<TeamResources> {
  const [strategies, lineups, playbooks, exercises, scenarios] = await Promise.all([
    apiServerFetch<{ strategies: StrategySummary[] }>(`${team(slug)}/strategies`),
    apiServerFetch<{ lineups: LineupSummary[] }>(`${team(slug)}/lineups`),
    apiServerFetch<{ playbooks: PlaybookSummary[] }>(`${team(slug)}/playbooks`),
    loadExercises(slug),
    apiServerFetch<{ scenarios: EconomyScenarioSummary[] }>(`${team(slug)}/economy-scenarios`),
  ]);
  return {
    strategies: strategies.strategies,
    lineups: lineups.lineups,
    playbooks: playbooks.playbooks,
    exercises,
    scenarios: scenarios.scenarios,
  };
}

/** Cartes disponibles (sélection et veto) : actives, avec le pool Active Duty. */
export const loadPlayableMaps = cache(
  async (): Promise<MapSummary[]> =>
    (await apiServerFetch<{ maps: MapSummary[] }>('/api/v1/maps')).maps,
);
