import type { Database, Prisma } from '@pika-tactics/database';
import { teamRoleHas, type TeamRole } from '@pika-tactics/types';
import {
  QUESTION_TYPES,
  QUIZ_DIFFICULTIES,
  QUIZ_THEMES,
  questionContentSchema,
  type QuestionContent,
} from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { notFound } from '../../lib/errors';
import type { AuthContext } from '../auth/sessions.service';
import { personSchema, personSelect, toPerson } from '../events/events.shared';

/**
 * Academy (v0.9, ADR 0021). Quiz personnel : son propriétaire. Quiz d'équipe :
 * lecture par les membres une fois publié, création et modification par
 * l'encadrement (`team.training.manage`). Un non-membre reçoit 404.
 */

export const quizPermissionsSchema = z.object({
  edit: z.boolean(),
  delete: z.boolean(),
  /** Résultats des membres (quiz d'équipe, encadrement). */
  results: z.boolean(),
  /** Publier dans la communauté. */
  share: z.boolean(),
});

export const quizSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  theme: z.enum(QUIZ_THEMES),
  difficulty: z.enum(QUIZ_DIFFICULTIES),
  status: z.enum(['DRAFT', 'PUBLISHED']),
  questionCount: z.number().int(),
  scope: z.discriminatedUnion('type', [
    z.object({ type: z.literal('team'), slug: z.string(), name: z.string() }),
    z.object({ type: z.literal('personal') }),
  ]),
  author: personSchema.nullable(),
  updatedAt: z.iso.datetime(),
});

export const quizQuestionViewSchema = z.object({
  id: z.string(),
  type: z.enum(QUESTION_TYPES),
  prompt: z.string(),
  explanation: z.string().nullable(),
  strategy: z.object({ id: z.string(), title: z.string() }).nullable(),
  content: z.unknown(),
});

export const quizDetailSchema = quizSummarySchema.extend({
  permissions: quizPermissionsSchema,
  /** Questions avec solutions : réservées à qui peut modifier le quiz. */
  questions: z.array(quizQuestionViewSchema).nullable(),
  myAttempts: z.array(
    z.object({
      id: z.string(),
      score: z.number(),
      questionCount: z.number().int(),
      completedAt: z.iso.datetime().nullable(),
    }),
  ),
  publicationId: z.string().nullable(),
});

export const quizSummarySelect = {
  id: true,
  teamId: true,
  ownerId: true,
  title: true,
  description: true,
  theme: true,
  difficulty: true,
  status: true,
  updatedAt: true,
  team: { select: { slug: true, name: true } },
  author: { select: personSelect },
  _count: { select: { questions: true } },
} satisfies Prisma.QuizSelect;

type QuizSummaryRow = Prisma.QuizGetPayload<{ select: typeof quizSummarySelect }>;

export function toQuizSummary(row: QuizSummaryRow) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    theme: row.theme,
    difficulty: row.difficulty,
    status: row.status,
    questionCount: row._count.questions,
    scope: row.team
      ? { type: 'team' as const, slug: row.team.slug, name: row.team.name }
      : { type: 'personal' as const },
    author: toPerson(row.author),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface QuizAccess {
  auth: AuthContext;
  quiz: QuizSummaryRow;
  role: TeamRole | null;
  canEdit: boolean;
  canShare: boolean;
}

export async function resolveQuizAccess(
  app: FastifyInstance,
  auth: AuthContext,
  id: string,
): Promise<QuizAccess> {
  const quiz = await app.db.quiz.findUnique({ where: { id }, select: quizSummarySelect });
  if (!quiz) throw notFound('Quiz introuvable');
  if (quiz.ownerId) {
    if (quiz.ownerId !== auth.user.id) throw notFound('Quiz introuvable');
    return { auth, quiz, role: null, canEdit: true, canShare: true };
  }
  if (!quiz.teamId) throw notFound('Quiz introuvable');
  const membership = await app.db.teamMember.findUnique({
    where: { teamId_userId: { teamId: quiz.teamId, userId: auth.user.id } },
    select: { role: true },
  });
  if (!membership || !teamRoleHas(membership.role, 'team.view')) {
    throw notFound('Quiz introuvable');
  }
  const canEdit = teamRoleHas(membership.role, 'team.training.manage');
  if (quiz.status === 'DRAFT' && !canEdit) throw notFound('Quiz introuvable');
  return {
    auth,
    quiz,
    role: membership.role,
    canEdit,
    canShare: teamRoleHas(membership.role, 'team.community.publish'),
  };
}

/** Contenu stocké revalidé (une question corrompue n'est jamais servie). */
export function readContent(value: unknown): QuestionContent | null {
  const parsed = questionContentSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * Stratégies référencées encore lisibles par l'utilisateur (même règles que
 * le Playbook : personnelle, ou d'équipe publiée / brouillon pour les éditeurs).
 */
export async function readableStrategies(
  db: Database,
  userId: string,
  ids: readonly string[],
): Promise<Map<string, { id: string; title: string }>> {
  const unique = [...new Set(ids)];
  const result = new Map<string, { id: string; title: string }>();
  if (unique.length === 0) return result;
  const rows = await db.strategy.findMany({
    where: { id: { in: unique } },
    select: { id: true, title: true, ownerId: true, teamId: true, status: true },
  });
  const teamIds = [...new Set(rows.flatMap((row) => (row.teamId ? [row.teamId] : [])))];
  const memberships = teamIds.length
    ? await db.teamMember.findMany({
        where: { userId, teamId: { in: teamIds } },
        select: { teamId: true, role: true },
      })
    : [];
  const roles = new Map(memberships.map((membership) => [membership.teamId, membership.role]));
  for (const row of rows) {
    if (row.ownerId) {
      if (row.ownerId === userId) result.set(row.id, { id: row.id, title: row.title });
      continue;
    }
    const role = row.teamId ? roles.get(row.teamId) : undefined;
    if (!role || !teamRoleHas(role, 'team.strategies.view')) continue;
    if (row.status === 'DRAFT' && !teamRoleHas(role, 'team.strategies.edit')) continue;
    result.set(row.id, { id: row.id, title: row.title });
  }
  return result;
}

/** Tentative complète : score arrondi au centième (associations partielles). */
export function roundScore(value: number): number {
  return Math.round(value * 100) / 100;
}
