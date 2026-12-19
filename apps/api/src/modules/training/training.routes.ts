import type { Prisma } from '@pika-tactics/database';
import {
  TRAINING_LIMITS,
  createTrainingItemSchema,
  createTrainingSessionSchema,
  evaluateParticipantSchema,
  fromPlaybookSchema,
  reorderSchema,
  slugSchema,
  trainingListQuerySchema,
  updateTrainingItemSchema,
  updateTrainingSessionSchema,
  type CreateTrainingItemInput,
} from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { ApiError, conflict, notFound } from '../../lib/errors';
import { requireTeamPermission } from '../../middleware/guards';
import {
  idParams,
  initialParticipants,
  itemParams,
  loadChecklist,
  loadComments,
  loadTrainingAccess,
  memberIdParams,
  registerEventExtras,
  requireManage,
  type ResolvedEvent,
} from '../events/events.shared';
import {
  sessionDetailInclude,
  sessionDetailSchema,
  sessionSummaryInclude,
  sessionSummarySchema,
  toSessionDetail,
  toSessionSummary,
} from './training.service';

/**
 * Training Center (v0.8, ADR 0020). Lecture : membres de l'équipe ;
 * préparation, convocations, évaluations et compte rendu :
 * `team.training.manage` ; disponibilité : chaque participant convoqué.
 */

const slugParams = z.object({ slug: slugSchema });

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** Match lié : même équipe. */
async function assertMatchInTeam(
  db: Prisma.TransactionClient | FastifyInstance['db'],
  teamId: string,
  matchId: string | null | undefined,
) {
  if (!matchId) return;
  const match = await db.match.findFirst({ where: { id: matchId, teamId }, select: { id: true } });
  if (!match) throw new ApiError('VALIDATION_FAILED', 'Match inconnu dans cette équipe');
}

/** Ressource d'un élément de plan : de la même équipe ; titre copié. */
async function resolveItemRef(
  db: Prisma.TransactionClient,
  teamId: string,
  input: Pick<CreateTrainingItemInput, 'kind' | 'refId' | 'title'>,
): Promise<{
  title: string;
  data: { strategyId?: string; lineupId?: string; playbookId?: string; exerciseId?: string };
}> {
  const missing = () => new ApiError('VALIDATION_FAILED', 'Ressource inconnue dans cette équipe');
  const refId = input.refId ?? '';
  switch (input.kind) {
    case 'FREE':
      return { title: input.title ?? '', data: {} };
    case 'STRATEGY': {
      const row = await db.strategy.findFirst({
        where: { id: refId, teamId },
        select: { title: true },
      });
      if (!row) throw missing();
      return { title: input.title ?? row.title, data: { strategyId: refId } };
    }
    case 'LINEUP': {
      const row = await db.lineup.findFirst({
        where: { id: refId, teamId },
        select: { title: true },
      });
      if (!row) throw missing();
      return { title: input.title ?? row.title, data: { lineupId: refId } };
    }
    case 'PLAYBOOK': {
      const row = await db.playbook.findFirst({
        where: { id: refId, teamId },
        select: { name: true },
      });
      if (!row) throw missing();
      return { title: input.title ?? row.name, data: { playbookId: refId } };
    }
    case 'EXERCISE': {
      const row = await db.trainingExercise.findFirst({
        where: { id: refId, teamId },
        select: { title: true },
      });
      if (!row) throw missing();
      return { title: input.title ?? row.title, data: { exerciseId: refId } };
    }
  }
}

