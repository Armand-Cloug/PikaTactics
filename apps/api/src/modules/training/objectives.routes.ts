import type { Prisma } from '@pika-tactics/database';
import { teamRoleHas } from '@pika-tactics/types';
import {
  LEETIFY_OBJECTIVE_METRICS,
  OBJECTIVE_MEASURES,
  OBJECTIVE_STATUSES,
  TRAINING_LIMITS,
  createCheckpointSchema,
  createObjectiveSchema,
  idSchema,
  objectiveListQuerySchema,
  objectiveProgress,
  slugSchema,
  updateObjectiveSchema,
} from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ApiError, conflict, forbidden, notFound } from '../../lib/errors';
import { requireTeamPermission } from '../../middleware/guards';
import { assertTeamMembers, personSchema, personSelect, toPerson } from '../events/events.shared';
import { memberSchema, memberUserSelect, toMember } from '../teams/teams.routes';

/**
 * Objectifs mesurables (v0.8, ADR 0020) : /api/v1/teams/:slug/objectives.
 * Collectifs : visibles de tous les membres, gérés par l'encadrement.
 * Individuels : visibles et modifiables par le membre concerné et
 * l'encadrement. Points de suivi saisis à la main uniquement.
 */

const dateOnly = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

export const objectiveSchema = z.object({
  id: z.string(),
  scope: z.enum(['TEAM', 'INDIVIDUAL']),
  member: memberSchema.nullable(),
  title: z.string(),
  description: z.string().nullable(),
  measure: z.enum(OBJECTIVE_MEASURES),
  unit: z.string().nullable(),
  baseline: z.number().nullable(),
  target: z.number().nullable(),
  dueDate: z.iso.date().nullable(),
  status: z.enum(OBJECTIVE_STATUSES),
  achievedAt: z.iso.datetime().nullable(),
  leetifyMetric: z.enum(LEETIFY_OBJECTIVE_METRICS).nullable(),
  /** Dernière valeur saisie (objectif chiffré). */
  current: z.object({ value: z.number(), recordedOn: z.iso.date() }).nullable(),
  /** (dernière valeur − départ) ÷ (cible − départ), bornée à [0, 1] ; null si indéfinie. */
  progress: z.number().nullable(),
  checkpointCount: z.number().int(),
  createdBy: personSchema.nullable(),
  updatedAt: z.iso.datetime(),
  canEdit: z.boolean(),
});
export type ObjectiveView = z.infer<typeof objectiveSchema>;

const checkpointSchema = z.object({
  id: z.string(),
  value: z.number().nullable(),
  note: z.string().nullable(),
  recordedOn: z.iso.date(),
  session: z.object({ id: z.string(), title: z.string() }).nullable(),
  recordedBy: personSchema.nullable(),
  createdAt: z.iso.datetime(),
});

const objectiveDetailSchema = objectiveSchema.extend({ checkpoints: z.array(checkpointSchema) });

export const objectiveInclude = {
  member: { include: { user: { select: memberUserSelect } } },
  createdBy: { select: personSelect },
  _count: { select: { checkpoints: true } },
  checkpoints: {
    where: { value: { not: null } },
    orderBy: [{ recordedOn: 'desc' }, { createdAt: 'desc' }],
    take: 1,
    select: { value: true, recordedOn: true },
  },
} satisfies Prisma.TeamObjectiveInclude;

type ObjectiveRow = Prisma.TeamObjectiveGetPayload<{ include: typeof objectiveInclude }>;

const metricSchema = z.enum(LEETIFY_OBJECTIVE_METRICS).nullable().catch(null);

export function toObjective(
  row: ObjectiveRow,
  viewer: { memberId: string; canManage: boolean },
): ObjectiveView {
  const latest = row.checkpoints[0];
  const current =
    latest && latest.value !== null
      ? { value: latest.value, recordedOn: latest.recordedOn.toISOString().slice(0, 10) }
      : null;
  return {
    id: row.id,
    scope: row.memberId ? 'INDIVIDUAL' : 'TEAM',
    member: row.member ? toMember(row.member) : null,
    title: row.title,
    description: row.description,
    measure: row.measure,
    unit: row.unit,
    baseline: row.baseline,
    target: row.target,
    dueDate: dateOnly(row.dueDate),
    status: row.status,
    achievedAt: row.achievedAt?.toISOString() ?? null,
    leetifyMetric: metricSchema.parse(row.leetifyMetric),
    current,
    progress:
      row.measure === 'NUMERIC'
        ? objectiveProgress(row.baseline, row.target, current?.value ?? null)
        : null,
    checkpointCount: row._count.checkpoints,
    createdBy: toPerson(row.createdBy),
    updatedAt: row.updatedAt.toISOString(),
    canEdit: viewer.canManage || row.memberId === viewer.memberId,
  };
}

