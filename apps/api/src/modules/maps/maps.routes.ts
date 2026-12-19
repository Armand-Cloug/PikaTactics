import { mapSlugSchema } from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AssetStore } from '../../lib/asset-store';
import { notFound } from '../../lib/errors';
import { findUsableMap, listUsableMaps, mapDetailSchema, mapSummarySchema } from './maps.service';

const slugParams = z.object({ slug: mapSlugSchema });

/**
 * Catalogue des cartes actives : lisible sans compte depuis la v0.9 (vues
 * publiques du Community Hub). Seules les cartes actives sont servies ; un
 * administrateur connecté voit aussi le fond des cartes en préparation.
 */
export async function mapsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const store = new AssetStore(app.env.ASSETS_DIR);

  app.get(
    '/',
    {
      schema: {
        tags: ['maps'],
        summary: 'Cartes actives (lisible sans compte)',
        response: { 200: z.object({ maps: z.array(mapSummarySchema) }) },
      },
    },
    async () => ({ maps: await listUsableMaps(app.db) }),
  );

  app.get(
    '/:slug',
    {
      schema: {
        tags: ['maps'],
        summary: 'Détail d’une carte active (callouts, dessin vectoriel, provenance)',
        params: slugParams,
        response: { 200: mapDetailSchema },
      },
    },
    async (request) => {
      const map = await findUsableMap(app.db, request.params.slug);
      if (!map) throw notFound('Carte introuvable');
      return map;
    },
  );

  /**
   * Fond de carte. Accessible aux administrateurs même pour une carte
   * inactive (préparation). Réponse immuable : l'URL porte l'empreinte.
   */
  app.get(
    '/:slug/background',
    {
      schema: {
        tags: ['maps'],
        summary: 'Image de fond (radar) de la carte',
        params: slugParams,
        querystring: z.object({
          v: z.string().max(64).optional(),
          level: z.enum(['main', 'lower']).default('main'),
        }),
      },
    },
    async (request, reply) => {
      const isAdmin = request.auth?.user.platformRole === 'ADMIN';
      const map = await app.db.gameMap.findFirst({
        where: { slug: request.params.slug, ...(isAdmin ? {} : { active: true }) },
        select: {
          backgroundKey: true,
          backgroundMime: true,
          backgroundBytes: true,
          lowerKey: true,
          lowerMime: true,
          lowerBytes: true,
        },
      });
      const lower = request.query.level === 'lower';
      const file = map
        ? lower
          ? { key: map.lowerKey, mime: map.lowerMime, bytes: map.lowerBytes }
          : { key: map.backgroundKey, mime: map.backgroundMime, bytes: map.backgroundBytes }
        : null;
      if (!file?.key || !file.mime || !(await store.exists(file.key))) {
        throw notFound('Fond de carte introuvable');
      }
      reply
        .header('content-type', file.mime)
        .header('x-content-type-options', 'nosniff')
        .header('content-disposition', 'inline')
        // Privé : un administrateur peut lire le fond d'une carte inactive.
        .header('cache-control', 'private, max-age=31536000, immutable');
      if (file.bytes) reply.header('content-length', String(file.bytes));
      return reply.send(store.read(file.key));
    },
  );
}
