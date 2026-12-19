import {
  AVAILABILITIES,
  MATCH_FORMATS,
  MATCH_STATUSES,
  TRAINING_KINDS,
  TRAINING_LIMITS,
  TRAINING_STATUSES,
  agendaQuerySchema,
} from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ApiError } from '../../lib/errors';
import { requireAuth } from '../../middleware/guards';
import { teamRefSchema, toTeamRef } from './events.shared';

/**
 * Agenda personnel (v0.8) : séances et matchs de toutes les équipes du
 * demandeur sur une période (93 jours au plus). /api/v1/users/me/agenda
 */

const agendaEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('TRAINING'),
    id: z.string(),
    team: teamRefSchema,
    title: z.string(),
    kind: z.enum(TRAINING_KINDS),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    status: z.enum(TRAINING_STATUSES),
    myAvailability: z.enum(AVAILABILITIES).nullable(),
  }),
  z.object({
    type: z.literal('MATCH'),
    id: z.string(),
    team: teamRefSchema,
    title: z.string(),
    format: z.enum(MATCH_FORMATS),
    startsAt: z.iso.datetime(),
    status: z.enum(MATCH_STATUSES),
    myAvailability: z.enum(AVAILABILITIES).nullable(),
  }),
]);

export async function agendaRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/',
    {
      schema: {
        tags: ['training'],
        summary: 'Agenda : séances et matchs de mes équipes sur une période',
        querystring: agendaQuerySchema,
        response: { 200: z.object({ events: z.array(agendaEventSchema) }) },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const from = new Date(request.query.from);
      const to = new Date(request.query.to);
      if (to <= from || to.getTime() - from.getTime() > TRAINING_LIMITS.agendaDays * 86_400_000) {
        throw new ApiError(
          'VALIDATION_FAILED',
          `Période invalide (${TRAINING_LIMITS.agendaDays} jours au plus)`,
        );
      }
      const memberships = await app.db.teamMember.findMany({
        where: {
          userId: auth.user.id,
          ...(request.query.team ? { team: { slug: request.query.team } } : {}),
        },
        select: { id: true, teamId: true },
      });
      const teamIds = memberships.map((membership) => membership.teamId);
      const memberIds = memberships.map((membership) => membership.id);
      const [sessions, matches] = await Promise.all([
        app.db.trainingSession.findMany({
          where: { teamId: { in: teamIds }, startsAt: { gte: from, lt: to } },
          include: {
            team: { select: { slug: true, name: true, tag: true } },
            participants: {
              where: { memberId: { in: memberIds } },
              select: { availability: true },
            },
          },
          orderBy: { startsAt: 'asc' },
          take: 500,
        }),
        app.db.match.findMany({
          where: { teamId: { in: teamIds }, scheduledAt: { gte: from, lt: to } },
          include: {
            team: { select: { slug: true, name: true, tag: true } },
            participants: {
              where: { memberId: { in: memberIds } },
              select: { availability: true },
            },
          },
          orderBy: { scheduledAt: 'asc' },
          take: 500,
        }),
      ]);
      const events = [
        ...sessions.map((row) => ({
          type: 'TRAINING' as const,
          id: row.id,
          team: toTeamRef(row.team),
          title: row.title,
          kind: row.kind,
          startsAt: row.startsAt.toISOString(),
          endsAt: new Date(row.startsAt.getTime() + row.durationMinutes * 60_000).toISOString(),
          status: row.status,
          myAvailability: row.participants[0]?.availability ?? null,
        })),
        ...matches.map((row) => ({
          type: 'MATCH' as const,
          id: row.id,
          team: toTeamRef(row.team),
          title: row.opponentName,
          format: row.format,
          startsAt: row.scheduledAt.toISOString(),
          status: row.status,
          myAvailability: row.participants[0]?.availability ?? null,
        })),
      ].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      return { events };
    },
  );
}