/** Objectifs visibles d'un membre : collectifs, les siens, tous pour l'encadrement. */
export function visibleObjectives(viewer: {
  memberId: string;
  canManage: boolean;
}): Prisma.TeamObjectiveWhereInput {
  return viewer.canManage ? {} : { OR: [{ memberId: null }, { memberId: viewer.memberId }] };
}

const slugParams = z.object({ slug: slugSchema });
const objectiveParams = z.object({ slug: slugSchema, objectiveId: idSchema });
const checkpointParams = objectiveParams.extend({ checkpointId: idSchema });

export async function objectivesRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  async function viewerOf(request: FastifyRequest, slug: string) {
    const result = await requireTeamPermission(app, request, slug, 'team.view');
    return {
      ...result,
      viewer: {
        memberId: result.membership.id,
        canManage: teamRoleHas(result.membership.role, 'team.training.manage'),
      },
    };
  }

  /** Objectif visible du demandeur (sinon 404). */
  async function objective(
    teamId: string,
    objectiveId: string,
    viewer: { memberId: string; canManage: boolean },
  ) {
    const row = await app.db.teamObjective.findFirst({
      where: { id: objectiveId, teamId, ...visibleObjectives(viewer) },
    });
    if (!row) throw notFound('Objectif introuvable');
    return row;
  }

  function assertCanEdit(
    row: { memberId: string | null },
    viewer: { memberId: string; canManage: boolean },
  ) {
    if (!viewer.canManage && row.memberId !== viewer.memberId) throw forbidden();
  }

  app.get(
    '/',
    {
      schema: {
        tags: ['training'],
        summary: 'Objectifs visibles (collectifs, les miens ; tous pour l’encadrement)',
        params: slugParams,
        querystring: objectiveListQuerySchema,
        response: { 200: z.object({ objectives: z.array(objectiveSchema) }) },
      },
    },
    async (request) => {
      const { membership, viewer } = await viewerOf(request, request.params.slug);
      const { memberId, status, scope } = request.query;
      const rows = await app.db.teamObjective.findMany({
        where: {
          teamId: membership.teamId,
          AND: [
            visibleObjectives(viewer),
            scope === 'team' ? { memberId: null } : {},
            scope === 'individual' ? { memberId: { not: null } } : {},
            memberId ? { memberId } : {},
            status ? { status } : {},
          ],
        },
        include: objectiveInclude,
        orderBy: [{ status: 'asc' }, { dueDate: 'asc' }, { createdAt: 'desc' }],
        take: TRAINING_LIMITS.objectivesPerTeam,
      });
      return { objectives: rows.map((row) => toObjective(row, viewer)) };
    },
  );

  app.post(
    '/',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['training'],
        summary: 'Créer un objectif (collectif : encadrement ; individuel : soi ou encadrement)',
        params: slugParams,
        body: createObjectiveSchema,
        response: { 201: z.object({ id: z.string() }) },
      },
    },
    async (request, reply) => {
      const { auth, membership, viewer } = await viewerOf(request, request.params.slug);
      const body = request.body;
      if (body.memberId !== viewer.memberId && !viewer.canManage) throw forbidden();
      const created = await app.db.$transaction(async (tx) => {
        if (body.memberId) await assertTeamMembers(tx, membership.teamId, [body.memberId]);
        const count = await tx.teamObjective.count({ where: { teamId: membership.teamId } });
        if (count >= TRAINING_LIMITS.objectivesPerTeam) {
          throw conflict(`Limite de ${TRAINING_LIMITS.objectivesPerTeam} objectifs atteinte`);
        }
        return tx.teamObjective.create({
          data: {
            teamId: membership.teamId,
            memberId: body.memberId,
            title: body.title,
            description: body.description || null,
            measure: body.measure,
            unit: body.unit ?? null,
            baseline: body.baseline ?? null,
            target: body.target ?? null,
            dueDate: body.dueDate ? new Date(`${body.dueDate}T00:00:00Z`) : null,
            leetifyMetric: body.leetifyMetric ?? null,
            createdById: auth.user.id,
          },
          select: { id: true },
        });
      });
      return reply.status(201).send(created);
    },
  );

  app.get(
    '/:objectiveId',
    {
      schema: {
        tags: ['training'],
        summary: 'Détail d’un objectif et points de suivi',
        params: objectiveParams,
        response: { 200: objectiveDetailSchema },
      },
    },
    async (request) => {
      const { membership, viewer } = await viewerOf(request, request.params.slug);
      const found = await objective(membership.teamId, request.params.objectiveId, viewer);
      const [row, checkpoints] = await Promise.all([
        app.db.teamObjective.findUniqueOrThrow({
          where: { id: found.id },
          include: objectiveInclude,
        }),
        app.db.objectiveCheckpoint.findMany({
          where: { objectiveId: found.id },
          include: {
            session: { select: { id: true, title: true } },
            recordedBy: { select: personSelect },
          },
          orderBy: [{ recordedOn: 'desc' }, { createdAt: 'desc' }],
          take: TRAINING_LIMITS.checkpointsPerObjective,
        }),
      ]);
      return {
        ...toObjective(row, viewer),
        checkpoints: checkpoints.map((entry) => ({
          id: entry.id,
          value: entry.value,
          note: entry.note,
          recordedOn: entry.recordedOn.toISOString().slice(0, 10),
          session: entry.session,
          recordedBy: toPerson(entry.recordedBy),
          createdAt: entry.createdAt.toISOString(),
        })),
      };
    },
  );

  app.patch(
    '/:objectiveId',
    {
      schema: {
        tags: ['training'],
        summary: 'Modifier un objectif (statut, cible…)',
        params: objectiveParams,
        body: updateObjectiveSchema,
      },
    },
    async (request, reply) => {
      const { membership, viewer } = await viewerOf(request, request.params.slug);
      const row = await objective(membership.teamId, request.params.objectiveId, viewer);
      assertCanEdit(row, viewer);
      const body = request.body;
      const target = body.target !== undefined ? body.target : row.target;
      if (row.measure === 'NUMERIC' && target === null) {
        throw new ApiError('VALIDATION_FAILED', 'Cible requise pour un objectif chiffré');
      }
      await app.db.teamObjective.update({
        where: { id: row.id },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.description !== undefined ? { description: body.description || null } : {}),
          ...(body.unit !== undefined ? { unit: body.unit } : {}),
          ...(body.baseline !== undefined ? { baseline: body.baseline } : {}),
          ...(body.target !== undefined ? { target: body.target } : {}),
          ...(body.dueDate !== undefined
            ? { dueDate: body.dueDate ? new Date(`${body.dueDate}T00:00:00Z`) : null }
            : {}),
          ...(body.status !== undefined
            ? {
                status: body.status,
                achievedAt: body.status === 'ACHIEVED' ? (row.achievedAt ?? new Date()) : null,
              }
            : {}),
        },
      });
      return reply.status(204).send();
    },
  );

  app.delete(
    '/:objectiveId',
    { schema: { tags: ['training'], summary: 'Supprimer un objectif', params: objectiveParams } },
    async (request, reply) => {
      const { membership, viewer } = await viewerOf(request, request.params.slug);
      const row = await objective(membership.teamId, request.params.objectiveId, viewer);
      assertCanEdit(row, viewer);
      await app.db.teamObjective.delete({ where: { id: row.id } });
      return reply.status(204).send();
    },
  );

  app.post(
    '/:objectiveId/checkpoints',
    {
      config: { rateLimit: { max: 120, timeWindow: '1 hour' } },
      schema: {
        tags: ['training'],
        summary: 'Ajouter un point de suivi (saisie manuelle)',
        params: objectiveParams,
        body: createCheckpointSchema,
        response: { 201: z.object({ id: z.string() }) },
      },
    },
    async (request, reply) => {
      const { auth, membership, viewer } = await viewerOf(request, request.params.slug);
      const row = await objective(membership.teamId, request.params.objectiveId, viewer);
      assertCanEdit(row, viewer);
      const body = request.body;
      if (row.measure === 'NUMERIC' && body.value === null) {
        throw new ApiError('VALIDATION_FAILED', 'Valeur requise pour un objectif chiffré');
      }
      const created = await app.db.$transaction(async (tx) => {
        const count = await tx.objectiveCheckpoint.count({ where: { objectiveId: row.id } });
        if (count >= TRAINING_LIMITS.checkpointsPerObjective) {
          throw conflict(`Limite de ${TRAINING_LIMITS.checkpointsPerObjective} points atteinte`);
        }
        if (body.sessionId) {
          const session = await tx.trainingSession.findFirst({
            where: { id: body.sessionId, teamId: membership.teamId },
            select: { id: true },
          });
          if (!session)
            throw new ApiError('VALIDATION_FAILED', 'Séance inconnue dans cette équipe');
        }
        return tx.objectiveCheckpoint.create({
          data: {
            objectiveId: row.id,
            value: body.value,
            note: body.note || null,
            recordedOn: new Date(`${body.recordedOn}T00:00:00Z`),
            sessionId: body.sessionId ?? null,
            recordedById: auth.user.id,
          },
          select: { id: true },
        });
      });
      return reply.status(201).send(created);
    },
  );

  app.delete(
    '/:objectiveId/checkpoints/:checkpointId',
    {
      schema: {
        tags: ['training'],
        summary: 'Supprimer un point de suivi',
        params: checkpointParams,
      },
    },
    async (request, reply) => {
      const { membership, viewer } = await viewerOf(request, request.params.slug);
      const row = await objective(membership.teamId, request.params.objectiveId, viewer);
      assertCanEdit(row, viewer);
      const deleted = await app.db.objectiveCheckpoint.deleteMany({
        where: { id: request.params.checkpointId, objectiveId: row.id },
      });
      if (deleted.count === 0) throw notFound('Point de suivi introuvable');
      return reply.status(204).send();
    },
  );
}
