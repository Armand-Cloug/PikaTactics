import {
  EXERCISE_CATEGORIES,
  TRAINING_LIMITS,
  createExerciseSchema,
  idSchema,
  slugSchema,
  updateExerciseSchema,
} from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { conflict, notFound } from '../../lib/errors';
import { requireTeamPermission } from '../../middleware/guards';
import { personSchema, personSelect, toPerson } from '../events/events.shared';

/**
 * Bibliothèque d'exercices d'une équipe (v0.8) : /api/v1/teams/:slug/exercises.
 * Lecture : membres ; gestion : `team.training.manage`.
 */

const exerciseSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  category: z.enum(EXERCISE_CATEGORIES),
  durationMinutes: z.number().int().nullable(),
  mapSlug: z.string().nullable(),
  /** Nombre d'éléments de plan qui l'utilisent. */
  usage: z.number().int(),
  createdBy: personSchema.nullable(),
  updatedAt: z.iso.datetime(),
});

const include = {
  createdBy: { select: personSelect },
  _count: { select: { items: true } },
} as const;

const slugParams = z.object({ slug: slugSchema });
const exerciseParams = z.object({ slug: slugSchema, exerciseId: idSchema });

export async function exercisesRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  type Row = Awaited<ReturnType<typeof load>>[number];
  function load(teamId: string) {
    return app.db.trainingExercise.findMany({
      where: { teamId },
      include,
      orderBy: [{ category: 'asc' }, { title: 'asc' }],
      take: TRAINING_LIMITS.exercisesPerTeam,
    });
  }
  function toExercise(row: Row) {
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      category: row.category,
      durationMinutes: row.durationMinutes,
      mapSlug: row.mapSlug,
      usage: row._count.items,
      createdBy: toPerson(row.createdBy),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  app.get(
    '/',
    {
      schema: {
        tags: ['training'],
        summary: 'Exercices de l’équipe',
        params: slugParams,
        response: { 200: z.object({ exercises: z.array(exerciseSchema) }) },
      },
    },
    async (request) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.view',
      );
      return { exercises: (await load(membership.teamId)).map(toExercise) };
    },
  );

  app.post(
    '/',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['training'],
        summary: 'Créer un exercice',
        params: slugParams,
        body: createExerciseSchema,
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
      const created = await app.db.$transaction(async (tx) => {
        const count = await tx.trainingExercise.count({ where: { teamId: membership.teamId } });
        if (count >= TRAINING_LIMITS.exercisesPerTeam) {
          throw conflict(`Limite de ${TRAINING_LIMITS.exercisesPerTeam} exercices atteinte`);
        }
        return tx.trainingExercise.create({
          data: {
            teamId: membership.teamId,
            title: body.title,
            description: body.description || null,
            category: body.category,
            durationMinutes: body.durationMinutes ?? null,
            mapSlug: body.mapSlug ?? null,
            createdById: auth.user.id,
          },
          select: { id: true },
        });
      });
      return reply.status(201).send(created);
    },
  );

  async function exercise(teamId: string, exerciseId: string) {
    const row = await app.db.trainingExercise.findFirst({ where: { id: exerciseId, teamId } });
    if (!row) throw notFound('Exercice introuvable');
    return row;
  }

  app.patch(
    '/:exerciseId',
    {
      schema: {
        tags: ['training'],
        summary: 'Modifier un exercice',
        params: exerciseParams,
        body: updateExerciseSchema,
      },
    },
    async (request, reply) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.training.manage',
      );
      const row = await exercise(membership.teamId, request.params.exerciseId);
      const body = request.body;
      await app.db.trainingExercise.update({
        where: { id: row.id },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.description !== undefined ? { description: body.description || null } : {}),
          ...(body.category !== undefined ? { category: body.category } : {}),
          ...(body.durationMinutes !== undefined ? { durationMinutes: body.durationMinutes } : {}),
          ...(body.mapSlug !== undefined ? { mapSlug: body.mapSlug } : {}),
        },
      });
      return reply.status(204).send();
    },
  );

  app.delete(
    '/:exerciseId',
    {
      schema: {
        tags: ['training'],
        summary: 'Supprimer un exercice (les plans gardent le titre)',
        params: exerciseParams,
      },
    },
    async (request, reply) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.training.manage',
      );
      const row = await exercise(membership.teamId, request.params.exerciseId);
      await app.db.trainingExercise.delete({ where: { id: row.id } });
      return reply.status(204).send();
    },
  );
}
