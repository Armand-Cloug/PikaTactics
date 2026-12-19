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
import { requirePlatformPermission } from '../../middleware/guards';
import {
  BACKGROUND_TYPES,
  MAX_BACKGROUND_BYTES,
  releaseBackground,
  validateBackground,
} from './backgrounds';
import { backgroundUrl, mapCalloutViewSchema, parseCallouts } from './maps.service';

export const adminMapSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  active: z.boolean(),
  activeDuty: z.boolean(),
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
  /** Version de la carte (Utility Lab) et lineups qui l'utilisent (v0.5). */
  layoutVersion: z.number().int(),
  layoutChangedAt: z.iso.datetime().nullable(),
  lineupCount: z.number().int(),
  updatedAt: z.iso.datetime(),
});

type GameMapRow = Prisma.GameMapGetPayload<object>;

interface MapUsage {
  strategies: number;
  lineups: number;
}

function toAdminMap(map: GameMapRow, usage: MapUsage) {
  const url = backgroundUrl(map);
  return {
    id: map.id,
    slug: map.slug,
    name: map.name,
    active: map.active,
    activeDuty: map.activeDuty,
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
    lowerSourcePath: map.lowerKey ? map.lowerSourcePath : null,
    gameBuild: map.gameBuild,
    extractedAt: map.extractedAt ? map.extractedAt.toISOString().slice(0, 10) : null,
    overviewPosX: map.overviewPosX,
    overviewPosY: map.overviewPosY,
    overviewScale: map.overviewScale,
    callouts: parseCallouts(map.callouts),
    strategyCount: usage.strategies,
    layoutVersion: map.layoutVersion,
    layoutChangedAt: map.layoutChangedAt?.toISOString() ?? null,
    lineupCount: usage.lineups,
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
    BACKGROUND_TYPES,
    { parseAs: 'buffer', bodyLimit: MAX_BACKGROUND_BYTES },
    (_request, body, done) => done(null, body),
  );

  async function usageOf(slug: string): Promise<MapUsage> {
    const [strategies, lineups] = await Promise.all([
      app.db.strategy.count({ where: { mapSlug: slug } }),
      app.db.lineup.count({ where: { mapSlug: slug } }),
    ]);
    return { strategies, lineups };
  }

  /** Nouvelle version de la carte : les lineups vérifiées deviennent « à revérifier ». */
  const nextLayout = () => ({
    layoutVersion: { increment: 1 },
    layoutChangedAt: new Date(),
  });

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
      const [maps, counts, lineupCounts] = await Promise.all([
        app.db.gameMap.findMany({ orderBy: { slug: 'asc' } }),
        app.db.strategy.groupBy({ by: ['mapSlug'], _count: { _all: true } }),
        app.db.lineup.groupBy({ by: ['mapSlug'], _count: { _all: true } }),
      ]);
      const countBySlug = new Map(counts.map((row) => [row.mapSlug, row._count._all]));
      const lineupsBySlug = new Map(lineupCounts.map((row) => [row.mapSlug, row._count._all]));
      return {
        maps: maps.map((map) =>
          toAdminMap(map, {
            strategies: countBySlug.get(map.slug) ?? 0,
            lineups: lineupsBySlug.get(map.slug) ?? 0,
          }),
        ),
      };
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
      return toAdminMap(map, await usageOf(map.slug));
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
        return reply.status(201).send(toAdminMap(map, { strategies: 0, lineups: 0 }));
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
      // Calibration modifiée : les positions issues des coordonnées du jeu changent.
      const calibrationChanged =
        (body.overviewPosX !== undefined && body.overviewPosX !== current.overviewPosX) ||
        (body.overviewPosY !== undefined && body.overviewPosY !== current.overviewPosY) ||
        (body.overviewScale !== undefined && body.overviewScale !== current.overviewScale);
      const map = await app.db.$transaction(async (tx) => {
        const updated = await tx.gameMap.update({
          where: { id: current.id },
          data: {
            ...(calibrationChanged ? nextLayout() : {}),
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.active !== undefined ? { active: body.active } : {}),
            ...(body.activeDuty !== undefined ? { activeDuty: body.activeDuty } : {}),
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
      return toAdminMap(map, await usageOf(map.slug));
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
        consumes: BACKGROUND_TYPES,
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
      const image = validateBackground(
        content,
        request.headers['content-type']?.split(';')[0]?.trim(),
      );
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
            ...(current.backgroundKey && current.backgroundKey !== key ? nextLayout() : {}),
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
      if (current.backgroundKey !== key) {
        await releaseBackground(app.db, store, current.backgroundKey);
      }
      return toAdminMap(map, await usageOf(map.slug));
    },
  );

  app.post(
    '/:slug/version',
    {
      schema: {
        tags: ['admin'],
        summary: 'Déclarer une nouvelle version de la carte (lineups à revérifier)',
        params: slugParams,
        body: z.object({ confirmation: z.string() }).strict(),
        response: { 200: adminMapSchema },
      },
    },
    async (request) => {
      const auth = requirePlatformPermission(request, 'admin.referential.manage');
      const current = await loadMap(request.params.slug);
      if (request.body.confirmation !== current.slug) {
        throw new ApiError(
          'VALIDATION_FAILED',
          'Confirmation incorrecte : saisir le nom de la carte',
        );
      }
      const map = await app.db.$transaction(async (tx) => {
        const updated = await tx.gameMap.update({ where: { id: current.id }, data: nextLayout() });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'admin.map.version',
          targetType: 'map',
          targetId: updated.id,
          metadata: { slug: updated.slug, version: updated.layoutVersion },
          requestId: request.id,
        });
        return updated;
      });
      return toAdminMap(map, await usageOf(map.slug));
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
      const usage = await usageOf(map.slug);
      if (usage.strategies > 0 || usage.lineups > 0) {
        throw conflict('Carte utilisée par des stratégies ou des lineups : la désactiver plutôt');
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
      await releaseBackground(app.db, store, map.backgroundKey);
      await releaseBackground(app.db, store, map.lowerKey);
      return reply.status(204).send();
    },
  );
}
