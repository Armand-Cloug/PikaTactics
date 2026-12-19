import type { Prisma } from '@pika-tactics/database';
import {
  PUBLICATION_KINDS,
  PUBLICATION_VISIBILITIES,
  REPORT_REASONS,
  REPORT_STATUSES,
  REPORT_TARGETS,
  idSchema,
  moderationReasonSchema,
  moderationReportsQuerySchema,
  resolveReportSchema,
} from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { conflict, notFound } from '../../lib/errors';
import { requirePlatformPermission } from '../../middleware/guards';
import { removeMediaFiles } from '../lineups/lineups.service';
import {
  authorSchema,
  communityMediaStore,
  refreshRatingAverage,
  toAuthor,
} from './community.service';

/**
 * Modération du Community Hub (ADR 0021) : file des signalements, masquage et
 * rétablissement des publications et commentaires (motif montré à l'auteur),
 * suppression d'une publication, annulation des notes d'un compte. Rôles
 * MODERATOR et ADMIN ; chaque action est journalisée.
 */

const idParams = z.object({ id: idSchema });
const PAGE_SIZE = 30;

const userSelect = {
  select: {
    id: true,
    displayName: true,
    personaName: true,
    steamId64: true,
    avatarUrl: true,
    bannedAt: true,
  },
} as const;

const reportSchema = z.object({
  id: z.string(),
  targetType: z.enum(REPORT_TARGETS),
  reason: z.enum(REPORT_REASONS),
  details: z.string().nullable(),
  status: z.enum(REPORT_STATUSES),
  createdAt: z.iso.datetime(),
  reporter: authorSchema.nullable(),
  resolution: z
    .object({
      note: z.string().nullable(),
      at: z.iso.datetime().nullable(),
      by: authorSchema.nullable(),
    })
    .nullable(),
  /** Signalements ouverts sur la même cible (tri de la file). */
  openOnTarget: z.number().int(),
  publication: z
    .object({
      id: z.string(),
      title: z.string(),
      kind: z.enum(PUBLICATION_KINDS),
      visibility: z.enum(PUBLICATION_VISIBILITIES),
      status: z.enum(['ACTIVE', 'HIDDEN']),
      hiddenReason: z.string().nullable(),
      author: authorSchema.nullable(),
      team: z.object({ name: z.string(), tag: z.string().nullable() }).nullable(),
    })
    .nullable(),
  comment: z
    .object({
      id: z.string(),
      body: z.string(),
      status: z.enum(['VISIBLE', 'HIDDEN']),
      hiddenReason: z.string().nullable(),
      publicationId: z.string(),
      publicationTitle: z.string(),
      author: authorSchema.nullable(),
    })
    .nullable(),
  user: authorSchema.extend({ banned: z.boolean() }).nullable(),
});

const reportInclude = {
  reporter: userSelect,
  resolvedBy: userSelect,
  publication: {
    select: {
      id: true,
      title: true,
      kind: true,
      visibility: true,
      status: true,
      hiddenReason: true,
      openReportCount: true,
      author: userSelect,
      team: { select: { name: true, tag: true } },
    },
  },
  comment: {
    select: {
      id: true,
      body: true,
      status: true,
      hiddenReason: true,
      publicationId: true,
      publication: { select: { title: true } },
      author: userSelect,
      _count: { select: { reports: { where: { status: 'OPEN' as const } } } },
    },
  },
  targetUser: {
    select: {
      ...userSelect.select,
      _count: { select: { reportsReceived: { where: { status: 'OPEN' as const } } } },
    },
  },
} satisfies Prisma.CommunityReportInclude;

type ReportRow = Prisma.CommunityReportGetPayload<{ include: typeof reportInclude }>;

function toReport(row: ReportRow): z.infer<typeof reportSchema> {
  const publication = row.publication;
  const comment = row.comment;
  const user = row.targetUser;
  return {
    id: row.id,
    targetType: row.targetType,
    reason: row.reason,
    details: row.details,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    reporter: toAuthor(row.reporter),
    resolution:
      row.status === 'OPEN'
        ? null
        : {
            note: row.resolutionNote,
            at: row.resolvedAt?.toISOString() ?? null,
            by: toAuthor(row.resolvedBy),
          },
    openOnTarget: publication
      ? publication.openReportCount
      : comment
        ? comment._count.reports
        : (user?._count.reportsReceived ?? 0),
    publication: publication
      ? {
          id: publication.id,
          title: publication.title,
          kind: publication.kind,
          visibility: publication.visibility,
          status: publication.status,
          hiddenReason: publication.hiddenReason,
          author: toAuthor(publication.author),
          team: publication.team,
        }
      : null,
    comment: comment
      ? {
          id: comment.id,
          body: comment.body,
          status: comment.status,
          hiddenReason: comment.hiddenReason,
          publicationId: comment.publicationId,
          publicationTitle: comment.publication.title,
          author: toAuthor(comment.author),
        }
      : null,
    user: user
      ? {
          id: user.id,
          name: toAuthor(user)?.name ?? user.steamId64,
          avatarUrl: user.avatarUrl,
          banned: Boolean(user.bannedAt),
        }
      : null,
  };
}

