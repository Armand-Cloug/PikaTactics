import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { safeEqual } from '../../lib/crypto';
import { ApiError } from '../../lib/errors';
import { displayNameOf } from '../users/users.schemas';

/**
 * Routes internes appelées par le service collaboratif. Elles ne sont pas
 * sous /api (donc non routées par Traefik) et exigent INTERNAL_API_TOKEN.
 *
 * L'API reste l'unique autorité sur les permissions : le service
 * collaboratif demande une décision pour chaque connexion à un document.
 */
const documentNameSchema = z.string().regex(/^[a-z]+:[a-z0-9]{20,32}$/);

export async function internalRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.addHook('onRequest', async (request) => {
    const header = request.headers.authorization ?? '';
    const provided = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    if (!provided || !safeEqual(provided, app.env.INTERNAL_API_TOKEN)) {
      throw new ApiError('NOT_FOUND', 'Ressource introuvable');
    }
  });

  app.post(
    '/collab/authorize',
    {
      schema: {
        hide: true,
        body: z
          .object({ sessionToken: z.string().max(128), documentName: z.string().max(80) })
          .strict(),
        response: {
          200: z.object({
            allowed: z.boolean(),
            readOnly: z.boolean(),
            reason: z.string().optional(),
            user: z.object({ id: z.string(), name: z.string() }).optional(),
          }),
        },
      },
    },
    async (request) => {
      const auth = await app.sessions.resolve(request.body.sessionToken);
      if (!auth) return { allowed: false, readOnly: true, reason: 'UNAUTHENTICATED' };
      if (!documentNameSchema.safeParse(request.body.documentName).success) {
        return { allowed: false, readOnly: true, reason: 'INVALID_DOCUMENT' };
      }
      // Aucun type de document collaboratif n'existe encore (Tactical Board :
      // v0.2/v0.4). Refus explicite : l'identifiant ne vaut jamais autorisation.
      return {
        allowed: false,
        readOnly: true,
        reason: 'UNKNOWN_DOCUMENT',
        user: { id: auth.user.id, name: displayNameOf(auth.user) },
      };
    },
  );
}
