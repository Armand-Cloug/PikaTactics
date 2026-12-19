import { teamRoleHas } from '@pika-tactics/types';
import {
  ATTENDANCES,
  TRAINING_KINDS,
  idSchema,
  slugSchema,
  timeZoneSchema,
  utcToWallTime,
} from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { forbidden, notFound } from '../../lib/errors';
import { requireTeamPermission } from '../../middleware/guards';
import { memberSchema, memberUserSelect, toMember } from '../teams/teams.routes';
import { objectiveInclude, objectiveSchema, toObjective } from './objectives.routes';

/**
 * Progression (v0.8, ADR 0020) : uniquement des décomptes et des moyennes de
 * données saisies dans Pika Tactics (séances, éléments de plan, présences,
 * évaluations 1–5), chacun avec son effectif. Aucun indicateur composite,
 * aucune donnée Leetify. Fenêtre : 180 derniers jours.
 */

const WINDOW_DAYS = 180;
const MONTHS = 6;

const averageSchema = z.object({ value: z.number().nullable(), count: z.number().int() });

function average(values: readonly number[]) {
  if (values.length === 0) return { value: null, count: 0 };
  const sum = values.reduce((total, value) => total + value, 0);
  return { value: Math.round((sum / values.length) * 100) / 100, count: values.length };
}

const windowSchema = z.object({ from: z.iso.datetime(), to: z.iso.datetime() });

const teamProgressSchema = z.object({
  window: windowSchema,
  sessions: z.object({
    planned: z.number().int(),
    done: z.number().int(),
    cancelled: z.number().int(),
  }),
  /** Séances réalisées par mois (fuseau demandé). */
  months: z.array(z.object({ month: z.string(), done: z.number().int() })),
  plan: z.object({ total: z.number().int(), done: z.number().int(), skipped: z.number().int() }),
  /** Stratégies travaillées dans les séances réalisées : décompte et moyenne des évaluations. */
  strategies: z.array(
    z.object({
      strategyId: z.string().nullable(),
      title: z.string(),
      worked: z.number().int(),
      rating: averageSchema,
    }),
  ),
  /** Présences agrégées (encadrement uniquement). */
  attendance: z
    .object({
      recorded: z.number().int(),
      present: z.number().int(),
      late: z.number().int(),
      absent: z.number().int(),
    })
    .nullable(),
  objectives: z.object({
    active: z.number().int(),
    achieved: z.number().int(),
    abandoned: z.number().int(),
  }),
});

const memberProgressSchema = z.object({
  window: windowSchema,
  member: memberSchema,
  attendance: z.object({
    invited: z.number().int(),
    present: z.number().int(),
    late: z.number().int(),
    absent: z.number().int(),
    unrecorded: z.number().int(),
  }),
  availability: z.object({
    answered: z.number().int(),
    available: z.number().int(),
    maybe: z.number().int(),
    unavailable: z.number().int(),
    unknown: z.number().int(),
  }),
  rating: averageSchema,
  evaluations: z.array(
    z.object({
      session: z.object({
        id: z.string(),
        title: z.string(),
        startsAt: z.iso.datetime(),
        kind: z.enum(TRAINING_KINDS),
      }),
      attendance: z.enum(ATTENDANCES).nullable(),
      rating: z.number().int().nullable(),
      feedback: z.string().nullable(),
    }),
  ),
  objectives: z.array(objectiveSchema),
});

const query = z.object({ timeZone: timeZoneSchema.default('UTC') });
const slugParams = z.object({ slug: slugSchema });
const memberParams = z.object({ slug: slugSchema, memberId: idSchema });

function windowOf(now = new Date()) {
  return { from: new Date(now.getTime() - WINDOW_DAYS * 86_400_000), to: now };
}

