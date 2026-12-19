import type { Prisma } from '@pika-tactics/database';
import { teamRoleHas } from '@pika-tactics/types';
import {
  COMMUNITY_LIMITS,
  createPublicationSchema,
  idSchema,
  publicationAccessQuerySchema,
  publicationListQuerySchema,
  refreshPublicationSchema,
  updatePublicationSchema,
  type PublicationListQuery,
} from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { generateToken } from '../../lib/crypto';
import { ApiError, conflict, forbidden, notFound } from '../../lib/errors';
import { requireAuth } from '../../middleware/guards';
import { removeMediaFiles } from '../lineups/lineups.service';
import {
  authorSchema,
  buildSnapshot,
  catalogueWhere,
  communityMediaStore,
  copyPlannedMedia,
  loadPublicationAccess,
  publicationDetailSchema,
  publicationSelect,
  publicationSummarySchema,
  publishedMediaBytes,
  shareTokenHash,
  snapshotBytes,
  toDetail,
  toAuthor,
  toSummary,
  type BuiltSnapshot,
} from './community.service';

const idParams = z.object({ id: idSchema });
const mediaParams = z.object({ id: idSchema, mediaId: idSchema });
const pageSchema = z.object({ page: z.coerce.number().int().min(1).max(500).default(1) });