/** Séances d'une équipe : /api/v1/teams/:slug/training-sessions */
export async function teamTrainingRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/',
    {
      schema: {
        tags: ['training'],
        summary: 'Séances de l’équipe (filtre de dates et de statut)',
        params: slugParams,
        querystring: trainingListQuerySchema,
        response: { 200: z.object({ sessions: z.array(sessionSummarySchema) }) },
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
      const rows = await app.db.trainingSession.findMany({
        where: {
          teamId: membership.teamId,
          ...(status ? { status } : {}),
          ...(from || to
            ? {
                startsAt: {
                  ...(from ? { gte: new Date(from) } : {}),
                  ...(to ? { lt: new Date(to) } : {}),
                },
              }
            : {}),
        },
        include: sessionSummaryInclude,
        orderBy: { startsAt: from ? 'asc' : 'desc' },
        take: limit,
      });
      return { sessions: rows.map((row) => toSessionSummary(row, membership.id)) };
    },
  );

  app.post(
    '/',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['training'],
        summary: 'Planifier une séance ou un scrim',
        params: slugParams,
        body: createTrainingSessionSchema,
        response: { 201: z.object({ id: z.string() }) },
      },
    },
    async (request, reply) => {
      const { auth, membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.training.manage',
      );
      const body = request.body;
      const teamId = membership.teamId;
      const created = await app.db.$transaction(async (tx) => {
        const count = await tx.trainingSession.count({ where: { teamId } });
        if (count >= TRAINING_LIMITS.sessionsPerTeam) {
          throw conflict(`Limite de ${TRAINING_LIMITS.sessionsPerTeam} séances atteinte`);
        }
        await assertMatchInTeam(tx, teamId, body.matchId);
        const memberIds = await initialParticipants(tx, teamId, body);
        const session = await tx.trainingSession.create({
          data: {
            teamId,
            kind: body.kind,
            title: body.title,
            startsAt: new Date(body.startsAt),
            durationMinutes: body.durationMinutes,
            opponent: body.opponent ?? null,
            location: body.location ?? null,
            goals: body.goals || null,
            notes: body.notes || null,
            matchId: body.matchId ?? null,
            createdById: auth.user.id,
            updatedById: auth.user.id,
            participants: { create: memberIds.map((memberId) => ({ memberId })) },
          },
          select: { id: true },
        });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'training.session.create',
          targetType: 'training_session',
          targetId: session.id,
          metadata: { team: request.params.slug, kind: body.kind },
          requestId: request.id,
        });
        return session;
      });
      return reply.status(201).send(created);
    },
  );
}

