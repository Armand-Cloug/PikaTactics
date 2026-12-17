import 'server-only';
import { SECURE_SESSION_COOKIE, SESSION_COOKIE } from '@pika-tactics/types';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import type { ApiErrorPayload, CurrentUser } from './api-types';
import { serverConfig } from './config';

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly payload: ApiErrorPayload | null,
  ) {
    super(payload?.message ?? `API ${status}`);
  }
}

/**
 * Appel de l'API depuis un composant serveur : transmet uniquement le cookie
 * de session (jamais d'autres cookies) et l'identifiant de requête.
 */
export async function apiServerFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const jar = await cookies();
  const session = jar.get(SECURE_SESSION_COOKIE) ?? jar.get(SESSION_COOKIE);
  const incoming = await headers();
  const requestHeaders = new Headers(init.headers);
  requestHeaders.set('accept', 'application/json');
  if (session) requestHeaders.set('cookie', `${session.name}=${session.value}`);
  const requestId = incoming.get('x-request-id');
  if (requestId) requestHeaders.set('x-request-id', requestId);
  const forwardedFor = incoming.get('x-forwarded-for');
  if (forwardedFor) requestHeaders.set('x-forwarded-for', forwardedFor);

  const response = await fetch(new URL(path, serverConfig.apiInternalUrl), {
    ...init,
    headers: requestHeaders,
    cache: 'no-store',
    signal: init.signal ?? AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: ApiErrorPayload } | null;
    throw new ApiRequestError(response.status, body?.error ?? null);
  }
  return (await response.json()) as T;
}

/** Session courante, dédupliquée par requête (React cache). */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const { user } = await apiServerFetch<{ user: CurrentUser | null }>('/api/v1/auth/session');
  return user;
});