const listResponse = z.object({
  publications: z.array(publicationSummarySchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});

const manageSummarySchema = publicationSummarySchema.extend({
  hiddenReason: z.string().nullable(),
  teamSlug: z.string().nullable(),
  /** Ressource d'origine supprimée : la publication reste en ligne. */
  sourceDeleted: z.boolean(),
  openReportCount: z.number().int(),
});

const shareLinkSchema = z.object({
  /** Lien complet, montré une seule fois (seule son empreinte est conservée). */
  url: z.string(),
  token: z.string(),
});

const createResponse = z.object({
  publication: publicationSummarySchema,
  shareLink: shareLinkSchema.nullable(),
});

function listWhere(query: PublicationListQuery): Prisma.CommunityPublicationWhereInput {
  const and: Prisma.CommunityPublicationWhereInput[] = [catalogueWhere];
  if (query.kind) and.push({ kind: query.kind });
  if (query.mapSlug) and.push({ mapSlug: query.mapSlug });
  if (query.side) and.push({ side: { in: [query.side, 'BOTH'] } });
  if (query.grenade) and.push({ grenade: query.grenade });
  if (query.language) and.push({ language: query.language });
  if (query.tag) and.push({ tags: { array_contains: [query.tag] } });
  if (query.q) {
    and.push({ OR: [{ title: { contains: query.q } }, { summary: { contains: query.q } }] });
  }
  if (query.sort === 'top') and.push({ ratingCount: { gte: COMMUNITY_LIMITS.topMinRatings } });
  return { AND: and };
}

function listOrder(
  sort: PublicationListQuery['sort'],
): Prisma.CommunityPublicationOrderByWithRelationInput[] {
  switch (sort) {
    case 'top':
      return [{ ratingAverage: 'desc' }, { ratingCount: 'desc' }, { publishedAt: 'desc' }];
    case 'copies':
      return [{ copyCount: 'desc' }, { publishedAt: 'desc' }];
    case 'favorites':
      return [{ favoriteCount: 'desc' }, { publishedAt: 'desc' }];
    case 'recent':
      return [{ publishedAt: 'desc' }, { id: 'desc' }];
  }
}

function shareUrl(publicUrl: string, locale: 'fr' | 'en', id: string, token: string): string {
  return `${publicUrl.replace(/\/$/, '')}/${locale}/community/p/${id}?k=${token}`;
}

/** Catalogue, lecture et gestion des publications : /api/v1/community */
export async function communityRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const store = communityMediaStore(app.env.ASSETS_DIR);

  app.get(
    '/publications',
    {
      schema: {
        tags: ['community'],
        summary: 'Catalogue public (recherche, filtres, tri) — lisible sans compte',
        querystring: publicationListQuerySchema,
        response: { 200: listResponse },
      },
    },
    async (request) => {
      const where = listWhere(request.query);
      const pageSize = COMMUNITY_LIMITS.pageSize;
      const [rows, total] = await Promise.all([
        app.db.communityPublication.findMany({
          where,
          select: publicationSelect(request.auth?.user.id ?? null),
          orderBy: listOrder(request.query.sort),
          skip: (request.query.page - 1) * pageSize,
          take: pageSize,
        }),
        app.db.communityPublication.count({ where }),
      ]);
      return { publications: rows.map(toSummary), page: request.query.page, pageSize, total };
    },
  );

  app.get(
    '/publications/:id',
    {
      schema: {
        tags: ['community'],
        summary: 'Publication (instantané) — publique, par lien (?k=) ou gérée par l’utilisateur',
        params: idParams,
        querystring: publicationAccessQuerySchema,
        response: { 200: publicationDetailSchema },
      },
    },
    async (request) =>
      toDetail(
        app.db,
        await loadPublicationAccess(app, request, request.params.id, request.query.k),
      ),
  );

  app.get(
    '/publications/:id/media/:mediaId',
    {
      schema: {
        tags: ['community'],
        summary: 'Capture d’une lineup publiée (même contrôle d’accès que la publication)',
        params: mediaParams,
        querystring: publicationAccessQuerySchema,
      },
    },
    async (request, reply) => {
      const access = await loadPublicationAccess(app, request, request.params.id, request.query.k);
      const media = await app.db.communityMedia.findFirst({
        where: { id: request.params.mediaId, publicationId: access.row.id },
      });
      if (!media || !(await store.exists(media.key))) throw notFound('Capture introuvable');
      reply
        .header('content-type', media.mime)
        .header('content-length', String(media.bytes))
        .header('x-content-type-options', 'nosniff')
        .header('content-disposition', 'inline')
        .header('content-security-policy', "default-src 'none'; sandbox")
        // Une publication peut être masquée : pas de cache partagé.
        .header('cache-control', 'private, max-age=3600');
      return reply.send(store.read(media.key));
    },
  );

  app.get(
    '/authors/:id',
    {
      schema: {
        tags: ['community'],
        summary: 'Profil public d’un auteur et ses publications publiques',
        params: idParams,
        querystring: pageSchema,
        response: {
          200: z.object({
            author: authorSchema.extend({
              bio: z.string().nullable(),
              memberSince: z.iso.datetime().nullable(),
              publicationCount: z.number().int(),
            }),
            publications: z.array(publicationSummarySchema),
            page: z.number().int(),
            pageSize: z.number().int(),
            total: z.number().int(),
          }),
        },
      },
    },
    async (request) => {
      const user = await app.db.user.findUnique({
        where: { id: request.params.id },
        select: {
          id: true,
          displayName: true,
          personaName: true,
          steamId64: true,
          avatarUrl: true,
          bio: true,
          createdAt: true,
          bannedAt: true,
          preference: { select: { profileVisibility: true } },
        },
      });
      if (!user || user.bannedAt) throw notFound('Auteur introuvable');
      const where = { ...catalogueWhere, authorId: user.id };
      const pageSize = COMMUNITY_LIMITS.pageSize;
      const [rows, total] = await Promise.all([
        app.db.communityPublication.findMany({
          where,
          select: publicationSelect(request.auth?.user.id ?? null),
          orderBy: [{ publishedAt: 'desc' }],
          skip: (request.query.page - 1) * pageSize,
          take: pageSize,
        }),
        app.db.communityPublication.count({ where }),
      ]);
      const visibility = user.preference?.profileVisibility ?? 'TEAMS';
      let detailed = visibility === 'PUBLIC' || request.auth?.user.id === user.id;
      if (!detailed && visibility === 'TEAMS' && request.auth) {
        const shared = await app.db.teamMember.count({
          where: {
            userId: request.auth.user.id,
            team: { members: { some: { userId: user.id } } },
          },
        });
        detailed = shared > 0;
      }
      // Sans publication publique ni profil ouvert, l'existence du compte n'est pas divulguée.
      if (total === 0 && !detailed) throw notFound('Auteur introuvable');
      const author = toAuthor(user);
      return {
        author: {
          id: author?.id ?? user.id,
          name: author?.name ?? '',
          avatarUrl: user.avatarUrl,
          bio: detailed ? user.bio : null,
          memberSince: detailed ? user.createdAt.toISOString() : null,
          publicationCount: total,
        },
        publications: rows.map(toSummary),
        page: request.query.page,
        pageSize,
        total,
      };
    },
  );

  // ─── Espace de l'utilisateur ────────────────────────────────────────────────

  app.get(
    '/mine',
    {
      schema: {
        tags: ['community'],
        summary: 'Publications gérées par l’utilisateur (personnelles et de ses équipes)',
        response: { 200: z.object({ publications: z.array(manageSummarySchema) }) },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const memberships = await app.db.teamMember.findMany({
        where: { userId: auth.user.id },
        select: { teamId: true, role: true },
      });
      const teams = memberships
        .filter((membership) => teamRoleHas(membership.role, 'team.community.publish'))
        .map((membership) => membership.teamId);
      const rows = await app.db.communityPublication.findMany({
        where: {
          OR: [{ teamId: null, authorId: auth.user.id }, { teamId: { in: teams } }],
        },
        select: publicationSelect(auth.user.id),
        orderBy: [{ publishedAt: 'desc' }],
        take: 300,
      });
      return {
        publications: rows.map((row) => ({
          ...toSummary(row),
          hiddenReason: row.hiddenReason,
          teamSlug: row.team?.slug ?? null,
          sourceDeleted:
            !row.strategyId && !row.playbookId && !row.lineupId && !row.exerciseId && !row.quizId,
          openReportCount: row.openReportCount,
        })),
      };
    },
  );

  app.get(
    '/favorites',
    {
      schema: {
        tags: ['community'],
        summary: 'Publications mises en favori (encore lisibles)',
        response: { 200: z.object({ publications: z.array(publicationSummarySchema) }) },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const rows = await app.db.communityPublication.findMany({
        where: { ...catalogueWhere, favorites: { some: { userId: auth.user.id } } },
        select: publicationSelect(auth.user.id),
        orderBy: [{ publishedAt: 'desc' }],
        take: 200,
      });
      return { publications: rows.map(toSummary) };
    },
  );

  app.post(
    '/publications',
    {
      config: { rateLimit: { max: 30, timeWindow: '1 hour' } },
      schema: {
        tags: ['community'],
        summary:
          'Publier une ressource (instantané figé ; ressource d’équipe : propriétaire ou manager)',
        body: createPublicationSchema,
        response: { 201: createResponse },
      },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      const body = request.body;
      const built = await buildSnapshot(app.db, auth, body.kind, body.sourceId);
      const existing = await app.db.communityPublication.findFirst({
        where: { [built.sourceField]: body.sourceId },
        select: { id: true },
      });
      if (existing) {
        throw conflict('Cette ressource est déjà publiée', { publicationId: existing.id });
      }
      const bytes = snapshotBytes(built.snapshot);
      const mediaBytes = built.media.reduce((sum, media) => sum + media.bytes, 0);
      if (
        mediaBytes > 0 &&
        (await publishedMediaBytes(app.db, auth.user.id)) + mediaBytes >
          COMMUNITY_LIMITS.mediaBytesPerUser
      ) {
        throw conflict('Espace des captures publiées plein (200 Mo)');
      }
      const token = body.visibility === 'LINK' ? generateToken(32) : null;
      const keys = await copyPlannedMedia(store, built.media);
      try {
        const created = await app.db.$transaction(async (tx) => {
          await enforcePublicationQuotas(tx, auth.user.id);
          const row = await tx.communityPublication.create({
            data: {
              kind: body.kind,
              visibility: body.visibility,
              shareTokenHash: token ? shareTokenHash(app.env.SESSION_SECRET, token) : null,
              title: body.title ?? built.title,
              summary: body.summary === undefined ? built.summary : body.summary,
              language: body.language,
              tags: body.tags ?? built.tags,
              mapSlug: built.mapSlug,
              side: built.side,
              grenade: built.grenade,
              allowComments: body.allowComments,
              snapshot: built.snapshot,
              snapshotBytes: bytes,
              [built.sourceField]: body.sourceId,
              teamId: built.scope.teamId,
              authorId: auth.user.id,
              media: { create: mediaRows(built, keys) },
            },
            select: publicationSelect(auth.user.id),
          });
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'community.publish',
            targetType: 'publication',
            targetId: row.id,
            metadata: {
              kind: body.kind,
              visibility: body.visibility,
              scope: built.scope.teamId ? 'team' : 'personal',
              sourceId: body.sourceId,
            },
            requestId: request.id,
          });
          return row;
        });
        return reply.status(201).send({
          publication: toSummary(created),
          shareLink: token
            ? { url: shareUrl(app.env.PUBLIC_URL, body.language, created.id, token), token }
            : null,
        });
      } catch (error) {
        await removeMediaFiles(store, [...keys.values()], request.log);
        throw uniqueViolation(error) ?? error;
      }
    },
  );

  async function managed(request: Parameters<typeof requireAuth>[0], id: string) {
    const access = await loadPublicationAccess(app, request, id, undefined);
    if (!access.canManage) throw notFound('Publication introuvable');
    return access;
  }

  app.patch(
    '/publications/:id',
    {
      schema: {
        tags: ['community'],
        summary: 'Modifier la présentation ou la visibilité (le contenu reste figé)',
        params: idParams,
        body: updatePublicationSchema,
        response: { 200: createResponse },
      },
    },
    async (request) => {
      const access = await managed(request, request.params.id);
      const auth = requireAuth(request);
      const { row } = access;
      const body = request.body;
      if (row.status === 'HIDDEN' && body.visibility && body.visibility !== row.visibility) {
        throw conflict('Publication masquée par la modération : visibilité verrouillée');
      }
      const toLink = body.visibility === 'LINK' && row.visibility !== 'LINK';
      const token = toLink ? generateToken(32) : null;
      const updated = await app.db.$transaction(async (tx) => {
        const result = await tx.communityPublication.update({
          where: { id: row.id },
          data: {
            ...(body.title !== undefined ? { title: body.title } : {}),
            ...(body.summary !== undefined ? { summary: body.summary } : {}),
            ...(body.tags !== undefined ? { tags: body.tags } : {}),
            ...(body.language !== undefined ? { language: body.language } : {}),
            ...(body.allowComments !== undefined ? { allowComments: body.allowComments } : {}),
            ...(body.visibility !== undefined ? { visibility: body.visibility } : {}),
            ...(token ? { shareTokenHash: shareTokenHash(app.env.SESSION_SECRET, token) } : {}),
            ...(body.visibility === 'PUBLIC' ? { shareTokenHash: null } : {}),
          },
          select: publicationSelect(auth.user.id),
        });
        if (body.visibility !== undefined && body.visibility !== row.visibility) {
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'community.visibility',
            targetType: 'publication',
            targetId: row.id,
            metadata: { from: row.visibility, to: body.visibility },
            requestId: request.id,
          });
        }
        return result;
      });
      return {
        publication: toSummary(updated),
        shareLink: token
          ? { url: shareUrl(app.env.PUBLIC_URL, updated.language, updated.id, token), token }
          : null,
      };
    },
  );

  app.post(
    '/publications/:id/share-link',
    {
      config: { rateLimit: { max: 30, timeWindow: '1 hour' } },
      schema: {
        tags: ['community'],
        summary: 'Régénérer le lien de partage (l’ancien lien cesse de fonctionner)',
        params: idParams,
        response: { 200: shareLinkSchema },
      },
    },
    async (request) => {
      const access = await managed(request, request.params.id);
      const auth = requireAuth(request);
      if (access.row.visibility !== 'LINK') {
        throw new ApiError('VALIDATION_FAILED', 'Publication publique : aucun lien à régénérer');
      }
      const token = generateToken(32);
      await app.db.$transaction(async (tx) => {
        await tx.communityPublication.update({
          where: { id: access.row.id },
          data: { shareTokenHash: shareTokenHash(app.env.SESSION_SECRET, token) },
        });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'community.share_link',
          targetType: 'publication',
          targetId: access.row.id,
          requestId: request.id,
        });
      });
      return {
        url: shareUrl(app.env.PUBLIC_URL, access.row.language, access.row.id, token),
        token,
      };
    },
  );

  app.post(
    '/publications/:id/refresh',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['community'],
        summary: 'Mettre à jour l’instantané depuis la ressource d’origine (confirmation)',
        params: idParams,
        body: refreshPublicationSchema,
        response: { 200: publicationDetailSchema },
      },
    },
    async (request) => {
      const access = await managed(request, request.params.id);
      const auth = requireAuth(request);
      const { row } = access;
      const sourceId =
        row.strategyId ?? row.playbookId ?? row.lineupId ?? row.exerciseId ?? row.quizId;
      if (!sourceId) throw conflict('La ressource d’origine a été supprimée');
      const built = await buildSnapshot(app.db, auth, row.kind, sourceId);
      const bytes = snapshotBytes(built.snapshot);
      const mediaBytes = built.media.reduce((sum, media) => sum + media.bytes, 0);
      if (
        mediaBytes > 0 &&
        (await publishedMediaBytes(app.db, row.authorId ?? auth.user.id, row.id)) + mediaBytes >
          COMMUNITY_LIMITS.mediaBytesPerUser
      ) {
        throw conflict('Espace des captures publiées plein (200 Mo)');
      }
      const previous = await app.db.communityMedia.findMany({
        where: { publicationId: row.id },
        select: { key: true },
      });
      const keys = await copyPlannedMedia(store, built.media);
      try {
        await app.db.$transaction(async (tx) => {
          await tx.communityMedia.deleteMany({ where: { publicationId: row.id } });
          await tx.communityPublication.update({
            where: { id: row.id },
            data: {
              snapshot: built.snapshot,
              snapshotBytes: bytes,
              mapSlug: built.mapSlug,
              side: built.side,
              grenade: built.grenade,
              contentVersion: { increment: 1 },
              contentUpdatedAt: new Date(),
              media: { create: mediaRows(built, keys) },
            },
          });
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'community.refresh',
            targetType: 'publication',
            targetId: row.id,
            metadata: { version: row.contentVersion + 1 },
            requestId: request.id,
          });
        });
      } catch (error) {
        await removeMediaFiles(store, [...keys.values()], request.log);
        throw error;
      }
      await removeMediaFiles(
        store,
        previous.map((media) => media.key),
        request.log,
      );
      return toDetail(app.db, await loadPublicationAccess(app, request, row.id, undefined));
    },
  );

  app.delete(
    '/publications/:id',
    {
      schema: {
        tags: ['community'],
        summary: 'Retirer une publication (les copies déjà faites restent indépendantes)',
        params: idParams,
      },
    },
    async (request, reply) => {
      const access = await loadPublicationAccess(app, request, request.params.id, undefined);
      if (!access.canManage) {
        if (access.canModerate) throw forbidden('Utilisez la modération');
        throw notFound('Publication introuvable');
      }
      const auth = requireAuth(request);
      const media = await app.db.communityMedia.findMany({
        where: { publicationId: access.row.id },
        select: { key: true },
      });
      await app.db.$transaction(async (tx) => {
        await tx.communityPublication.delete({ where: { id: access.row.id } });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'community.unpublish',
          targetType: 'publication',
          targetId: access.row.id,
          metadata: { kind: access.row.kind },
          requestId: request.id,
        });
      });
      await removeMediaFiles(
        store,
        media.map((item) => item.key),
        request.log,
      );
      return reply.status(204).send();
    },
  );
}

