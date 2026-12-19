import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { requirePlatformPermission } from '../../middleware/guards';
import { USAGE_COUNTERS, leetifyError } from './leetify.client';

const usageDaySchema = z.object({
  day: z.string(),
  ...Object.fromEntries(USAGE_COUNTERS.map((counter) => [counter, z.number().int()])),
});

export const leetifyStatusSchema = z.object({
  configured: z.boolean(),
  limits: z.object({
    perMinute: z.number().int(),
    perDay: z.number().int(),
    profileTtlSeconds: z.number().int(),
    matchTtlSeconds: z.number().int(),
    timeoutMs: z.number().int(),
    host: z.string(),
  }),
  budget: z.object({ minuteUsed: z.number().int(), dayUsed: z.number().int() }),
  cooldownUntil: z.iso.datetime().nullable(),
  breakerOpenUntil: z.iso.datetime().nullable(),
  lastError: z
    .object({ reason: z.string(), status: z.number().int().nullable(), at: z.iso.datetime() })
    .nullable(),
  usage: z.array(usageDaySchema),
  cachedEntries: z.number().int(),
});

/**
 * Suivi de l'intégration Leetify (administration) : compteurs d'usage et
 * état du budget, jamais de donnée Leetify ni la clé elle-même.
 */
export async function adminLeetifyRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/',
    {
      schema: {
        tags: ['admin'],
        summary: 'État et usage de l’API Leetify',
        response: { 200: leetifyStatusSchema },
      },
    },
    async (request) => {
      requirePlatformPermission(request, 'admin.integrations.manage');
      return app.leetify.status();
    },
  );

  app.post(
    '/validate',
    {
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
      schema: {
        tags: ['admin'],
        summary: 'Vérifier la clé API Leetify configurée',
        response: { 200: z.object({ valid: z.boolean() }) },
      },
    },
    async (request) => {
      const auth = requirePlatformPermission(request, 'admin.integrations.manage');
      if (!app.leetify.configured) throw leetifyError('LEETIFY_NOT_CONFIGURED');
      const result = await app.leetify.validateKey();
      await writeAudit(app.db, {
        actorId: auth.user.id,
        action: 'admin.leetify.validate',
        metadata: { valid: result.valid },
        requestId: request.id,
      });
      return result;
    },
  );

  app.post(
    '/cache/purge',
    {
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
      schema: {
        tags: ['admin'],
        summary: 'Vider le cache temporaire Leetify',
        response: { 200: z.object({ deleted: z.number().int() }) },
      },
    },
    async (request) => {
      const auth = requirePlatformPermission(request, 'admin.integrations.manage');
      const deleted = await app.leetify.purgeCache();
      await writeAudit(app.db, {
        actorId: auth.user.id,
        action: 'admin.leetify.purge',
        metadata: { deleted },
        requestId: request.id,
      });
      return { deleted };
    },
  );
}
