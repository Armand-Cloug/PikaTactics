import type { Database, Prisma } from '@pika-tactics/database';
import { linkedLineupIds, type BoardDocument } from '@pika-tactics/tactical-engine';
import { teamRoleHas, type TeamRole } from '@pika-tactics/types';
import {
  GRENADE_TYPES,
  LINEUP_CLICKS,
  LINEUP_DIFFICULTIES,
  LINEUP_MEDIA_KINDS,
  LINEUP_MOVEMENTS,
  LINEUP_SIDES,
  LINEUP_VERIFICATIONS,
  MAP_FLOORS,
  strategyTagsSchema,
} from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import path from 'node:path';
import { AssetStore } from '../../lib/asset-store';
import { notFound } from '../../lib/errors';
import type { AuthContext } from '../auth/sessions.service';
import { person, personSchema } from '../strategies/strategies.service';

/**
 * Utility Lab (v0.5, ADR 0017). Mêmes règles d'accès que les stratégies :
 * personnelle = son propriétaire ; équipe = membres (brouillons réservés aux
 * éditeurs, publiée modifiable avec le droit de publication). Un non-membre
 * reçoit 404.
 */

const pointSchema = z.object({
  x: z.number(),
  y: z.number(),
  floor: z.enum(MAP_FLOORS),
});

export const lineupMediaSchema = z.object({
  id: z.string(),
  url: z.string(),
  kind: z.enum(LINEUP_MEDIA_KINDS),
  caption: z.string().nullable(),
  width: z.number().int(),
  height: z.number().int(),
  bytes: z.number().int(),
});

