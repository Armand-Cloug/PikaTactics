import { platformRoleHas, teamRoleHas } from '@pika-tactics/types';
import {
  COMMUNITY_LIMITS,
  PUBLICATION_KINDS,
  createCommunityCommentSchema,
  createReportSchema,
  duplicatePublicationSchema,
  idSchema,
  publicationAccessQuerySchema,
  ratePublicationSchema,
  updateCommunityCommentSchema,
} from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { ApiError, conflict, forbidden, notFound } from '../../lib/errors';
import { requireAuth } from '../../middleware/guards';
import { duplicatePublication } from './community.copy';
import {
  authorSchema,
  commentBlock,
  communityMediaStore,
  loadPublicationAccess,
  ratingBlock,
  readSnapshot,
  refreshRatingAverage,
  toAuthor,
  type PublicationAccess,
} from './community.service';

const idParams = z.object({ id: idSchema });
const commentParams = z.object({ commentId: idSchema });
const HOUR = 60 * 60 * 1000;

const ratingResponse = z.object({
  rating: z.number().int().nullable(),
  ratingCount: z.number().int(),
  ratingAverage: z.number().nullable(),
});

export const communityCommentSchema = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  author: authorSchema.nullable(),
  /** null : commentaire masqué par la modération (texte réservé à son auteur et à la modération). */
  body: z.string().nullable(),
  status: z.enum(['VISIBLE', 'HIDDEN']),
  hiddenReason: z.string().nullable(),
  createdAt: z.iso.datetime(),
  editedAt: z.iso.datetime().nullable(),
  permissions: z.object({ edit: z.boolean(), delete: z.boolean() }),
});

const authorSelect = {
  select: { id: true, displayName: true, personaName: true, steamId64: true, avatarUrl: true },
} as const;

const commentSelect = {
  id: true,
  parentId: true,
  authorId: true,
  body: true,
  status: true,
  hiddenReason: true,
  createdAt: true,
  editedAt: true,
  author: authorSelect,
} as const;

type CommentRow = {
  id: string;
  parentId: string | null;
  authorId: string;
  body: string;
  status: 'VISIBLE' | 'HIDDEN';
  hiddenReason: string | null;
  createdAt: Date;
  editedAt: Date | null;
  author: Parameters<typeof toAuthor>[0];
};

interface CommentViewer {
  userId: string | null;
  canManage: boolean;
  canModerate: boolean;
}

function viewerOf(access: PublicationAccess): CommentViewer {
  return {
    userId: access.auth?.user.id ?? null,
    canManage: access.canManage,
    canModerate: access.canModerate,
  };
}

function toComment(row: CommentRow, access: CommentViewer) {
  const userId = access.userId;
  const own = userId !== null && row.authorId === userId;
  const reveal = row.status === 'VISIBLE' || own || access.canModerate;
  return {
    id: row.id,
    parentId: row.parentId,
    author: toAuthor(row.author),
    body: reveal ? row.body : null,
    status: row.status,
    hiddenReason: own || access.canModerate ? row.hiddenReason : null,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt?.toISOString() ?? null,
    permissions: {
      edit: own && row.status === 'VISIBLE',
      // L'auteur du commentaire, la gestion de la publication et la modération.
      delete: own || access.canManage || access.canModerate,
    },
  };
}

