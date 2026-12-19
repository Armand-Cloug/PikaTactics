import 'server-only';
import { idSchema } from '@pika-tactics/validation';
import { notFound } from 'next/navigation';
import { ApiRequestError, apiServerFetch } from './api-server';
import type {
  AcademyOverview,
  AcademyProgress,
  AttemptDetail,
  AttemptSummary,
  MapDetail,
  QuizDetail,
  QuizResults,
  QuizSummary,
  TeamSummary,
} from './api-types';

async function orNotFound<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 400)) {
      notFound();
    }
    throw error;
  }
}

export interface QuizSpace {
  key: string;
  label: string | null;
  url: string;
  teamSlug: string | null;
  canCreate: boolean;
  quizzes: QuizSummary[];
}

/** Quiz personnels et de chaque équipe (brouillons filtrés par l'API). */
export async function loadAcademyHome(): Promise<{
  overview: AcademyOverview;
  progress: AcademyProgress;
  spaces: QuizSpace[];
}> {
  const [overview, progress, { teams }, { quizzes }] = await Promise.all([
    apiServerFetch<AcademyOverview>('/api/v1/academy/overview'),
    apiServerFetch<AcademyProgress>('/api/v1/academy/progress'),
    apiServerFetch<{ teams: TeamSummary[] }>('/api/v1/teams'),
    apiServerFetch<{ quizzes: QuizSummary[] }>('/api/v1/users/me/quizzes'),
  ]);
  const teamSpaces = await Promise.all(
    teams.map(async (team) => {
      const url = `/api/v1/teams/${encodeURIComponent(team.slug)}/quizzes`;
      const list = await apiServerFetch<{ quizzes: QuizSummary[] }>(url);
      return {
        key: `team:${team.slug}`,
        label: team.name,
        url,
        teamSlug: team.slug,
        canCreate: team.myPermissions.includes('team.training.manage'),
        quizzes: list.quizzes,
      };
    }),
  );
  return {
    overview,
    progress,
    spaces: [
      {
        key: 'personal',
        label: null,
        url: '/api/v1/users/me/quizzes',
        teamSlug: null,
        canCreate: true,
        quizzes,
      },
      ...teamSpaces,
    ],
  };
}

export async function loadQuiz(id: string): Promise<{
  quiz: QuizDetail;
  results: QuizResults | null;
}> {
  if (!idSchema.safeParse(id).success) notFound();
  const quiz = await orNotFound(() => apiServerFetch<QuizDetail>(`/api/v1/quizzes/${id}`));
  const results = quiz.permissions.results
    ? await apiServerFetch<QuizResults>(`/api/v1/quizzes/${id}/results`)
    : null;
  return { quiz, results };
}

export async function loadAttempt(id: string): Promise<AttemptDetail> {
  if (!idSchema.safeParse(id).success) notFound();
  return orNotFound(() => apiServerFetch<AttemptDetail>(`/api/v1/academy/attempts/${id}`));
}

/** Cartes utilisées par les questions d'une tentative ou d'un quiz. */
export async function loadMaps(slugs: readonly string[]): Promise<Record<string, MapDetail>> {
  const unique = [...new Set(slugs)];
  const entries = await Promise.all(
    unique.map(async (slug) => {
      try {
        return [
          slug,
          await apiServerFetch<MapDetail>(`/api/v1/maps/${encodeURIComponent(slug)}`),
        ] as const;
      } catch (error) {
        if (error instanceof ApiRequestError && error.status === 404) return null;
        throw error;
      }
    }),
  );
  return Object.fromEntries(entries.filter((entry) => entry !== null));
}

export async function loadHistory(page: number): Promise<{
  attempts: AttemptSummary[];
  page: number;
  total: number;
  pageSize: number;
}> {
  return apiServerFetch(`/api/v1/academy/attempts?page=${page}`);
}

export async function loadProgress(): Promise<AcademyProgress> {
  return apiServerFetch<AcademyProgress>('/api/v1/academy/progress');
}
