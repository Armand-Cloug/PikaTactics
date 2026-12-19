import { randomInt } from 'node:crypto';
import type { Prisma } from '@pika-tactics/database';
import { economyRulesSchema } from '@pika-tactics/economy-engine';
import { teamRoleHas } from '@pika-tactics/types';
import {
  ATTEMPT_MODES,
  GENERATOR_THEMES,
  QUESTION_TYPES,
  QUIZ_DIFFICULTIES,
  QUIZ_LIMITS,
  QUIZ_THEMES,
  attemptListQuerySchema,
  gradeAnswer,
  idSchema,
  prepareQuestion,
  seededRandom,
  solutionOf,
  startAttemptSchema,
  submitAnswerSchema,
  type GeneratorInput,
  type QuestionContent,
  type QuizDifficulty,
} from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ApiError, conflict, notFound } from '../../lib/errors';
import { requireAuth, requireTeamPermission } from '../../middleware/guards';
import type { AuthContext } from '../auth/sessions.service';
import { findUsableMap, listUsableMaps } from '../maps/maps.service';
import { readContent, readableStrategies, resolveQuizAccess, roundScore } from './academy.service';
import {
  GeneratorUnavailable,
  generateCallouts,
  generateEconomy,
  generateEquipment,
  generateLineups,
  generateRules,
  type GeneratedQuestion,
  type Locale,
} from './generators';

const idParams = z.object({ id: idSchema });
const DAY = 24 * 60 * 60 * 1000;

const attemptQuestionSchema = z.object({
  position: z.number().int(),
  type: z.enum(QUESTION_TYPES),
  prompt: z.string(),
  /** Vue sans solution (envoyée avant la réponse). */
  view: z.unknown(),
  strategy: z.object({ id: z.string(), title: z.string() }).nullable(),
  /** Après la réponse uniquement. */
  result: z
    .object({
      answer: z.unknown(),
      correct: z.boolean(),
      score: z.number(),
      solution: z.unknown(),
      explanation: z.string().nullable(),
      detail: z.unknown().optional(),
    })
    .nullable(),
});

const attemptSummarySchema = z.object({
  id: z.string(),
  mode: z.enum(ATTEMPT_MODES),
  title: z.string(),
  theme: z.enum(QUIZ_THEMES),
  difficulty: z.enum(QUIZ_DIFFICULTIES),
  questionCount: z.number().int(),
  answeredCount: z.number().int(),
  correctCount: z.number().int(),
  score: z.number(),
  startedAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
  quizId: z.string().nullable(),
  generator: z.unknown().nullable(),
});

const attemptDetailSchema = attemptSummarySchema.extend({
  questions: z.array(attemptQuestionSchema),
});

const answerResponseSchema = z.object({
  correct: z.boolean(),
  score: z.number(),
  solution: z.unknown(),
  explanation: z.string().nullable(),
  detail: z.unknown().optional(),
  attempt: attemptSummarySchema,
});

type AttemptRow = Prisma.QuizAttemptGetPayload<object>;

function toAttemptSummary(row: AttemptRow) {
  return {
    id: row.id,
    mode: row.mode,
    title: row.title,
    theme: row.theme,
    difficulty: row.difficulty,
    questionCount: row.questionCount,
    answeredCount: row.answeredCount,
    correctCount: row.correctCount,
    score: roundScore(row.score),
    startedAt: row.startedAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    quizId: row.quizId,
    generator: row.generator ?? null,
  };
}

const TITLES: Record<GeneratorInput['kind'], Record<Locale, string>> = {
  callouts: { fr: 'Callouts', en: 'Callouts' },
  economy: { fr: 'Économie', en: 'Economy' },
  equipment: { fr: 'Équipements', en: 'Equipment' },
  rules: { fr: 'Règles du match', en: 'Match rules' },
  lineups: { fr: 'Lineups', en: 'Lineups' },
};

async function userLocale(app: FastifyInstance, userId: string): Promise<Locale> {
  const preference = await app.db.userPreference.findUnique({
    where: { userId },
    select: { locale: true },
  });
  return preference?.locale ?? 'fr';
}