/** Notes, favoris, commentaires, duplication et signalements : /api/v1/community */
export async function communityInteractionsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const store = communityMediaStore(app.env.ASSETS_DIR);

  async function access(request: FastifyRequest, id: string, token: string | undefined) {
    return loadPublicationAccess(app, request, id, token);
  }

  // ─── Notes ──────────────────────────────────────────────────────────────────

  app.put(
    '/publications/:id/rating',
    {
      config: { rateLimit: { max: 120, timeWindow: '1 hour' } },
      schema: {
        tags: ['community'],
        summary:
          'Noter de 1 à 5 (ni l’auteur, ni l’équipe éditrice, ni un compte de moins de 24 h)',
        params: idParams,
        querystring: publicationAccessQuerySchema,
        body: ratePublicationSchema,
        response: { 200: ratingResponse },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const result = await access(request, request.params.id, request.query.k);
      const blocked = await ratingBlock(app.db, result);
      if (blocked === 'author' || blocked === 'team') {
        throw forbidden('Vous ne pouvez pas noter une publication de votre équipe ou la vôtre');
      }
      if (blocked === 'new-account') {
        throw forbidden(
          `Compte trop récent : notes possibles après ${COMMUNITY_LIMITS.minAccountAgeHours} h`,
        );
      }
      const value = request.body.value;
      const publicationId = result.row.id;
      return app.db.$transaction(async (tx) => {
        const previous = await tx.communityRating.findUnique({
          where: { publicationId_userId: { publicationId, userId: auth.user.id } },
        });
        await tx.communityRating.upsert({
          where: { publicationId_userId: { publicationId, userId: auth.user.id } },
          create: { publicationId, userId: auth.user.id, value },
          update: { value },
        });
        await tx.communityPublication.update({
          where: { id: publicationId },
          data: {
            ratingSum: { increment: value - (previous?.value ?? 0) },
            ...(previous ? {} : { ratingCount: { increment: 1 } }),
          },
        });
        await refreshRatingAverage(tx, publicationId);
        const stats = await tx.communityPublication.findUniqueOrThrow({
          where: { id: publicationId },
          select: { ratingCount: true, ratingAverage: true },
        });
        return { rating: value, ...stats };
      });
    },
  );

  app.delete(
    '/publications/:id/rating',
    {
      schema: {
        tags: ['community'],
        summary: 'Retirer sa note',
        params: idParams,
        querystring: publicationAccessQuerySchema,
        response: { 200: ratingResponse },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const result = await access(request, request.params.id, request.query.k);
      const publicationId = result.row.id;
      return app.db.$transaction(async (tx) => {
        const previous = await tx.communityRating.findUnique({
          where: { publicationId_userId: { publicationId, userId: auth.user.id } },
        });
        if (previous) {
          await tx.communityRating.delete({
            where: { publicationId_userId: { publicationId, userId: auth.user.id } },
          });
          await tx.communityPublication.update({
            where: { id: publicationId },
            data: { ratingSum: { decrement: previous.value }, ratingCount: { decrement: 1 } },
          });
          await refreshRatingAverage(tx, publicationId);
        }
        const stats = await tx.communityPublication.findUniqueOrThrow({
          where: { id: publicationId },
          select: { ratingCount: true, ratingAverage: true },
        });
        return { rating: null, ...stats };
      });
    },
  );

  // ─── Favoris ────────────────────────────────────────────────────────────────

  const favoriteResponse = z.object({
    favorite: z.boolean(),
    favoriteCount: z.number().int(),
  });

  app.put(
    '/publications/:id/favorite',
    {
      config: { rateLimit: { max: 240, timeWindow: '1 hour' } },
      schema: {
        tags: ['community'],
        summary: 'Ajouter aux favoris',
        params: idParams,
        querystring: publicationAccessQuerySchema,
        response: { 200: favoriteResponse },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const result = await access(request, request.params.id, request.query.k);
      const publicationId = result.row.id;
      return app.db.$transaction(async (tx) => {
        const created = await tx.communityFavorite.createMany({
          data: [{ publicationId, userId: auth.user.id }],
          skipDuplicates: true,
        });
        const row = await tx.communityPublication.update({
          where: { id: publicationId },
          data: created.count > 0 ? { favoriteCount: { increment: 1 } } : {},
          select: { favoriteCount: true },
        });
        return { favorite: true, favoriteCount: row.favoriteCount };
      });
    },
  );

  app.delete(
    '/publications/:id/favorite',
    {
      schema: {
        tags: ['community'],
        summary: 'Retirer des favoris',
        params: idParams,
        querystring: publicationAccessQuerySchema,
        response: { 200: favoriteResponse },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      // Un favori se retire même si la publication n'est plus lisible.
      const publicationId = request.params.id;
      return app.db.$transaction(async (tx) => {
        const removed = await tx.communityFavorite.deleteMany({
          where: { publicationId, userId: auth.user.id },
        });
        if (removed.count === 0) {
          await access(request, publicationId, request.query.k);
        }
        const row = await tx.communityPublication.update({
          where: { id: publicationId },
          data: removed.count > 0 ? { favoriteCount: { decrement: 1 } } : {},
          select: { favoriteCount: true },
        });
        return { favorite: false, favoriteCount: row.favoriteCount };
      });
    },
  );

  // ─── Commentaires ───────────────────────────────────────────────────────────

  app.get(
    '/publications/:id/comments',
    {
      schema: {
        tags: ['community'],
        summary: 'Commentaires (texte brut, réponses sur un niveau)',
        params: idParams,
        querystring: publicationAccessQuerySchema,
        response: { 200: z.object({ comments: z.array(communityCommentSchema) }) },
      },
    },
    async (request) => {
      const result = await access(request, request.params.id, request.query.k);
      const rows = await app.db.communityComment.findMany({
        where: { publicationId: result.row.id },
        select: commentSelect,
        orderBy: { createdAt: 'asc' },
        take: COMMUNITY_LIMITS.commentsPerPublication,
      });
      return { comments: rows.map((row) => toComment(row, viewerOf(result))) };
    },
  );

  app.post(
    '/publications/:id/comments',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['community'],
        summary: 'Commenter (compte de plus de 24 h, 20 par heure, deux liens au plus)',
        params: idParams,
        querystring: publicationAccessQuerySchema,
        body: createCommunityCommentSchema,
        response: { 201: communityCommentSchema },
      },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      const result = await access(request, request.params.id, request.query.k);
      const blocked = commentBlock(result);
      if (blocked === 'disabled') throw forbidden('Commentaires désactivés par l’auteur');
      if (blocked === 'new-account') {
        throw forbidden(
          `Compte trop récent : commentaires possibles après ${COMMUNITY_LIMITS.minAccountAgeHours} h`,
        );
      }
      const { body, parentId } = request.body;
      const now = Date.now();
      const created = await app.db.$transaction(async (tx) => {
        if (parentId) {
          const parent = await tx.communityComment.findFirst({
            where: { id: parentId, publicationId: result.row.id },
            select: { parentId: true },
          });
          if (!parent) throw notFound('Commentaire introuvable');
          if (parent.parentId) {
            throw new ApiError('VALIDATION_FAILED', 'Réponse à une réponse impossible');
          }
        }
        const [recent, duplicate, total] = await Promise.all([
          tx.communityComment.count({
            where: { authorId: auth.user.id, createdAt: { gte: new Date(now - HOUR) } },
          }),
          tx.communityComment.count({
            where: {
              authorId: auth.user.id,
              body,
              createdAt: {
                gte: new Date(now - COMMUNITY_LIMITS.duplicateCommentMinutes * 60 * 1000),
              },
            },
          }),
          tx.communityComment.count({ where: { publicationId: result.row.id } }),
        ]);
        if (recent >= COMMUNITY_LIMITS.commentsPerHour) {
          throw new ApiError(
            'RATE_LIMITED',
            `${COMMUNITY_LIMITS.commentsPerHour} commentaires par heure au plus`,
          );
        }
        if (duplicate > 0) throw conflict('Commentaire identique déjà envoyé');
        if (total >= COMMUNITY_LIMITS.commentsPerPublication) {
          throw conflict('Nombre maximal de commentaires atteint');
        }
        const row = await tx.communityComment.create({
          data: {
            publicationId: result.row.id,
            authorId: auth.user.id,
            parentId: parentId ?? null,
            body,
          },
          select: commentSelect,
        });
        await tx.communityPublication.update({
          where: { id: result.row.id },
          data: { commentCount: { increment: 1 } },
        });
        return row;
      });
      return reply.status(201).send(toComment(created, viewerOf(result)));
    },
  );

  async function loadComment(request: FastifyRequest, commentId: string) {
    const comment = await app.db.communityComment.findUnique({
      where: { id: commentId },
      select: { ...commentSelect, publicationId: true },
    });
    if (!comment) throw notFound('Commentaire introuvable');
    // Gestion et modération lisent sans jeton ; l'auteur du commentaire aussi.
    const auth = requireAuth(request);
    const result = await loadPublicationAccess(
      app,
      request,
      comment.publicationId,
      undefined,
    ).catch((error: unknown) => {
      if (comment.authorId === auth.user.id) return null;
      throw error;
    });
    return { comment, result, auth };
  }

  app.patch(
    '/comments/:commentId',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['community'],
        summary: 'Modifier son commentaire',
        params: commentParams,
        body: updateCommunityCommentSchema,
        response: { 200: communityCommentSchema },
      },
    },
    async (request) => {
      const { comment, result, auth } = await loadComment(request, request.params.commentId);
      if (comment.authorId !== auth.user.id) throw forbidden();
      if (comment.status !== 'VISIBLE') throw conflict('Commentaire masqué par la modération');
      const updated = await app.db.communityComment.update({
        where: { id: comment.id },
        data: { body: request.body.body, editedAt: new Date() },
        select: commentSelect,
      });
      return toComment(
        updated,
        result ? viewerOf(result) : { userId: auth.user.id, canManage: false, canModerate: false },
      );
    },
  );

  app.delete(
    '/comments/:commentId',
    {
      schema: {
        tags: ['community'],
        summary: 'Supprimer un commentaire (auteur, gestion de la publication, modération)',
        params: commentParams,
      },
    },
    async (request, reply) => {
      const { comment, result, auth } = await loadComment(request, request.params.commentId);
      const own = comment.authorId === auth.user.id;
      const moderator = platformRoleHas(auth.user.platformRole, 'moderation.content.manage');
      if (!own && !result?.canManage && !moderator) throw forbidden();
      await app.db.$transaction(async (tx) => {
        const replies = await tx.communityComment.count({ where: { parentId: comment.id } });
        await tx.communityComment.delete({ where: { id: comment.id } });
        await tx.communityPublication.update({
          where: { id: comment.publicationId },
          data: { commentCount: { decrement: 1 + replies } },
        });
        if (!own) {
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'community.comment.delete',
            targetType: 'publication',
            targetId: comment.publicationId,
            metadata: { commentId: comment.id, by: moderator ? 'moderation' : 'publisher' },
            requestId: request.id,
          });
        }
      });
      return reply.status(204).send();
    },
  );

  // ─── Duplication ────────────────────────────────────────────────────────────

  app.post(
    '/publications/:id/duplicate',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['community'],
        summary: 'Dupliquer en brouillon dans son espace ou une équipe (copie indépendante)',
        params: idParams,
        querystring: publicationAccessQuerySchema,
        body: duplicatePublicationSchema,
        response: {
          201: z.object({
            kind: z.enum(PUBLICATION_KINDS),
            id: z.string(),
            path: z.string(),
          }),
        },
      },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      const result = await access(request, request.params.id, request.query.k);
      const stored = await app.db.communityPublication.findUniqueOrThrow({
        where: { id: result.row.id },
        select: { snapshot: true },
      });
      const snapshot = readSnapshot(stored.snapshot);
      if (!snapshot) throw new ApiError('INTERNAL_ERROR', 'Publication illisible');
      const copy = await duplicatePublication(
        app,
        request,
        auth,
        result,
        snapshot,
        store,
        request.body,
      );
      return reply.status(201).send(copy);
    },
  );

  app.get(
    '/provenance',
    {
      schema: {
        tags: ['community'],
        summary: 'Provenance d’une ressource de l’utilisateur copiée depuis la communauté',
        querystring: z.object({ kind: z.enum(PUBLICATION_KINDS), targetId: idSchema }),
        response: {
          200: z.object({
            provenance: z
              .object({
                publicationId: z.string().nullable(),
                title: z.string(),
                version: z.number().int(),
                copiedAt: z.iso.datetime(),
                /** La publication existe encore et reste lisible. */
                available: z.boolean(),
                author: authorSchema.nullable(),
              })
              .nullable(),
          }),
        },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const copy = await app.db.communityCopy.findFirst({
        where: { kind: request.query.kind, targetId: request.query.targetId },
        orderBy: { createdAt: 'desc' },
        include: {
          publication: {
            select: {
              id: true,
              status: true,
              visibility: true,
              author: { select: { ...authorSelect.select, bannedAt: true } },
            },
          },
        },
      });
      if (!copy) return { provenance: null };
      // La ressource doit appartenir à un espace de l'utilisateur.
      const space = copy.teamId
        ? await app.db.teamMember.findUnique({
            where: { teamId_userId: { teamId: copy.teamId, userId: auth.user.id } },
            select: { role: true },
          })
        : null;
      const allowed = copy.teamId
        ? Boolean(space && teamRoleHas(space.role, 'team.strategies.view'))
        : copy.userId === auth.user.id;
      if (!allowed) return { provenance: null };
      const publication = copy.publication;
      const available = Boolean(
        publication &&
        publication.status === 'ACTIVE' &&
        publication.visibility === 'PUBLIC' &&
        !publication.author?.bannedAt,
      );
      return {
        provenance: {
          publicationId: available ? (publication?.id ?? null) : null,
          title: copy.sourceTitle,
          version: copy.sourceVersion,
          copiedAt: copy.createdAt.toISOString(),
          available,
          author: available && publication ? toAuthor(publication.author) : null,
        },
      };
    },
  );

  // ─── Signalements ───────────────────────────────────────────────────────────

  app.post(
    '/reports',
    {
      config: { rateLimit: { max: 30, timeWindow: '1 hour' } },
      schema: {
        tags: ['community'],
        summary: 'Signaler une publication, un commentaire ou un compte',
        body: createReportSchema,
        response: { 201: z.object({ id: z.string() }) },
      },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      const { target, reason, details, k } = request.body;
      let publicationId: string | null = null;
      let commentId: string | null = null;
      let targetUserId: string | null = null;
      if (target.type === 'PUBLICATION') {
        const result = await access(request, target.id, k);
        if (result.canManage) throw forbidden('Vous gérez cette publication');
        publicationId = result.row.id;
      } else if (target.type === 'COMMENT') {
        const comment = await app.db.communityComment.findUnique({
          where: { id: target.id },
          select: { id: true, publicationId: true, authorId: true },
        });
        if (!comment) throw notFound('Commentaire introuvable');
        await access(request, comment.publicationId, k);
        if (comment.authorId === auth.user.id) throw forbidden('Commentaire personnel');
        commentId = comment.id;
      } else {
        const user = await app.db.user.findUnique({
          where: { id: target.id },
          select: { id: true },
        });
        if (!user) throw notFound('Compte introuvable');
        if (user.id === auth.user.id) throw forbidden('Signalement de son propre compte');
        targetUserId = user.id;
      }
      const created = await app.db.$transaction(async (tx) => {
        const [open, today] = await Promise.all([
          tx.communityReport.count({
            where: {
              reporterId: auth.user.id,
              status: 'OPEN',
              targetType: target.type,
              publicationId,
              commentId,
              targetUserId,
            },
          }),
          tx.communityReport.count({
            where: {
              reporterId: auth.user.id,
              createdAt: { gte: new Date(Date.now() - 24 * HOUR) },
            },
          }),
        ]);
        if (open > 0) throw conflict('Signalement déjà en cours d’examen');
        if (today >= COMMUNITY_LIMITS.reportsPerDay) {
          throw new ApiError(
            'RATE_LIMITED',
            `${COMMUNITY_LIMITS.reportsPerDay} signalements par jour au plus`,
          );
        }
        const report = await tx.communityReport.create({
          data: {
            targetType: target.type,
            publicationId,
            commentId,
            targetUserId,
            reporterId: auth.user.id,
            reason,
            details: details ?? null,
          },
          select: { id: true },
        });
        if (publicationId) {
          await tx.communityPublication.update({
            where: { id: publicationId },
            data: { openReportCount: { increment: 1 } },
          });
        }
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'community.report',
          targetType: 'report',
          targetId: report.id,
          metadata: { targetType: target.type, reason },
          requestId: request.id,
        });
        return report;
      });
      return reply.status(201).send(created);
    },
  );
}
