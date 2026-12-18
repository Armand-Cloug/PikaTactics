import { createHash } from 'node:crypto';
import { DEFAULT_LOCALE } from '@pika-tactics/types';
import { idSchema } from '@pika-tactics/validation';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { generateToken, safeEqual } from '../../lib/crypto';
import { notFound } from '../../lib/errors';
import { localeFromPath, sanitizeReturnTo } from '../../lib/return-to';
import { requireAuth } from '../../middleware/guards';
import { clearSessionCookie, setSessionCookie } from '../../plugins/security';
import { currentUserSchema } from '../users/users.schemas';
import { getCurrentUser } from '../users/users.service';
import { loadSteamProfile } from './steam-profile';
import { buildSteamLoginUrl, SteamAuthError, verifySteamAssertion } from './steam-openid';

const STATE_TTL_SECONDS = 600;
const NONCE_TTL_SECONDS = 900;
const CALLBACK_PATH = '/api/v1/auth/steam/callback';

function stateCookieName(secure: boolean): string {
  return secure ? '__Host-pika_auth_state' : 'pika_auth_state';
}

const sessionListSchema = z.object({
  sessions: z.array(
    z.object({
      id: z.string(),
      userAgent: z.string().nullable(),
      createdAt: z.iso.datetime(),
      lastSeenAt: z.iso.datetime(),
      expiresAt: z.iso.datetime(),
      current: z.boolean(),
    }),
  ),
});

