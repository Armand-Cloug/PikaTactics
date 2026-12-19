import {
  deleteAccountSchema,
  updatePreferencesSchema,
  updateProfileSchema,
} from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { writeAudit } from '../../lib/audit';
import { requireAuth } from '../../middleware/guards';
import { lineupMediaStore, removeMediaFiles } from '../lineups/lineups.service';
import { clearSessionCookie } from '../../plugins/security';
import { currentUserSchema } from './users.schemas';
import {
  deleteAccount,
  exportUserData,
  getCurrentUser,
  updatePreferences,
  updateProfile,
} from './users.service';

export async function usersRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/me',
    {
      schema: {
        tags: ['users'],
        summary: 'Profil de l’utilisateur connecté',
        response: { 200: currentUserSchema },
      },
    },
    async (request) => getCurrentUser(app.db, requireAuth(request).user.id),
  );

  app.patch(
    '/me',
    {
      schema: {
        tags: ['users'],
        summary: 'Modifier le pseudo et la bio',
        body: updateProfileSchema,
        response: { 200: currentUserSchema },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      await updateProfile(app.db, auth.user.id, request.body, request.id);
      return getCurrentUser(app.db, auth.user.id);
    },
  );

  app.patch(
    '/me/preferences',
    {
      schema: {
        tags: ['users'],
        summary: 'Modifier les préférences (langue, confidentialité, animations)',
        body: updatePreferencesSchema,
        response: { 200: currentUserSchema },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      await updatePreferences(app.db, auth.user.id, request.body, request.id);
      return getCurrentUser(app.db, auth.user.id);
    },
  );

  app.get(
    '/me/export',
    {
      config: { rateLimit: { max: 5, timeWindow: '1 hour' } },
      schema: { tags: ['users'], summary: 'Export des données personnelles (JSON)' },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      const data = await exportUserData(app.db, auth.user.id);
      await writeAudit(app.db, {
        actorId: auth.user.id,
        action: 'user.export',
        requestId: request.id,
      });
      reply.header('content-disposition', 'attachment; filename="pika-tactics-export.json"');
      return data;
    },
  );

  app.delete(
    '/me',
    {
      config: { rateLimit: { max: 5, timeWindow: '1 hour' } },
      schema: {
        tags: ['users'],
        summary: 'Supprimer définitivement le compte',
        body: deleteAccountSchema,
      },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      const mediaKeys = await deleteAccount(app.db, auth.user.id, request.id);
      // Cache Leetify temporaire du compte supprimé : effacé immédiatement.
      await app.leetify.forgetPlayer(auth.user.steamId64);
      await removeMediaFiles(lineupMediaStore(app.env.ASSETS_DIR), mediaKeys, request.log);
      clearSessionCookie(app, reply);
      app.collab.revalidate();
      return reply.status(204).send();
    },
  );
}
