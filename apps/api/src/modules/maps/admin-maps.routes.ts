import { Prisma } from '@pika-tactics/database';
import {
  createGameMapSchema,
  gameMapSlugSchema,
  updateGameMapSchema,
} from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AssetStore } from '../../lib/asset-store';
import { writeAudit } from '../../lib/audit';
import { ApiError, conflict, notFound } from '../../lib/errors';
import { inspectImage } from '../../lib/images';
import { requirePlatformPermission } from '../../middleware/guards';
import { backgroundUrl, mapCalloutViewSchema, parseCallouts } from './maps.service';

export const MAX_BACKGROUND_BYTES = 12 * 1024 * 1024;
export const BACKGROUND_SIZE = { min: 512, max: 4096 } as const;
const IMAGE_TYPES = ['image/png', 'image/webp', 'image/jpeg'];

const adminMapSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  active: z.boolean(),
  background: z
    .object({
      url: z.string(),
      mime: z.string(),
      width: z.number().int(),
      height: z.number().int(),
      bytes: z.number().int(),
    })
    .nullable(),
  sourcePath: z.string().nullable(),
  gameBuild: z.string().nullable(),
  extractedAt: z.string().nullable(),
  overviewPosX: z.number().nullable(),
  overviewPosY: z.number().nullable(),
  overviewScale: z.number().nullable(),
  callouts: z.array(mapCalloutViewSchema),
  strategyCount: z.number().int(),
  updatedAt: z.iso.datetime(),
});

type GameMapRow = Prisma.GameMapGetPayload<object>;

function toAdminMap(map: GameMapRow, strategyCount: number) {
  const url = backgroundUrl(map);
  return {
    id: map.id,
    slug: map.slug,
    name: map.name,
    active: map.active,
    background:
      url && map.backgroundMime && map.backgroundWidth && map.backgroundHeight
        ? {
            url,
            mime: map.backgroundMime,
            width: map.backgroundWidth,
            height: map.backgroundHeight,
            bytes: map.backgroundBytes ?? 0,
          }
        : null,
    sourcePath: map.sourcePath,
    gameBuild: map.gameBuild,
    extractedAt: map.extractedAt ? map.extractedAt.toISOString().slice(0, 10) : null,
    overviewPosX: map.overviewPosX,
    overviewPosY: map.overviewPosY,
    overviewScale: map.overviewScale,
    callouts: parseCallouts(map.callouts),
    strategyCount,
    updatedAt: map.updatedAt.toISOString(),
  };
}

const slugParams = z.object({ slug: gameMapSlugSchema });

function dateOrNull(value: string | null | undefined) {
  if (value === undefined) return undefined;
  return value === null ? null : new Date(`${value}T00:00:00.000Z`);
}