export async function progressRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/',
    {
      schema: {
        tags: ['training'],
        summary: 'Progression collective (décomptes sur 180 jours)',
        params: slugParams,
        querystring: query,
        response: { 200: teamProgressSchema },
      },
    },
    async (request) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.view',
      );
      const canManage = teamRoleHas(membership.role, 'team.training.manage');
      const teamId = membership.teamId;
      const window = windowOf();
      const inWindow = { teamId, startsAt: { gte: window.from, lt: window.to } };
      const [statusCounts, doneSessions, objectives] = await Promise.all([
        app.db.trainingSession.groupBy({ by: ['status'], where: inWindow, _count: true }),
        app.db.trainingSession.findMany({
          where: { ...inWindow, status: 'DONE' },
          select: {
            startsAt: true,
            items: {
              select: { status: true, strategyId: true, title: true, kind: true, rating: true },
            },
            participants: { select: { attendance: true } },
          },
        }),
        app.db.teamObjective.groupBy({
          by: ['status'],
          where: { teamId, memberId: null },
          _count: true,
        }),
      ]);
      const count = (status: string) =>
        statusCounts.find((entry) => entry.status === status)?._count ?? 0;

      const months: { month: string; done: number }[] = [];
      // Mi-mois : aucune ambiguïté de fuseau pour la clé du mois.
      const cursor = new Date(window.to);
      const currentKey = utcToWallTime(cursor, request.query.timeZone).slice(0, 7);
      cursor.setUTCFullYear(Number(currentKey.slice(0, 4)), Number(currentKey.slice(5, 7)) - 1, 15);
      for (let index = 0; index < MONTHS; index += 1) {
        months.unshift({ month: cursor.toISOString().slice(0, 7), done: 0 });
        cursor.setUTCMonth(cursor.getUTCMonth() - 1);
      }
      const items = doneSessions.flatMap((session) => session.items);
      const strategies = new Map<
        string,
        { strategyId: string | null; title: string; ratings: number[]; worked: number }
      >();
      for (const session of doneSessions) {
        const key = utcToWallTime(session.startsAt, request.query.timeZone).slice(0, 7);
        const month = months.find((entry) => entry.month === key);
        if (month) month.done += 1;
      }
      for (const item of items) {
        if (item.kind !== 'STRATEGY' || item.status !== 'DONE') continue;
        const key = item.strategyId ?? `title:${item.title}`;
        const entry = strategies.get(key) ?? {
          strategyId: item.strategyId,
          title: item.title,
          ratings: [],
          worked: 0,
        };
        entry.worked += 1;
        if (item.rating !== null) entry.ratings.push(item.rating);
        strategies.set(key, entry);
      }
      // Brouillons : titre conservé, lien retiré pour les non-éditeurs.
      const seesDrafts = teamRoleHas(membership.role, 'team.strategies.edit');
      const strategyIds = [...strategies.values()]
        .map((entry) => entry.strategyId)
        .filter((value): value is string => value !== null);
      const published = seesDrafts
        ? null
        : new Set(
            (
              await app.db.strategy.findMany({
                where: { id: { in: strategyIds }, status: 'PUBLISHED' },
                select: { id: true },
              })
            ).map((row) => row.id),
          );
      const attendances = doneSessions.flatMap((session) => session.participants);
      const objectiveCount = (status: string) =>
        objectives.find((entry) => entry.status === status)?._count ?? 0;
      return {
        window: { from: window.from.toISOString(), to: window.to.toISOString() },
        sessions: { planned: count('PLANNED'), done: count('DONE'), cancelled: count('CANCELLED') },
        months,
        plan: {
          total: items.length,
          done: items.filter((item) => item.status === 'DONE').length,
          skipped: items.filter((item) => item.status === 'SKIPPED').length,
        },
        strategies: [...strategies.values()]
          .sort((a, b) => b.worked - a.worked || a.title.localeCompare(b.title))
          .slice(0, 10)
          .map((entry) => ({
            strategyId:
              entry.strategyId && (!published || published.has(entry.strategyId))
                ? entry.strategyId
                : null,
            title: entry.title,
            worked: entry.worked,
            rating: average(entry.ratings),
          })),
        attendance: canManage
          ? {
              recorded: attendances.filter((entry) => entry.attendance !== null).length,
              present: attendances.filter((entry) => entry.attendance === 'PRESENT').length,
              late: attendances.filter((entry) => entry.attendance === 'LATE').length,
              absent: attendances.filter((entry) => entry.attendance === 'ABSENT').length,
            }
          : null,
        objectives: {
          active: objectiveCount('ACTIVE'),
          achieved: objectiveCount('ACHIEVED'),
          abandoned: objectiveCount('ABANDONED'),
        },
      };
    },
  );

  app.get(
    '/members/:memberId',
    {
      schema: {
        tags: ['training'],
        summary: 'Progression individuelle (le membre concerné ou l’encadrement)',
        params: memberParams,
        response: { 200: memberProgressSchema },
      },
    },
    async (request) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.view',
      );
      const canManage = teamRoleHas(membership.role, 'team.training.manage');
      const member = await app.db.teamMember.findFirst({
        where: { id: request.params.memberId, teamId: membership.teamId },
        include: { user: { select: memberUserSelect } },
      });
      if (!member) throw notFound('Membre introuvable');
      if (!canManage && member.id !== membership.id) throw forbidden();
      const window = windowOf();
      const [participations, objectives] = await Promise.all([
        app.db.trainingParticipant.findMany({
          where: {
            memberId: member.id,
            session: { startsAt: { gte: window.from, lt: window.to } },
          },
          include: {
            session: {
              select: { id: true, title: true, startsAt: true, kind: true, status: true },
            },
          },
          orderBy: { session: { startsAt: 'desc' } },
        }),
        app.db.teamObjective.findMany({
          where: { teamId: membership.teamId, memberId: member.id },
          include: objectiveInclude,
          orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        }),
      ]);
      const done = participations.filter((entry) => entry.session.status === 'DONE');
      const ratings = done
        .map((entry) => entry.rating)
        .filter((value): value is number => value !== null);
      return {
        window: { from: window.from.toISOString(), to: window.to.toISOString() },
        member: toMember(member),
        attendance: {
          invited: done.length,
          present: done.filter((entry) => entry.attendance === 'PRESENT').length,
          late: done.filter((entry) => entry.attendance === 'LATE').length,
          absent: done.filter((entry) => entry.attendance === 'ABSENT').length,
          unrecorded: done.filter((entry) => entry.attendance === null).length,
        },
        availability: {
          answered: participations.filter((entry) => entry.availability !== 'UNKNOWN').length,
          available: participations.filter((entry) => entry.availability === 'AVAILABLE').length,
          maybe: participations.filter((entry) => entry.availability === 'MAYBE').length,
          unavailable: participations.filter((entry) => entry.availability === 'UNAVAILABLE')
            .length,
          unknown: participations.filter((entry) => entry.availability === 'UNKNOWN').length,
        },
        rating: average(ratings),
        evaluations: done
          .filter((entry) => entry.rating !== null || entry.attendance !== null || entry.feedback)
          .slice(0, 20)
          .map((entry) => ({
            session: {
              id: entry.session.id,
              title: entry.session.title,
              startsAt: entry.session.startsAt.toISOString(),
              kind: entry.session.kind,
            },
            attendance: entry.attendance,
            rating: entry.rating,
            feedback: entry.feedback,
          })),
        objectives: objectives.map((row) =>
          toObjective(row, { memberId: membership.id, canManage }),
        ),
      };
    },
  );
}
