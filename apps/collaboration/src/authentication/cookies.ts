import { SECURE_SESSION_COOKIE, SESSION_COOKIE } from '@pika-tactics/types';

/**
 * Le navigateur envoie le cookie de session HttpOnly lors de l'upgrade
 * WebSocket (même origine). Le jeton éventuellement transmis par le client
 * dans le protocole Hocuspocus n'est jamais utilisé pour authentifier.
 */
export function sessionTokenFromCookieHeader(
  header: string | null,
  secure: boolean,
): string | null {
  if (!header) return null;
  const wanted = secure ? SECURE_SESSION_COOKIE : SESSION_COOKIE;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === wanted) {
      const value = part.slice(index + 1).trim();
      return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
    }
  }
  return null;
}
