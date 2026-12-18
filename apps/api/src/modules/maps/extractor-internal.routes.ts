import {
  MAX_EXTRACTED_IMAGE_BYTES,
  extractedMapResponseSchema,
  extractedMapSchema,
  extractorClaimResponseSchema,
  extractorClaimSchema,
  extractorFinishSchema,
  extractorProgressResponseSchema,
  extractorProgressSchema,
  gameMapSlugSchema,
} from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AssetStore } from '../../lib/asset-store';
import { writeAudit } from '../../lib/audit';
import { safeEqual } from '../../lib/crypto';
import { ApiError, conflict, notFound } from '../../lib/errors';
import { validateBackground } from './backgrounds';
import {
  failStaleJobs,
  importExtractedMap,
  recordHeartbeat,
  toJobView,
  touchHeartbeat,
} from './extraction.service';

/**
 * Routes appelées par le service map-extractor (ADR 0012). Hors de /api
 * (jamais routées par Traefik), protégées par MAP_EXTRACTOR_TOKEN, distinct
 * du jeton du service collaboratif. Sans jeton configuré : 404 partout.
 */
const jobParams = z.object({ id: z.string().min(1).max(32) });
const mapParams = jobParams.extend({ slug: gameMapSlugSchema });

export async function extractorInternalRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const store = new AssetStore(app.env.ASSETS_DIR);

  app.addHook('onRequest', async (request) => {
    const expected = app.env.MAP_EXTRACTOR_TOKEN;
    const header = request.headers.authorization ?? '';
    const provided = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    if (!expected || !provided || !safeEqual(provided, expected)) {
      throw new ApiError('NOT_FOUND', 'Ressource introuvable');
    }
  });

  /** L'extraction doit être en cours : sinon le service s'arrête (annulée, interrompue…). */
  async function runningJob(id: string) {
    const job = await app.db.mapExtractionJob.findUnique({ where: { id } });
    if (!job) throw notFound('Extraction introuvable');
    if (job.status !== 'RUNNING') throw conflict('Extraction terminée', { status: job.status });
    return job;
  }

  app.post(
    '/claim',
    {
      schema: {
        hide: true,
        body: extractorClaimSchema,
        response: { 200: extractorClaimResponseSchema },
      },
    },
    async (request) => {
      await recordHeartbeat(app.redis, request.body.version);
      await failStaleJobs(app.db);
      const next = await app.db.mapExtractionJob.findFirst({
        where: { status: 'QUEUED' },
        orderBy: { createdAt: 'asc' },
      });
      if (!next) return { job: null };
      const now = new Date();
      const claimed = await app.db.mapExtractionJob.updateMany({
        where: { id: next.id, status: 'QUEUED' },
        data: { status: 'RUNNING', step: 'connect', startedAt: now, heartbeatAt: now },
      });
      if (claimed.count === 0) return { job: null };
      request.log.info({ jobId: next.id }, 'extraction des cartes prise en charge');
      return { job: { id: next.id, activateNew: next.activateNew } };
    },
  );

  app.post(
    '/jobs/:id/progress',
    {
      schema: {
        hide: true,
        params: jobParams,
        body: extractorProgressSchema,
        response: { 200: extractorProgressResponseSchema },
      },
    },
    async (request) => {
      const job = await runningJob(request.params.id);
      const body = request.body;
      await touchHeartbeat(app.redis);
      await app.db.mapExtractionJob.update({
        where: { id: job.id },
        data: {
          step: body.step,
          heartbeatAt: new Date(),
          ...(body.done !== undefined ? { done: body.done } : {}),
          ...(body.total !== undefined ? { total: body.total } : {}),
          ...(body.gameBuild !== undefined ? { gameBuild: body.gameBuild } : {}),
          ...(body.manifestId !== undefined ? { manifestId: body.manifestId } : {}),
          ...(body.downloadedBytes !== undefined ? { downloadedBytes: body.downloadedBytes } : {}),
        },
      });
      return { cancelRequested: job.cancelRequested };
    },
  );

  app.put(
    '/jobs/:id/maps/:slug',
    {
      // Radar principal et étage inférieur éventuel.
      bodyLimit: 2 * Math.ceil(MAX_EXTRACTED_IMAGE_BYTES / 3) * 4 + 64 * 1024,
      schema: {
        hide: true,
        params: mapParams,
        body: extractedMapSchema,
        response: { 200: extractedMapResponseSchema },
      },
    },
    async (request) => {
      const job = await runningJob(request.params.id);
      if (job.cancelRequested) throw conflict('Extraction annulée', { status: 'CANCELLED' });
      const body = request.body;
      const content = Buffer.from(body.image.data, 'base64');
      const image = validateBackground(content, body.image.mime);
      let lower = null;
      if (body.lower) {
        const lowerContent = Buffer.from(body.lower.image.data, 'base64');
        lower = {
          content: lowerContent,
          image: validateBackground(lowerContent, body.lower.image.mime),
          sourcePath: body.lower.sourcePath,
        };
      }
      const outcome = await importExtractedMap(
        app.db,
        store,
        job,
        request.params.slug,
        body,
        content,
        image,
        lower,
      );
      return { outcome };
    },
  );

  app.post(
    '/jobs/:id/finish',
    {
      schema: {
        hide: true,
        params: jobParams,
        body: extractorFinishSchema,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const job = await runningJob(request.params.id);
      const body = request.body;
      await app.db.$transaction(async (tx) => {
        const finished = await tx.mapExtractionJob.update({
          where: { id: job.id },
          data: {
            status: body.status,
            error: body.status === 'SUCCEEDED' ? null : (body.error ?? null),
            skipped: body.skipped,
            finishedAt: new Date(),
            heartbeatAt: new Date(),
          },
          include: { requestedBy: true },
        });
        const view = toJobView(finished);
        const count = (outcome: string) =>
          view.results.filter((row) => row.outcome === outcome).length;
        await writeAudit(tx, {
          actorId: null,
          action: 'admin.map.extraction.finish',
          targetType: 'map_extraction',
          targetId: job.id,
          metadata: {
            status: body.status,
            gameBuild: finished.gameBuild,
            created: count('created'),
            updated: count('updated'),
            unchanged: count('unchanged'),
            skipped: body.skipped.length,
          },
          requestId: request.id,
        });
      });
      request.log.info({ jobId: job.id, status: body.status }, 'extraction des cartes terminée');
      return reply.status(204).send(null);
    },
  );
}
