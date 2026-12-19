import { randomUUID } from 'node:crypto';
import fastifyCookie from '@fastify/cookie';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { SessionService } from './modules/auth/sessions.service';
import { adminRoutes } from './modules/admin/admin.routes';
import { authRoutes } from './modules/auth/auth.routes';
import { internalRoutes } from './modules/internal/internal.routes';
import { systemRoutes } from './modules/system/system.routes';
import { teamsRoutes } from './modules/teams/teams.routes';
import { usersRoutes } from './modules/users/users.routes';
import type { AppDependencies } from './plugins/context';
import { adminExtractionsRoutes } from './modules/maps/admin-extractions.routes';
import { adminMapsRoutes } from './modules/maps/admin-maps.routes';
import { extractorInternalRoutes } from './modules/maps/extractor-internal.routes';
import { mapsRoutes } from './modules/maps/maps.routes';
import {
  personalStrategiesRoutes,
  strategiesRoutes,
  teamStrategiesRoutes,
} from './modules/strategies/strategies.routes';
import { playbooksRoutes } from './modules/playbooks/playbooks.routes';
import { invitationsRoutes, teamInvitationsRoutes } from './modules/teams/invitations.routes';
import { rostersRoutes } from './modules/teams/rosters.routes';
import { strategyVersionsRoutes } from './modules/strategies/strategy-versions.routes';
import { registerApiDocs } from './plugins/docs';
import { registerErrorHandling } from './plugins/errors';
import { createCollabNotifier } from './lib/collab-notifier';
import { strategyCommentsRoutes } from './modules/strategies/strategy-comments.routes';
import { lineupMediaRoutes } from './modules/lineups/lineup-media.routes';
import { adminEconomyRoutes } from './modules/economy/admin-economy.routes';
import {
  economyRoutes,
  personalScenariosRoutes,
  scenariosRoutes,
  teamScenariosRoutes,
} from './modules/economy/economy.routes';
import {
  lineupsRoutes,
  personalLineupsRoutes,
  teamLineupsRoutes,
} from './modules/lineups/lineups.routes';
import { Metrics } from './plugins/metrics';
import { adminLeetifyRoutes } from './modules/analytics/admin-leetify.routes';
import { analyticsRoutes, teamAnalyticsRoutes } from './modules/analytics/analytics.routes';
import { LeetifyClient } from './modules/analytics/leetify.client';
import { registerRequestSecurity, sessionCookieName } from './plugins/security';
import { agendaRoutes } from './modules/events/agenda.routes';
import { matchesRoutes, teamMatchesRoutes } from './modules/matches/matches.routes';
import { exercisesRoutes } from './modules/training/exercises.routes';
import { objectivesRoutes } from './modules/training/objectives.routes';
import { progressRoutes } from './modules/training/progress.routes';
import { teamTrainingRoutes, trainingRoutes } from './modules/training/training.routes';
import { communityRoutes } from './modules/community/community.routes';
import { communityInteractionsRoutes } from './modules/community/community-interactions.routes';
import { moderationRoutes } from './modules/community/moderation.routes';
import { academyRoutes } from './modules/academy/attempts.routes';
import {
  personalQuizzesRoutes,
  quizzesRoutes,
  teamQuizzesRoutes,
} from './modules/academy/quizzes.routes';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/;

/** Retire la chaîne de requête des URL journalisées (paramètres OpenID, filtres). */
function pathOnly(url: string): string {
  const index = url.indexOf('?');
  return index === -1 ? url : url.slice(0, index);
}

export function loggerOptions(level: string): FastifyServerOptions['logger'] {
  return {
    level,
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'req.headers["x-pika-csrf"]',
        'res.headers["set-cookie"]',
        '*.token',
        '*.sessionToken',
        '*.password',
        '*.secret',
      ],
      censor: '[redacted]',
    },
    serializers: {
      req(request) {
        return {
          method: request.method,
          url: pathOnly(request.url),
          requestId: request.id,
          remoteAddress: request.ip,
        };
      },
      res(reply) {
        return { statusCode: reply.statusCode };
      },
    },
  };
}

