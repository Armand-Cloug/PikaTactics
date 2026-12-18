import type { Prisma } from '@pika-tactics/database';
import { teamRoleHas } from '@pika-tactics/types';
import {
  LINEUP_GAMEPLAY_FIELDS,
  LINEUP_LIMITS,
  createLineupSchema,
  duplicateLineupSchema,
  idSchema,
  lineupListQuerySchema,
  slugSchema,
  updateLineupSchema,
  verifyLineupSchema,
  type CreateLineupInput,
  type LineupListQuery,
  type LineupPoint,
} from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { ApiError, conflict, forbidden } from '../../lib/errors';
import { requireAuth, requireTeamPermission } from '../../middleware/guards';
import type { AuthContext } from '../auth/sessions.service';
import { findUsableMap, mapVersions, type MapDetail } from '../maps/maps.service';
import { person } from '../strategies/strategies.service';
import {
  effectiveVerification,
  lineupDetailSchema,
  lineupMediaStore,
  lineupSummarySchema,
  lineupSummarySelect,
  mediaKeysOf,
  removeMediaFiles,
  resolveLineupAccess,
  toLineupSummary,
  toMedia,
  type LineupAccess,
} from './lineups.service';

const MAX_FAVORITES = 1000;

type Scope = { teamId: string } | { ownerId: string };

const listResponse = z.object({ lineups: z.array(lineupSummarySchema) });
const idParams = z.object({ id: idSchema });

