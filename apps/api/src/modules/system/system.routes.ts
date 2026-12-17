import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { safeEqual } from '../../lib/crypto';
import { ApiError } from '../../lib/errors';

/**
 * Santé et supervision. /health/* et /version ne révèlent aucune donnée
 * sensible ; /metrics exige un jeton Bearer (METRICS_TOKEN).
 */
export async function systemRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/health/live',
    {
      config: { rateLimit: false },
      schema: {
        tags: ['system'],
        summary: 'Liveness',
        response: { 200: z.object({ status: z.literal('ok') }) },
      },
    },
    async () => ({ status: 'ok' as const }),
  );

  app.get(
    '/health/ready',
    {
      config: { rateLimit: false },
      schema: { tags: ['system'], summary: 'Readiness (MariaDB + Redis)' },
    },
    async (_request, reply) => {
      const timeout = <T>(promise: Promise<T>) =>
        Promise.race([
          promise,
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 2000)),
        ]);
      const [database, cache] = await Promise.all([
        timeout(app.db.$queryRaw`SELECT 1`).then(
          () => 'ok' as const,
          () => 'error' as const,
        ),
        timeout(app.redis.ping()).then(
          () => 'ok' as const,
          () => 'error' as const,
        ),
      ]);
      const ready = database === 'ok' && cache === 'ok';
      return reply
        .status(ready ? 200 : 503)
        .send({ status: ready ? 'ready' : 'degraded', checks: { database, cache } });
    },
  );

  app.get(
    '/version',
    {
      schema: {
        tags: ['system'],
        summary: 'Version de l’API',
        response: { 200: z.object({ version: z.string(), commit: z.string().nullable() }) },
      },
    },
    async () => ({ version: app.env.APP_VERSION, commit: app.env.APP_COMMIT ?? null }),
  );

  app.get(
    '/metrics',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: { tags: ['system'], summary: 'Compteurs techniques (Bearer METRICS_TOKEN)' },
    },
    async (request) => {
      const expected = app.env.METRICS_TOKEN;
      const header = request.headers.authorization ?? '';
      const provided = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
      if (!expected || !provided || !safeEqual(provided, expected)) {
        throw new ApiError('NOT_FOUND', 'Ressource introuvable');
      }
      return { version: app.env.APP_VERSION, ...app.metrics.snapshot() };
    },
  );
}