export const lineupSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  mapSlug: z.string(),
  side: z.enum(LINEUP_SIDES),
  grenade: z.enum(GRENADE_TYPES),
  status: z.enum(['DRAFT', 'PUBLISHED']),
  difficulty: z.enum(LINEUP_DIFFICULTIES),
  movement: z.enum(LINEUP_MOVEMENTS),
  click: z.enum(LINEUP_CLICKS),
  throw: pointSchema,
  landing: pointSchema,
  tags: z.array(z.string()),
  /** Position issue des coordonnées du jeu (commande setpos) plutôt que tracée. */
  hasSetpos: z.boolean(),
  verification: z.object({
    status: z.enum(LINEUP_VERIFICATIONS),
    /** Vérifiée (ou décrite) sur une version antérieure de la carte. */
    outdated: z.boolean(),
    mapVersion: z.number().int(),
    currentMapVersion: z.number().int(),
    at: z.iso.datetime().nullable(),
    by: personSchema,
    note: z.string().nullable(),
  }),
  scope: z.discriminatedUnion('type', [
    z.object({ type: z.literal('team'), slug: z.string(), name: z.string() }),
    z.object({ type: z.literal('personal') }),
  ]),
  author: personSchema,
  favorite: z.boolean(),
  cover: lineupMediaSchema.nullable(),
  mediaCount: z.number().int(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const lineupDetailSchema = lineupSummarySchema.extend({
  throwSpot: z.string().nullable(),
  aim: z.string().nullable(),
  instructions: z.string().nullable(),
  setpos: z.string().nullable(),
  videoUrl: z.string().nullable(),
  media: z.array(lineupMediaSchema),
  updatedBy: personSchema,
  /** Stratégies du même espace qui utilisent la lineup (visibles par l'utilisateur). */
  strategies: z.array(z.object({ id: z.string(), title: z.string() })),
  /** Lineup d'origine d'une copie, si l'utilisateur peut la lire. */
  source: z.object({ id: z.string(), title: z.string() }).nullable(),
  permissions: z.object({
    edit: z.boolean(),
    publish: z.boolean(),
    delete: z.boolean(),
    verify: z.boolean(),
  }),
});

const personSelect = {
  select: { id: true, displayName: true, personaName: true, steamId64: true },
} as const;

const mediaSelect = {
  id: true,
  lineupId: true,
  kind: true,
  caption: true,
  width: true,
  height: true,
  bytes: true,
  position: true,
} as const;

export function lineupSummarySelect(userId: string) {
  return {
    id: true,
    teamId: true,
    ownerId: true,
    title: true,
    description: true,
    mapSlug: true,
    mapVersion: true,
    side: true,
    grenade: true,
    status: true,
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
    setpos: true,
    tags: true,
    verification: true,
    verifiedAt: true,
    verificationNote: true,
    createdAt: true,
    updatedAt: true,
    team: { select: { slug: true, name: true } },
    author: personSelect,
    verifiedBy: personSelect,
    media: { select: mediaSelect, orderBy: { position: 'asc' }, take: 1 },
    favorites: { where: { userId }, select: { userId: true } },
    _count: { select: { media: true } },
  } satisfies Prisma.LineupSelect;
}

type SummaryRow = Prisma.LineupGetPayload<{ select: ReturnType<typeof lineupSummarySelect> }>;
type MediaRow = Prisma.LineupMediaGetPayload<{ select: typeof mediaSelect }>;

export function mediaUrl(media: Pick<MediaRow, 'id' | 'lineupId'>): string {
  return `/api/v1/lineups/${media.lineupId}/media/${media.id}`;
}

export function toMedia(media: MediaRow) {
  return {
    id: media.id,
    url: mediaUrl(media),
    kind: media.kind,
    caption: media.caption,
    width: media.width,
    height: media.height,
    bytes: media.bytes,
  };
}

const floor = (value: 'MAIN' | 'LOWER') => value;

export function toLineupSummary(row: SummaryRow, currentMapVersion: number) {
  const cover = row.media[0];
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    mapSlug: row.mapSlug,
    side: row.side,
    grenade: row.grenade,
    status: row.status,
    difficulty: row.difficulty,
    movement: row.movement,
    click: row.click,
    throw: { x: row.throwX, y: row.throwY, floor: floor(row.throwFloor) },
    landing: { x: row.landX, y: row.landY, floor: floor(row.landFloor) },
    tags: strategyTagsSchema.catch([]).parse(row.tags),
    hasSetpos: Boolean(row.setpos),
    verification: {
      status: row.verification,
      outdated: row.mapVersion < currentMapVersion,
      mapVersion: row.mapVersion,
      currentMapVersion,
      at: row.verifiedAt?.toISOString() ?? null,
      by: person(row.verifiedBy),
      note: row.verificationNote,
    },
    scope: row.team
      ? { type: 'team' as const, slug: row.team.slug, name: row.team.name }
      : { type: 'personal' as const },
    author: person(row.author),
    favorite: row.favorites.length > 0,
    cover: cover ? toMedia(cover) : null,
    mediaCount: row._count.media,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type LineupSummary = ReturnType<typeof toLineupSummary>;

/** État affiché : « ne fonctionne plus » > « à revérifier » > statut déclaré. */
export function effectiveVerification(summary: LineupSummary) {
  if (summary.verification.status === 'BROKEN') return 'BROKEN';
  if (summary.verification.outdated) return 'OUTDATED';
  return summary.verification.status;
}

export interface LineupPermissions {
  edit: boolean;
  publish: boolean;
  delete: boolean;
  verify: boolean;
}

export interface LineupAccess {
  auth: AuthContext;
  lineup: { id: string; teamId: string | null; ownerId: string | null; status: string };
  role: TeamRole | null;
  permissions: LineupPermissions;
  /** Voir les brouillons de l'espace (stratégies et lineups). */
  seesDrafts: boolean;
}

export async function resolveLineupAccess(
  app: FastifyInstance,
  auth: AuthContext,
  id: string,
): Promise<LineupAccess> {
  const lineup = await app.db.lineup.findUnique({
    where: { id },
    select: { id: true, teamId: true, ownerId: true, status: true },
  });
  if (!lineup) throw notFound('Lineup introuvable');
  if (lineup.ownerId) {
    if (lineup.ownerId !== auth.user.id) throw notFound('Lineup introuvable');
    const all = { edit: true, publish: true, delete: true, verify: true };
    return { auth, lineup, role: null, permissions: all, seesDrafts: true };
  }
  if (!lineup.teamId) throw notFound('Lineup introuvable');
  const membership = await app.db.teamMember.findUnique({
    where: { teamId_userId: { teamId: lineup.teamId, userId: auth.user.id } },
  });
  if (!membership || !teamRoleHas(membership.role, 'team.strategies.view')) {
    throw notFound('Lineup introuvable');
  }
  const canEdit = teamRoleHas(membership.role, 'team.strategies.edit');
  const canPublish = teamRoleHas(membership.role, 'team.strategies.publish');
  if (lineup.status === 'DRAFT' && !canEdit) throw notFound('Lineup introuvable');
  const modify = lineup.status === 'PUBLISHED' ? canPublish : canEdit;
  return {
    auth,
    lineup,
    role: membership.role,
    permissions: { edit: modify, publish: canPublish, delete: modify, verify: canEdit },
    seesDrafts: canEdit,
  };
}

/**
 * Recalcule les lineups liées à une stratégie depuis son document. Seules les
 * lineups du même espace sont retenues : un identifiant d'un autre espace,
 * glissé dans le document, ne crée aucun lien (ni fuite de son titre).
 */
export async function syncStrategyLineups(
  tx: Prisma.TransactionClient,
  strategy: { id: string; teamId: string | null; ownerId: string | null },
  document: BoardDocument,
): Promise<void> {
  const wanted = linkedLineupIds(document);
  const scope = strategy.teamId ? { teamId: strategy.teamId } : { ownerId: strategy.ownerId };
  const valid = wanted.length
    ? await tx.lineup.findMany({ where: { id: { in: wanted }, ...scope }, select: { id: true } })
    : [];
  const keep = new Set(valid.map((row) => row.id));
  const current = await tx.strategyLineup.findMany({
    where: { strategyId: strategy.id },
    select: { lineupId: true },
  });
  const existing = new Set(current.map((row) => row.lineupId));
  const removed = [...existing].filter((id) => !keep.has(id));
  const added = [...keep].filter((id) => !existing.has(id));
  if (removed.length > 0) {
    await tx.strategyLineup.deleteMany({
      where: { strategyId: strategy.id, lineupId: { in: removed } },
    });
  }
  if (added.length > 0) {
    await tx.strategyLineup.createMany({
      data: added.map((lineupId) => ({ strategyId: strategy.id, lineupId })),
      skipDuplicates: true,
    });
  }
}

/** Captures des lineups : sous-dossier dédié du volume des fichiers. */
export function lineupMediaStore(assetsDir: string): AssetStore {
  return new AssetStore(path.join(assetsDir, 'media'));
}

/** Supprime les fichiers de captures (après suppression des lignes en base). */
export async function removeMediaFiles(
  store: AssetStore,
  keys: readonly string[],
  log?: { warn: (object: object, message: string) => void },
): Promise<void> {
  for (const key of keys) {
    try {
      await store.remove(key);
    } catch (error) {
      log?.warn({ err: error }, 'capture non supprimée (fichier orphelin)');
    }
  }
}

/**
 * Supprime les fichiers du dossier des captures qui ne sont référencés ni par
 * une lineup ni par une publication de la communauté (le dossier est partagé),
 * par exemple après une coupure entre l'écriture du fichier et la base. Seuls
 * les fichiers modifiés avant `olderThan` sont examinés, pour ne jamais toucher
 * à une écriture en cours. Renvoie le nombre de fichiers orphelins.
 */
export async function purgeOrphanMedia(
  db: Pick<Database, 'lineupMedia' | 'communityMedia'>,
  store: AssetStore,
  options: { olderThan: Date; dryRun?: boolean },
): Promise<number> {
  let orphans = 0;
  for await (const file of store.keys()) {
    if (file.modifiedAt.getTime() > options.olderThan.getTime()) continue;
    const [lineupUses, communityUses] = await Promise.all([
      db.lineupMedia.count({ where: { key: file.key } }),
      db.communityMedia.count({ where: { key: file.key } }),
    ]);
    if (lineupUses + communityUses > 0) continue;
    orphans += 1;
    if (!options.dryRun) await store.remove(file.key);
  }
  return orphans;
}

/** Clés des captures d'un ensemble de lineups (avant une suppression en cascade). */
export async function mediaKeysOf(
  db: Pick<Database, 'lineupMedia'>,
  where: Prisma.LineupWhereInput,
): Promise<string[]> {
  const rows = await db.lineupMedia.findMany({ where: { lineup: where }, select: { key: true } });
  return rows.map((row) => row.key);
}
