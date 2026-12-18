import {
  LINEUP_LIMITS,
  idSchema,
  lineupMediaQuerySchema,
  updateLineupMediaSchema,
} from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { sanitizeImage } from '../../lib/image-sanitize';
import { ApiError, conflict, forbidden, notFound } from '../../lib/errors';
import { requireAuth } from '../../middleware/guards';
import {
  lineupMediaSchema,
  lineupMediaStore,
  removeMediaFiles,
  resolveLineupAccess,
  toMedia,
} from './lineups.service';

const MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const params = z.object({ id: idSchema });
const mediaParams = z.object({ id: idSchema, mediaId: idSchema });

/**
 * Captures des lineups (v0.5, ADR 0017) : PNG, JPEG ou WebP identifiés par
 * leur contenu, métadonnées retirées, dimensions et taille bornées, quota par
 * espace ; fichiers à clé aléatoire, servis uniquement après contrôle d'accès,
 * jamais exécutables (nosniff, CSP « sandbox »).
 */
export async function lineupMediaRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const store = lineupMediaStore(app.env.ASSETS_DIR);

  // Corps binaire limité à ce périmètre.
  app.addContentTypeParser(
    MEDIA_TYPES,
    { parseAs: 'buffer', bodyLimit: LINEUP_LIMITS.mediaBytes },
    (_request, body, done) => done(null, body),
  );

  async function access(request: FastifyRequest, id: string) {
    return resolveLineupAccess(app, requireAuth(request), id);
  }

  async function findMedia(lineupId: string, mediaId: string) {
    const media = await app.db.lineupMedia.findFirst({ where: { id: mediaId, lineupId } });
    if (!media) throw notFound('Capture introuvable');
    return media;
  }

  app.post(
    '/:id/media',
    {
      bodyLimit: LINEUP_LIMITS.mediaBytes,
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['lineups'],
        summary: 'Ajouter une capture (corps binaire PNG, JPEG ou WebP, métadonnées retirées)',
        params,
        querystring: lineupMediaQuerySchema,
        consumes: MEDIA_TYPES,
        response: { 201: lineupMediaSchema },
      },
    },
    async (request, reply) => {
      const result = await access(request, request.params.id);
      if (!result.permissions.edit) throw forbidden();
      if (!Buffer.isBuffer(request.body)) {
        throw new ApiError('VALIDATION_FAILED', 'Corps binaire attendu (PNG, JPEG ou WebP)');
      }
      const sanitized = sanitizeImage(request.body);
      if (!sanitized.ok) {
        throw new ApiError(
          'VALIDATION_FAILED',
          sanitized.reason === 'animated'
            ? 'Images animées non acceptées'
            : 'Format non reconnu : PNG, JPEG ou WebP attendu',
        );
      }
      const { content, image } = sanitized;
      const declared = request.headers['content-type']?.split(';')[0]?.trim();
      if (declared !== image.mime) {
        throw new ApiError('VALIDATION_FAILED', 'Le type déclaré ne correspond pas au contenu');
      }
      const { min, max, pixels } = LINEUP_LIMITS.mediaSize;
      if (
        image.width < min ||
        image.height < min ||
        image.width > max ||
        image.height > max ||
        image.width * image.height > pixels
      ) {
        throw new ApiError(
          'VALIDATION_FAILED',
          `Image de ${min} à ${max} px de côté attendue (16 mégapixels au plus)`,
          { width: image.width, height: image.height },
        );
      }
      const scope = result.lineup.teamId
        ? { teamId: result.lineup.teamId }
        : { ownerId: result.lineup.ownerId };
      const quota = result.lineup.teamId
        ? LINEUP_LIMITS.storage.team
        : LINEUP_LIMITS.storage.personal;
      const key = await store.putUnique(content, image.extension);
      try {
        const media = await app.db.$transaction(async (tx) => {
          // Verrou sur la lineup : les ajouts simultanés sont comptés l'un après l'autre.
          await tx.lineup.update({
            where: { id: result.lineup.id },
            data: { updatedById: result.auth.user.id },
          });
          const count = await tx.lineupMedia.count({ where: { lineupId: result.lineup.id } });
          if (count >= LINEUP_LIMITS.media) {
            throw conflict(`Limite de ${LINEUP_LIMITS.media} captures par lineup atteinte`);
          }
          const used = await tx.lineupMedia.aggregate({
            where: { lineup: scope },
            _sum: { bytes: true },
          });
          if ((used._sum.bytes ?? 0) + content.length > quota) {
            throw conflict('Espace de stockage des captures plein');
          }
          const created = await tx.lineupMedia.create({
            data: {
              lineupId: result.lineup.id,
              key,
              mime: image.mime,
              width: image.width,
              height: image.height,
              bytes: content.length,
              kind: request.query.kind,
              position: count,
              uploadedById: result.auth.user.id,
            },
          });
          await writeAudit(tx, {
            actorId: result.auth.user.id,
            action: 'lineup.media.add',
            targetType: 'lineup',
            targetId: result.lineup.id,
            metadata: { mediaId: created.id, mime: image.mime, bytes: content.length },
            requestId: request.id,
          });
          return created;
        });
        return reply.status(201).send(toMedia(media));
      } catch (error) {
        await removeMediaFiles(store, [key], request.log);
        throw error;
      }
    },
  );

  app.get(
    '/:id/media/:mediaId',
    {
      schema: {
        tags: ['lineups'],
        summary: 'Fichier d’une capture (après contrôle d’accès à la lineup)',
        params: mediaParams,
      },
    },
    async (request, reply) => {
      const result = await access(request, request.params.id);
      const media = await findMedia(result.lineup.id, request.params.mediaId);
      if (!(await store.exists(media.key))) throw notFound('Capture introuvable');
      reply
        .header('content-type', media.mime)
        .header('content-length', String(media.bytes))
        .header('x-content-type-options', 'nosniff')
        .header('content-disposition', 'inline')
        .header('content-security-policy', "default-src 'none'; sandbox")
        // Fichier immuable (clé propre) ; cache du navigateur de l'utilisateur seulement.
        .header('cache-control', 'private, max-age=86400');
      return reply.send(store.read(media.key));
    },
  );

  app.patch(
    '/:id/media/:mediaId',
    {
      schema: {
        tags: ['lineups'],
        summary: 'Modifier une capture (type, légende, place)',
        params: mediaParams,
        body: updateLineupMediaSchema,
        response: { 200: lineupMediaSchema },
      },
    },
    async (request) => {
      const result = await access(request, request.params.id);
      if (!result.permissions.edit) throw forbidden();
      const media = await findMedia(result.lineup.id, request.params.mediaId);
      const { kind, caption, position } = request.body;
      const updated = await app.db.$transaction(async (tx) => {
        if (position !== undefined && position !== media.position) {
          const all = await tx.lineupMedia.findMany({
            where: { lineupId: result.lineup.id },
            orderBy: { position: 'asc' },
            select: { id: true },
          });
          const order = all.map((row) => row.id).filter((id) => id !== media.id);
          order.splice(Math.min(position, order.length), 0, media.id);
          for (const [index, id] of order.entries()) {
            await tx.lineupMedia.update({ where: { id }, data: { position: index } });
          }
        }
        return tx.lineupMedia.update({
          where: { id: media.id },
          data: {
            ...(kind !== undefined ? { kind } : {}),
            ...(caption !== undefined ? { caption: caption || null } : {}),
          },
        });
      });
      return toMedia(updated);
    },
  );

  app.delete(
    '/:id/media/:mediaId',
    { schema: { tags: ['lineups'], summary: 'Supprimer une capture', params: mediaParams } },
    async (request, reply) => {
      const result = await access(request, request.params.id);
      if (!result.permissions.edit) throw forbidden();
      const media = await findMedia(result.lineup.id, request.params.mediaId);
      await app.db.$transaction(async (tx) => {
        await tx.lineupMedia.delete({ where: { id: media.id } });
        // Places recalculées (0, 1, 2…) après la suppression.
        await tx.lineupMedia.updateMany({
          where: { lineupId: result.lineup.id, position: { gt: media.position } },
          data: { position: { decrement: 1 } },
        });
        await writeAudit(tx, {
          actorId: result.auth.user.id,
          action: 'lineup.media.delete',
          targetType: 'lineup',
          targetId: result.lineup.id,
          metadata: { mediaId: media.id },
          requestId: request.id,
        });
      });
      await removeMediaFiles(store, [media.key], request.log);
      return reply.status(204).send();
    },
  );
}
