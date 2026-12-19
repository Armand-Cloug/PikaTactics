import type { Prisma, Team, TeamMember } from '@pika-tactics/database';
import { teamRoleHas, type TeamPermission } from '@pika-tactics/types';
import {
  TRAINING_LIMITS,
  availabilitySchema,
  createChecklistItemSchema,
  eventCommentSchema,
  idSchema,
  replaceParticipantsSchema,
  updateChecklistItemSchema,
} from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { buildIcs } from '../../lib/ics';
import { ApiError, conflict, forbidden, notFound } from '../../lib/errors';
import { requireAuth } from '../../middleware/guards';
import type { AuthContext } from '../auth/sessions.service';
import { displayNameOf } from '../users/users.schemas';

/**
 * Socle commun des séances d'entraînement et des matchs (v0.8, ADR 0020) :
 * accès (membre de l'équipe, sinon 404), participants et disponibilités,
 * checklist, commentaires, export iCalendar.
 */

export type EventKind = 'training' | 'match';

export const personSchema = z.object({
  id: z.string(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
});

export const personSelect = {
  id: true,
  steamId64: true,
  displayName: true,
  personaName: true,
  avatarUrl: true,
} as const;

type PersonRow = Prisma.UserGetPayload<{ select: typeof personSelect }>;

export function toPerson(user: PersonRow): z.infer<typeof personSchema>;
export function toPerson(user: PersonRow | null): z.infer<typeof personSchema> | null;
export function toPerson(user: PersonRow | null) {
  if (!user) return null;
  return { id: user.id, name: displayNameOf(user), avatarUrl: user.avatarUrl };
}

export const teamRefSchema = z.object({
  slug: z.string(),
  name: z.string(),
  tag: z.string().nullable(),
});

export function toTeamRef(team: Pick<Team, 'slug' | 'name' | 'tag'>) {
  return { slug: team.slug, name: team.name, tag: team.tag };
}

export interface EventAccess {
  auth: AuthContext;
  member: TeamMember & { team: Team };
  canManage: boolean;
}

const MANAGE_PERMISSION: Record<EventKind, TeamPermission> = {
  training: 'team.training.manage',
  match: 'team.matches.manage',
};

/** Appartenance à l'équipe de l'événement ; non-membre : 404 (existence non divulguée). */
export async function eventAccess(
  app: FastifyInstance,
  request: FastifyRequest,
  kind: EventKind,
  teamId: string,
  missing: string,
): Promise<EventAccess> {
  const auth = requireAuth(request);
  const member = await app.db.teamMember.findFirst({
    where: { userId: auth.user.id, teamId },
    include: { team: true },
  });
  if (!member) throw notFound(missing);
  return { auth, member, canManage: teamRoleHas(member.role, MANAGE_PERMISSION[kind]) };
}

export function requireManage(access: EventAccess): void {
  if (!access.canManage) throw forbidden();
}

export async function loadTrainingAccess(
  app: FastifyInstance,
  request: FastifyRequest,
  id: string,
) {
  const session = await app.db.trainingSession.findUnique({ where: { id } });
  if (!session) throw notFound('Séance introuvable');
  const access = await eventAccess(app, request, 'training', session.teamId, 'Séance introuvable');
  return { ...access, session };
}

export async function loadMatchAccess(app: FastifyInstance, request: FastifyRequest, id: string) {
  const match = await app.db.match.findUnique({ where: { id } });
  if (!match) throw notFound('Match introuvable');
  const access = await eventAccess(app, request, 'match', match.teamId, 'Match introuvable');
  return { ...access, match };
}

/** Membres cités : tous de l'équipe (isolation stricte). */
export async function assertTeamMembers(
  db: Prisma.TransactionClient | FastifyInstance['db'],
  teamId: string,
  memberIds: readonly string[],
): Promise<void> {
  if (memberIds.length === 0) return;
  const found = await db.teamMember.count({ where: { teamId, id: { in: [...memberIds] } } });
  if (found !== memberIds.length) {
    throw new ApiError('VALIDATION_FAILED', 'Membre inconnu dans cette équipe');
  }
}

/** Participants par défaut : membres d'un roster, liste explicite, sinon toute l'équipe. */
export async function initialParticipants(
  db: Prisma.TransactionClient,
  teamId: string,
  input: { rosterId?: string | null; participantIds?: string[] },
): Promise<string[]> {
  if (input.participantIds) {
    await assertTeamMembers(db, teamId, input.participantIds);
    return input.participantIds;
  }
  if (input.rosterId) {
    const roster = await db.roster.findFirst({
      where: { id: input.rosterId, teamId },
      select: { members: { select: { memberId: true } } },
    });
    if (!roster) throw new ApiError('VALIDATION_FAILED', 'Roster inconnu dans cette équipe');
    return roster.members.map((entry) => entry.memberId);
  }
  const members = await db.teamMember.findMany({ where: { teamId }, select: { id: true } });
  return members.map((member) => member.id);
}

export const availabilityCountsSchema = z.object({
  participants: z.number().int(),
  available: z.number().int(),
  maybe: z.number().int(),
  unavailable: z.number().int(),
});

export function availabilityCounts(rows: readonly { availability: string }[]) {
  return {
    participants: rows.length,
    available: rows.filter((row) => row.availability === 'AVAILABLE').length,
    maybe: rows.filter((row) => row.availability === 'MAYBE').length,
    unavailable: rows.filter((row) => row.availability === 'UNAVAILABLE').length,
  };
}

export const checklistItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  position: z.number().int(),
  done: z.boolean(),
  doneAt: z.iso.datetime().nullable(),
  doneBy: personSchema.nullable(),
});

