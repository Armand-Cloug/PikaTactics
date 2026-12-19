import type { Prisma } from '@pika-tactics/database';
import {
  FORMAT_MAP_COUNT,
  TRAINING_LIMITS,
  createMatchPrepSchema,
  createMatchSchema,
  initialMatchVeto,
  linkLeetifyMatchSchema,
  matchListQuerySchema,
  matchResponsibilitySchema,
  matchVetoIssues,
  playedMapsFromResult,
  reorderSchema,
  replaceMatchMapsSchema,
  slugSchema,
  updateMatchMapSchema,
  updateMatchPrepSchema,
  updateMatchSchema,
  updateMatchVetoSchema,
  type MatchPick,
} from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { ApiError, conflict, forbidden, notFound } from '../../lib/errors';
import { requireTeamPermission } from '../../middleware/guards';
import {
  idParams,
  initialParticipants,
  itemParams,
  loadChecklist,
  loadComments,
  loadMatchAccess,
  memberIdParams,
  registerEventExtras,
  requireManage,
  type ResolvedEvent,
} from '../events/events.shared';
import {
  matchDetailInclude,
  matchDetailSchema,
  matchSummaryInclude,
  matchSummarySchema,
  parseVeto,
  toMatchDetail,
  toMatchSummary,
  usableMaps,
} from './matches.service';

/**
 * Match Center (v0.8, ADR 0020). Lecture : membres ; préparation, veto,
 * cartes, résultat et compte rendu : `team.matches.manage` ; disponibilité :
 * participant convoqué ; lien Leetify : membre, pour un match de son propre
 * historique Leetify.
 */

const MATCH_DURATION_MINUTES: Record<string, number> = { BO1: 90, BO3: 240, BO5: 400 };
const slugParams = z.object({ slug: slugSchema });
const mapParams = z.object({ id: idParams.shape.id, mapId: idParams.shape.id });

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function assertUsable(slugs: Set<string>, maps: readonly string[]) {
  const unknown = maps.filter((map) => !slugs.has(map));
  if (unknown.length > 0) {
    throw new ApiError('VALIDATION_FAILED', 'Carte inconnue ou inactive', { maps: unknown });
  }
}

/**
 * Remplace les cartes jouées. Cartes identiques (même ordre) : conservées
 * avec leurs scores. Sinon, refus si des scores ou des liens Leetify seraient
 * perdus, sauf confirmation explicite.
 */
async function replaceMaps(
  tx: Prisma.TransactionClient,
  matchId: string,
  next: { mapSlug: string; pickedBy: MatchPick | null }[],
  confirmReplace: boolean,
) {
  const current = await tx.matchMap.findMany({
    where: { matchId },
    orderBy: { position: 'asc' },
  });
  const same =
    current.length === next.length &&
    current.every((map, index) => map.mapSlug === next[index]?.mapSlug);
  if (same) {
    for (const [index, map] of current.entries()) {
      const pickedBy = next[index]?.pickedBy ?? null;
      if (map.pickedBy !== pickedBy) {
        await tx.matchMap.update({ where: { id: map.id }, data: { pickedBy } });
      }
    }
    return;
  }
  const hasResults = current.some(
    (map) => map.scoreUs !== null || map.scoreThem !== null || map.leetifyGameId !== null,
  );
  if (hasResults && !confirmReplace) {
    throw conflict('Des scores ou des liens Leetify seraient perdus', {
      reason: 'MAPS_HAVE_RESULTS',
    });
  }
  await tx.matchMap.deleteMany({ where: { matchId } });
  await tx.matchMap.createMany({
    data: next.map((map, index) => ({
      matchId,
      position: index + 1,
      mapSlug: map.mapSlug,
      pickedBy: map.pickedBy,
    })),
  });
}