export async function buildApp(deps: AppDependencies): Promise<FastifyInstance> {
  const { env } = deps;
  const app = Fastify({
    logger: loggerOptions(env.LOG_LEVEL),
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 256 * 1024,
    requestIdHeader: false,
    genReqId(request) {
      const incoming = request.headers['x-request-id'];
      return typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming)
        ? incoming
        : randomUUID();
    },
    routerOptions: { ignoreTrailingSlash: false, maxParamLength: 128 },
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.decorate('env', env);
  app.decorate('db', deps.db);
  app.decorate('redis', deps.redis);
  app.decorate('fetchImpl', deps.fetchImpl ?? fetch);
  app.decorate('metrics', new Metrics());
  app.decorate(
    'collab',
    deps.collab ??
      createCollabNotifier({
        url: env.COLLAB_INTERNAL_URL,
        token: env.INTERNAL_API_TOKEN,
        logger: app.log,
      }),
  );
  app.decorate(
    'leetify',
    new LeetifyClient({
      env,
      redis: deps.redis,
      fetchImpl: deps.leetifyFetch ?? fetch,
      logger: app.log,
      metrics: app.metrics,
    }),
  );
  app.decorate(
    'sessions',
    new SessionService(deps.db, {
      secret: env.SESSION_SECRET,
      ttlDays: env.SESSION_TTL_DAYS,
      idleDays: env.SESSION_IDLE_DAYS,
    }),
  );
  app.decorateRequest('auth', null);

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });
  app.addHook('onResponse', async (request, reply) => {
    app.metrics.record(reply.statusCode, reply.elapsedTime);
  });

  registerErrorHandling(app);

  await app.register(fastifyCookie);
  await app.register(fastifyHelmet, {
    global: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    strictTransportSecurity: env.COOKIE_SECURE
      ? { maxAge: 31536000, includeSubDomains: false }
      : false,
  });
  await app.register(fastifyCors, {
    origin: [env.PUBLIC_URL],
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    allowedHeaders: ['content-type', 'x-pika-csrf', 'x-request-id'],
    maxAge: 600,
  });
  await app.register(fastifyRateLimit, {
    global: true,
    max: env.RATE_LIMIT_GLOBAL_PER_MINUTE,
    timeWindow: '1 minute',
    redis: deps.redis,
    nameSpace: 'pika:rl:',
    skipOnError: false,
    keyGenerator: (request) => request.ip,
    onExceeded: () => {
      app.metrics.rateLimited += 1;
    },
    errorResponseBuilder: (request, context) => ({
      statusCode: 429,
      error: {
        code: 'RATE_LIMITED',
        message: 'Trop de requêtes, réessayez plus tard.',
        requestId: request.id,
        retryAfterSeconds: Math.ceil(context.ttl / 1000),
      },
    }),
  });

  // Résolution de session + contrôles CSRF/Origin + en-têtes de sécurité.
  registerRequestSecurity(app, sessionCookieName(env.COOKIE_SECURE));

  if (env.API_DOCS_ENABLED) await registerApiDocs(app);

  await app.register(systemRoutes, { prefix: '/api' });
  await app.register(authRoutes, { prefix: '/api/v1/auth' });
  await app.register(usersRoutes, { prefix: '/api/v1/users' });
  await app.register(personalStrategiesRoutes, { prefix: '/api/v1/users/me/strategies' });
  await app.register(teamsRoutes, { prefix: '/api/v1/teams' });
  await app.register(teamInvitationsRoutes, { prefix: '/api/v1/teams' });
  await app.register(rostersRoutes, { prefix: '/api/v1/teams' });
  await app.register(invitationsRoutes, { prefix: '/api/v1/invitations' });
  await app.register(playbooksRoutes, { prefix: '/api/v1' });
  await app.register(teamStrategiesRoutes, { prefix: '/api/v1/teams/:slug/strategies' });
  await app.register(strategiesRoutes, { prefix: '/api/v1/strategies' });
  await app.register(strategyVersionsRoutes, { prefix: '/api/v1/strategies' });
  await app.register(strategyCommentsRoutes, { prefix: '/api/v1/strategies' });
  await app.register(personalLineupsRoutes, { prefix: '/api/v1/users/me/lineups' });
  await app.register(teamLineupsRoutes, { prefix: '/api/v1/teams/:slug/lineups' });
  await app.register(lineupsRoutes, { prefix: '/api/v1/lineups' });
  await app.register(lineupMediaRoutes, { prefix: '/api/v1/lineups' });
  await app.register(economyRoutes, { prefix: '/api/v1/economy' });
  await app.register(personalScenariosRoutes, { prefix: '/api/v1/users/me/economy-scenarios' });
  await app.register(teamScenariosRoutes, { prefix: '/api/v1/teams/:slug/economy-scenarios' });
  await app.register(scenariosRoutes, { prefix: '/api/v1/economy-scenarios' });
  await app.register(analyticsRoutes, { prefix: '/api/v1/analytics' });
  await app.register(teamAnalyticsRoutes, { prefix: '/api/v1/teams/:slug/analytics' });
  await app.register(agendaRoutes, { prefix: '/api/v1/users/me/agenda' });
  await app.register(teamTrainingRoutes, { prefix: '/api/v1/teams/:slug/training-sessions' });
  await app.register(trainingRoutes, { prefix: '/api/v1/training-sessions' });
  await app.register(exercisesRoutes, { prefix: '/api/v1/teams/:slug/exercises' });
  await app.register(objectivesRoutes, { prefix: '/api/v1/teams/:slug/objectives' });
  await app.register(progressRoutes, { prefix: '/api/v1/teams/:slug/progress' });
  await app.register(teamMatchesRoutes, { prefix: '/api/v1/teams/:slug/matches' });
  await app.register(matchesRoutes, { prefix: '/api/v1/matches' });
  await app.register(communityRoutes, { prefix: '/api/v1/community' });
  await app.register(communityInteractionsRoutes, { prefix: '/api/v1/community' });
  await app.register(personalQuizzesRoutes, { prefix: '/api/v1/users/me/quizzes' });
  await app.register(teamQuizzesRoutes, { prefix: '/api/v1/teams/:slug/quizzes' });
  await app.register(quizzesRoutes, { prefix: '/api/v1/quizzes' });
  await app.register(academyRoutes, { prefix: '/api/v1/academy' });
  await app.register(mapsRoutes, { prefix: '/api/v1/maps' });
  await app.register(adminRoutes, { prefix: '/api/v1/admin' });
  await app.register(adminMapsRoutes, { prefix: '/api/v1/admin/maps' });
  await app.register(adminExtractionsRoutes, { prefix: '/api/v1/admin/map-extractions' });
  await app.register(adminEconomyRoutes, { prefix: '/api/v1/admin/economy' });
  await app.register(adminLeetifyRoutes, { prefix: '/api/v1/admin/leetify' });
  await app.register(moderationRoutes, { prefix: '/api/v1/admin/moderation' });
  // Routes internes : hors du préfixe /api routé publiquement par Traefik.
  await app.register(internalRoutes, { prefix: '/internal' });
  await app.register(extractorInternalRoutes, { prefix: '/internal/map-extractor' });

  return app;
}
