import type { Prisma } from '@pika-tactics/database';
import { teamRoleHas } from '@pika-tactics/types';
import {
  QUIZ_LIMITS,
  createQuizSchema,
  idSchema,
  quizListQuerySchema,
  slugSchema,
  updateQuizSchema,
  type CreateQuizInput,
} from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { ApiError, conflict, forbidden } from '../../lib/errors';
import { requireAuth, requireTeamPermission } from '../../middleware/guards';
import { personSchema, personSelect, toPerson } from '../events/events.shared';
import {
  quizDetailSchema,
  quizSummarySchema,
  quizSummarySelect,
  readContent,
  readableStrategies,
  resolveQuizAccess,
  roundScore,
  toQuizSummary,
  type QuizAccess,
} from './academy.service';

const listResponse = z.object({ quizzes: z.array(quizSummarySchema) });
const idParams = z.object({ id: idSchema });

function listWhere(query: z.infer<typeof quizListQuerySchema>): Prisma.QuizWhereInput {
  return {
    ...(query.theme ? { theme: query.theme } : {}),
    ...(query.q ? { title: { contains: query.q } } : {}),
  };
}

async function createQuiz(
  app: FastifyInstance,
  request: FastifyRequest,
  body: CreateQuizInput,
  scope: { teamId: string } | { ownerId: string },
) {
  const auth = requireAuth(request);
  return app.db.$transaction(async (tx) => {
    const max = 'teamId' in scope ? QUIZ_LIMITS.perTeam : QUIZ_LIMITS.perPersonal;
    if ((await tx.quiz.count({ where: scope })) >= max) {
      throw conflict(`Limite de ${max} quiz atteinte`);
    }
    const row = await tx.quiz.create({
      data: {
        ...scope,
        authorId: auth.user.id,
        updatedById: auth.user.id,
        title: body.title,
        description: body.description ?? null,
        theme: body.theme,
        difficulty: body.difficulty,
      },
      select: quizSummarySelect,
    });
    await writeAudit(tx, {
      actorId: auth.user.id,
      action: 'academy.quiz.create',
      targetType: 'quiz',
      targetId: row.id,
      metadata: { scope: 'teamId' in scope ? 'team' : 'personal' },
      requestId: request.id,
    });
    return toQuizSummary(row);
  });
}

/** Quiz personnels : /api/v1/users/me/quizzes */
export async function personalQuizzesRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/',
    {
      schema: {
        tags: ['academy'],
        summary: 'Quiz personnels',
        querystring: quizListQuerySchema,
        response: { 200: listResponse },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const rows = await app.db.quiz.findMany({
        where: { ...listWhere(request.query), ownerId: auth.user.id },
        select: quizSummarySelect,
        orderBy: { updatedAt: 'desc' },
        take: QUIZ_LIMITS.perPersonal,
      });
      return { quizzes: rows.map(toQuizSummary) };
    },
  );

  app.post(
    '/',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['academy'],
        summary: 'Créer un quiz personnel',
        body: createQuizSchema,
        response: { 201: quizSummarySchema },
      },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      return reply
        .status(201)
        .send(await createQuiz(app, request, request.body, { ownerId: auth.user.id }));
    },
  );
}

/** Quiz d'une équipe : /api/v1/teams/:slug/quizzes */
export async function teamQuizzesRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const params = z.object({ slug: slugSchema });

  app.get(
    '/',
    {
      schema: {
        tags: ['academy'],
        summary: 'Quiz de l’équipe (brouillons réservés à l’encadrement)',
        params,
        querystring: quizListQuerySchema,
        response: { 200: listResponse },
      },
    },
    async (request) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.view',
      );
      const canEdit = teamRoleHas(membership.role, 'team.training.manage');
      const rows = await app.db.quiz.findMany({
        where: {
          ...listWhere(request.query),
          teamId: membership.teamId,
          ...(canEdit ? {} : { status: 'PUBLISHED' }),
        },
        select: quizSummarySelect,
        orderBy: { updatedAt: 'desc' },
        take: QUIZ_LIMITS.perTeam,
      });
      return { quizzes: rows.map(toQuizSummary) };
    },
  );

  app.post(
    '/',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['academy'],
        summary: 'Créer un quiz d’équipe (encadrement)',
        params,
        body: createQuizSchema,
        response: { 201: quizSummarySchema },
      },
    },
    async (request, reply) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.training.manage',
      );
      return reply
        .status(201)
        .send(await createQuiz(app, request, request.body, { teamId: membership.teamId }));
    },
  );
}

