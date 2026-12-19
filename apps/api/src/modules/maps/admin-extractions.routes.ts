import { EXTRACTION_KINDS, createMapExtractionSchema } from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { ApiError, conflict, notFound } from '../../lib/errors';
import { requirePlatformPermission } from '../../middleware/guards';
import {
  JOB_HISTORY,
  activeJobWhere,
  extractorStatus,
  extractorStatusSchema,
  failStaleJobs,
  jobInclude,
  mapExtractionJobSchema,
  toJobView,
} from './extraction.service';

/**
 * Extraction automatique des radars, déclenchée à la main par un
 * administrateur (ADR 0012). L'API ne fait que mettre la demande en file :
 * le service map-extractor la prend en charge.
 */
const idParams = z.object({ id: z.string().min(1).max(32) });
const CREATE_LOCK_KEY = 'pika:map-extraction:create-lock';

export async function adminExtractionsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const configured = () => app.env.MAP_EXTRACTOR_TOKEN !== undefined;

  async function loadJob(id: string) {
    const job = await app.db.mapExtractionJob.findUnique({ where: { id }, include: jobInclude });
    if (!job) throw notFound('Extraction introuvable');
    return job;
  }

  app.get(
    '/',
    {
      schema: {
        tags: ['admin'],
        summary: 'État du service d’extraction et dernières extractions (radars par défaut)',
        querystring: z.object({ kind: z.enum(EXTRACTION_KINDS).default('MAPS') }).strict(),
        response: {
          200: z.object({
            extractor: extractorStatusSchema,
            jobs: z.array(mapExtractionJobSchema),
          }),
        },
      },
    },
    async (request) => {
      requirePlatformPermission(request, 'admin.referential.manage');
      await failStaleJobs(app.db);
      const [extractor, jobs] = await Promise.all([
        extractorStatus(app.redis, configured()),
        app.db.mapExtractionJob.findMany({
          where: { kind: request.query.kind },
          orderBy: { createdAt: 'desc' },
          take: JOB_HISTORY,
          include: jobInclude,
        }),
      ]);
      return { extractor, jobs: jobs.map(toJobView) };
    },
  );

  app.get(
    '/:id',
    {
      schema: {
        tags: ['admin'],
        summary: 'Détail d’une extraction',
        params: idParams,
        response: { 200: mapExtractionJobSchema },
      },
    },
    async (request) => {
      requirePlatformPermission(request, 'admin.referential.manage');
      return toJobView(await loadJob(request.params.id));
    },
  );

  app.post(
    '/',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 hour' } },
      schema: {
        tags: ['admin'],
        summary:
          'Lancer une extraction depuis les fichiers du jeu (radars ou référentiel économique)',
        body: createMapExtractionSchema,
        response: { 202: mapExtractionJobSchema },
      },
    },
    async (request, reply) => {
      const auth = requirePlatformPermission(request, 'admin.referential.manage');
      const status = await extractorStatus(app.redis, configured());
      if (!status.configured) {
        throw new ApiError('SERVICE_UNAVAILABLE', 'Extraction automatique non configurée', {
          reason: 'NOT_CONFIGURED',
        });
      }
      if (!status.online) {
        throw new ApiError('SERVICE_UNAVAILABLE', 'Service d’extraction injoignable', {
          reason: 'OFFLINE',
        });
      }
      // Verrou court : deux demandes simultanées ne créent pas deux extractions.
      const locked = await app.redis.set(CREATE_LOCK_KEY, request.id, 'EX', 10, 'NX');
      if (locked !== 'OK') throw conflict('Une extraction est déjà en cours');
      try {
        await failStaleJobs(app.db);
        if ((await app.db.mapExtractionJob.count({ where: activeJobWhere })) > 0) {
          throw conflict('Une extraction est déjà en cours');
        }
        const job = await app.db.$transaction(async (tx) => {
          const created = await tx.mapExtractionJob.create({
            data: {
              requestedById: auth.user.id,
              kind: request.body.kind,
              activateNew: request.body.kind === 'MAPS' && request.body.activateNew,
              results: [],
              skipped: [],
            },
            include: jobInclude,
          });
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'admin.map.extraction.request',
            targetType: 'map_extraction',
            targetId: created.id,
            metadata: { kind: created.kind, activateNew: created.activateNew },
            requestId: request.id,
          });
          return created;
        });
        return reply.status(202).send(toJobView(job));
      } finally {
        await app.redis.del(CREATE_LOCK_KEY);
      }
    },
  );

  app.post(
    '/:id/cancel',
    {
      schema: {
        tags: ['admin'],
        summary: 'Annuler une extraction en attente ou demander l’arrêt d’une extraction en cours',
        params: idParams,
        response: { 200: mapExtractionJobSchema },
      },
    },
    async (request) => {
      const auth = requirePlatformPermission(request, 'admin.referential.manage');
      const job = await loadJob(request.params.id);
      if (job.status !== 'QUEUED' && job.status !== 'RUNNING') {
        throw conflict('Extraction déjà terminée');
      }
      const updated = await app.db.$transaction(async (tx) => {
        const result =
          job.status === 'QUEUED'
            ? await tx.mapExtractionJob.updateMany({
                where: { id: job.id, status: 'QUEUED' },
                data: { status: 'CANCELLED', cancelRequested: true, finishedAt: new Date() },
              })
            : await tx.mapExtractionJob.updateMany({
                where: { id: job.id, status: 'RUNNING' },
                data: { cancelRequested: true },
              });
        if (result.count === 0) throw conflict('Extraction déjà terminée');
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'admin.map.extraction.cancel',
          targetType: 'map_extraction',
          targetId: job.id,
          metadata: { status: job.status },
          requestId: request.id,
        });
        return tx.mapExtractionJob.findUniqueOrThrow({
          where: { id: job.id },
          include: jobInclude,
        });
      });
      return toJobView(updated);
    },
  );
}