function mediaRows(built: BuiltSnapshot, keys: Map<string, string>) {
  return built.media.map((media) => ({
    id: media.id,
    key: keys.get(media.id) ?? '',
    mime: media.mime,
    width: media.width,
    height: media.height,
    bytes: media.bytes,
    kind: media.kind,
    caption: media.caption,
    position: media.position,
  }));
}

async function enforcePublicationQuotas(
  tx: Prisma.TransactionClient,
  authorId: string,
): Promise<void> {
  const [total, recent] = await Promise.all([
    tx.communityPublication.count({ where: { authorId } }),
    tx.communityPublication.count({
      where: { authorId, publishedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
    }),
  ]);
  if (total >= COMMUNITY_LIMITS.publicationsPerUser) {
    throw conflict(`Limite de ${COMMUNITY_LIMITS.publicationsPerUser} publications atteinte`);
  }
  if (recent >= COMMUNITY_LIMITS.publicationsPerDay) {
    throw new ApiError(
      'RATE_LIMITED',
      `${COMMUNITY_LIMITS.publicationsPerDay} publications par jour au plus`,
    );
  }
}

/** Publication simultanée de la même ressource : contrainte d'unicité. */
function uniqueViolation(error: unknown): ApiError | null {
  if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') {
    return conflict('Cette ressource est déjà publiée');
  }
  return null;
}