/** Lecture, modification et résultats d'un quiz : /api/v1/quizzes/:id */
export async function quizzesRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  async function detail(access: QuizAccess) {
    const { quiz, auth } = access;
    const [questions, attempts, publication] = await Promise.all([
      access.canEdit
        ? app.db.quizQuestion.findMany({
            where: { quizId: quiz.id },
            orderBy: { position: 'asc' },
          })
        : Promise.resolve(null),
      app.db.quizAttempt.findMany({
        where: { quizId: quiz.id, userId: auth.user.id },
        orderBy: { startedAt: 'desc' },
        take: 5,
        select: { id: true, score: true, questionCount: true, completedAt: true },
      }),
      app.db.communityPublication.findUnique({
        where: { quizId: quiz.id },
        select: { id: true },
      }),
    ]);
    const strategies = await readableStrategies(
      app.db,
      auth.user.id,
      (questions ?? []).flatMap((question) => (question.strategyId ? [question.strategyId] : [])),
    );
    return {
      ...toQuizSummary(quiz),
      permissions: {
        edit: access.canEdit,
        delete: access.canEdit,
        results: access.canEdit && quiz.teamId !== null,
        share: access.canShare,
      },
      questions: questions
        ? questions.map((question) => ({
            id: question.id,
            type: question.type,
            prompt: question.prompt,
            explanation: question.explanation,
            strategy: question.strategyId ? (strategies.get(question.strategyId) ?? null) : null,
            content: readContent(question.data),
          }))
        : null,
      myAttempts: attempts.map((attempt) => ({
        id: attempt.id,
        score: roundScore(attempt.score),
        questionCount: attempt.questionCount,
        completedAt: attempt.completedAt?.toISOString() ?? null,
      })),
      publicationId: access.canShare ? (publication?.id ?? null) : null,
    };
  }

  app.get(
    '/:id',
    {
      schema: {
        tags: ['academy'],
        summary: 'Quiz (questions et solutions réservées à qui peut le modifier)',
        params: idParams,
        response: { 200: quizDetailSchema },
      },
    },
    async (request) =>
      detail(await resolveQuizAccess(app, requireAuth(request), request.params.id)),
  );

  app.patch(
    '/:id',
    {
      bodyLimit: 512 * 1024,
      config: { rateLimit: { max: 600, timeWindow: '1 hour' } },
      schema: {
        tags: ['academy'],
        summary: 'Modifier un quiz (questions : liste complète et ordonnée)',
        params: idParams,
        body: updateQuizSchema,
        response: { 200: quizDetailSchema },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const access = await resolveQuizAccess(app, auth, request.params.id);
      if (!access.canEdit) throw forbidden();
      const { quiz } = access;
      const body = request.body;
      if (body.questions) {
        // Stratégies référencées : du même espace que le quiz uniquement.
        const wanted = [
          ...new Set(
            body.questions.flatMap((question) =>
              question.strategyId ? [question.strategyId] : [],
            ),
          ),
        ];
        if (wanted.length > 0) {
          const valid = await app.db.strategy.count({
            where: {
              id: { in: wanted },
              ...(quiz.teamId ? { teamId: quiz.teamId } : { ownerId: quiz.ownerId }),
            },
          });
          if (valid !== wanted.length) {
            throw new ApiError('VALIDATION_FAILED', 'Stratégie inconnue dans cet espace');
          }
        }
      }
      const publishing = body.status === 'PUBLISHED' && quiz.status !== 'PUBLISHED';
      await app.db.$transaction(async (tx) => {
        if (body.questions) {
          await tx.quizQuestion.deleteMany({ where: { quizId: quiz.id } });
          if (body.questions.length > 0) {
            await tx.quizQuestion.createMany({
              data: body.questions.map((question, position) => ({
                quizId: quiz.id,
                position,
                type: question.content.type,
                prompt: question.prompt,
                explanation: question.explanation ?? null,
                data: question.content,
                strategyId: question.strategyId ?? null,
              })),
            });
          }
        }
        const questionCount = body.questions
          ? body.questions.length
          : await tx.quizQuestion.count({ where: { quizId: quiz.id } });
        if (publishing && questionCount === 0) {
          throw conflict('Ajoutez au moins une question avant de publier');
        }
        await tx.quiz.update({
          where: { id: quiz.id },
          data: {
            ...(body.title !== undefined ? { title: body.title } : {}),
            ...(body.description !== undefined ? { description: body.description } : {}),
            ...(body.theme !== undefined ? { theme: body.theme } : {}),
            ...(body.difficulty !== undefined ? { difficulty: body.difficulty } : {}),
            ...(body.status !== undefined ? { status: body.status } : {}),
            updatedById: auth.user.id,
          },
        });
        if (publishing && quiz.teamId) {
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'academy.quiz.publish',
            targetType: 'quiz',
            targetId: quiz.id,
            requestId: request.id,
          });
        }
      });
      return detail(await resolveQuizAccess(app, auth, quiz.id));
    },
  );

  app.delete(
    '/:id',
    {
      schema: {
        tags: ['academy'],
        summary: 'Supprimer un quiz (les tentatives restent dans l’historique)',
        params: idParams,
      },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      const access = await resolveQuizAccess(app, auth, request.params.id);
      if (!access.canEdit) throw forbidden();
      await app.db.$transaction(async (tx) => {
        await tx.quiz.delete({ where: { id: access.quiz.id } });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'academy.quiz.delete',
          targetType: 'quiz',
          targetId: access.quiz.id,
          metadata: { title: access.quiz.title },
          requestId: request.id,
        });
      });
      return reply.status(204).send();
    },
  );

  app.get(
    '/:id/results',
    {
      schema: {
        tags: ['academy'],
        summary: 'Résultats des membres à un quiz d’équipe (encadrement)',
        params: idParams,
        response: {
          200: z.object({
            questionCount: z.number().int(),
            members: z.array(
              z.object({
                member: personSchema,
                attempts: z.number().int(),
                bestScore: z.number().nullable(),
                lastScore: z.number().nullable(),
                lastCompletedAt: z.iso.datetime().nullable(),
              }),
            ),
          }),
        },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const access = await resolveQuizAccess(app, auth, request.params.id);
      if (!access.canEdit || !access.quiz.teamId) throw forbidden();
      const teamId = access.quiz.teamId;
      const [members, attempts] = await Promise.all([
        app.db.teamMember.findMany({
          where: { teamId },
          select: { userId: true, user: { select: personSelect } },
          orderBy: { joinedAt: 'asc' },
        }),
        app.db.quizAttempt.findMany({
          where: { quizId: access.quiz.id, teamId, completedAt: { not: null } },
          select: { userId: true, score: true, completedAt: true },
          orderBy: { completedAt: 'desc' },
        }),
      ]);
      return {
        questionCount: access.quiz._count.questions,
        members: members.map((member) => {
          const own = attempts.filter((attempt) => attempt.userId === member.userId);
          const best = own.reduce<number | null>(
            (max, attempt) => (max === null || attempt.score > max ? attempt.score : max),
            null,
          );
          return {
            member: toPerson(member.user),
            attempts: own.length,
            bestScore: best === null ? null : roundScore(best),
            lastScore: own[0] ? roundScore(own[0].score) : null,
            lastCompletedAt: own[0]?.completedAt?.toISOString() ?? null,
          };
        }),
      };
    },
  );
}
