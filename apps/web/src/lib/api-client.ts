'use client';

import { CSRF_HEADER } from '@pika-tactics/types';
import type { ApiErrorPayload } from './api-types';

export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    readonly payload: ApiErrorPayload | null,
  ) {
    super(payload?.message ?? `API ${status}`);
  }
}

/**
 * Appel de l'API depuis le navigateur (même origine). Les mutations portent
 * l'en-tête anti-CSRF exigé par l'API.
 */
export async function apiFetch<T = void>(
  path: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const { json, ...rest } = init;
  const headers = new Headers(rest.headers);
  headers.set('accept', 'application/json');
  const method = (rest.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') headers.set(CSRF_HEADER, '1');
  if (json !== undefined) headers.set('content-type', 'application/json');

  let response: Response;
  try {
    response = await fetch(path, {
      ...rest,
      method,
      headers,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiClientError(0, null);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: ApiErrorPayload } | null;
    throw new ApiClientError(response.status, body?.error ?? null);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
