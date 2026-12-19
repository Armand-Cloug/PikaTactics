import { PLATFORM_ROLES } from '@pika-tactics/types';
import { idSchema, paginationSchema, safeText } from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { ApiError, notFound } from '../../lib/errors';
import { assertNotSelf, requirePlatformPermission } from '../../middleware/guards';
import { displayNameOf } from '../users/users.schemas';

const adminUserSchema = z.object({
  id: z.string(),
  steamId64: z.string(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
  platformRole: z.enum(PLATFORM_ROLES),
  bannedAt: z.iso.datetime().nullable(),
  banReason: z.string().nullable(),
  createdAt: z.iso.datetime(),
  lastLoginAt: z.iso.datetime().nullable(),
});

const auditEntrySchema = z.object({
  id: z.string(),
  action: z.string(),
  actor: z.object({ id: z.string(), name: z.string() }).nullable(),
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  metadata: z.unknown(),
  requestId: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

const userIdParams = z.object({ userId: idSchema });

export async function adminRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/users',
    {
      schema: {
        tags: ['admin'],
        summary: 'Liste des utilisateurs',
        querystring: paginationSchema.extend({ query: z.string().trim().max(64).optional() }),
        response: {
          200: z.object({ users: z.array(adminUserSchema), nextCursor: z.string().nullable() }),
        },
      },
    },
    async (request) => {
      requirePlatformPermission(request, 'admin.users.read');
      const { cursor, limit, query } = request.query;
      const users = await app.db.user.findMany({
        where: query
          ? {
              OR: [
                { steamId64: { startsWith: query } },
                { displayName: { contains: query } },
                { personaName: { contains: query } },
              ],
            }
          : undefined,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      const page = users.slice(0, limit);
      return {
        users: page.map((user) => ({
          id: user.id,
          steamId64: user.steamId64,
          name: displayNameOf(user),
          avatarUrl: user.avatarUrl,
          platformRole: user.platformRole,
          bannedAt: user.bannedAt?.toISOString() ?? null,
          banReason: user.banReason,
          createdAt: user.createdAt.toISOString(),
          lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
        })),
        nextCursor: users.length > limit ? (page.at(-1)?.id ?? null) : null,
      };
    },
  );

  app.post(
    '/users/:userId/ban',
    {
      schema: {
        tags: ['admin'],
        summary: 'Bannir un utilisateur (révoque toutes ses sessions)',
        params: userIdParams,
        body: z.object({ reason: safeText(3, 500) }).strict(),
      },
    },
    async (request, reply) => {
      const auth = requirePlatformPermission(request, 'admin.users.ban');
      assertNotSelf(auth.user.id, request.params.userId);
      const target = await app.db.user.findUnique({ where: { id: request.params.userId } });
      if (!target) throw notFound('Utilisateur introuvable');
      if (target.platformRole === 'ADMIN') {
        throw new ApiError('FORBIDDEN', 'Retirez d’abord le rôle administrateur');
      }
      await app.db.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: target.id },
          data: { bannedAt: new Date(), banReason: request.body.reason },
        });
        await tx.session.updateMany({
          where: { userId: target.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'admin.user.ban',
          targetType: 'user',
          targetId: target.id,
          requestId: request.id,
        });
      });
      app.collab.revalidate();
      return reply.status(204).send();
    },
  );

  app.post(
    '/users/:userId/unban',
    { schema: { tags: ['admin'], summary: 'Lever un bannissement', params: userIdParams } },
    async (request, reply) => {
      const auth = requirePlatformPermission(request, 'admin.users.ban');
      const result = await app.db.$transaction(async (tx) => {
        const updated = await tx.user.updateMany({
          where: { id: request.params.userId, bannedAt: { not: null } },
          data: { bannedAt: null, banReason: null },
        });
        if (updated.count > 0) {
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'admin.user.unban',
            targetType: 'user',
            targetId: request.params.userId,
            requestId: request.id,
          });
        }
        return updated.count;
      });
      if (result === 0) throw notFound('Utilisateur introuvable ou non banni');
      return reply.status(204).send();
    },
  );

  app.patch(
    '/users/:userId/role',
    {
      schema: {
        tags: ['admin'],
        summary: 'Modifier le rôle de plateforme',
        params: userIdParams,
        body: z.object({ role: z.enum(PLATFORM_ROLES) }).strict(),
      },
    },
    async (request, reply) => {
      const auth = requirePlatformPermission(request, 'admin.roles.manage');
      assertNotSelf(auth.user.id, request.params.userId);
      const target = await app.db.user.findUnique({ where: { id: request.params.userId } });
      if (!target) throw notFound('Utilisateur introuvable');
      if (target.bannedAt) throw new ApiError('CONFLICT', 'Utilisateur banni');
      await app.db.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: target.id },
          data: { platformRole: request.body.role },
        });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'admin.user.role',
          targetType: 'user',
          targetId: target.id,
          metadata: { from: target.platformRole, to: request.body.role },
          requestId: request.id,
        });
      });
      return reply.status(204).send();
    },
  );

  app.get(
    '/audit',
    {
      schema: {
        tags: ['admin'],
        summary: 'Journal d’audit',
        querystring: paginationSchema.extend({
          action: z
            .string()
            .regex(/^[a-z_.]{1,64}$/)
            .optional(),
        }),
        response: {
          200: z.object({ entries: z.array(auditEntrySchema), nextCursor: z.string().nullable() }),
        },
      },
    },
    async (request) => {
      requirePlatformPermission(request, 'admin.audit.read');
      const { cursor, limit, action } = request.query;
      const rows = await app.db.auditLog.findMany({
        where: action ? { action } : undefined,
        include: {
          actor: { select: { id: true, steamId64: true, displayName: true, personaName: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      const page = rows.slice(0, limit);
      return {
        entries: page.map((row) => ({
          id: row.id,
          action: row.action,
          actor: row.actor ? { id: row.actor.id, name: displayNameOf(row.actor) } : null,
          targetType: row.targetType,
          targetId: row.targetId,
          metadata: row.metadata,
          requestId: row.requestId,
          createdAt: row.createdAt.toISOString(),
        })),
        nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
      };
    },
  );

  app.get(
    '/system',
    {
      schema: {
        tags: ['admin'],
        summary: 'État des services et compteurs techniques',
      },
    },
    async (request) => {
      requirePlatformPermission(request, 'admin.access');
      const [database, cache] = await Promise.all([
        app.db.$queryRaw`SELECT 1`.then(() => 'ok' as const).catch(() => 'error' as const),
        app.redis
          .ping()
          .then(() => 'ok' as const)
          .catch(() => 'error' as const),
      ]);
      const [users, activeSessions, teams] = await Promise.all([
        app.db.user.count(),
        app.db.session.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } }),
        app.db.team.count(),
      ]);
      return {
        version: app.env.APP_VERSION,
        commit: app.env.APP_COMMIT ?? null,
        services: {
          database,
          cache,
          steamProfileApi: app.env.STEAM_WEB_API_KEY ? 'configured' : 'public_profile',
          leetify: app.leetify.configured ? 'configured' : 'not_configured',
        },
        counts: { users, activeSessions, teams },
        metrics: app.metrics.snapshot(),
      };
    },
  );
}