/** Une séance : /api/v1/training-sessions/:id */
export async function trainingRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  async function resolve(request: FastifyRequest, id: string): Promise<ResolvedEvent> {
    const access = await loadTrainingAccess(app, request, id);
    const { session } = access;
    return {
      ...access,
      eventId: session.id,
      teamId: session.teamId,
      calendar: {
        summary: `${access.member.team.tag ? `[${access.member.team.tag}] ` : ''}${session.title}`,
        start: session.startsAt,
        end: new Date(session.startsAt.getTime() + session.durationMinutes * 60_000),
        description: session.goals,
        location: session.location,
        path: `/fr/training/sessions/${session.id}`,
        cancelled: session.status === 'CANCELLED',
      },
    };
  }

  registerEventExtras(app, { kind: 'training', tag: 'training', resolve });

  app.get(
    '/:id',
    {
      schema: {
        tags: ['training'],
        summary: 'Détail d’une séance',
        params: idParams,
        response: { 200: sessionDetailSchema },
      },
    },
    async (request) => {
      const access = await loadTrainingAccess(app, request, request.params.id);
      const [row, checklist, comments] = await Promise.all([
        app.db.trainingSession.findUniqueOrThrow({
          where: { id: access.session.id },
          include: sessionDetailInclude,
        }),
        loadChecklist(app.db, 'training', access.session.id),
        loadComments(app.db, 'training', access.session.id, access),
      ]);
      return toSessionDetail(row, access, { checklist, comments });
    },
  );

  app.patch(
    '/:id',
    {
      schema: {
        tags: ['training'],
        summary: 'Modifier une séance (statut, compte rendu…)',
        params: idParams,
        body: updateTrainingSessionSchema,
      },
    },
    async (request, reply) => {
      const access = await loadTrainingAccess(app, request, request.params.id);
      requireManage(access);
      const body = request.body;
      await assertMatchInTeam(app.db, access.session.teamId, body.matchId);
      const reportChanged = body.report !== undefined && body.report !== access.session.report;
      await app.db.trainingSession.update({
        where: { id: access.session.id },
        data: {
          ...(body.kind !== undefined ? { kind: body.kind } : {}),
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.startsAt !== undefined ? { startsAt: new Date(body.startsAt) } : {}),
          ...(body.durationMinutes !== undefined ? { durationMinutes: body.durationMinutes } : {}),
          ...(body.opponent !== undefined ? { opponent: body.opponent } : {}),
          ...(body.location !== undefined ? { location: body.location } : {}),
          ...(body.goals !== undefined ? { goals: body.goals || null } : {}),
          ...(body.notes !== undefined ? { notes: body.notes || null } : {}),
          ...(body.matchId !== undefined ? { matchId: body.matchId } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(reportChanged
            ? { report: body.report || null, reportedAt: body.report ? new Date() : null }
            : {}),
          updatedById: access.auth.user.id,
        },
      });
      return reply.status(204).send();
    },
  );

  app.delete(
    '/:id',
    { schema: { tags: ['training'], summary: 'Supprimer une séance', params: idParams } },
    async (request, reply) => {
      const access = await loadTrainingAccess(app, request, request.params.id);
      requireManage(access);
      await app.db.$transaction(async (tx) => {
        await tx.trainingSession.delete({ where: { id: access.session.id } });
        await writeAudit(tx, {
          actorId: access.auth.user.id,
          action: 'training.session.delete',
          targetType: 'training_session',
          targetId: access.session.id,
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
        tags: ['training'],
        summary: 'Présence et évaluation manuelle d’un participant (encadrement)',
        params: memberIdParams,
        body: evaluateParticipantSchema,
      },
    },
    async (request, reply) => {
      const access = await loadTrainingAccess(app, request, request.params.id);
      requireManage(access);
      const key = { sessionId: access.session.id, memberId: request.params.memberId };
      const participant = await app.db.trainingParticipant.findUnique({
        where: { sessionId_memberId: key },
      });
      if (!participant) throw notFound('Participant introuvable');
      const body = request.body;
      await app.db.$transaction(async (tx) => {
        await tx.trainingParticipant.update({
          where: { sessionId_memberId: key },
          data: {
            ...(body.attendance !== undefined ? { attendance: body.attendance } : {}),
            ...(body.rating !== undefined ? { rating: body.rating } : {}),
            ...(body.feedback !== undefined ? { feedback: body.feedback || null } : {}),
            evaluatedById: access.auth.user.id,
            evaluatedAt: new Date(),
          },
        });
        await writeAudit(tx, {
          actorId: access.auth.user.id,
          action: 'training.evaluation',
          targetType: 'training_session',
          targetId: access.session.id,
          // Jamais le contenu de l'évaluation : seulement le membre et les champs.
          metadata: { memberId: key.memberId, fields: Object.keys(body) },
          requestId: request.id,
        });
      });
      return reply.status(204).send();
    },
  );

  async function nextPosition(tx: Prisma.TransactionClient, sessionId: string) {
    const count = await tx.trainingItem.count({ where: { sessionId } });
    if (count >= TRAINING_LIMITS.itemsPerSession) {
      throw conflict(`Limite de ${TRAINING_LIMITS.itemsPerSession} éléments atteinte`);
    }
    const last = await tx.trainingItem.findFirst({
      where: { sessionId },
      orderBy: { position: 'desc' },
      select: { position: true },
    });
    return (last?.position ?? -1) + 1;
  }

  app.post(
    '/:id/items',
    {
      schema: {
        tags: ['training'],
        summary: 'Ajouter un élément au plan (stratégie, lineup, playbook, exercice, libre)',
        params: idParams,
        body: createTrainingItemSchema,
        response: { 201: z.object({ id: z.string() }) },
      },
    },
    async (request, reply) => {
      const access = await loadTrainingAccess(app, request, request.params.id);
      requireManage(access);
      const body = request.body;
      const created = await app.db.$transaction(async (tx) => {
        const position = await nextPosition(tx, access.session.id);
        const ref = await resolveItemRef(tx, access.session.teamId, body);
        return tx.trainingItem.create({
          data: {
            sessionId: access.session.id,
            position,
            kind: body.kind,
            title: truncate(ref.title, 80),
            ...ref.data,
            durationMinutes: body.durationMinutes ?? null,
            instructions: body.instructions || null,
          },
          select: { id: true },
        });
      });
      return reply.status(201).send(created);
    },
  );

  app.post(
    '/:id/items/from-playbook',
    {
      schema: {
        tags: ['training'],
        summary: 'Ajouter au plan les stratégies et lineups d’un playbook de l’équipe',
        params: idParams,
        body: fromPlaybookSchema,
        response: { 201: z.object({ added: z.number().int() }) },
      },
    },
    async (request, reply) => {
      const access = await loadTrainingAccess(app, request, request.params.id);
      requireManage(access);
      const sessionId = access.session.id;
      const added = await app.db.$transaction(async (tx) => {
        const playbook = await tx.playbook.findFirst({
          where: { id: request.body.playbookId, teamId: access.session.teamId },
          include: {
            items: { orderBy: { position: 'asc' }, include: { strategy: true } },
            lineups: { orderBy: { position: 'asc' }, include: { lineup: true } },
          },
        });
        if (!playbook) {
          throw new ApiError('VALIDATION_FAILED', 'Ressource inconnue dans cette équipe');
        }
        const existing = await tx.trainingItem.count({ where: { sessionId } });
        const entries = [
          ...playbook.items.map((entry) => ({
            kind: 'STRATEGY' as const,
            title: entry.strategy.title,
            strategyId: entry.strategyId,
            instructions: entry.note,
          })),
          ...playbook.lineups.map((entry) => ({
            kind: 'LINEUP' as const,
            title: entry.lineup.title,
            lineupId: entry.lineupId,
            instructions: entry.note,
          })),
        ];
        if (existing + entries.length > TRAINING_LIMITS.itemsPerSession) {
          throw conflict(`Limite de ${TRAINING_LIMITS.itemsPerSession} éléments atteinte`);
        }
        const last = await tx.trainingItem.findFirst({
          where: { sessionId },
          orderBy: { position: 'desc' },
          select: { position: true },
        });
        const start = (last?.position ?? -1) + 1;
        await tx.trainingItem.createMany({
          data: entries.map((entry, index) => ({
            sessionId,
            position: start + index,
            ...entry,
            title: truncate(entry.title, 80),
          })),
        });
        return entries.length;
      });
      return reply.status(201).send({ added });
    },
  );

  async function item(sessionId: string, itemId: string) {
    const row = await app.db.trainingItem.findFirst({ where: { id: itemId, sessionId } });
    if (!row) throw notFound('Élément introuvable');
    return row;
  }

  app.patch(
    '/:id/items/:itemId',
    {
      schema: {
        tags: ['training'],
        summary: 'Modifier un élément du plan (statut, évaluation manuelle…)',
        params: itemParams,
        body: updateTrainingItemSchema,
      },
    },
    async (request, reply) => {
      const access = await loadTrainingAccess(app, request, request.params.id);
      requireManage(access);
      const row = await item(access.session.id, request.params.itemId);
      const body = request.body;
      await app.db.trainingItem.update({
        where: { id: row.id },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.durationMinutes !== undefined ? { durationMinutes: body.durationMinutes } : {}),
          ...(body.instructions !== undefined ? { instructions: body.instructions || null } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(body.rating !== undefined ? { rating: body.rating } : {}),
          ...(body.ratingNote !== undefined ? { ratingNote: body.ratingNote || null } : {}),
        },
      });
      return reply.status(204).send();
    },
  );

  app.delete(
    '/:id/items/:itemId',
    { schema: { tags: ['training'], summary: 'Retirer un élément du plan', params: itemParams } },
    async (request, reply) => {
      const access = await loadTrainingAccess(app, request, request.params.id);
      requireManage(access);
      const row = await item(access.session.id, request.params.itemId);
      await app.db.trainingItem.delete({ where: { id: row.id } });
      return reply.status(204).send();
    },
  );

  app.put(
    '/:id/items/order',
    {
      schema: {
        tags: ['training'],
        summary: 'Réordonner le plan (liste complète des éléments)',
        params: idParams,
        body: reorderSchema,
      },
    },
    async (request, reply) => {
      const access = await loadTrainingAccess(app, request, request.params.id);
      requireManage(access);
      const sessionId = access.session.id;
      const { ids } = request.body;
      await app.db.$transaction(async (tx) => {
        const current = await tx.trainingItem.findMany({
          where: { sessionId },
          select: { id: true },
        });
        const known = new Set(current.map((row) => row.id));
        if (current.length !== ids.length || ids.some((itemId) => !known.has(itemId))) {
          throw new ApiError(
            'VALIDATION_FAILED',
            'La liste doit contenir tous les éléments du plan',
          );
        }
        for (const [position, itemId] of ids.entries()) {
          await tx.trainingItem.update({ where: { id: itemId }, data: { position } });
        }
      });
      return reply.status(204).send();
    },
  );
}
