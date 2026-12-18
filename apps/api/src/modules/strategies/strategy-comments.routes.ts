import type { Prisma } from '@pika-tactics/database';
import {
  COMMENT_LIMITS,
  createCommentSchema,
  idSchema,
  updateCommentSchema,
} from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { ApiError, conflict, forbidden, notFound } from '../../lib/errors';
import { displayNameOf } from '../users/users.schemas';
import { loadStrategyAccess, personSchema, type StrategyAccess } from './strategies.service';

/**
 * Commentaires d'une stratégie (v0.4, ADR 0016). Hors du document
 * collaboratif : stockés et autorisés par l'API (REST), les autres
 * participants sont prévenus par le service collaboratif et rechargent.
 *
 * - Lire et commenter : quiconque peut lire la stratégie (y compris un joueur
 *   sur une stratégie publiée : retours de l'équipe).
 * - Modifier le texte : l'auteur seulement.
 * - Résoudre, rouvrir, supprimer : l'auteur, ou qui peut modifier les
 *   stratégies de l'équipe (modération).
 */

const commentUser = {
  select: { id: true, displayName: true, personaName: true, steamId64: true, avatarUrl: true },
} as const;

const commentInclude = {
  author: commentUser,
  resolvedBy: commentUser,
} satisfies Prisma.StrategyCommentInclude;

type CommentRow = Prisma.StrategyCommentGetPayload<{ include: typeof commentInclude }>;

const authorSchema = z
  .object({ id: z.string(), name: z.string(), avatarUrl: z.string().nullable() })
  .nullable();

const commentSchema = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  body: z.string(),
  phaseId: z.string().nullable(),
  elementId: z.string().nullable(),
  author: authorSchema,
  resolved: z.boolean(),
  resolvedBy: personSchema,
  resolvedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  permissions: z.object({ edit: z.boolean(), resolve: z.boolean(), delete: z.boolean() }),
});

const listSchema = z.object({
  comments: z.array(commentSchema),
  permissions: z.object({ create: z.boolean(), moderate: z.boolean() }),
});

function canModerate(access: StrategyAccess): boolean {
  // Personnelle : le propriétaire ; équipe : droit de modifier les stratégies.
  return access.role === null || access.permissions.versions;
}

function toComment(row: CommentRow, access: StrategyAccess) {
  const own = row.authorId === access.auth.user.id;
  const moderate = canModerate(access);
  return {
    id: row.id,
    parentId: row.parentId,
    body: row.body,
    phaseId: row.phaseId,
    elementId: row.elementId,
    author: row.author
      ? { id: row.author.id, name: displayNameOf(row.author), avatarUrl: row.author.avatarUrl }
      : null,
    resolved: row.resolvedAt !== null,
    resolvedBy: row.resolvedBy
      ? { id: row.resolvedBy.id, name: displayNameOf(row.resolvedBy) }
      : null,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    permissions: {
      edit: own,
      resolve: row.parentId === null && (own || moderate),
      delete: own || moderate,
    },
  };
}

