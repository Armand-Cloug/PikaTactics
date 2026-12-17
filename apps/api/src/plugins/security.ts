import { CSRF_HEADER, SECURE_SESSION_COOKIE, SESSION_COOKIE } from '@pika-tactics/types';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ApiError } from '../lib/errors';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function sessionCookieName(secure: boolean): string {
  return secure ? SECURE_SESSION_COOKIE : SESSION_COOKIE;
}

export function setSessionCookie(app: FastifyInstance, reply: FastifyReply, token: string): void {
  reply.setCookie(sessionCookieName(app.env.COOKIE_SECURE), token, {
    httpOnly: true,
    secure: app.env.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    maxAge: app.sessions.maxAgeSeconds,
  });
}

export function clearSessionCookie(app: FastifyInstance, reply: FastifyReply): void {
  reply.clearCookie(sessionCookieName(app.env.COOKIE_SECURE), {
    httpOnly: true,
    secure: app.env.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
  });
}

/**
 * Protection CSRF des routes authentifiées par cookie :
 * 1. cookie SameSite=Lax (pas d'envoi sur les sous-requêtes inter-sites) ;
 * 2. en-tête personnalisé obligatoire sur toute mutation (impossible depuis un
 *    formulaire, et soumis au contrôle CORS restrictif pour fetch) ;
 * 3. vérification de l'en-tête Origin lorsqu'il est présent.
 */
function assertSameOriginMutation(request: FastifyRequest, publicOrigin: string): void {
  if (request.headers[CSRF_HEADER] !== '1') {
    throw new ApiError('FORBIDDEN', 'En-tête anti-CSRF manquant');
  }
  const origin = request.headers.origin;
  if (origin !== undefined && origin !== publicOrigin) {
    throw new ApiError('FORBIDDEN', 'Origine non autorisée');
  }
  const fetchSite = request.headers['sec-fetch-site'];
  if (fetchSite !== undefined && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    throw new ApiError('FORBIDDEN', 'Requête inter-sites refusée');
  }
}

export function registerRequestSecurity(app: FastifyInstance, cookieName: string): void {
  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/api/docs')) {
      // En-têtes Helmet (CSP stricte) sur toutes les réponses JSON.
      await reply.helmet();
    }
    reply.header('cache-control', 'no-store');

    const token = request.cookies[cookieName];
    if (token) {
      request.auth = await app.sessions.resolve(token);
    }

    if (MUTATING_METHODS.has(request.method) && request.url.startsWith('/api/')) {
      assertSameOriginMutation(request, app.env.PUBLIC_URL);
    }
  });
}