async function activeRuleSet(app: FastifyInstance) {
  const row = await app.db.economyRuleSet.findFirst({
    where: { status: 'ACTIVE' },
    select: { version: true, data: true },
  });
  if (!row) throw new GeneratorUnavailable('no-ruleset');
  const parsed = economyRulesSchema.safeParse(row.data);
  if (!parsed.success) throw new GeneratorUnavailable('no-ruleset');
  return { version: row.version, rules: parsed.data };
}

const UNAVAILABLE_MESSAGES: Record<GeneratorUnavailable['reason'], string> = {
  'not-enough-callouts': `Au moins ${QUIZ_LIMITS.minCallouts} callouts sont nécessaires sur cette carte`,
  'no-ruleset': 'Aucun référentiel économique actif',
  'not-enough-lineups': `Au moins ${QUIZ_LIMITS.minLineups} lineups sont nécessaires`,
  'unknown-map': 'Carte inconnue ou indisponible',
};

async function generate(
  app: FastifyInstance,
  request: FastifyRequest,
  auth: AuthContext,
  generator: GeneratorInput,
  difficulty: QuizDifficulty,
  count: number,
  locale: Locale,
  random: () => number,
): Promise<{ title: string; questions: GeneratedQuestion[] }> {
  try {
    switch (generator.kind) {
      case 'callouts': {
        const map = await findUsableMap(app.db, generator.mapSlug);
        if (!map) throw new GeneratorUnavailable('unknown-map');
        return {
          title: `${TITLES.callouts[locale]} · ${map.name[locale]}`,
          questions: generateCallouts(map, difficulty, count, locale, random),
        };
      }
      case 'economy':
        return {
          title: TITLES.economy[locale],
          questions: generateEconomy(await activeRuleSet(app), difficulty, count, locale, random),
        };
      case 'equipment':
        return {
          title: TITLES.equipment[locale],
          questions: generateEquipment(await activeRuleSet(app), difficulty, count, locale, random),
        };
      case 'rules':
        return {
          title: TITLES.rules[locale],
          questions: generateRules(await activeRuleSet(app), difficulty, count, locale, random),
        };
      case 'lineups': {
        let where: Prisma.LineupWhereInput;
        let scopeName: string | null = null;
        if (generator.scope.kind === 'personal') {
          where = { ownerId: auth.user.id };
        } else {
          const { membership, team } = await requireTeamPermission(
            app,
            request,
            generator.scope.slug,
            'team.strategies.view',
          );
          const seesDrafts = teamRoleHas(membership.role, 'team.strategies.edit');
          where = { teamId: membership.teamId, ...(seesDrafts ? {} : { status: 'PUBLISHED' }) };
          scopeName = team.name;
        }
        if (generator.mapSlug) where = { ...where, mapSlug: generator.mapSlug };
        const rows = await app.db.lineup.findMany({
          where,
          select: {
            id: true,
            title: true,
            mapSlug: true,
            throwX: true,
            throwY: true,
            throwFloor: true,
            landX: true,
            landY: true,
            landFloor: true,
          },
          orderBy: { updatedAt: 'desc' },
          take: 300,
        });
        const maps = new Map((await listUsableMaps(app.db)).map((map) => [map.slug, map.name]));
        const lineups = rows.flatMap((row) => {
          const mapName = maps.get(row.mapSlug);
          return mapName
            ? [
                {
                  id: row.id,
                  title: row.title,
                  mapSlug: row.mapSlug,
                  mapName,
                  throw: { x: row.throwX, y: row.throwY, floor: row.throwFloor },
                  landing: { x: row.landX, y: row.landY, floor: row.landFloor },
                },
              ]
            : [];
        });
        return {
          title: scopeName ? `${TITLES.lineups[locale]} · ${scopeName}` : TITLES.lineups[locale],
          questions: generateLineups(lineups, difficulty, count, locale, random),
        };
      }
    }
  } catch (error) {
    if (error instanceof GeneratorUnavailable) {
      throw conflict(UNAVAILABLE_MESSAGES[error.reason], { reason: error.reason });
    }
    throw error;
  }
}