export async function adminMapsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const store = new AssetStore(app.env.ASSETS_DIR);

  // Corps binaire limité à ce périmètre (téléversement des fonds de carte).
  app.addContentTypeParser(
    IMAGE_TYPES,
    { parseAs: 'buffer', bodyLimit: MAX_BACKGROUND_BYTES },
    (_request, body, done) => done(null, body),
  );

  async function strategyCount(slug: string) {
    return app.db.strategy.count({ where: { mapSlug: slug } });
  }

  async function loadMap(slug: string) {
    const map = await app.db.gameMap.findUnique({ where: { slug } });
    if (!map) throw notFound('Carte introuvable');
    return map;
  }

  app.get(
    '/',
    {
      schema: {
        tags: ['admin'],
        summary: 'Référentiel des cartes du jeu (toutes, actives ou non)',
        response: { 200: z.object({ maps: z.array(adminMapSchema) }) },
      },
    },
    async (request) => {
      requirePlatformPermission(request, 'admin.referential.manage');
      const [maps, counts] = await Promise.all([
        app.db.gameMap.findMany({ orderBy: { slug: 'asc' } }),
        app.db.strategy.groupBy({ by: ['mapSlug'], _count: { _all: true } }),
      ]);
      const countBySlug = new Map(counts.map((row) => [row.mapSlug, row._count._all]));
      return { maps: maps.map((map) => toAdminMap(map, countBySlug.get(map.slug) ?? 0)) };
    },
  );

  app.get(
    '/:slug',
    {
      schema: {
        tags: ['admin'],
        summary: 'Détail d’une carte du référentiel',
        params: slugParams,
        response: { 200: adminMapSchema },
      },
    },
    async (request) => {
      requirePlatformPermission(request, 'admin.referential.manage');
      const map = await loadMap(request.params.slug);
      return toAdminMap(map, await strategyCount(map.slug));
    },
  );

  app.post(
    '/',
    {
      schema: {
        tags: ['admin'],
        summary: 'Déclarer une carte du jeu (inactive jusqu’à l’import du fond)',
        body: createGameMapSchema,
        response: { 201: adminMapSchema },
      },
    },
    async (request, reply) => {
      const auth = requirePlatformPermission(request, 'admin.referential.manage');
      const body = request.body;
      try {
        const map = await app.db.$transaction(async (tx) => {
          const created = await tx.gameMap.create({
            data: {
              slug: body.slug,
              name: body.name,
              sourcePath: body.sourcePath ?? null,
              gameBuild: body.gameBuild || null,
              extractedAt: dateOrNull(body.extractedAt) ?? null,
              overviewPosX: body.overviewPosX ?? null,
              overviewPosY: body.overviewPosY ?? null,
              overviewScale: body.overviewScale ?? null,
              callouts: [],
            },
          });
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'admin.map.create',
            targetType: 'map',
            targetId: created.id,
            metadata: { slug: created.slug },
            requestId: request.id,
          });
          return created;
        });
        return reply.status(201).send(toAdminMap(map, 0));
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw conflict('Cette carte existe déjà');
        }
        throw error;
      }
    },
  );

  app.patch(
    '/:slug',
    {
      schema: {
        tags: ['admin'],
        summary: 'Modifier une carte (nom, provenance, calibration, callouts, activation)',
        params: slugParams,
        body: updateGameMapSchema,
        response: { 200: adminMapSchema },
      },
    },
    async (request) => {
      const auth = requirePlatformPermission(request, 'admin.referential.manage');
      const current = await loadMap(request.params.slug);
      const body = request.body;
      if (body.active === true && !current.backgroundKey) {
        throw new ApiError('VALIDATION_FAILED', 'Importer un fond avant d’activer la carte');
      }
      const map = await app.db.$transaction(async (tx) => {
        const updated = await tx.gameMap.update({
          where: { id: current.id },
          data: {
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.active !== undefined ? { active: body.active } : {}),
            ...(body.callouts !== undefined ? { callouts: body.callouts } : {}),
            ...(body.sourcePath !== undefined ? { sourcePath: body.sourcePath } : {}),
            ...(body.gameBuild !== undefined ? { gameBuild: body.gameBuild || null } : {}),
            ...(body.extractedAt !== undefined
              ? { extractedAt: dateOrNull(body.extractedAt) }
              : {}),
            ...(body.overviewPosX !== undefined ? { overviewPosX: body.overviewPosX } : {}),
            ...(body.overviewPosY !== undefined ? { overviewPosY: body.overviewPosY } : {}),
            ...(body.overviewScale !== undefined ? { overviewScale: body.overviewScale } : {}),
          },
        });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'admin.map.update',
          targetType: 'map',
          targetId: updated.id,
          metadata: { slug: updated.slug, fields: Object.keys(body) },
          requestId: request.id,
        });
        return updated;
      });
      return toAdminMap(map, await strategyCount(map.slug));
    },
  );

  app.put(
    '/:slug/background',
    {
      config: { rateLimit: { max: 30, timeWindow: '1 hour' } },
      bodyLimit: MAX_BACKGROUND_BYTES,
      schema: {
        tags: ['admin'],
        summary: 'Importer le fond (radar) : corps binaire PNG, WebP ou JPEG, image carrée',
        params: slugParams,
        consumes: IMAGE_TYPES,
        response: { 200: adminMapSchema },
      },
    },
    async (request) => {
      const auth = requirePlatformPermission(request, 'admin.referential.manage');
      const current = await loadMap(request.params.slug);
      if (!Buffer.isBuffer(request.body)) {
        throw new ApiError('VALIDATION_FAILED', 'Corps binaire attendu (image/png, webp ou jpeg)');
      }
      const content = request.body;
      const image = inspectImage(content);
      if (!image) {
        throw new ApiError('VALIDATION_FAILED', 'Format non reconnu : PNG, WebP ou JPEG attendu');
      }
      if (image.mime !== request.headers['content-type']?.split(';')[0]?.trim()) {
        throw new ApiError('VALIDATION_FAILED', 'Le type déclaré ne correspond pas au contenu');
      }
      if (
        image.width !== image.height ||
        image.width < BACKGROUND_SIZE.min ||
        image.width > BACKGROUND_SIZE.max
      ) {
        throw new ApiError(
          'VALIDATION_FAILED',
          `Image carrée de ${BACKGROUND_SIZE.min} à ${BACKGROUND_SIZE.max} px attendue`,
          { width: image.width, height: image.height },
        );
      }
      const key = await store.put(content, image.extension);
      const map = await app.db.$transaction(async (tx) => {
        const updated = await tx.gameMap.update({
          where: { id: current.id },
          data: {
            backgroundKey: key,
            backgroundMime: image.mime,
            backgroundWidth: image.width,
            backgroundHeight: image.height,
            backgroundBytes: content.length,
          },
        });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'admin.map.background',
          targetType: 'map',
          targetId: updated.id,
          metadata: {
            slug: updated.slug,
            mime: image.mime,
            width: image.width,
            bytes: content.length,
          },
          requestId: request.id,
        });
        return updated;
      });
      if (current.backgroundKey && current.backgroundKey !== key) {
        const stillUsed = await app.db.gameMap.count({
          where: { backgroundKey: current.backgroundKey },
        });
        if (stillUsed === 0) await store.remove(current.backgroundKey);
      }
      return toAdminMap(map, await strategyCount(map.slug));
    },
  );

  app.delete(
    '/:slug',
    {
      schema: {
        tags: ['admin'],
        summary: 'Supprimer une carte non utilisée par des stratégies',
        params: slugParams,
      },
    },
    async (request, reply) => {
      const auth = requirePlatformPermission(request, 'admin.referential.manage');
      const map = await loadMap(request.params.slug);
      if ((await strategyCount(map.slug)) > 0) {
        throw conflict('Carte utilisée par des stratégies : la désactiver plutôt');
      }
      await app.db.$transaction(async (tx) => {
        await tx.gameMap.delete({ where: { id: map.id } });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'admin.map.delete',
          targetType: 'map',
          targetId: map.id,
          metadata: { slug: map.slug },
          requestId: request.id,
        });
      });
      if (map.backgroundKey) {
        const stillUsed = await app.db.gameMap.count({
          where: { backgroundKey: map.backgroundKey },
        });
        if (stillUsed === 0) await store.remove(map.backgroundKey);
      }
      return reply.status(204).send();
    },
  );
}