/** Signalements ouverts d'une cible clos ensemble (publication : compteur remis à zéro). */
async function closeTargetReports(
  tx: Prisma.TransactionClient,
  target: { publicationId?: string; commentId?: string; targetUserId?: string },
  actorId: string,
  note: string | null,
): Promise<number> {
  const result = await tx.communityReport.updateMany({
    where: { status: 'OPEN', ...target },
    data: {
      status: 'RESOLVED',
      resolvedById: actorId,
      resolvedAt: new Date(),
      resolutionNote: note,
    },
  });
  if (target.publicationId) {
    await tx.communityPublication.update({
      where: { id: target.publicationId },
      data: { openReportCount: 0 },
    });
  }
  return result.count;
}

export async function moderationRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const store = communityMediaStore(app.env.ASSETS_DIR);

  app.get(
    '/summary',
    {
      schema: {
        tags: ['moderation'],
        summary: 'Signalements ouverts par type de cible et contenus masqués',
        response: {
          200: z.object({
            open: z.object({ PUBLICATION: z.number(), COMMENT: z.number(), USER: z.number() }),
            hiddenPublications: z.number().int(),
            hiddenComments: z.number().int(),
          }),
        },
      },
    },
    async (request) => {
      requirePlatformPermission(request, 'moderation.reports.manage');
      const [groups, hiddenPublications, hiddenComments] = await Promise.all([
        app.db.communityReport.groupBy({
          by: ['targetType'],
          where: { status: 'OPEN' },
          _count: { _all: true },
        }),
        app.db.communityPublication.count({ where: { status: 'HIDDEN' } }),
        app.db.communityComment.count({ where: { status: 'HIDDEN' } }),
      ]);
      const open = { PUBLICATION: 0, COMMENT: 0, USER: 0 };
      for (const group of groups) open[group.targetType] = group._count._all;
      return { open, hiddenPublications, hiddenComments };
    },
  );

  app.get(
    '/reports',
    {
      schema: {
        tags: ['moderation'],
        summary: 'File des signalements (ouverts : cibles les plus signalées d’abord)',
        querystring: moderationReportsQuerySchema,
        response: {
          200: z.object({
            reports: z.array(reportSchema),
            page: z.number().int(),
            total: z.number().int(),
            pageSize: z.number().int(),
          }),
        },
      },
    },
    async (request) => {
      requirePlatformPermission(request, 'moderation.reports.manage');
      const { status, targetType, page } = request.query;
      const where: Prisma.CommunityReportWhereInput = {
        status,
        ...(targetType ? { targetType } : {}),
      };
      const [rows, total] = await Promise.all([
        app.db.communityReport.findMany({
          where,
          include: reportInclude,
          orderBy:
            status === 'OPEN'
              ? [{ publication: { openReportCount: 'desc' } }, { createdAt: 'asc' }]
              : [{ resolvedAt: 'desc' }],
          skip: (page - 1) * PAGE_SIZE,
          take: PAGE_SIZE,
        }),
        app.db.communityReport.count({ where }),
      ]);
      return { reports: rows.map(toReport), page, total, pageSize: PAGE_SIZE };
    },
  );

  app.post(
    '/reports/:id/resolve',
    {
      schema: {
        tags: ['moderation'],
        summary: 'Traiter (clôt les signalements ouverts de la cible) ou rejeter un signalement',
        params: idParams,
        body: resolveReportSchema,
        response: { 200: z.object({ closed: z.number().int() }) },
      },
    },
    async (request) => {
      const auth = requirePlatformPermission(request, 'moderation.reports.manage');
      const report = await app.db.communityReport.findUnique({ where: { id: request.params.id } });
      if (!report) throw notFound('Signalement introuvable');
      if (report.status !== 'OPEN') throw conflict('Signalement déjà traité');
      const note = request.body.note ?? null;
      const closed = await app.db.$transaction(async (tx) => {
        let count = 1;
        if (request.body.outcome === 'RESOLVED') {
          count = await closeTargetReports(
            tx,
            report.publicationId
              ? { publicationId: report.publicationId }
              : report.commentId
                ? { commentId: report.commentId }
                : { targetUserId: report.targetUserId ?? '' },
            auth.user.id,
            note,
          );
        } else {
          await tx.communityReport.update({
            where: { id: report.id },
            data: {
              status: 'DISMISSED',
              resolvedById: auth.user.id,
              resolvedAt: new Date(),
              resolutionNote: note,
            },
          });
          if (report.publicationId) {
            await tx.communityPublication.updateMany({
              where: { id: report.publicationId, openReportCount: { gt: 0 } },
              data: { openReportCount: { decrement: 1 } },
            });
          }
        }
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'moderation.report.resolve',
          targetType: 'report',
          targetId: report.id,
          metadata: { outcome: request.body.outcome, targetType: report.targetType, closed: count },
          requestId: request.id,
        });
        return count;
      });
      return { closed };
    },
  );

  app.get(
    '/publications',
    {
      schema: {
        tags: ['moderation'],
        summary: 'Publications masquées par la modération',
        querystring: z.object({ page: z.coerce.number().int().min(1).max(500).default(1) }),
        response: {
          200: z.object({
            publications: z.array(
              z.object({
                id: z.string(),
                title: z.string(),
                kind: z.enum(PUBLICATION_KINDS),
                hiddenReason: z.string().nullable(),
                hiddenAt: z.iso.datetime().nullable(),
                hiddenBy: authorSchema.nullable(),
                author: authorSchema.nullable(),
              }),
            ),
            total: z.number().int(),
          }),
        },
      },
    },
    async (request) => {
      requirePlatformPermission(request, 'moderation.content.manage');
      const where = { status: 'HIDDEN' as const };
      const [rows, total] = await Promise.all([
        app.db.communityPublication.findMany({
          where,
          select: {
            id: true,
            title: true,
            kind: true,
            hiddenReason: true,
            hiddenAt: true,
            hiddenBy: userSelect,
            author: userSelect,
          },
          orderBy: { hiddenAt: 'desc' },
          skip: (request.query.page - 1) * PAGE_SIZE,
          take: PAGE_SIZE,
        }),
        app.db.communityPublication.count({ where }),
      ]);
      return {
        publications: rows.map((row) => ({
          id: row.id,
          title: row.title,
          kind: row.kind,
          hiddenReason: row.hiddenReason,
          hiddenAt: row.hiddenAt?.toISOString() ?? null,
          hiddenBy: toAuthor(row.hiddenBy),
          author: toAuthor(row.author),
        })),
        total,
      };
    },
  );

  app.post(
    '/publications/:id/hide',
    {
      schema: {
        tags: ['moderation'],
        summary: 'Masquer une publication (motif montré à l’auteur ; signalements clos)',
        params: idParams,
        body: moderationReasonSchema,
      },
    },
    async (request, reply) => {
      const auth = requirePlatformPermission(request, 'moderation.content.manage');
      const publication = await app.db.communityPublication.findUnique({
        where: { id: request.params.id },
        select: { id: true, status: true },
      });
      if (!publication) throw notFound('Publication introuvable');
      await app.db.$transaction(async (tx) => {
        await tx.communityPublication.update({
          where: { id: publication.id },
          data: {
            status: 'HIDDEN',
            hiddenAt: new Date(),
            hiddenById: auth.user.id,
            hiddenReason: request.body.reason,
          },
        });
        await closeTargetReports(
          tx,
          { publicationId: publication.id },
          auth.user.id,
          request.body.reason,
        );
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'moderation.publication.hide',
          targetType: 'publication',
          targetId: publication.id,
          requestId: request.id,
        });
      });
      return reply.status(204).send();
    },
  );

  app.post(
    '/publications/:id/restore',
    {
      schema: {
        tags: ['moderation'],
        summary: 'Rétablir une publication masquée',
        params: idParams,
      },
    },
    async (request, reply) => {
      const auth = requirePlatformPermission(request, 'moderation.content.manage');
      const result = await app.db.$transaction(async (tx) => {
        const updated = await tx.communityPublication.updateMany({
          where: { id: request.params.id, status: 'HIDDEN' },
          data: { status: 'ACTIVE', hiddenAt: null, hiddenById: null, hiddenReason: null },
        });
        if (updated.count > 0) {
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'moderation.publication.restore',
            targetType: 'publication',
            targetId: request.params.id,
            requestId: request.id,
          });
        }
        return updated.count;
      });
      if (result === 0) throw notFound('Publication masquée introuvable');
      return reply.status(204).send();
    },
  );

  app.delete(
    '/publications/:id',
    {
      schema: {
        tags: ['moderation'],
        summary: 'Supprimer une publication (contenu interdit) ; les copies restent',
        params: idParams,
        body: moderationReasonSchema,
      },
    },
    async (request, reply) => {
      const auth = requirePlatformPermission(request, 'moderation.content.manage');
      const publication = await app.db.communityPublication.findUnique({
        where: { id: request.params.id },
        select: { id: true, kind: true, authorId: true, media: { select: { key: true } } },
      });
      if (!publication) throw notFound('Publication introuvable');
      await app.db.$transaction(async (tx) => {
        await tx.communityPublication.delete({ where: { id: publication.id } });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'moderation.publication.delete',
          targetType: 'publication',
          targetId: publication.id,
          metadata: { kind: publication.kind, authorId: publication.authorId },
          requestId: request.id,
        });
      });
      await removeMediaFiles(
        store,
        publication.media.map((media) => media.key),
        request.log,
      );
      return reply.status(204).send();
    },
  );

  app.post(
    '/comments/:id/hide',
    {
      schema: {
        tags: ['moderation'],
        summary: 'Masquer un commentaire (texte conservé pour son auteur et la modération)',
        params: idParams,
        body: moderationReasonSchema,
      },
    },
    async (request, reply) => {
      const auth = requirePlatformPermission(request, 'moderation.content.manage');
      const comment = await app.db.communityComment.findUnique({
        where: { id: request.params.id },
        select: { id: true, publicationId: true },
      });
      if (!comment) throw notFound('Commentaire introuvable');
      await app.db.$transaction(async (tx) => {
        await tx.communityComment.update({
          where: { id: comment.id },
          data: {
            status: 'HIDDEN',
            hiddenAt: new Date(),
            hiddenById: auth.user.id,
            hiddenReason: request.body.reason,
          },
        });
        await closeTargetReports(tx, { commentId: comment.id }, auth.user.id, request.body.reason);
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'moderation.comment.hide',
          targetType: 'publication',
          targetId: comment.publicationId,
          metadata: { commentId: comment.id },
          requestId: request.id,
        });
      });
      return reply.status(204).send();
    },
  );

  app.post(
    '/comments/:id/restore',
    {
      schema: { tags: ['moderation'], summary: 'Rétablir un commentaire masqué', params: idParams },
    },
    async (request, reply) => {
      const auth = requirePlatformPermission(request, 'moderation.content.manage');
      const count = await app.db.$transaction(async (tx) => {
        const comment = await tx.communityComment.findFirst({
          where: { id: request.params.id, status: 'HIDDEN' },
          select: { id: true, publicationId: true },
        });
        if (!comment) return 0;
        await tx.communityComment.update({
          where: { id: comment.id },
          data: { status: 'VISIBLE', hiddenAt: null, hiddenById: null, hiddenReason: null },
        });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'moderation.comment.restore',
          targetType: 'publication',
          targetId: comment.publicationId,
          metadata: { commentId: comment.id },
          requestId: request.id,
        });
        return 1;
      });
      if (count === 0) throw notFound('Commentaire masqué introuvable');
      return reply.status(204).send();
    },
  );

  app.delete(
    '/users/:id/ratings',
    {
      schema: {
        tags: ['moderation'],
        summary: 'Annuler toutes les notes d’un compte (faux votes) et recalculer les moyennes',
        params: idParams,
        response: { 200: z.object({ removed: z.number().int() }) },
      },
    },
    async (request) => {
      const auth = requirePlatformPermission(request, 'moderation.content.manage');
      const user = await app.db.user.findUnique({
        where: { id: request.params.id },
        select: { id: true },
      });
      if (!user) throw notFound('Compte introuvable');
      const removed = await app.db.$transaction(async (tx) => {
        const ratings = await tx.communityRating.findMany({
          where: { userId: user.id },
          select: { publicationId: true, value: true },
        });
        await tx.communityRating.deleteMany({ where: { userId: user.id } });
        for (const rating of ratings) {
          await tx.communityPublication.update({
            where: { id: rating.publicationId },
            data: { ratingSum: { decrement: rating.value }, ratingCount: { decrement: 1 } },
          });
          await refreshRatingAverage(tx, rating.publicationId);
        }
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'moderation.ratings.reset',
          targetType: 'user',
          targetId: user.id,
          metadata: { removed: ratings.length },
          requestId: request.id,
        });
        return ratings.length;
      });
      return { removed };
    },
  );
}