export const eventCommentViewSchema = z.object({
  id: z.string(),
  body: z.string(),
  author: personSchema,
  createdAt: z.iso.datetime(),
  edited: z.boolean(),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
});

type EventKey = { trainingSessionId: string } | { matchId: string };

function eventKey(kind: EventKind, id: string): EventKey {
  return kind === 'training' ? { trainingSessionId: id } : { matchId: id };
}

export async function loadChecklist(db: FastifyInstance['db'], kind: EventKind, id: string) {
  const rows = await db.eventChecklistItem.findMany({
    where: eventKey(kind, id),
    include: { doneBy: { select: personSelect } },
    orderBy: { position: 'asc' },
  });
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    position: row.position,
    done: row.doneAt !== null,
    doneAt: row.doneAt?.toISOString() ?? null,
    doneBy: toPerson(row.doneBy),
  }));
}

export async function loadComments(
  db: FastifyInstance['db'],
  kind: EventKind,
  id: string,
  access: EventAccess,
) {
  const rows = await db.eventComment.findMany({
    where: eventKey(kind, id),
    include: { author: { select: personSelect } },
    orderBy: { createdAt: 'asc' },
    take: TRAINING_LIMITS.commentsPerEvent,
  });
  return rows.map((row) => {
    const mine = row.authorId === access.auth.user.id;
    return {
      id: row.id,
      body: row.body,
      author: toPerson(row.author),
      createdAt: row.createdAt.toISOString(),
      edited: row.updatedAt.getTime() - row.createdAt.getTime() > 1000,
      canEdit: mine,
      canDelete: mine || access.canManage,
    };
  });
}

export interface ResolvedEvent extends EventAccess {
  eventId: string;
  teamId: string;
  calendar: {
    summary: string;
    start: Date;
    end: Date;
    description: string | null;
    location: string | null;
    path: string;
    cancelled: boolean;
  };
}

const idParams = z.object({ id: idSchema });
const itemParams = z.object({ id: idSchema, itemId: idSchema });
const commentParams = z.object({ id: idSchema, commentId: idSchema });
const memberIdParams = z.object({ id: idSchema, memberId: idSchema });

export { idParams, itemParams, commentParams, memberIdParams };

/**
 * Routes communes (participants, disponibilité, checklist, commentaires,
 * iCalendar) sous le préfixe de l'événement (`/training-sessions` ou `/matches`).
 */