/** Recherche sans accents ni casse (« fenetre » trouve « Fenêtre »). */
function normalize(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function limitFor(scope: Scope): number {
  return 'teamId' in scope ? LINEUP_LIMITS.perTeam : LINEUP_LIMITS.perPersonal;
}

/** Un point sur l'étage inférieur exige une carte qui en a un. */
function assertFloors(map: MapDetail, points: readonly (LineupPoint | undefined)[]): void {
  if (!map.lower && points.some((point) => point?.floor === 'LOWER')) {
    throw new ApiError('VALIDATION_FAILED', 'Cette carte n’a pas d’étage inférieur');
  }
}

function throwColumns(point: LineupPoint) {
  return { throwX: point.x, throwY: point.y, throwFloor: point.floor };
}

function landingColumns(point: LineupPoint) {
  return { landX: point.x, landY: point.y, landFloor: point.floor };
}

const emptyToNull = (value: string | null | undefined) =>
  value === undefined ? undefined : value || null;

async function listLineups(
  app: FastifyInstance,
  userId: string,
  where: Prisma.LineupWhereInput,
  query: LineupListQuery,
  max: number,
) {
  const rows = await app.db.lineup.findMany({
    where: {
      ...where,
      ...(query.mapSlug ? { mapSlug: query.mapSlug } : {}),
      // Une lineup « les deux camps » sert aussi aux T et aux CT.
      ...(query.side
        ? { side: query.side === 'BOTH' ? 'BOTH' : { in: [query.side, 'BOTH'] } }
        : {}),
      ...(query.grenade ? { grenade: query.grenade } : {}),
      ...(query.difficulty ? { difficulty: query.difficulty } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.favorite ? { favorites: { some: { userId } } } : {}),
    },
    select: lineupSummarySelect(userId),
    orderBy: query.sort === 'title' ? { title: 'asc' } : { updatedAt: 'desc' },
    take: max,
  });
  const versions = await mapVersions(
    app.db,
    rows.map((row) => row.mapSlug),
  );
  const terms = query.q ? normalize(query.q).split(/\s+/).filter(Boolean) : [];
  return rows
    .filter((row) => {
      if (terms.length === 0) return true;
      const haystack = normalize(
        [row.title, row.description, row.throwSpot, row.aim, ...(row.tags as string[])].join(' '),
      );
      return terms.every((term) => haystack.includes(term));
    })
    .map((row) => toLineupSummary(row, versions.get(row.mapSlug) ?? row.mapVersion))
    .filter(
      (summary) => !query.verification || effectiveVerification(summary) === query.verification,
    )
    .filter((summary) => !query.tag || summary.tags.includes(query.tag));
}

async function loadSummary(app: FastifyInstance, userId: string, id: string) {
  const row = await app.db.lineup.findUniqueOrThrow({
    where: { id },
    select: lineupSummarySelect(userId),
  });
  const version = (await mapVersions(app.db, [row.mapSlug])).get(row.mapSlug) ?? row.mapVersion;
  return toLineupSummary(row, version);
}

async function createLineup(
  app: FastifyInstance,
  request: FastifyRequest,
  body: CreateLineupInput,
  scope: Scope,
) {
  const auth = requireAuth(request);
  const map = await findUsableMap(app.db, body.mapSlug);
  if (!map) throw new ApiError('VALIDATION_FAILED', 'Carte inconnue ou indisponible');
  assertFloors(map, [body.throw, body.landing]);
  const created = await app.db.$transaction(async (tx) => {
    const count = await tx.lineup.count({ where: scope });
    const max = limitFor(scope);
    if (count >= max) throw conflict(`Limite de ${max} lineups atteinte`);
    const row = await tx.lineup.create({
      data: {
        ...scope,
        authorId: auth.user.id,
        updatedById: auth.user.id,
        title: body.title,
        description: body.description || null,
        mapSlug: body.mapSlug,
        mapVersion: map.version,
        side: body.side,
        grenade: body.grenade,
        ...(body.difficulty ? { difficulty: body.difficulty } : {}),
        ...(body.movement ? { movement: body.movement } : {}),
        ...(body.click ? { click: body.click } : {}),
        ...throwColumns(body.throw),
        ...landingColumns(body.landing),
        throwSpot: body.throwSpot || null,
        aim: body.aim || null,
        instructions: body.instructions || null,
        setpos: body.setpos || null,
        videoUrl: body.videoUrl || null,
        tags: body.tags ?? [],
      },
      select: { id: true },
    });
    await writeAudit(tx, {
      actorId: auth.user.id,
      action: 'lineup.create',
      targetType: 'lineup',
      targetId: row.id,
      metadata: { scope: 'teamId' in scope ? 'team' : 'personal', mapSlug: body.mapSlug },
      requestId: request.id,
    });
    return row;
  });
  return loadSummary(app, auth.user.id, created.id);
}

const createRoute = {
  config: { rateLimit: { max: 120, timeWindow: '1 hour' } },
};

/** Lineups d'une équipe : /api/v1/teams/:slug/lineups */
export async function teamLineupsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const params = z.object({ slug: slugSchema });

  app.get(
    '/',
    {
      schema: {
        tags: ['lineups'],
        summary: 'Lineups de l’équipe (brouillons réservés aux éditeurs)',
        params,
        querystring: lineupListQuerySchema,
        response: { 200: listResponse },
      },
    },
    async (request) => {
      const { auth, membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.strategies.view',
      );
      const canEdit = teamRoleHas(membership.role, 'team.strategies.edit');
      const lineups = await listLineups(
        app,
        auth.user.id,
        { teamId: membership.teamId, ...(canEdit ? {} : { status: 'PUBLISHED' }) },
        request.query,
        LINEUP_LIMITS.perTeam,
      );
      return { lineups };
    },
  );

  app.post(
    '/',
    {
      ...createRoute,
      schema: {
        tags: ['lineups'],
        summary: 'Créer une lineup d’équipe (brouillon)',
        params,
        body: createLineupSchema,
        response: { 201: lineupSummarySchema },
      },
    },
    async (request, reply) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.strategies.edit',
      );
      const summary = await createLineup(app, request, request.body, {
        teamId: membership.teamId,
      });
      return reply.status(201).send(summary);
    },
  );
}

/** Lineups personnelles : /api/v1/users/me/lineups */
export async function personalLineupsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/',
    {
      schema: {
        tags: ['lineups'],
        summary: 'Lineups personnelles de l’utilisateur connecté',
        querystring: lineupListQuerySchema,
        response: { 200: listResponse },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const lineups = await listLineups(
        app,
        auth.user.id,
        { ownerId: auth.user.id },
        request.query,
        LINEUP_LIMITS.perPersonal,
      );
      return { lineups };
    },
  );

  app.post(
    '/',
    {
      ...createRoute,
      schema: {
        tags: ['lineups'],
        summary: 'Créer une lineup personnelle',
        body: createLineupSchema,
        response: { 201: lineupSummarySchema },
      },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      const summary = await createLineup(app, request, request.body, { ownerId: auth.user.id });
      return reply.status(201).send(summary);
    },
  );
}