export async function strategyCommentsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const params = z.object({ id: idSchema });
  const commentParams = z.object({ id: idSchema, commentId: idSchema });

  async function findComment(access: StrategyAccess, commentId: string) {
    const comment = await app.db.strategyComment.findFirst({
      where: { id: commentId, strategyId: access.strategy.id },
      include: commentInclude,
    });
    if (!comment) throw notFound('Commentaire introuvable');
    return comment;
  }

  app.get(
    '/:id/comments',
    {
      schema: {
        tags: ['strategies'],
        summary: 'Commentaires d’une stratégie (lecteurs de la stratégie)',
        params,
        response: { 200: listSchema },
      },
    },
    async (request) => {
      const access = await loadStrategyAccess(app, request, request.params.id);
      const rows = await app.db.strategyComment.findMany({
        where: { strategyId: access.strategy.id },
        include: commentInclude,
        orderBy: { createdAt: 'asc' },
        take: COMMENT_LIMITS.perStrategy,
      });
      return {
        comments: rows.map((row) => toComment(row, access)),
        permissions: { create: true, moderate: canModerate(access) },
      };
    },
  );

  app.post(
    '/:id/comments',
    {
      config: { rateLimit: { max: 60, timeWindow: '10 minutes' } },
      schema: {
        tags: ['strategies'],
        summary: 'Commenter (réponse : parentId d’un commentaire de premier niveau)',
        params,
        body: createCommentSchema,
        response: { 201: commentSchema },
      },
    },
    async (request, reply) => {
      const access = await loadStrategyAccess(app, request, request.params.id);
      const { body, parentId, phaseId, elementId } = request.body;
      const created = await app.db.$transaction(async (tx) => {
        const count = await tx.strategyComment.count({ where: { strategyId: access.strategy.id } });
        if (count >= COMMENT_LIMITS.perStrategy) {
          throw conflict(`Limite de ${COMMENT_LIMITS.perStrategy} commentaires atteinte`);
        }
        if (parentId) {
          const parent = await tx.strategyComment.findFirst({
            where: { id: parentId, strategyId: access.strategy.id },
            select: { parentId: true },
          });
          if (!parent || parent.parentId !== null) {
            throw new ApiError('VALIDATION_FAILED', 'Commentaire parent invalide');
          }
        }
        return tx.strategyComment.create({
          data: {
            strategyId: access.strategy.id,
            authorId: access.auth.user.id,
            body,
            parentId: parentId ?? null,
            phaseId: parentId ? null : (phaseId ?? null),
            elementId: parentId ? null : (elementId ?? null),
          },
          include: commentInclude,
        });
      });
      return reply.status(201).send(toComment(created, access));
    },
  );

  app.patch(
    '/:id/comments/:commentId',
    {
      config: { rateLimit: { max: 120, timeWindow: '10 minutes' } },
      schema: {
        tags: ['strategies'],
        summary: 'Modifier (auteur) ou résoudre / rouvrir (auteur ou modération)',
        params: commentParams,
        body: updateCommentSchema,
        response: { 200: commentSchema },
      },
    },
    async (request) => {
      const access = await loadStrategyAccess(app, request, request.params.id);
      const comment = await findComment(access, request.params.commentId);
      const allowed = toComment(comment, access).permissions;
      const { body, resolved } = request.body;
      if (body !== undefined && !allowed.edit) throw forbidden();
      if (resolved !== undefined && !allowed.resolve) throw forbidden();
      const updated = await app.db.strategyComment.update({
        where: { id: comment.id },
        data: {
          ...(body !== undefined ? { body } : {}),
          ...(resolved === undefined
            ? {}
            : resolved
              ? { resolvedAt: new Date(), resolvedById: access.auth.user.id }
              : { resolvedAt: null, resolvedById: null }),
        },
        include: commentInclude,
      });
      return toComment(updated, access);
    },
  );

  app.delete(
    '/:id/comments/:commentId',
    {
      schema: {
        tags: ['strategies'],
        summary: 'Supprimer un commentaire et ses réponses (auteur ou modération)',
        params: commentParams,
      },
    },
    async (request, reply) => {
      const access = await loadStrategyAccess(app, request, request.params.id);
      const comment = await findComment(access, request.params.commentId);
      if (!toComment(comment, access).permissions.delete) throw forbidden();
      const moderated = comment.authorId !== access.auth.user.id;
      await app.db.$transaction(async (tx) => {
        await tx.strategyComment.delete({ where: { id: comment.id } });
        // Suppression par la modération : journalisée (jamais le texte).
        if (moderated) {
          await writeAudit(tx, {
            actorId: access.auth.user.id,
            action: 'strategy.comment.delete',
            targetType: 'strategy',
            targetId: access.strategy.id,
            metadata: { commentId: comment.id },
            requestId: request.id,
          });
        }
      });
      return reply.status(204).send();
    },
  );
}
