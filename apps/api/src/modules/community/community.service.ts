import { randomBytes } from 'node:crypto';
import type { Database, Prisma } from '@pika-tactics/database';
import type { BoardDocument } from '@pika-tactics/tactical-engine';
import { platformRoleHas, teamRoleHas } from '@pika-tactics/types';
import {
  COMMUNITY_LIMITS,
  GRENADE_TYPES,
  LINEUP_MEDIA_KINDS,
  LINEUP_SIDES,
  PUBLICATION_KINDS,
  PUBLICATION_STATUSES,
  PUBLICATION_VISIBILITIES,
  exerciseSnapshotSchema,
  lineupSnapshotSchema,
  publicationSnapshotSchema,
  quizQuestionInputSchema,
  strategyTagsSchema,
  type LineupSnapshot,
  type PublicationKind,
  type PublicationSnapshot,
  type StrategySnapshot,
} from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AssetStore } from '../../lib/asset-store';
import { hmacSha256, safeEqual } from '../../lib/crypto';
import { ApiError, conflict, notFound } from '../../lib/errors';
import type { AuthContext } from '../auth/sessions.service';
import { lineupMediaStore, removeMediaFiles } from '../lineups/lineups.service';
import { readDocument } from '../strategies/strategies.service';
import { displayNameOf } from '../users/users.schemas';

/**
 * Community Hub (v0.9, ADR 0021). Une publication est un instantané figé d'une
 * ressource ; l'accès est vérifié ici pour chaque lecture :
 * - publique et active : tout visiteur, même sans compte ;
 * - par lien : jeton valide (empreinte HMAC comparée en temps constant) ;
 * - auteur ou gestionnaire de l'équipe éditrice, et modération : toujours ;
 * - masquée par la modération : 404 pour les autres.
 */

export const communityMediaStore = (assetsDir: string): AssetStore => lineupMediaStore(assetsDir);

/** Identifiant explicite (même alphabet que les cuid) pour référencer une ligne avant sa création. */
export function newId(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = randomBytes(24);
  let id = 'c';
  for (const byte of bytes) id += alphabet[byte % alphabet.length];
  return id;
}

export function shareTokenHash(secret: string, token: string): string {
  return hmacSha256(secret, `share:${token}`);
}