interface PlannedQuestion {
  prompt: string;
  explanation: string | null;
  content: QuestionContent;
  strategyId: string | null;
  sourceAnswerId: string | null;
}

/** Tentatives : /api/v1/academy */
export async function academyRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  async function loadAttempt(auth: AuthContext, id: string) {
    const attempt = await app.db.quizAttempt.findUnique({ where: { id } });
    // Les tentatives sont personnelles : 404 pour tout autre compte.
    if (!attempt || attempt.userId !== auth.user.id) throw notFound('Tentative introuvable');
    return attempt;
  }

  async function attemptDetail(auth: AuthContext, attempt: AttemptRow) {
    const answers = await app.db.quizAnswer.findMany({
      where: { attemptId: attempt.id },
      orderBy: { position: 'asc' },
    });
    const strategies = await readableStrategies(
      app.db,
      auth.user.id,
      answers.flatMap((answer) => (answer.strategyId ? [answer.strategyId] : [])),
    );
    return {
      ...toAttemptSummary(attempt),
      questions: answers.map((answer) => {
        const content = readContent(answer.content);
        const answered = answer.correct !== null && content !== null;
        return {
          position: answer.position,
          type: answer.type,
          prompt: answer.prompt,
          view: answer.view,
          strategy: answer.strategyId ? (strategies.get(answer.strategyId) ?? null) : null,
          result: answered
            ? {
                answer: answer.answer,
                correct: answer.correct ?? false,
                score: answer.score ?? 0,
                solution: solutionOf(content),
                explanation: answer.explanation,
              }
            : null,
        };
      }),
    };
  }

  app.get(
    '/overview',
    {
      schema: {
        tags: ['academy'],
        summary: 'Exercices disponibles (données réelles), quiz accessibles, erreurs à revoir',
        response: {
          200: z.object({
            generators: z.object({
              maps: z.array(
                z.object({
                  slug: z.string(),
                  name: z.object({ fr: z.string(), en: z.string() }),
                  callouts: z.number().int(),
                  available: z.boolean(),
                }),
              ),
              ruleSetVersion: z.number().int().nullable(),
              lineupSpaces: z.array(
                z.object({
                  kind: z.enum(['personal', 'team']),
                  slug: z.string().nullable(),
                  name: z.string().nullable(),
                  lineups: z.number().int(),
                  available: z.boolean(),
                }),
              ),
            }),
            reviewCount: z.number().int(),
            attemptsToday: z.number().int(),
          }),
        },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const [maps, ruleSet, memberships, personalLineups, reviewCount, attemptsToday] =
        await Promise.all([
          listUsableMaps(app.db),
          app.db.economyRuleSet.findFirst({
            where: { status: 'ACTIVE' },
            select: { version: true },
          }),
          app.db.teamMember.findMany({
            where: { userId: auth.user.id },
            select: { role: true, team: { select: { id: true, slug: true, name: true } } },
            orderBy: { joinedAt: 'asc' },
          }),
          app.db.lineup.count({ where: { ownerId: auth.user.id } }),
          countReview(auth.user.id),
          app.db.quizAttempt.count({
            where: { userId: auth.user.id, startedAt: { gte: new Date(Date.now() - DAY) } },
          }),
        ]);
      const details = await Promise.all(maps.map((map) => findUsableMap(app.db, map.slug)));
      const teamSpaces = await Promise.all(
        memberships
          .filter((membership) => teamRoleHas(membership.role, 'team.strategies.view'))
          .map(async (membership) => {
            const seesDrafts = teamRoleHas(membership.role, 'team.strategies.edit');
            const lineups = await app.db.lineup.count({
              where: {
                teamId: membership.team.id,
                ...(seesDrafts ? {} : { status: 'PUBLISHED' }),
              },
            });
            return {
              kind: 'team' as const,
              slug: membership.team.slug,
              name: membership.team.name,
              lineups,
              available: lineups >= QUIZ_LIMITS.minLineups,
            };
          }),
      );
      return {
        generators: {
          maps: details.flatMap((map) =>
            map
              ? [
                  {
                    slug: map.slug,
                    name: map.name,
                    callouts: map.callouts.length,
                    available: map.callouts.length >= QUIZ_LIMITS.minCallouts,
                  },
                ]
              : [],
          ),
          ruleSetVersion: ruleSet?.version ?? null,
          lineupSpaces: [
            {
              kind: 'personal' as const,
              slug: null,
              name: null,
              lineups: personalLineups,
              available: personalLineups >= QUIZ_LIMITS.minLineups,
            },
            ...teamSpaces,
          ],
        },
        reviewCount,
        attemptsToday,
      };
    },
  );

  /** Erreurs non revues (hors révisions). */
  function reviewWhere(userId: string): Prisma.QuizAnswerWhereInput {
    return {
      userId,
      correct: false,
      reviewedAt: null,
      attempt: { mode: { not: 'REVIEW' } },
    };
  }

  async function countReview(userId: string): Promise<number> {
    return app.db.quizAnswer.count({ where: reviewWhere(userId) });
  }

  app.post(
    '/attempts',
    {
      config: { rateLimit: { max: 120, timeWindow: '1 hour' } },
      schema: {
        tags: ['academy'],
        summary: 'Démarrer un quiz, un exercice généré ou une révision des erreurs',
        body: startAttemptSchema,
        response: { 201: attemptDetailSchema },
      },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      const body = request.body;
      const today = await app.db.quizAttempt.count({
        where: { userId: auth.user.id, startedAt: { gte: new Date(Date.now() - DAY) } },
      });
      if (today >= QUIZ_LIMITS.attemptsPerDay) {
        throw new ApiError(
          'RATE_LIMITED',
          `${QUIZ_LIMITS.attemptsPerDay} exercices par jour au plus`,
        );
      }
      const random = seededRandom(randomInt(0, 2 ** 31));
      const locale = await userLocale(app, auth.user.id);
      let planned: PlannedQuestion[];
      let meta: {
        mode: 'QUIZ' | 'GENERATED' | 'REVIEW';
        title: string;
        theme: (typeof QUIZ_THEMES)[number];
        difficulty: QuizDifficulty;
        quizId: string | null;
        teamId: string | null;
        generator: GeneratorInput | null;
      };
      if (body.mode === 'QUIZ') {
        const access = await resolveQuizAccess(app, auth, body.quizId);
        const questions = await app.db.quizQuestion.findMany({
          where: { quizId: access.quiz.id },
          orderBy: { position: 'asc' },
        });
        planned = questions.flatMap((question) => {
          const content = readContent(question.data);
          return content
            ? [
                {
                  prompt: question.prompt,
                  explanation: question.explanation,
                  content,
                  strategyId: question.strategyId,
                  sourceAnswerId: null,
                },
              ]
            : [];
        });
        if (planned.length === 0) throw conflict('Ce quiz ne contient aucune question');
        meta = {
          mode: 'QUIZ',
          title: access.quiz.title,
          theme: access.quiz.theme,
          difficulty: access.quiz.difficulty,
          quizId: access.quiz.id,
          teamId: access.quiz.teamId,
          generator: null,
        };
      } else if (body.mode === 'GENERATED') {
        const generated = await generate(
          app,
          request,
          auth,
          body.generator,
          body.difficulty,
          body.count,
          locale,
          random,
        );
        if (generated.questions.length === 0) {
          throw conflict('Pas assez de données pour cet exercice');
        }
        planned = generated.questions.map((question) => ({
          ...question,
          strategyId: null,
          sourceAnswerId: null,
        }));
        meta = {
          mode: 'GENERATED',
          title: generated.title,
          theme: GENERATOR_THEMES[body.generator.kind],
          difficulty: body.difficulty,
          quizId: null,
          teamId: null,
          generator: body.generator,
        };
      } else {
        const errors = await app.db.quizAnswer.findMany({
          where: reviewWhere(auth.user.id),
          orderBy: { answeredAt: 'desc' },
          take: QUIZ_LIMITS.review,
          include: { attempt: { select: { difficulty: true } } },
        });
        planned = errors.flatMap((error) => {
          const content = readContent(error.content);
          return content
            ? [
                {
                  prompt: error.prompt,
                  explanation: error.explanation,
                  content,
                  strategyId: error.strategyId,
                  sourceAnswerId: error.id,
                },
              ]
            : [];
        });
        if (planned.length === 0) throw conflict('Aucune erreur à revoir');
        meta = {
          mode: 'REVIEW',
          title: locale === 'fr' ? 'Révision des erreurs' : 'Mistakes review',
          theme: 'OTHER',
          difficulty: 'MEDIUM',
          quizId: null,
          teamId: null,
          generator: null,
        };
      }
      const attempt = await app.db.$transaction(async (tx) => {
        const created = await tx.quizAttempt.create({
          data: {
            userId: auth.user.id,
            mode: meta.mode,
            quizId: meta.quizId,
            teamId: meta.teamId,
            ...(meta.generator ? { generator: meta.generator } : {}),
            theme: meta.theme,
            difficulty: meta.difficulty,
            title: meta.title.slice(0, 80),
            questionCount: planned.length,
          },
        });
        await tx.quizAnswer.createMany({
          data: planned.map((question, position) => {
            const prepared = prepareQuestion(question.content, random);
            return {
              attemptId: created.id,
              userId: auth.user.id,
              position,
              type: question.content.type,
              prompt: question.prompt.slice(0, 500),
              explanation: question.explanation?.slice(0, 1000) ?? null,
              content: prepared.content,
              view: prepared.view as Prisma.InputJsonValue,
              strategyId: question.strategyId,
              sourceAnswerId: question.sourceAnswerId,
            };
          }),
        });
        return created;
      });
      return reply.status(201).send(await attemptDetail(auth, attempt));
    },
  );

  app.get(
    '/attempts',
    {
      schema: {
        tags: ['academy'],
        summary: 'Historique des exercices (Pika Tactics uniquement)',
        querystring: attemptListQuerySchema,
        response: {
          200: z.object({
            attempts: z.array(attemptSummarySchema),
            page: z.number().int(),
            total: z.number().int(),
            pageSize: z.number().int(),
          }),
        },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const pageSize = 20;
      const where: Prisma.QuizAttemptWhereInput = {
        userId: auth.user.id,
        ...(request.query.theme ? { theme: request.query.theme } : {}),
      };
      const [rows, total] = await Promise.all([
        app.db.quizAttempt.findMany({
          where,
          orderBy: { startedAt: 'desc' },
          skip: (request.query.page - 1) * pageSize,
          take: pageSize,
        }),
        app.db.quizAttempt.count({ where }),
      ]);
      return { attempts: rows.map(toAttemptSummary), page: request.query.page, total, pageSize };
    },
  );

  app.get(
    '/attempts/:id',
    {
      schema: {
        tags: ['academy'],
        summary: 'Tentative (solutions des seules questions déjà répondues)',
        params: idParams,
        response: { 200: attemptDetailSchema },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      return attemptDetail(auth, await loadAttempt(auth, request.params.id));
    },
  );

  app.post(
    '/attempts/:id/answers',
    {
      config: { rateLimit: { max: 1200, timeWindow: '1 hour' } },
      schema: {
        tags: ['academy'],
        summary: 'Répondre à une question (notée par le serveur, une seule fois)',
        params: idParams,
        body: submitAnswerSchema,
        response: { 200: answerResponseSchema },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const attempt = await loadAttempt(auth, request.params.id);
      if (attempt.completedAt) throw conflict('Tentative terminée');
      const { position, answer } = request.body;
      const row = await app.db.quizAnswer.findUnique({
        where: { attemptId_position: { attemptId: attempt.id, position } },
      });
      if (!row) throw notFound('Question introuvable');
      const content = readContent(row.content);
      if (!content) throw new ApiError('INTERNAL_ERROR', 'Question illisible');
      if (answer.type !== content.type) {
        throw new ApiError('VALIDATION_FAILED', 'Type de réponse inattendu');
      }
      const grade = gradeAnswer(content, answer);
      const now = new Date();
      const updated = await app.db.$transaction(async (tx) => {
        // Une seule réponse : la mise à jour n'aboutit que si la question est encore ouverte.
        const result = await tx.quizAnswer.updateMany({
          where: { id: row.id, correct: null },
          data: { answer, correct: grade.correct, score: grade.score, answeredAt: now },
        });
        if (result.count === 0) throw conflict('Question déjà répondue');
        if (grade.correct && row.sourceAnswerId) {
          await tx.quizAnswer.updateMany({
            where: { id: row.sourceAnswerId, userId: auth.user.id },
            data: { reviewedAt: now },
          });
        }
        const next = await tx.quizAttempt.update({
          where: { id: attempt.id },
          data: {
            answeredCount: { increment: 1 },
            correctCount: { increment: grade.correct ? 1 : 0 },
            score: { increment: grade.score },
          },
        });
        if (next.answeredCount >= next.questionCount) {
          return tx.quizAttempt.update({ where: { id: attempt.id }, data: { completedAt: now } });
        }
        return next;
      });
      return {
        correct: grade.correct,
        score: grade.score,
        solution: solutionOf(content),
        explanation: row.explanation,
        ...(grade.detail ? { detail: grade.detail } : {}),
        attempt: toAttemptSummary(updated),
      };
    },
  );

  app.post(
    '/attempts/:id/finish',
    {
      schema: {
        tags: ['academy'],
        summary: 'Terminer une tentative (questions sans réponse : 0 point)',
        params: idParams,
        response: { 200: attemptSummarySchema },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const attempt = await loadAttempt(auth, request.params.id);
      if (attempt.completedAt) return toAttemptSummary(attempt);
      const updated = await app.db.quizAttempt.update({
        where: { id: attempt.id },
        data: { completedAt: new Date() },
      });
      return toAttemptSummary(updated);
    },
  );

  app.get(
    '/progress',
    {
      schema: {
        tags: ['academy'],
        summary: 'Progression par thème (90 jours) : tentatives terminées et moyenne avec effectif',
        response: {
          200: z.object({
            days: z.number().int(),
            themes: z.array(
              z.object({
                theme: z.enum(QUIZ_THEMES),
                attempts: z.number().int(),
                questions: z.number().int(),
                /** Moyenne des scores en pourcentage (points / questions), null sans tentative. */
                averagePercent: z.number().nullable(),
                /** Moyenne des 5 dernières tentatives terminées du thème. */
                recentPercent: z.number().nullable(),
                lastAt: z.iso.datetime().nullable(),
              }),
            ),
            reviewCount: z.number().int(),
          }),
        },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const since = new Date(Date.now() - QUIZ_LIMITS.progressDays * DAY);
      const rows = await app.db.quizAttempt.findMany({
        where: {
          userId: auth.user.id,
          completedAt: { gte: since },
          mode: { not: 'REVIEW' },
          answeredCount: { gt: 0 },
        },
        select: { theme: true, score: true, questionCount: true, completedAt: true },
        orderBy: { completedAt: 'desc' },
      });
      const themes = QUIZ_THEMES.map((theme) => {
        const own = rows.filter((row) => row.theme === theme);
        const percent = (items: typeof own) => {
          const questions = items.reduce((sum, row) => sum + row.questionCount, 0);
          const score = items.reduce((sum, row) => sum + row.score, 0);
          return questions > 0 ? Math.round((score / questions) * 1000) / 10 : null;
        };
        return {
          theme,
          attempts: own.length,
          questions: own.reduce((sum, row) => sum + row.questionCount, 0),
          averagePercent: percent(own),
          recentPercent: percent(own.slice(0, 5)),
          lastAt: own[0]?.completedAt?.toISOString() ?? null,
        };
      });
      return {
        days: QUIZ_LIMITS.progressDays,
        themes,
        reviewCount: await countReview(auth.user.id),
      };
    },
  );
}