/** Fiche, modification, vérification, favoris, duplication : /api/v1/lineups/:id */
export async function lineupsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const store = lineupMediaStore(app.env.ASSETS_DIR);

  async function access(request: FastifyRequest, id: string): Promise<LineupAccess> {
    return resolveLineupAccess(app, requireAuth(request), id);
  }

  async function canRead(auth: AuthContext, id: string): Promise<boolean> {
    try {
      await resolveLineupAccess(app, auth, id);
      return true;
    } catch {
      return false;
    }
  }

  async function detail(result: LineupAccess) {
    const userId = result.auth.user.id;
    const [summary, row] = await Promise.all([
      loadSummary(app, userId, result.lineup.id),
      app.db.lineup.findUniqueOrThrow({
        where: { id: result.lineup.id },
        select: {
          throwSpot: true,
          aim: true,
          instructions: true,
          setpos: true,
          videoUrl: true,
          sourceId: true,
          updatedBy: {
            select: { id: true, displayName: true, personaName: true, steamId64: true },
          },
          media: {
            orderBy: { position: 'asc' },
            select: {
              id: true,
              lineupId: true,
              kind: true,
              caption: true,
              width: true,
              height: true,
              bytes: true,
              position: true,
            },
          },
          strategies: {
            where: { strategy: result.seesDrafts ? {} : { status: 'PUBLISHED' } },
            select: { strategy: { select: { id: true, title: true } } },
            orderBy: { strategy: { title: 'asc' } },
            take: 50,
          },
        },
      }),
    ]);
    let source: { id: string; title: string } | null = null;
    if (row.sourceId && (await canRead(result.auth, row.sourceId))) {
      const original = await app.db.lineup.findUnique({
        where: { id: row.sourceId },
        select: { id: true, title: true },
      });
      source = original;
    }
    return {
      ...summary,
      throwSpot: row.throwSpot,
      aim: row.aim,
      instructions: row.instructions,
      setpos: row.setpos,
      videoUrl: row.videoUrl,
      media: row.media.map(toMedia),
      updatedBy: person(row.updatedBy),
      strategies: row.strategies.map((link) => link.strategy),
      source,
      permissions: result.permissions,
    };
  }

  app.get(
    '/:id',
    {
      schema: {
        tags: ['lineups'],
        summary: 'Fiche complète d’une lineup',
        params: idParams,
        response: { 200: lineupDetailSchema },
      },
    },
    async (request) => detail(await access(request, request.params.id)),
  );

  app.patch(
    '/:id',
    {
      config: { rateLimit: { max: 300, timeWindow: '1 hour' } },
      schema: {
        tags: ['lineups'],
        summary: 'Modifier une lineup (modifier le lancer remet la vérification à zéro)',
        params: idParams,
        body: updateLineupSchema,
        response: { 200: lineupDetailSchema },
      },
    },
    async (request) => {
      const result = await access(request, request.params.id);
      const body = request.body;
      const current = await app.db.lineup.findUniqueOrThrow({
        where: { id: result.lineup.id },
        select: { status: true, mapSlug: true },
      });
      const statusChange =
        body.status && body.status !== current.status
          ? body.status === 'PUBLISHED'
            ? ('lineup.publish' as const)
            : ('lineup.unpublish' as const)
          : null;
      if (statusChange && !result.permissions.publish) throw forbidden();
      if (!result.permissions.edit && !(statusChange && result.permissions.publish)) {
        throw forbidden();
      }
      const gameplayChanged = LINEUP_GAMEPLAY_FIELDS.some((field) => body[field] !== undefined);
      let mapVersion: number | undefined;
      if (body.throw || body.landing || gameplayChanged) {
        const map = await findUsableMap(app.db, current.mapSlug);
        if (!map) throw new ApiError('VALIDATION_FAILED', 'Carte indisponible');
        assertFloors(map, [body.throw, body.landing]);
        mapVersion = map.version;
      }
      await app.db.$transaction(async (tx) => {
        await tx.lineup.update({
          where: { id: result.lineup.id },
          data: {
            ...(body.title !== undefined ? { title: body.title } : {}),
            ...(body.description !== undefined ? { description: body.description || null } : {}),
            ...(body.side !== undefined ? { side: body.side } : {}),
            ...(body.grenade !== undefined ? { grenade: body.grenade } : {}),
            ...(body.difficulty !== undefined ? { difficulty: body.difficulty } : {}),
            ...(body.movement !== undefined ? { movement: body.movement } : {}),
            ...(body.click !== undefined ? { click: body.click } : {}),
            ...(body.throw ? throwColumns(body.throw) : {}),
            ...(body.landing ? landingColumns(body.landing) : {}),
            ...(body.throwSpot !== undefined ? { throwSpot: emptyToNull(body.throwSpot) } : {}),
            ...(body.aim !== undefined ? { aim: emptyToNull(body.aim) } : {}),
            ...(body.instructions !== undefined
              ? { instructions: emptyToNull(body.instructions) }
              : {}),
            ...(body.setpos !== undefined ? { setpos: emptyToNull(body.setpos) } : {}),
            ...(body.videoUrl !== undefined ? { videoUrl: emptyToNull(body.videoUrl) } : {}),
            ...(body.tags !== undefined ? { tags: body.tags } : {}),
            ...(body.status !== undefined ? { status: body.status } : {}),
            // Le lancer a changé : la vérification ne s'applique plus, et les
            // positions sont celles de la version actuelle de la carte.
            ...(gameplayChanged
              ? {
                  verification: 'UNVERIFIED' as const,
                  verifiedAt: null,
                  verifiedById: null,
                  verificationNote: null,
                  ...(mapVersion !== undefined ? { mapVersion } : {}),
                }
              : {}),
            updatedById: result.auth.user.id,
          },
        });
        if (statusChange) {
          await writeAudit(tx, {
            actorId: result.auth.user.id,
            action: statusChange,
            targetType: 'lineup',
            targetId: result.lineup.id,
            requestId: request.id,
          });
        }
      });
      return detail(await access(request, result.lineup.id));
    },
  );

  app.post(
    '/:id/verification',
    {
      config: { rateLimit: { max: 120, timeWindow: '1 hour' } },
      schema: {
        tags: ['lineups'],
        summary: 'Déclarer la lineup testée en jeu, ne fonctionnant plus, ou non vérifiée',
        params: idParams,
        body: verifyLineupSchema,
        response: { 200: lineupDetailSchema },
      },
    },
    async (request) => {
      const result = await access(request, request.params.id);
      if (!result.permissions.verify) throw forbidden();
      const { status, note } = request.body;
      const current = await app.db.lineup.findUniqueOrThrow({
        where: { id: result.lineup.id },
        select: { mapSlug: true },
      });
      const map = await findUsableMap(app.db, current.mapSlug);
      if (status === 'VERIFIED' && !map) {
        throw new ApiError('VALIDATION_FAILED', 'Carte indisponible : vérification impossible');
      }
      await app.db.$transaction(async (tx) => {
        await tx.lineup.update({
          where: { id: result.lineup.id },
          data:
            status === 'UNVERIFIED'
              ? {
                  verification: status,
                  verifiedAt: null,
                  verifiedById: null,
                  verificationNote: null,
                }
              : {
                  verification: status,
                  verifiedAt: new Date(),
                  verifiedById: result.auth.user.id,
                  verificationNote: note || null,
                  // Testée en jeu : sur la version actuelle de la carte.
                  ...(status === 'VERIFIED' && map ? { mapVersion: map.version } : {}),
                },
        });
        await writeAudit(tx, {
          actorId: result.auth.user.id,
          action: 'lineup.verify',
          targetType: 'lineup',
          targetId: result.lineup.id,
          metadata: { status },
          requestId: request.id,
        });
      });
      return detail(await access(request, result.lineup.id));
    },
  );

  app.put(
    '/:id/favorite',
    {
      config: { rateLimit: { max: 300, timeWindow: '1 hour' } },
      schema: { tags: ['lineups'], summary: 'Ajouter aux favoris', params: idParams },
    },
    async (request, reply) => {
      const result = await access(request, request.params.id);
      const userId = result.auth.user.id;
      const count = await app.db.lineupFavorite.count({ where: { userId } });
      if (count >= MAX_FAVORITES) throw conflict(`Limite de ${MAX_FAVORITES} favoris atteinte`);
      await app.db.lineupFavorite.upsert({
        where: { userId_lineupId: { userId, lineupId: result.lineup.id } },
        create: { userId, lineupId: result.lineup.id },
        update: {},
      });
      return reply.status(204).send();
    },
  );

  app.delete(
    '/:id/favorite',
    { schema: { tags: ['lineups'], summary: 'Retirer des favoris', params: idParams } },
    async (request, reply) => {
      const result = await access(request, request.params.id);
      await app.db.lineupFavorite.deleteMany({
        where: { userId: result.auth.user.id, lineupId: result.lineup.id },
      });
      return reply.status(204).send();
    },
  );

  app.post(
    '/:id/duplicate',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['lineups'],
        summary: 'Dupliquer en brouillon, captures comprises (même espace, personnel ou équipe)',
        params: idParams,
        body: duplicateLineupSchema,
        response: { 201: lineupSummarySchema },
      },
    },
    async (request, reply) => {
      const result = await access(request, request.params.id);
      const { auth } = result;
      // Copier une lineup d'équipe exige le droit de modifier celles de l'équipe.
      const canCopy = result.lineup.ownerId
        ? true
        : result.role !== null && teamRoleHas(result.role, 'team.strategies.edit');
      if (!canCopy) throw forbidden();
      const target = request.body.target;
      let scope: Scope;
      if (!target) {
        scope = result.lineup.ownerId
          ? { ownerId: result.lineup.ownerId }
          : { teamId: result.lineup.teamId ?? '' };
      } else if (target.kind === 'personal') {
        scope = { ownerId: auth.user.id };
      } else {
        const { membership } = await requireTeamPermission(
          app,
          request,
          target.slug,
          'team.strategies.edit',
        );
        scope = { teamId: membership.teamId };
      }
      const source = await app.db.lineup.findUniqueOrThrow({
        where: { id: result.lineup.id },
        include: { media: { orderBy: { position: 'asc' } } },
      });
      const mediaBytes = source.media.reduce((sum, media) => sum + media.bytes, 0);
      const quota = await app.db.lineupMedia.aggregate({
        where: { lineup: scope },
        _sum: { bytes: true },
      });
      const limit = 'teamId' in scope ? LINEUP_LIMITS.storage.team : LINEUP_LIMITS.storage.personal;
      if ((quota._sum.bytes ?? 0) + mediaBytes > limit) {
        throw conflict('Espace de stockage des captures plein');
      }
      // Fichiers copiés (clés propres) avant la transaction ; retirés si elle échoue.
      const copies: { key: string; media: (typeof source.media)[number] }[] = [];
      try {
        for (const media of source.media) {
          const content = await store.readAll(media.key);
          copies.push({
            key: await store.putUnique(content, media.key.split('.').pop() ?? 'png'),
            media,
          });
        }
        const created = await app.db.$transaction(async (tx) => {
          const count = await tx.lineup.count({ where: scope });
          const max = limitFor(scope);
          if (count >= max) throw conflict(`Limite de ${max} lineups atteinte`);
          const row = await tx.lineup.create({
            data: {
              ...scope,
              authorId: auth.user.id,
              updatedById: auth.user.id,
              sourceId: source.id,
              title: request.body.title,
              description: source.description,
              mapSlug: source.mapSlug,
              mapVersion: source.mapVersion,
              side: source.side,
              grenade: source.grenade,
              difficulty: source.difficulty,
              movement: source.movement,
              click: source.click,
              throwX: source.throwX,
              throwY: source.throwY,
              throwFloor: source.throwFloor,
              landX: source.landX,
              landY: source.landY,
              landFloor: source.landFloor,
              throwSpot: source.throwSpot,
              aim: source.aim,
              instructions: source.instructions,
              setpos: source.setpos,
              videoUrl: source.videoUrl,
              tags: source.tags ?? [],
              media: {
                create: copies.map(({ key, media }) => ({
                  key,
                  mime: media.mime,
                  width: media.width,
                  height: media.height,
                  bytes: media.bytes,
                  kind: media.kind,
                  caption: media.caption,
                  position: media.position,
                  uploadedById: auth.user.id,
                })),
              },
            },
            select: { id: true },
          });
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'lineup.duplicate',
            targetType: 'lineup',
            targetId: row.id,
            metadata: { sourceId: source.id, target: target?.kind ?? 'same' },
            requestId: request.id,
          });
          return row;
        });
        return reply.status(201).send(await loadSummary(app, auth.user.id, created.id));
      } catch (error) {
        await removeMediaFiles(
          store,
          copies.map((copy) => copy.key),
          request.log,
        );
        throw error;
      }
    },
  );

  app.delete(
    '/:id',
    { schema: { tags: ['lineups'], summary: 'Supprimer une lineup', params: idParams } },
    async (request, reply) => {
      const result = await access(request, request.params.id);
      if (!result.permissions.delete) throw forbidden();
      const keys = await mediaKeysOf(app.db, { id: result.lineup.id });
      await app.db.$transaction(async (tx) => {
        const removed = await tx.lineup.delete({
          where: { id: result.lineup.id },
          select: { title: true, mapSlug: true },
        });
        await writeAudit(tx, {
          actorId: result.auth.user.id,
          action: 'lineup.delete',
          targetType: 'lineup',
          targetId: result.lineup.id,
          metadata: { title: removed.title, mapSlug: removed.mapSlug },
          requestId: request.id,
        });
      });
      await removeMediaFiles(store, keys, request.log);
      return reply.status(204).send();
    },
  );
}