/** Matchs d'une équipe : /api/v1/teams/:slug/matches */
export async function teamMatchesRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/',
    {
      schema: {
        tags: ['matches'],
        summary: 'Matchs de l’équipe (filtre de dates et de statut)',
        params: slugParams,
        querystring: matchListQuerySchema,
        response: { 200: z.object({ matches: z.array(matchSummarySchema) }) },
      },
    },
    async (request) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.view',
      );
      const { from, to, status, limit } = request.query;
      const rows = await app.db.match.findMany({
        where: {
          teamId: membership.teamId,
          ...(status ? { status } : {}),
          ...(from || to
            ? {
                scheduledAt: {
                  ...(from ? { gte: new Date(from) } : {}),
                  ...(to ? { lt: new Date(to) } : {}),
                },
              }
            : {}),
        },
        include: matchSummaryInclude,
        orderBy: { scheduledAt: from ? 'asc' : 'desc' },
        take: limit,
      });
      return { matches: rows.map((row) => toMatchSummary(row, membership.id)) };
    },
  );

  app.post(
    '/',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['matches'],
        summary: 'Créer une rencontre',
        params: slugParams,
        body: createMatchSchema,
        response: { 201: z.object({ id: z.string() }) },
      },
    },
    async (request, reply) => {
      const { auth, membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.matches.manage',
      );
      const body = request.body;
      const teamId = membership.teamId;
      const maps = await usableMaps(app.db);
      const pool = body.pool ?? maps.activeDuty;
      assertUsable(maps.slugs, pool);
      const created = await app.db.$transaction(async (tx) => {
        const count = await tx.match.count({ where: { teamId } });
        if (count >= TRAINING_LIMITS.matchesPerTeam) {
          throw conflict(`Limite de ${TRAINING_LIMITS.matchesPerTeam} matchs atteinte`);
        }
        if (body.rosterId) {
          const roster = await tx.roster.findFirst({
            where: { id: body.rosterId, teamId },
            select: { id: true },
          });
          if (!roster) throw new ApiError('VALIDATION_FAILED', 'Roster inconnu dans cette équipe');
        }
        const memberIds = await initialParticipants(tx, teamId, body);
        const match = await tx.match.create({
          data: {
            teamId,
            opponentName: body.opponentName,
            opponentTag: body.opponentTag ?? null,
            competition: body.competition ?? null,
            scheduledAt: new Date(body.scheduledAt),
            format: body.format,
            rosterId: body.rosterId ?? null,
            notes: body.notes || null,
            veto: initialMatchVeto(body.format, pool),
            createdById: auth.user.id,
            updatedById: auth.user.id,
            participants: { create: memberIds.map((memberId) => ({ memberId })) },
          },
          select: { id: true },
        });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'match.create',
          targetType: 'match',
          targetId: match.id,
          metadata: { team: request.params.slug, format: body.format },
          requestId: request.id,
        });
        return match;
      });
      return reply.status(201).send(created);
    },
  );
}