export function registerEventExtras(
  fastify: FastifyInstance,
  config: {
    kind: EventKind;
    tag: string;
    resolve: (request: FastifyRequest, id: string) => Promise<ResolvedEvent>;
  },
): void {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const { kind, tag, resolve } = config;

  async function participantOf(eventId: string, memberId: string) {
    return kind === 'training'
      ? app.db.trainingParticipant.findUnique({
          where: { sessionId_memberId: { sessionId: eventId, memberId } },
          select: { memberId: true },
        })
      : app.db.matchParticipant.findUnique({
          where: { matchId_memberId: { matchId: eventId, memberId } },
          select: { memberId: true },
        });
  }

  app.put(
    '/:id/participants',
    {
      schema: {
        tags: [tag],
        summary: 'Remplacer la liste des participants convoqués',
        params: idParams,
        body: replaceParticipantsSchema,
      },
    },
    async (request, reply) => {
      const event = await resolve(request, request.params.id);
      requireManage(event);
      const { memberIds } = request.body;
      await app.db.$transaction(async (tx) => {
        await assertTeamMembers(tx, event.teamId, memberIds);
        if (kind === 'training') {
          await tx.trainingParticipant.deleteMany({
            where: { sessionId: event.eventId, memberId: { notIn: memberIds } },
          });
          await tx.trainingParticipant.createMany({
            data: memberIds.map((memberId) => ({ sessionId: event.eventId, memberId })),
            skipDuplicates: true,
          });
        } else {
          await tx.matchParticipant.deleteMany({
            where: { matchId: event.eventId, memberId: { notIn: memberIds } },
          });
          await tx.matchParticipant.createMany({
            data: memberIds.map((memberId) => ({ matchId: event.eventId, memberId })),
            skipDuplicates: true,
          });
        }
      });
      return reply.status(204).send();
    },
  );

  app.put(
    '/:id/availability',
    {
      config: { rateLimit: { max: 120, timeWindow: '10 minutes' } },
      schema: {
        tags: [tag],
        summary: 'Indiquer sa disponibilité (participant convoqué)',
        params: idParams,
        body: availabilitySchema,
      },
    },
    async (request, reply) => {
      const event = await resolve(request, request.params.id);
      const memberId = event.member.id;
      if (!(await participantOf(event.eventId, memberId))) {
        throw forbidden('Vous n’êtes pas convoqué');
      }
      const data = {
        availability: request.body.availability,
        availabilityNote: request.body.note ?? null,
        respondedAt: request.body.availability === 'UNKNOWN' ? null : new Date(),
      };
      if (kind === 'training') {
        await app.db.trainingParticipant.update({
          where: { sessionId_memberId: { sessionId: event.eventId, memberId } },
          data,
        });
      } else {
        await app.db.matchParticipant.update({
          where: { matchId_memberId: { matchId: event.eventId, memberId } },
          data,
        });
      }
      return reply.status(204).send();
    },
  );

  app.post(
    '/:id/checklist',
    {
      schema: {
        tags: [tag],
        summary: 'Ajouter un point à la checklist',
        params: idParams,
        body: createChecklistItemSchema,
        response: { 201: z.object({ id: z.string() }) },
      },
    },
    async (request, reply) => {
      const event = await resolve(request, request.params.id);
      requireManage(event);
      const where = eventKey(kind, event.eventId);
      const created = await app.db.$transaction(async (tx) => {
        const count = await tx.eventChecklistItem.count({ where });
        if (count >= TRAINING_LIMITS.checklistItems) {
          throw conflict(`Limite de ${TRAINING_LIMITS.checklistItems} points atteinte`);
        }
        const last = await tx.eventChecklistItem.findFirst({
          where,
          orderBy: { position: 'desc' },
          select: { position: true },
        });
        return tx.eventChecklistItem.create({
          data: { ...where, label: request.body.label, position: (last?.position ?? -1) + 1 },
          select: { id: true },
        });
      });
      return reply.status(201).send(created);
    },
  );

  async function checklistItem(event: ResolvedEvent, itemId: string) {
    const item = await app.db.eventChecklistItem.findFirst({
      where: { id: itemId, ...eventKey(kind, event.eventId) },
    });
    if (!item) throw notFound('Point introuvable');
    return item;
  }

  app.patch(
    '/:id/checklist/:itemId',
    {
      config: { rateLimit: { max: 300, timeWindow: '10 minutes' } },
      schema: {
        tags: [tag],
        summary: 'Cocher un point (membre) ou le renommer (encadrement)',
        params: itemParams,
        body: updateChecklistItemSchema,
      },
    },
    async (request, reply) => {
      const event = await resolve(request, request.params.id);
      const item = await checklistItem(event, request.params.itemId);
      if (request.body.label !== undefined) requireManage(event);
      await app.db.eventChecklistItem.update({
        where: { id: item.id },
        data: {
          ...(request.body.label !== undefined ? { label: request.body.label } : {}),
          ...(request.body.done !== undefined
            ? request.body.done
              ? { doneAt: new Date(), doneById: event.auth.user.id }
              : { doneAt: null, doneById: null }
            : {}),
        },
      });
      return reply.status(204).send();
    },
  );

  app.delete(
    '/:id/checklist/:itemId',
    { schema: { tags: [tag], summary: 'Retirer un point de la checklist', params: itemParams } },
    async (request, reply) => {
      const event = await resolve(request, request.params.id);
      requireManage(event);
      const item = await checklistItem(event, request.params.itemId);
      await app.db.eventChecklistItem.delete({ where: { id: item.id } });
      return reply.status(204).send();
    },
  );

  app.post(
    '/:id/comments',
    {
      config: { rateLimit: { max: 60, timeWindow: '10 minutes' } },
      schema: {
        tags: [tag],
        summary: 'Commenter (membre de l’équipe)',
        params: idParams,
        body: eventCommentSchema,
        response: { 201: z.object({ id: z.string() }) },
      },
    },
    async (request, reply) => {
      const event = await resolve(request, request.params.id);
      const where = eventKey(kind, event.eventId);
      const count = await app.db.eventComment.count({ where });
      if (count >= TRAINING_LIMITS.commentsPerEvent) {
        throw conflict(`Limite de ${TRAINING_LIMITS.commentsPerEvent} commentaires atteinte`);
      }
      const created = await app.db.eventComment.create({
        data: { ...where, authorId: event.auth.user.id, body: request.body.body },
        select: { id: true },
      });
      return reply.status(201).send(created);
    },
  );

  async function comment(event: ResolvedEvent, commentId: string) {
    const row = await app.db.eventComment.findFirst({
      where: { id: commentId, ...eventKey(kind, event.eventId) },
    });
    if (!row) throw notFound('Commentaire introuvable');
    return row;
  }

  app.patch(
    '/:id/comments/:commentId',
    {
      config: { rateLimit: { max: 120, timeWindow: '10 minutes' } },
      schema: {
        tags: [tag],
        summary: 'Modifier son commentaire',
        params: commentParams,
        body: eventCommentSchema,
      },
    },
    async (request, reply) => {
      const event = await resolve(request, request.params.id);
      const row = await comment(event, request.params.commentId);
      if (row.authorId !== event.auth.user.id) throw forbidden();
      await app.db.eventComment.update({
        where: { id: row.id },
        data: { body: request.body.body },
      });
      return reply.status(204).send();
    },
  );

  app.delete(
    '/:id/comments/:commentId',
    {
      schema: {
        tags: [tag],
        summary: 'Supprimer un commentaire (auteur ou encadrement)',
        params: commentParams,
      },
    },
    async (request, reply) => {
      const event = await resolve(request, request.params.id);
      const row = await comment(event, request.params.commentId);
      if (row.authorId !== event.auth.user.id && !event.canManage) throw forbidden();
      await app.db.eventComment.delete({ where: { id: row.id } });
      return reply.status(204).send();
    },
  );

  app.get(
    '/:id/calendar.ics',
    {
      schema: {
        tags: [tag],
        summary: 'Exporter l’événement au format iCalendar',
        params: idParams,
      },
    },
    async (request, reply) => {
      const event = await resolve(request, request.params.id);
      const { calendar } = event;
      const body = buildIcs({
        uid: `${kind}-${event.eventId}@pika-tactics`,
        start: calendar.start,
        end: calendar.end,
        summary: calendar.summary,
        description: calendar.description,
        location: calendar.location,
        url: new URL(calendar.path, app.env.PUBLIC_URL).toString(),
        status: calendar.cancelled ? 'CANCELLED' : 'CONFIRMED',
      });
      return reply
        .header('content-type', 'text/calendar; charset=utf-8')
        .header('content-disposition', `attachment; filename="pika-${kind}-${event.eventId}.ics"`)
        .header('cache-control', 'no-store')
        .send(body);
    },
  );
}

export { eventKey };
