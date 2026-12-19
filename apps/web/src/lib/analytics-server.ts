import 'server-only';
import { idSchema } from '@pika-tactics/validation';
import { notFound } from 'next/navigation';
import { ApiRequestError, apiServerFetch } from './api-server';
import type { MapSummary } from './api-types';

/** Résultat d'un chargement Analytics : la donnée Leetify, ou un état explicite. */
export type AnalyticsState<T> =
  | { state: 'ok'; data: T }
  | { state: 'not_configured' }
  | { state: 'no_data' }
  | { state: 'unavailable'; reason: string; retryAfterSeconds: number | null };

export type AnalyticsFailure = Exclude<AnalyticsState<never>, { state: 'ok' }>;

/** `me` ou identifiant d'utilisateur ; tout autre segment = 404. */
export function playerParam(value: string): string {
  if (value === 'me' || idSchema.safeParse(value).success) return value;
  notFound();
}

export async function loadAnalytics<T>(
  path: string,
  init: RequestInit = {},
): Promise<AnalyticsState<T>> {
  try {
    return { state: 'ok', data: await apiServerFetch<T>(path, init) };
  } catch (error) {
    if (error instanceof ApiRequestError) {
      const details = error.payload?.details as
        { reason?: unknown; retryAfterSeconds?: unknown } | undefined;
      const reason = typeof details?.reason === 'string' ? details.reason : null;
      const retryAfterSeconds =
        typeof details?.retryAfterSeconds === 'number' ? details.retryAfterSeconds : null;
      if (reason === 'LEETIFY_NOT_CONFIGURED') return { state: 'not_configured' };
      if (reason === 'LEETIFY_NO_DATA') return { state: 'no_data' };
      if (reason?.startsWith('LEETIFY_'))
        return { state: 'unavailable', reason, retryAfterSeconds };
      if (error.status === 429)
        return { state: 'unavailable', reason: 'RATE_LIMITED', retryAfterSeconds };
      if (error.status === 404 || error.status === 400) notFound();
      throw error;
    }
    if (
      error instanceof DOMException &&
      (error.name === 'TimeoutError' || error.name === 'AbortError')
    )
      return { state: 'unavailable', reason: 'LEETIFY_UNAVAILABLE', retryAfterSeconds: null };
    throw error;
  }
}

/** Noms localisés des cartes du référentiel (les cartes inconnues gardent leur nom Leetify). */
export async function loadMapNames(locale: 'fr' | 'en'): Promise<Record<string, string>> {
  try {
    const { maps } = await apiServerFetch<{ maps: MapSummary[] }>('/api/v1/maps');
    return Object.fromEntries(maps.map((map) => [map.slug, map.name[locale]]));
  } catch {
    return {};
  }
}

export interface AnalyticsStatus {
  configured: boolean;
  shareWithTeams: boolean;
}

export function loadAnalyticsStatus(): Promise<AnalyticsStatus> {
  return apiServerFetch<AnalyticsStatus>('/api/v1/analytics/status');
}