/** Un match : /api/v1/matches/:id */
export async function matchesRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  async function resolve(request: FastifyRequest, id: string): Promise<ResolvedEvent> {
    const access = await loadMatchAccess(app, request, id);
    const { match } = access;
    const tag = access.member.team.tag ?? access.member.team.name;
    return {
      ...access,
      eventId: match.id,
      teamId: match.teamId,
      calendar: {
        summary: `${tag} vs ${match.opponentName} (${match.format})`,
        start: match.scheduledAt,
        end: new Date(
          match.scheduledAt.getTime() + (MATCH_DURATION_MINUTES[match.format] ?? 90) * 60_000,
        ),
        description: match.competition,
        location: null,
        path: `/fr/matches/${match.id}`,
        cancelled: match.status === 'CANCELLED',
      },
    };
  }

  registerEventExtras(app, { kind: 'match', tag: 'matches', resolve });

  app.get(
    '/:id',
    {
      schema: {
        tags: ['matches'],
        summary: 'Détail d’un match',
        params: idParams,
        response: { 200: matchDetailSchema },
      },
    },
    async (request) => {
      const access = await loadMatchAccess(app, request, request.params.id);
      const [row, checklist, comments] = await Promise.all([
        app.db.match.findUniqueOrThrow({
          where: { id: access.match.id },
          include: matchDetailInclude,
        }),
        loadChecklist(app.db, 'match', access.match.id),
        loadComments(app.db, 'match', access.match.id, access),
      ]);
      return toMatchDetail(row, access, { checklist, comments });
    },
  );

  app.patch(
    '/:id',
    {
      schema: {
        tags: ['matches'],
        summary: 'Modifier un match (date, format, statut, notes, compte rendu)',
        params: idParams,
        body: updateMatchSchema,
      },
    },
    async (request, reply) => {
      const access = await loadMatchAccess(app, request, request.params.id);
      requireManage(access);
      const body = request.body;
      const { match } = access;
      const reportChanged = body.report !== undefined && body.report !== match.report;
      // Nouveau format : la règle d'exemple du format remplace l'ancienne tant
      // qu'aucun veto réel n'est saisi (pool, planification et notes conservés).
      const current = parseVeto(match.veto, match.format);
      const formatChanged = body.format !== undefined && body.format !== match.format;
      const nextVeto =
        formatChanged && body.format && !current.result
          ? { ...initialMatchVeto(body.format, current.pool), plan: current.plan }
          : null;
      await app.db.$transaction(async (tx) => {
        await tx.match.update({
          where: { id: match.id },
          data: {
            ...(body.opponentName !== undefined ? { opponentName: body.opponentName } : {}),
            ...(body.opponentTag !== undefined ? { opponentTag: body.opponentTag } : {}),
            ...(body.competition !== undefined ? { competition: body.competition } : {}),
            ...(body.scheduledAt !== undefined ? { scheduledAt: new Date(body.scheduledAt) } : {}),
            ...(body.format !== undefined ? { format: body.format } : {}),
            ...(nextVeto ? { veto: nextVeto } : {}),
            ...(body.notes !== undefined ? { notes: body.notes || null } : {}),
            ...(body.status !== undefined ? { status: body.status } : {}),
            ...(reportChanged
              ? { report: body.report || null, reportedAt: body.report ? new Date() : null }
              : {}),
            updatedById: access.auth.user.id,
          },
        });
        if (body.status === 'PLAYED' && match.status !== 'PLAYED') {
          await writeAudit(tx, {
            actorId: access.auth.user.id,
            action: 'match.result',
            targetType: 'match',
            targetId: match.id,
            metadata: { team: access.member.team.slug },
            requestId: request.id,
          });
        }
      });
      return reply.status(204).send();
    },
  );

  app.delete(
    '/:id',
    { schema: { tags: ['matches'], summary: 'Supprimer un match', params: idParams } },
    async (request, reply) => {
      const access = await loadMatchAccess(app, request, request.params.id);
      requireManage(access);
      await app.db.$transaction(async (tx) => {
        await tx.match.delete({ where: { id: access.match.id } });
        await writeAudit(tx, {
          actorId: access.auth.user.id,
          action: 'match.delete',
          targetType: 'match',
          targetId: access.match.id,
          metadata: { team: access.member.team.slug },
          requestId: request.id,
        });
      });
      return reply.status(204).send();
    },
  );

  app.patch(
    '/:id/participants/:memberId',
    {
      schema: {
        tags: ['matches'],
        summary: 'Responsabilités d’un participant (encadrement)',
        params: memberIdParams,
        body: matchResponsibilitySchema,
      },
    },
    async (request, reply) => {
      const access = await loadMatchAccess(app, request, request.params.id);
      requireManage(access);
      const key = { matchId: access.match.id, memberId: request.params.memberId };
      const updated = await app.db.matchParticipant.updateMany({
        where: key,
        data: { responsibility: request.body.responsibility || null },
      });
      if (updated.count === 0) throw notFound('Participant introuvable');
      return reply.status(204).send();
    },
  );

  app.put(
    '/:id/veto',
    {
      schema: {
        tags: ['matches'],
        summary: 'Enregistrer règle, pool, planification et veto réel',
        params: idParams,
        body: updateMatchVetoSchema,
      },
    },
    async (request, reply) => {
      const access = await loadMatchAccess(app, request, request.params.id);
      requireManage(access);
      const { match } = access;
      const { veto, confirmReplace } = request.body;
      const maps = await usableMaps(app.db);
      assertUsable(maps.slugs, veto.pool);
      const issues = matchVetoIssues(veto, match.format);
      if (issues.length > 0) {
        throw new ApiError('VALIDATION_FAILED', 'Veto incohérent', { issues });
      }
      const previous = parseVeto(match.veto, match.format);
      const resultChanged = JSON.stringify(previous.result) !== JSON.stringify(veto.result);
      await app.db.$transaction(async (tx) => {
        const played = playedMapsFromResult(veto);
        if (played && resultChanged) {
          await replaceMaps(
            tx,
            match.id,
            played.map((entry) => ({ mapSlug: entry.map, pickedBy: entry.pickedBy })),
            confirmReplace,
          );
        }
        await tx.match.update({
          where: { id: match.id },
          data: { veto, updatedById: access.auth.user.id },
        });
        if (resultChanged && veto.result) {
          await writeAudit(tx, {
            actorId: access.auth.user.id,
            action: 'match.veto.record',
            targetType: 'match',
            targetId: match.id,
            metadata: { team: access.member.team.slug, steps: veto.result.length },
            requestId: request.id,
          });
        }
      });
      return reply.status(204).send();
    },
  );

  app.put(
    '/:id/maps',
    {
      schema: {
        tags: ['matches'],
        summary: 'Sélectionner les cartes jouées (sans veto ou après coup)',
        params: idParams,
        body: replaceMatchMapsSchema,
      },
    },
    async (request, reply) => {
      const access = await loadMatchAccess(app, request, request.params.id);
      requireManage(access);
      const { maps: next, confirmReplace } = request.body;
      if (next.length > FORMAT_MAP_COUNT[access.match.format]) {
        throw new ApiError('VALIDATION_FAILED', 'Plus de cartes que le format n’en joue');
      }
      if (new Set(next.map((map) => map.mapSlug)).size !== next.length) {
        throw new ApiError('VALIDATION_FAILED', 'Carte en double');
      }
      assertUsable(
        (await usableMaps(app.db)).slugs,
        next.map((map) => map.mapSlug),
      );
      await app.db.$transaction((tx) => replaceMaps(tx, access.match.id, next, confirmReplace));
      return reply.status(204).send();
    },
  );

  async function matchMap(matchId: string, mapId: string) {
    const row = await app.db.matchMap.findFirst({ where: { id: mapId, matchId } });
    if (!row) throw notFound('Carte introuvable');
    return row;
  }

  app.patch(
    '/:id/maps/:mapId',
    {
      schema: {
        tags: ['matches'],
        summary: 'Score, côté de départ et notes d’une carte (encadrement)',
        params: mapParams,
        body: updateMatchMapSchema,
      },
    },
    async (request, reply) => {
      const access = await loadMatchAccess(app, request, request.params.id);
      requireManage(access);
      const row = await matchMap(access.match.id, request.params.mapId);
      const body = request.body;
      await app.db.matchMap.update({
        where: { id: row.id },
        data: {
          ...(body.startingSide !== undefined ? { startingSide: body.startingSide } : {}),
          ...(body.scoreUs !== undefined ? { scoreUs: body.scoreUs } : {}),
          ...(body.scoreThem !== undefined ? { scoreThem: body.scoreThem } : {}),
          ...(body.notes !== undefined ? { notes: body.notes || null } : {}),
        },
      });
      return reply.status(204).send();
    },
  );

  app.put(
    '/:id/maps/:mapId/leetify',
    {
      config: { rateLimit: { max: 30, timeWindow: '10 minutes' } },
      schema: {
        tags: ['matches'],
        summary: 'Lier un match Leetify de son propre historique (identifiant seulement)',
        params: mapParams,
        body: linkLeetifyMatchSchema,
      },
    },
    async (request, reply) => {
      const access = await loadMatchAccess(app, request, request.params.id);
      const row = await matchMap(access.match.id, request.params.mapId);
      const { gameId } = request.body;
      // Historique du demandeur (cache temporaire) : seul un match où il figure peut être lié.
      const history = await app.leetify.matches(access.auth.user.steamId64);
      const found = history.data.find((entry) => entry.id === gameId);
      if (!found) {
        throw new ApiError('NOT_FOUND', 'Match absent de votre historique Leetify', {
          reason: 'LEETIFY_MATCH_NOT_IN_HISTORY',
        });
      }
      if (found.map_name && found.map_name !== row.mapSlug) {
        throw new ApiError('VALIDATION_FAILED', 'La carte du match Leetify ne correspond pas', {
          reason: 'LEETIFY_MAP_MISMATCH',
        });
      }
      await app.db.$transaction(async (tx) => {
        await tx.matchMap.update({
          where: { id: row.id },
          data: { leetifyGameId: gameId, leetifyLinkedById: access.auth.user.id },
        });
        await writeAudit(tx, {
          actorId: access.auth.user.id,
          action: 'match.leetify.link',
          targetType: 'match',
          targetId: access.match.id,
          metadata: { mapId: row.id },
          requestId: request.id,
        });
      });
      return reply.status(204).send();
    },
  );

  app.delete(
    '/:id/maps/:mapId/leetify',
    {
      schema: {
        tags: ['matches'],
        summary: 'Retirer le lien Leetify (auteur du lien ou encadrement)',
        params: mapParams,
      },
    },
    async (request, reply) => {
      const access = await loadMatchAccess(app, request, request.params.id);
      const row = await matchMap(access.match.id, request.params.mapId);
      if (!access.canManage && row.leetifyLinkedById !== access.auth.user.id) throw forbidden();
      await app.db.matchMap.update({
        where: { id: row.id },
        data: { leetifyGameId: null, leetifyLinkedById: null },
      });
      return reply.status(204).send();
    },
  );

  /** Ressource de préparation : de la même équipe ; titre copié. */
  async function resolvePrepRef(
    tx: Prisma.TransactionClient,
    teamId: string,
    kind: 'STRATEGY' | 'PLAYBOOK' | 'LINEUP' | 'SCENARIO',
    refId: string,
  ) {
    const missing = () => new ApiError('VALIDATION_FAILED', 'Ressource inconnue dans cette équipe');
    switch (kind) {
      case 'STRATEGY': {
        const row = await tx.strategy.findFirst({ where: { id: refId, teamId } });
        if (!row) throw missing();
        return { title: row.title, data: { strategyId: refId } };
      }
      case 'PLAYBOOK': {
        const row = await tx.playbook.findFirst({ where: { id: refId, teamId } });
        if (!row) throw missing();
        return { title: row.name, data: { playbookId: refId } };
      }
      case 'LINEUP': {
        const row = await tx.lineup.findFirst({ where: { id: refId, teamId } });
        if (!row) throw missing();
        return { title: row.title, data: { lineupId: refId } };
      }
      case 'SCENARIO': {
        const row = await tx.economyScenario.findFirst({ where: { id: refId, teamId } });
        if (!row) throw missing();
        return { title: row.title, data: { scenarioId: refId } };
      }
    }
  }

  function assertPrepMap(veto: { pool: string[] }, mapSlug: string | null | undefined) {
    if (mapSlug && !veto.pool.includes(mapSlug)) {
      throw new ApiError('VALIDATION_FAILED', 'Carte absente du pool du match');
    }
  }

  app.post(
    '/:id/prep',
    {
      schema: {
        tags: ['matches'],
        summary: 'Ajouter une ressource à la préparation (stratégie, playbook, lineup, scénario)',
        params: idParams,
        body: createMatchPrepSchema,
        response: { 201: z.object({ id: z.string() }) },
      },
    },
    async (request, reply) => {
      const access = await loadMatchAccess(app, request, request.params.id);
      requireManage(access);
      const { match } = access;
      const body = request.body;
      assertPrepMap(parseVeto(match.veto, match.format), body.mapSlug);
      const created = await app.db.$transaction(async (tx) => {
        const count = await tx.matchPrepItem.count({ where: { matchId: match.id } });
        if (count >= TRAINING_LIMITS.prepItemsPerMatch) {
          throw conflict(`Limite de ${TRAINING_LIMITS.prepItemsPerMatch} éléments atteinte`);
        }
        const ref = await resolvePrepRef(tx, match.teamId, body.kind, body.refId);
        const last = await tx.matchPrepItem.findFirst({
          where: { matchId: match.id },
          orderBy: { position: 'desc' },
          select: { position: true },
        });
        return tx.matchPrepItem.create({
          data: {
            matchId: match.id,
            position: (last?.position ?? -1) + 1,
            kind: body.kind,
            title: truncate(ref.title, 80),
            ...ref.data,
            mapSlug: body.mapSlug ?? null,
            note: body.note || null,
          },
          select: { id: true },
        });
      });
      return reply.status(201).send(created);
    },
  );

  async function prepItem(matchId: string, itemId: string) {
    const row = await app.db.matchPrepItem.findFirst({ where: { id: itemId, matchId } });
    if (!row) throw notFound('Élément introuvable');
    return row;
  }

  app.patch(
    '/:id/prep/:itemId',
    {
      schema: {
        tags: ['matches'],
        summary: 'Modifier un élément de préparation',
        params: itemParams,
        body: updateMatchPrepSchema,
      },
    },
    async (request, reply) => {
      const access = await loadMatchAccess(app, request, request.params.id);
      requireManage(access);
      const row = await prepItem(access.match.id, request.params.itemId);
      const body = request.body;
      assertPrepMap(parseVeto(access.match.veto, access.match.format), body.mapSlug);
      await app.db.matchPrepItem.update({
        where: { id: row.id },
        data: {
          ...(body.mapSlug !== undefined ? { mapSlug: body.mapSlug } : {}),
          ...(body.note !== undefined ? { note: body.note || null } : {}),
        },
      });
      return reply.status(204).send();
    },
  );

  app.delete(
    '/:id/prep/:itemId',
    {
      schema: {
        tags: ['matches'],
        summary: 'Retirer un élément de préparation',
        params: itemParams,
      },
    },
    async (request, reply) => {
      const access = await loadMatchAccess(app, request, request.params.id);
      requireManage(access);
      const row = await prepItem(access.match.id, request.params.itemId);
      await app.db.matchPrepItem.delete({ where: { id: row.id } });
      return reply.status(204).send();
    },
  );

  app.put(
    '/:id/prep/order',
    {
      schema: {
        tags: ['matches'],
        summary: 'Réordonner la préparation (liste complète)',
        params: idParams,
        body: reorderSchema,
      },
    },
    async (request, reply) => {
      const access = await loadMatchAccess(app, request, request.params.id);
      requireManage(access);
      const matchId = access.match.id;
      const { ids } = request.body;
      await app.db.$transaction(async (tx) => {
        const current = await tx.matchPrepItem.findMany({
          where: { matchId },
          select: { id: true },
        });
        const known = new Set(current.map((row) => row.id));
        if (current.length !== ids.length || ids.some((itemId) => !known.has(itemId))) {
          throw new ApiError('VALIDATION_FAILED', 'La liste doit contenir tous les éléments');
        }
        for (const [position, itemId] of ids.entries()) {
          await tx.matchPrepItem.update({ where: { id: itemId }, data: { position } });
        }
      });
      return reply.status(204).send();
    },
  );
}