export async function authRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const { env } = app;
  const stateCookie = stateCookieName(env.COOKIE_SECURE);

  function redirectToLogin(reply: FastifyReply, locale: string, error: string) {
    return reply.redirect(
      `${env.PUBLIC_URL}/${locale}/login?error=${encodeURIComponent(error)}`,
      303,
    );
  }

  app.get(
    '/steam/login',
    {
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      schema: {
        tags: ['auth'],
        summary: 'Redirige vers la connexion Steam (OpenID 2.0)',
        querystring: z.object({ returnTo: z.string().max(512).optional() }),
      },
    },
    async (request, reply) => {
      const returnTo = sanitizeReturnTo(request.query.returnTo, `/${DEFAULT_LOCALE}/dashboard`);
      const state = generateToken(24);
      await app.redis.set(
        `pika:auth:state:${state}`,
        JSON.stringify({ returnTo }),
        'EX',
        STATE_TTL_SECONDS,
      );
      reply.setCookie(stateCookie, state, {
        httpOnly: true,
        secure: env.COOKIE_SECURE,
        sameSite: 'lax',
        path: '/',
        maxAge: STATE_TTL_SECONDS,
      });
      const callback = `${env.PUBLIC_URL}${CALLBACK_PATH}?state=${state}`;
      return reply.redirect(buildSteamLoginUrl({ returnTo: callback, realm: env.PUBLIC_URL }), 303);
    },
  );

  app.get(
    '/steam/callback',
    {
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: {
        tags: ['auth'],
        summary: 'Retour de Steam : vérification de l’assertion et ouverture de session',
        querystring: z.record(z.string(), z.unknown()),
      },
    },
    async (request, reply) => {
      const query = request.query;
      const state = typeof query.state === 'string' ? query.state : '';
      const cookieState = request.cookies[stateCookie] ?? '';
      reply.clearCookie(stateCookie, {
        path: '/',
        secure: env.COOKIE_SECURE,
        httpOnly: true,
        sameSite: 'lax',
      });

      // 1. Liaison navigateur ↔ tentative (anti login-CSRF) et consommation unique.
      const stored =
        state && cookieState && safeEqual(state, cookieState)
          ? await app.redis.getdel(`pika:auth:state:${state}`)
          : null;
      if (!stored) {
        app.metrics.authFailures += 1;
        return redirectToLogin(reply, DEFAULT_LOCALE, 'state');
      }
      const { returnTo } = z.object({ returnTo: z.string() }).parse(JSON.parse(stored));
      const locale = localeFromPath(returnTo) ?? DEFAULT_LOCALE;

      // 2. Vérification de l'assertion OpenID auprès de Steam.
      let steamId64: string;
      try {
        const verified = await verifySteamAssertion({
          query,
          expectedReturnTo: `${env.PUBLIC_URL}${CALLBACK_PATH}?state=${state}`,
          fetchImpl: app.fetchImpl,
        });
        // 3. Anti-rejeu : un nonce n'est accepté qu'une fois.
        const nonceKey = `pika:auth:nonce:${createHash('sha256').update(verified.nonce).digest('hex')}`;
        const fresh = await app.redis.set(nonceKey, '1', 'EX', NONCE_TTL_SECONDS, 'NX');
        if (fresh !== 'OK') throw new SteamAuthError('nonce déjà utilisé');
        steamId64 = verified.steamId64;
      } catch (error) {
        app.metrics.authFailures += 1;
        const reason = error instanceof SteamAuthError ? error.reason : 'erreur inattendue';
        request.log.warn({ reason }, 'connexion Steam refusée');
        return redirectToLogin(
          reply,
          locale,
          reason === 'connexion annulée' ? 'cancelled' : 'steam',
        );
      }

      // 4. Profil public Steam (optionnel, non bloquant).
      const profile = await loadSteamProfile(steamId64, env.STEAM_WEB_API_KEY, app.fetchImpl);

      const user = await app.db.user.upsert({
        where: { steamId64 },
        create: {
          steamId64,
          personaName: profile?.personaName ?? null,
          avatarUrl: profile?.avatarUrl ?? null,
          lastLoginAt: new Date(),
          preference: { create: { locale } },
        },
        update: {
          ...(profile ? { personaName: profile.personaName, avatarUrl: profile.avatarUrl } : {}),
          lastLoginAt: new Date(),
        },
        select: { id: true, bannedAt: true },
      });

      if (user.bannedAt) {
        await writeAudit(app.db, {
          actorId: user.id,
          action: 'auth.login.denied_banned',
          requestId: request.id,
        });
        return redirectToLogin(reply, locale, 'banned');
      }

      const session = await app.sessions.create(user.id, request.headers['user-agent']);
      await writeAudit(app.db, {
        actorId: user.id,
        action: 'auth.login',
        targetType: 'session',
        targetId: session.sessionId,
        requestId: request.id,
      });
      app.metrics.logins += 1;
      setSessionCookie(app, reply, session.token);
      return reply.redirect(`${env.PUBLIC_URL}${returnTo}`, 303);
    },
  );

  app.get(
    '/session',
    {
      schema: {
        tags: ['auth'],
        summary: 'Session courante (utilisateur et permissions de plateforme)',
        response: { 200: z.object({ user: currentUserSchema.nullable() }) },
      },
    },
    async (request) => {
      if (!request.auth) return { user: null };
      return { user: await getCurrentUser(app.db, request.auth.user.id) };
    },
  );

  app.post(
    '/logout',
    { schema: { tags: ['auth'], summary: 'Déconnexion (révocation de la session courante)' } },
    async (request, reply) => {
      if (request.auth) {
        await app.sessions.revoke(request.auth.sessionId, request.auth.user.id);
        await writeAudit(app.db, {
          actorId: request.auth.user.id,
          action: 'auth.logout',
          targetType: 'session',
          targetId: request.auth.sessionId,
          requestId: request.id,
        });
        // Sessions collaboratives ouvertes avec ce jeton : fermées sans attendre.
        app.collab.revalidate();
      }
      clearSessionCookie(app, reply);
      return reply.status(204).send();
    },
  );

  app.get(
    '/sessions',
    {
      schema: {
        tags: ['auth'],
        summary: 'Sessions actives de l’utilisateur',
        response: { 200: sessionListSchema },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const sessions = await app.sessions.listActive(auth.user.id);
      return {
        sessions: sessions.map((session) => ({
          id: session.id,
          userAgent: session.userAgent,
          createdAt: session.createdAt.toISOString(),
          lastSeenAt: session.lastSeenAt.toISOString(),
          expiresAt: session.expiresAt.toISOString(),
          current: session.id === auth.sessionId,
        })),
      };
    },
  );

  app.delete(
    '/sessions/:sessionId',
    {
      schema: {
        tags: ['auth'],
        summary: 'Révoquer une session',
        params: z.object({ sessionId: idSchema }),
      },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      const revoked = await app.sessions.revoke(request.params.sessionId, auth.user.id);
      if (!revoked) throw notFound('Session introuvable');
      await writeAudit(app.db, {
        actorId: auth.user.id,
        action: 'auth.session.revoke',
        targetType: 'session',
        targetId: request.params.sessionId,
        requestId: request.id,
      });
      if (request.params.sessionId === auth.sessionId) clearSessionCookie(app, reply);
      app.collab.revalidate();
      return reply.status(204).send();
    },
  );

  app.post(
    '/sessions/revoke-others',
    { schema: { tags: ['auth'], summary: 'Révoquer toutes les autres sessions' } },
    async (request) => {
      const auth = requireAuth(request);
      const count = await app.sessions.revokeAllForUser(auth.user.id, auth.sessionId);
      await writeAudit(app.db, {
        actorId: auth.user.id,
        action: 'auth.session.revoke_others',
        metadata: { count },
        requestId: request.id,
      });
      if (count > 0) app.collab.revalidate();
      return { revoked: count };
    },
  );
}