export const authorSchema = z.object({
  id: z.string(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
});

export const publicationMediaSchema = z.object({
  id: z.string(),
  url: z.string(),
  kind: z.enum(LINEUP_MEDIA_KINDS),
  caption: z.string().nullable(),
  width: z.number().int(),
  height: z.number().int(),
});

export const publicationSummarySchema = z.object({
  id: z.string(),
  kind: z.enum(PUBLICATION_KINDS),
  visibility: z.enum(PUBLICATION_VISIBILITIES),
  status: z.enum(PUBLICATION_STATUSES),
  title: z.string(),
  summary: z.string().nullable(),
  language: z.enum(['fr', 'en']),
  tags: z.array(z.string()),
  mapSlug: z.string().nullable(),
  side: z.enum(LINEUP_SIDES).nullable(),
  grenade: z.enum(GRENADE_TYPES).nullable(),
  author: authorSchema.nullable(),
  /** Équipe éditrice (nom et tag uniquement). */
  team: z.object({ name: z.string(), tag: z.string().nullable() }).nullable(),
  stats: z.object({
    ratingCount: z.number().int(),
    ratingAverage: z.number().nullable(),
    favoriteCount: z.number().int(),
    copyCount: z.number().int(),
    commentCount: z.number().int(),
  }),
  contentVersion: z.number().int(),
  publishedAt: z.iso.datetime(),
  contentUpdatedAt: z.iso.datetime(),
  cover: publicationMediaSchema.nullable(),
  /** Favori de l'utilisateur connecté. */
  favorite: z.boolean(),
});
export type PublicationSummary = z.infer<typeof publicationSummarySchema>;

export const RATING_BLOCKS = ['anonymous', 'author', 'team', 'new-account'] as const;

export const publicationDetailSchema = publicationSummarySchema.extend({
  allowComments: z.boolean(),
  snapshot: z.unknown(),
  media: z.array(publicationMediaSchema),
  viewer: z.object({
    authenticated: z.boolean(),
    rating: z.number().int().nullable(),
    canManage: z.boolean(),
    canModerate: z.boolean(),
    /** Raison pour laquelle l'utilisateur ne peut pas noter (null : il peut). */
    ratingBlocked: z.enum(RATING_BLOCKS).nullable(),
    /** Raison pour laquelle l'utilisateur ne peut pas commenter. */
    commentBlocked: z.enum(['anonymous', 'new-account', 'disabled']).nullable(),
    /** Accès par lien de partage. */
    viaLink: z.boolean(),
  }),
  /** Gestion (auteur, gestionnaire de l'équipe, modération). */
  manage: z
    .object({
      source: z.object({ id: z.string(), title: z.string(), updatedAfter: z.boolean() }).nullable(),
      teamSlug: z.string().nullable(),
      hiddenReason: z.string().nullable(),
      hiddenAt: z.iso.datetime().nullable(),
      openReportCount: z.number().int(),
      snapshotBytes: z.number().int(),
    })
    .nullable(),
});
export type PublicationDetail = z.infer<typeof publicationDetailSchema>;

const authorSelect = {
  select: {
    id: true,
    displayName: true,
    personaName: true,
    steamId64: true,
    avatarUrl: true,
    bannedAt: true,
  },
} as const;

const mediaSelect = {
  id: true,
  publicationId: true,
  kind: true,
  caption: true,
  width: true,
  height: true,
  position: true,
} as const;

export function publicationSelect(userId: string | null) {
  return {
    id: true,
    kind: true,
    visibility: true,
    status: true,
    title: true,
    summary: true,
    language: true,
    tags: true,
    mapSlug: true,
    side: true,
    grenade: true,
    allowComments: true,
    contentVersion: true,
    ratingCount: true,
    ratingAverage: true,
    favoriteCount: true,
    copyCount: true,
    commentCount: true,
    openReportCount: true,
    hiddenReason: true,
    hiddenAt: true,
    publishedAt: true,
    contentUpdatedAt: true,
    snapshotBytes: true,
    teamId: true,
    authorId: true,
    strategyId: true,
    playbookId: true,
    lineupId: true,
    exerciseId: true,
    quizId: true,
    shareTokenHash: true,
    team: { select: { slug: true, name: true, tag: true } },
    author: authorSelect,
    media: { select: mediaSelect, orderBy: { position: 'asc' as const }, take: 1 },
    favorites: { where: { userId: userId ?? '' }, select: { userId: true } },
  } satisfies Prisma.CommunityPublicationSelect;
}

export type PublicationRow = Prisma.CommunityPublicationGetPayload<{
  select: ReturnType<typeof publicationSelect>;
}>;
type MediaRow = Prisma.CommunityMediaGetPayload<{ select: typeof mediaSelect }>;

export function toAuthor(
  user: {
    id: string;
    displayName: string | null;
    personaName: string | null;
    steamId64: string;
    avatarUrl: string | null;
  } | null,
) {
  return user ? { id: user.id, name: displayNameOf(user), avatarUrl: user.avatarUrl } : null;
}

export function mediaUrl(media: Pick<MediaRow, 'id' | 'publicationId'>): string {
  return `/api/v1/community/publications/${media.publicationId}/media/${media.id}`;
}

export function toMedia(media: MediaRow) {
  return {
    id: media.id,
    url: mediaUrl(media),
    kind: media.kind,
    caption: media.caption,
    width: media.width,
    height: media.height,
  };
}

export function toSummary(row: PublicationRow): PublicationSummary {
  const cover = row.media[0];
  return {
    id: row.id,
    kind: row.kind,
    visibility: row.visibility,
    status: row.status,
    title: row.title,
    summary: row.summary,
    language: row.language,
    tags: strategyTagsSchema.catch([]).parse(row.tags),
    mapSlug: row.mapSlug,
    side: row.side,
    grenade: row.grenade,
    author: toAuthor(row.author),
    team: row.team ? { name: row.team.name, tag: row.team.tag } : null,
    stats: {
      ratingCount: row.ratingCount,
      ratingAverage: row.ratingAverage === null ? null : Math.round(row.ratingAverage * 100) / 100,
      favoriteCount: row.favoriteCount,
      copyCount: row.copyCount,
      commentCount: row.commentCount,
    },
    contentVersion: row.contentVersion,
    publishedAt: row.publishedAt.toISOString(),
    contentUpdatedAt: row.contentUpdatedAt.toISOString(),
    cover: cover ? toMedia(cover) : null,
    favorite: row.favorites.length > 0,
  };
}

/** Publications visibles dans le catalogue : publiques, actives, auteur non banni. */
export const catalogueWhere = {
  status: 'ACTIVE',
  visibility: 'PUBLIC',
  OR: [{ authorId: null }, { author: { bannedAt: null } }],
} satisfies Prisma.CommunityPublicationWhereInput;

/** Gestion d'une publication : son auteur (personnelle) ou `team.community.publish`. */
export async function canManagePublication(
  db: Database,
  auth: AuthContext,
  row: { teamId: string | null; authorId: string | null },
): Promise<boolean> {
  if (!row.teamId) return row.authorId === auth.user.id;
  const membership = await db.teamMember.findUnique({
    where: { teamId_userId: { teamId: row.teamId, userId: auth.user.id } },
    select: { role: true },
  });
  return Boolean(membership && teamRoleHas(membership.role, 'team.community.publish'));
}

export interface PublicationAccess {
  row: PublicationRow;
  auth: AuthContext | null;
  canManage: boolean;
  canModerate: boolean;
  viaLink: boolean;
}

/**
 * Charge une publication pour le visiteur. Introuvable (404) si elle n'est
 * pas lisible : lien sans jeton valide, masquée, ou auteur banni (sauf pour
 * la gestion et la modération).
 */
export async function loadPublicationAccess(
  app: FastifyInstance,
  request: FastifyRequest,
  id: string,
  token: string | undefined,
): Promise<PublicationAccess> {
  const auth = request.auth ?? null;
  const row = await app.db.communityPublication.findUnique({
    where: { id },
    select: publicationSelect(auth?.user.id ?? null),
  });
  if (!row) throw notFound('Publication introuvable');
  const canManage = auth ? await canManagePublication(app.db, auth, row) : false;
  const canModerate = auth
    ? platformRoleHas(auth.user.platformRole, 'moderation.content.manage')
    : false;
  const privileged = canManage || canModerate;
  let viaLink = false;
  if (!privileged) {
    if (row.status !== 'ACTIVE') throw notFound('Publication introuvable');
    if (row.author?.bannedAt) throw notFound('Publication introuvable');
    if (row.visibility === 'LINK') {
      const valid =
        token !== undefined &&
        row.shareTokenHash !== null &&
        safeEqual(shareTokenHash(app.env.SESSION_SECRET, token), row.shareTokenHash);
      if (!valid) throw notFound('Publication introuvable');
      viaLink = true;
    }
  } else if (row.visibility === 'LINK' && token !== undefined && row.shareTokenHash) {
    viaLink = safeEqual(shareTokenHash(app.env.SESSION_SECRET, token), row.shareTokenHash);
  }
  return { row, auth, canManage, canModerate, viaLink };
}

const HOUR = 60 * 60 * 1000;

export function accountIsNew(auth: AuthContext, now = Date.now()): boolean {
  return now - auth.user.createdAt.getTime() < COMMUNITY_LIMITS.minAccountAgeHours * HOUR;
}

/** Peut-on noter ? Ni l'auteur, ni un membre de l'équipe éditrice, ni un compte récent. */
export async function ratingBlock(
  db: Database,
  access: PublicationAccess,
): Promise<(typeof RATING_BLOCKS)[number] | null> {
  const { auth, row } = access;
  if (!auth) return 'anonymous';
  if (row.authorId === auth.user.id) return 'author';
  if (row.teamId) {
    const member = await db.teamMember.findUnique({
      where: { teamId_userId: { teamId: row.teamId, userId: auth.user.id } },
      select: { id: true },
    });
    if (member) return 'team';
  }
  if (accountIsNew(auth)) return 'new-account';
  return null;
}

export function commentBlock(access: PublicationAccess) {
  if (!access.row.allowComments) return 'disabled' as const;
  if (!access.auth) return 'anonymous' as const;
  if (accountIsNew(access.auth)) return 'new-account' as const;
  return null;
}

/** Instantané stocké, revalidé à la lecture (jamais renvoyé s'il est corrompu). */
export function readSnapshot(value: unknown): PublicationSnapshot | null {
  const parsed = publicationSnapshotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

async function sourceState(db: Database, row: PublicationRow) {
  const since = row.contentUpdatedAt.getTime();
  const pick = (source: { id: string; title: string; updatedAt: Date } | null) =>
    source
      ? { id: source.id, title: source.title, updatedAfter: source.updatedAt.getTime() > since }
      : null;
  switch (row.kind) {
    case 'STRATEGY':
      return row.strategyId
        ? pick(
            await db.strategy.findUnique({
              where: { id: row.strategyId },
              select: { id: true, title: true, updatedAt: true },
            }),
          )
        : null;
    case 'LINEUP':
      return row.lineupId
        ? pick(
            await db.lineup.findUnique({
              where: { id: row.lineupId },
              select: { id: true, title: true, updatedAt: true },
            }),
          )
        : null;
    case 'PLAYBOOK': {
      if (!row.playbookId) return null;
      const playbook = await db.playbook.findUnique({
        where: { id: row.playbookId },
        select: { id: true, name: true, updatedAt: true },
      });
      return playbook
        ? pick({ id: playbook.id, title: playbook.name, updatedAt: playbook.updatedAt })
        : null;
    }
    case 'EXERCISE':
      return row.exerciseId
        ? pick(
            await db.trainingExercise.findUnique({
              where: { id: row.exerciseId },
              select: { id: true, title: true, updatedAt: true },
            }),
          )
        : null;
    case 'QUIZ':
      return row.quizId
        ? pick(
            await db.quiz.findUnique({
              where: { id: row.quizId },
              select: { id: true, title: true, updatedAt: true },
            }),
          )
        : null;
  }
}

export async function toDetail(
  db: Database,
  access: PublicationAccess,
): Promise<PublicationDetail> {
  const { row, auth } = access;
  const snapshot = readSnapshot(
    (
      await db.communityPublication.findUniqueOrThrow({
        where: { id: row.id },
        select: { snapshot: true },
      })
    ).snapshot,
  );
  if (!snapshot) throw new ApiError('INTERNAL_ERROR', 'Publication illisible');
  const [media, rating, ratingBlocked] = await Promise.all([
    db.communityMedia.findMany({
      where: { publicationId: row.id },
      select: mediaSelect,
      orderBy: { position: 'asc' },
    }),
    auth
      ? db.communityRating.findUnique({
          where: { publicationId_userId: { publicationId: row.id, userId: auth.user.id } },
          select: { value: true },
        })
      : null,
    ratingBlock(db, access),
  ]);
  const privileged = access.canManage || access.canModerate;
  return {
    ...toSummary(row),
    allowComments: row.allowComments,
    snapshot,
    media: media.map(toMedia),
    viewer: {
      authenticated: Boolean(auth),
      rating: rating?.value ?? null,
      canManage: access.canManage,
      canModerate: access.canModerate,
      ratingBlocked,
      commentBlocked: commentBlock(access),
      viaLink: access.viaLink,
    },
    manage: privileged
      ? {
          source: access.canManage ? await sourceState(db, row) : null,
          teamSlug: access.canManage ? (row.team?.slug ?? null) : null,
          hiddenReason: row.hiddenReason,
          hiddenAt: row.hiddenAt?.toISOString() ?? null,
          openReportCount: row.openReportCount,
          snapshotBytes: row.snapshotBytes,
        }
      : null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Construction des instantanés depuis les ressources d'origine
// ─────────────────────────────────────────────────────────────────────────────

/** Grenades détachées des lineups de l'espace d'origine (identifiants internes). */
export function stripLineupLinks(document: BoardDocument): BoardDocument {
  return {
    ...document,
    elements: document.elements.map((element) => {
      if (element.type !== 'grenade' || element.lineupId === undefined) return element;
      const { lineupId: _removed, ...rest } = element;
      return rest;
    }),
  };
}

export interface SourceScope {
  teamId: string | null;
  ownerId: string | null;
}

/** Fichier à copier pour la publication : capture d'origine → nouvelle ligne. */
export interface PlannedMedia {
  id: string;
  sourceKey: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  kind: (typeof LINEUP_MEDIA_KINDS)[number];
  caption: string | null;
  position: number;
}

export interface BuiltSnapshot {
  snapshot: PublicationSnapshot;
  scope: SourceScope;
  /** Titre et résumé proposés par défaut. */
  title: string;
  summary: string | null;
  tags: string[];
  mapSlug: string | null;
  side: 'T' | 'CT' | 'BOTH' | null;
  grenade: (typeof GRENADE_TYPES)[number] | null;
  media: PlannedMedia[];
  sourceField: 'strategyId' | 'playbookId' | 'lineupId' | 'exerciseId' | 'quizId';
}

/** Droit de publier une ressource d'un espace (personnel : propriétaire). */
async function assertCanPublish(
  db: Database,
  auth: AuthContext,
  scope: SourceScope,
  notFoundMessage: string,
): Promise<void> {
  if (scope.ownerId) {
    if (scope.ownerId !== auth.user.id) throw notFound(notFoundMessage);
    return;
  }
  if (!scope.teamId) throw notFound(notFoundMessage);
  const membership = await db.teamMember.findUnique({
    where: { teamId_userId: { teamId: scope.teamId, userId: auth.user.id } },
    select: { role: true },
  });
  if (!membership || !teamRoleHas(membership.role, 'team.strategies.view')) {
    throw notFound(notFoundMessage);
  }
  if (!teamRoleHas(membership.role, 'team.community.publish')) {
    throw new ApiError(
      'FORBIDDEN',
      "Publier une ressource de l'équipe est réservé au propriétaire et aux managers",
    );
  }
}

function strategySnapshot(strategy: {
  title: string;
  description: string | null;
  mapSlug: string;
  side: 'T' | 'CT';
  tags: Prisma.JsonValue;
  document: Prisma.JsonValue;
}): StrategySnapshot {
  const document = readDocument(strategy.document);
  if (!document) throw new ApiError('INTERNAL_ERROR', 'Document de stratégie illisible');
  return {
    title: strategy.title,
    description: strategy.description,
    mapSlug: strategy.mapSlug,
    side: strategy.side,
    tags: strategyTagsSchema.catch([]).parse(strategy.tags),
    document: stripLineupLinks(document),
  };
}

const lineupSourceSelect = {
  id: true,
  teamId: true,
  ownerId: true,
  status: true,
  title: true,
  description: true,
  mapSlug: true,
  mapVersion: true,
  side: true,
  grenade: true,
  difficulty: true,
  movement: true,
  click: true,
  throwX: true,
  throwY: true,
  throwFloor: true,
  landX: true,
  landY: true,
  landFloor: true,
  throwSpot: true,
  aim: true,
  instructions: true,
  setpos: true,
  videoUrl: true,
  tags: true,
  verification: true,
  media: {
    orderBy: { position: 'asc' as const },
    select: {
      key: true,
      mime: true,
      width: true,
      height: true,
      bytes: true,
      kind: true,
      caption: true,
      position: true,
    },
  },
} satisfies Prisma.LineupSelect;
type LineupSource = Prisma.LineupGetPayload<{ select: typeof lineupSourceSelect }>;

function lineupSnapshot(lineup: LineupSource, media: PlannedMedia[]): LineupSnapshot {
  return lineupSnapshotSchema.parse({
    title: lineup.title,
    description: lineup.description,
    mapSlug: lineup.mapSlug,
    mapVersion: lineup.mapVersion,
    side: lineup.side,
    grenade: lineup.grenade,
    difficulty: lineup.difficulty,
    movement: lineup.movement,
    click: lineup.click,
    throw: { x: lineup.throwX, y: lineup.throwY, floor: lineup.throwFloor },
    landing: { x: lineup.landX, y: lineup.landY, floor: lineup.landFloor },
    throwSpot: lineup.throwSpot,
    aim: lineup.aim,
    instructions: lineup.instructions,
    setpos: lineup.setpos,
    videoUrl: lineup.videoUrl,
    tags: strategyTagsSchema.catch([]).parse(lineup.tags),
    verification: lineup.verification,
    media: media.map((item) => ({
      id: item.id,
      kind: item.kind,
      caption: item.caption,
      width: item.width,
      height: item.height,
    })),
  });
}

function planMedia(lineup: LineupSource): PlannedMedia[] {
  return lineup.media.map((media, index) => ({
    id: newId(),
    sourceKey: media.key,
    mime: media.mime,
    width: media.width,
    height: media.height,
    bytes: media.bytes,
    kind: media.kind,
    caption: media.caption,
    position: index,
  }));
}

/**
 * Construit l'instantané d'une ressource que l'utilisateur peut publier. Une
 * ressource d'équipe doit être publiée dans l'équipe (jamais un brouillon).
 */
export async function buildSnapshot(
  db: Database,
  auth: AuthContext,
  kind: PublicationKind,
  sourceId: string,
): Promise<BuiltSnapshot> {
  switch (kind) {
    case 'STRATEGY': {
      const strategy = await db.strategy.findUnique({ where: { id: sourceId } });
      if (!strategy) throw notFound('Stratégie introuvable');
      const scope = { teamId: strategy.teamId, ownerId: strategy.ownerId };
      await assertCanPublish(db, auth, scope, 'Stratégie introuvable');
      if (scope.teamId && strategy.status !== 'PUBLISHED') {
        throw conflict("Publiez d'abord la stratégie dans l'équipe");
      }
      const snapshot = strategySnapshot(strategy);
      return {
        snapshot: { schema: 1, kind: 'STRATEGY', strategy: snapshot },
        scope,
        title: strategy.title,
        summary: strategy.description,
        tags: snapshot.tags,
        mapSlug: strategy.mapSlug,
        side: strategy.side,
        grenade: null,
        media: [],
        sourceField: 'strategyId',
      };
    }
    case 'LINEUP': {
      const lineup = await db.lineup.findUnique({
        where: { id: sourceId },
        select: lineupSourceSelect,
      });
      if (!lineup) throw notFound('Lineup introuvable');
      const scope = { teamId: lineup.teamId, ownerId: lineup.ownerId };
      await assertCanPublish(db, auth, scope, 'Lineup introuvable');
      if (scope.teamId && lineup.status !== 'PUBLISHED') {
        throw conflict("Publiez d'abord la lineup dans l'équipe");
      }
      const media = planMedia(lineup);
      const snapshot = lineupSnapshot(lineup, media);
      return {
        snapshot: { schema: 1, kind: 'LINEUP', lineup: snapshot },
        scope,
        title: lineup.title,
        summary: lineup.description,
        tags: snapshot.tags,
        mapSlug: lineup.mapSlug,
        side: lineup.side,
        grenade: lineup.grenade,
        media,
        sourceField: 'lineupId',
      };
    }
    case 'PLAYBOOK': {
      const playbook = await db.playbook.findUnique({
        where: { id: sourceId },
        include: {
          items: { orderBy: { position: 'asc' }, include: { strategy: true } },
          lineups: {
            orderBy: { position: 'asc' },
            include: { lineup: { select: lineupSourceSelect } },
          },
        },
      });
      if (!playbook) throw notFound('Playbook introuvable');
      const scope = { teamId: playbook.teamId, ownerId: playbook.ownerId };
      await assertCanPublish(db, auth, scope, 'Playbook introuvable');
      if (playbook.items.length > COMMUNITY_LIMITS.playbookStrategies) {
        throw conflict(
          `Un playbook publié contient ${COMMUNITY_LIMITS.playbookStrategies} stratégies au plus`,
        );
      }
      if (playbook.lineups.length > COMMUNITY_LIMITS.playbookLineups) {
        throw conflict(
          `Un playbook publié contient ${COMMUNITY_LIMITS.playbookLineups} lineups au plus`,
        );
      }
      if (playbook.items.length + playbook.lineups.length === 0) {
        throw conflict('Le playbook est vide');
      }
      if (scope.teamId) {
        const drafts = [
          ...playbook.items
            .filter((item) => item.strategy.status !== 'PUBLISHED')
            .map((item) => item.strategy.title),
          ...playbook.lineups
            .filter((item) => item.lineup.status !== 'PUBLISHED')
            .map((item) => item.lineup.title),
        ];
        if (drafts.length > 0) {
          throw conflict(
            "Le playbook contient des brouillons : publiez-les d'abord dans l'équipe",
            {
              drafts: drafts.slice(0, 20),
            },
          );
        }
      }
      const media: PlannedMedia[] = [];
      const lineups = playbook.lineups.map((item) => {
        const planned = planMedia(item.lineup);
        media.push(...planned);
        return { note: item.note, lineup: lineupSnapshot(item.lineup, planned) };
      });
      const strategies = playbook.items.map((item) => ({
        note: item.note,
        strategy: strategySnapshot(item.strategy),
      }));
      const maps = new Set([
        ...strategies.map((item) => item.strategy.mapSlug),
        ...lineups.map((item) => item.lineup.mapSlug),
      ]);
      return {
        snapshot: {
          schema: 1,
          kind: 'PLAYBOOK',
          playbook: { name: playbook.name, description: playbook.description, strategies, lineups },
        },
        scope,
        title: playbook.name,
        summary: playbook.description,
        tags: [],
        mapSlug: maps.size === 1 ? ([...maps][0] ?? null) : null,
        side: null,
        grenade: null,
        media,
        sourceField: 'playbookId',
      };
    }
    case 'EXERCISE': {
      const exercise = await db.trainingExercise.findUnique({ where: { id: sourceId } });
      if (!exercise) throw notFound('Exercice introuvable');
      const scope = { teamId: exercise.teamId, ownerId: null };
      await assertCanPublish(db, auth, scope, 'Exercice introuvable');
      const snapshot = exerciseSnapshotSchema.parse({
        title: exercise.title,
        description: exercise.description,
        category: exercise.category,
        durationMinutes: exercise.durationMinutes,
        mapSlug: exercise.mapSlug,
      });
      return {
        snapshot: { schema: 1, kind: 'EXERCISE', exercise: snapshot },
        scope,
        title: exercise.title,
        summary: exercise.description ? exercise.description.slice(0, 500) : null,
        tags: [],
        mapSlug: exercise.mapSlug,
        side: null,
        grenade: null,
        media: [],
        sourceField: 'exerciseId',
      };
    }
    case 'QUIZ': {
      const quiz = await db.quiz.findUnique({
        where: { id: sourceId },
        include: { questions: { orderBy: { position: 'asc' } } },
      });
      if (!quiz) throw notFound('Quiz introuvable');
      const scope = { teamId: quiz.teamId, ownerId: quiz.ownerId };
      await assertCanPublish(db, auth, scope, 'Quiz introuvable');
      if (scope.teamId && quiz.status !== 'PUBLISHED') {
        throw conflict("Publiez d'abord le quiz dans l'équipe");
      }
      if (quiz.questions.length === 0) throw conflict('Le quiz ne contient aucune question');
      const questions = quiz.questions.map((question) =>
        quizQuestionInputSchema.omit({ strategyId: true }).parse({
          prompt: question.prompt,
          explanation: question.explanation,
          content: question.data,
        }),
      );
      const maps = new Set(
        questions.flatMap((question) =>
          'mapSlug' in question.content ? [question.content.mapSlug] : [],
        ),
      );
      return {
        snapshot: {
          schema: 1,
          kind: 'QUIZ',
          quiz: {
            title: quiz.title,
            description: quiz.description,
            theme: quiz.theme,
            difficulty: quiz.difficulty,
            questions,
          },
        },
        scope,
        title: quiz.title,
        summary: quiz.description ? quiz.description.slice(0, 500) : null,
        tags: [],
        mapSlug: maps.size === 1 ? ([...maps][0] ?? null) : null,
        side: null,
        grenade: null,
        media: [],
        sourceField: 'quizId',
      };
    }
  }
}

export function snapshotBytes(snapshot: PublicationSnapshot): number {
  const bytes = Buffer.byteLength(JSON.stringify(snapshot), 'utf8');
  if (bytes > COMMUNITY_LIMITS.snapshotBytes) {
    throw new ApiError(
      'PAYLOAD_TOO_LARGE',
      'Ressource trop volumineuse pour être publiée (4 Mio au plus)',
    );
  }
  return bytes;
}

/** Copie les fichiers d'origine sous de nouvelles clés ; renvoie les clés créées. */
export async function copyPlannedMedia(
  store: AssetStore,
  media: readonly PlannedMedia[],
): Promise<Map<string, string>> {
  const keys = new Map<string, string>();
  try {
    for (const item of media) {
      const content = await store.readAll(item.sourceKey);
      keys.set(item.id, await store.putUnique(content, item.sourceKey.split('.').pop() ?? 'png'));
    }
  } catch (error) {
    await removeMediaFiles(store, [...keys.values()]);
    if (error instanceof ApiError) throw error;
    throw conflict('Une capture de la ressource est introuvable');
  }
  return keys;
}

/** Captures publiées par un compte (quota). */
export async function publishedMediaBytes(
  db: Pick<Database, 'communityMedia'>,
  authorId: string,
  exceptPublicationId?: string,
): Promise<number> {
  const used = await db.communityMedia.aggregate({
    where: {
      publication: { authorId },
      ...(exceptPublicationId ? { publicationId: { not: exceptPublicationId } } : {}),
    },
    _sum: { bytes: true },
  });
  return used._sum.bytes ?? 0;
}

/** Recalcule la moyenne des notes dans la même instruction (ligne verrouillée). */
export async function refreshRatingAverage(
  tx: Prisma.TransactionClient,
  publicationId: string,
): Promise<void> {
  await tx.$executeRaw`UPDATE community_publications SET rating_average = IF(rating_count > 0, rating_sum / rating_count, NULL) WHERE id = ${publicationId}`;
}

/** Clés de fichiers des publications visées (avant une suppression en cascade). */
export async function publicationMediaKeys(
  db: Pick<Database, 'communityMedia'>,
  where: Prisma.CommunityPublicationWhereInput,
): Promise<string[]> {
  const rows = await db.communityMedia.findMany({
    where: { publication: where },
    select: { key: true },
  });
  return rows.map((row) => row.key);
}

/**
 * Suppression de compte (RGPD) : publications personnelles supprimées,
 * compteurs des autres publications corrigés avant les suppressions en
 * cascade (notes, favoris, commentaires et leurs réponses, copies). Les
 * publications d'équipe restent, sans auteur. Renvoie les captures à
 * supprimer (publications personnelles et équipes supprimées).
 */
export async function detachUserFromCommunity(
  tx: Prisma.TransactionClient,
  userId: string,
  deletedTeamIds: readonly string[],
): Promise<string[]> {
  const removedWhere: Prisma.CommunityPublicationWhereInput = {
    OR: [{ authorId: userId, teamId: null }, { teamId: { in: [...deletedTeamIds] } }],
  };
  const keys = await publicationMediaKeys(tx, removedWhere);
  const removed = await tx.communityPublication.findMany({
    where: removedWhere,
    select: { id: true },
  });
  const removedIds = new Set(removed.map((row) => row.id));
  await tx.communityPublication.deleteMany({ where: { authorId: userId, teamId: null } });

  const kept = (publicationId: string | null): publicationId is string =>
    publicationId !== null && !removedIds.has(publicationId);

  const ratings = await tx.communityRating.findMany({
    where: { userId },
    select: { publicationId: true, value: true },
  });
  for (const rating of ratings.filter((row) => kept(row.publicationId))) {
    await tx.communityPublication.update({
      where: { id: rating.publicationId },
      data: { ratingSum: { decrement: rating.value }, ratingCount: { decrement: 1 } },
    });
    await refreshRatingAverage(tx, rating.publicationId);
  }

  const favorites = await tx.communityFavorite.findMany({
    where: { userId },
    select: { publicationId: true },
  });
  for (const favorite of favorites.filter((row) => kept(row.publicationId))) {
    await tx.communityPublication.update({
      where: { id: favorite.publicationId },
      data: { favoriteCount: { decrement: 1 } },
    });
  }

  // Commentaires du compte et réponses d'autres comptes supprimées avec eux.
  const comments = await tx.communityComment.findMany({
    where: { authorId: userId },
    select: { id: true, publicationId: true },
  });
  const replies = await tx.communityComment.findMany({
    where: { parentId: { in: comments.map((comment) => comment.id) }, authorId: { not: userId } },
    select: { publicationId: true },
  });
  const commentCounts = new Map<string, number>();
  for (const row of [...comments, ...replies]) {
    if (!kept(row.publicationId)) continue;
    commentCounts.set(row.publicationId, (commentCounts.get(row.publicationId) ?? 0) + 1);
  }
  for (const [publicationId, count] of commentCounts) {
    await tx.communityPublication.update({
      where: { id: publicationId },
      data: { commentCount: { decrement: count } },
    });
  }

  const copies = await tx.communityCopy.findMany({
    where: { userId, publicationId: { not: null } },
    select: { publicationId: true },
    distinct: ['publicationId'],
  });
  for (const copy of copies) {
    if (!kept(copy.publicationId)) continue;
    await tx.communityPublication.updateMany({
      where: { id: copy.publicationId, copyCount: { gt: 0 } },
      data: { copyCount: { decrement: 1 } },
    });
  }
  return keys;
}
