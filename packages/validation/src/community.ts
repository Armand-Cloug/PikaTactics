import { boardDocumentSchema } from '@pika-tactics/tactical-engine';
import { z } from 'zod';
import { QUIZ_DIFFICULTIES, QUIZ_THEMES, quizQuestionInputSchema } from './academy';
import { idSchema, safeText, slugSchema } from './common';
import {
  GRENADE_TYPES,
  LINEUP_CLICKS,
  LINEUP_DIFFICULTIES,
  LINEUP_MEDIA_KINDS,
  LINEUP_MOVEMENTS,
  LINEUP_SIDES,
  LINEUP_VERIFICATIONS,
  lineupPointSchema,
} from './lineups';
import { mapSlugSchema } from './maps';
import { strategyTagSchema, strategyTagsSchema } from './strategies';
import { EXERCISE_CATEGORIES } from './training';

/**
 * Community Hub (v0.9, ADR 0021). Une publication est un **instantané figé** :
 * la ressource d'origine peut évoluer sans que la publication change, jusqu'à
 * une mise à jour explicite de son auteur.
 */

export const PUBLICATION_KINDS = ['STRATEGY', 'PLAYBOOK', 'LINEUP', 'EXERCISE', 'QUIZ'] as const;
export type PublicationKind = (typeof PUBLICATION_KINDS)[number];

/** « Privée » et « équipe » sont les espaces existants ; publier choisit le lien ou le public. */
export const PUBLICATION_VISIBILITIES = ['LINK', 'PUBLIC'] as const;
export type PublicationVisibility = (typeof PUBLICATION_VISIBILITIES)[number];

export const PUBLICATION_STATUSES = ['ACTIVE', 'HIDDEN'] as const;
export type PublicationStatus = (typeof PUBLICATION_STATUSES)[number];

export const COMMUNITY_SORTS = ['recent', 'top', 'copies', 'favorites'] as const;
export type CommunitySort = (typeof COMMUNITY_SORTS)[number];

export const COMMUNITY_LANGUAGES = ['fr', 'en'] as const;

export const REPORT_TARGETS = ['PUBLICATION', 'COMMENT', 'USER'] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const REPORT_REASONS = [
  'SPAM',
  'ABUSE',
  'ILLEGAL',
  'PRIVATE_DATA',
  'CHEATING',
  'COPYRIGHT',
  'OTHER',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATUSES = ['OPEN', 'RESOLVED', 'DISMISSED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const COMMENT_STATUSES = ['VISIBLE', 'HIDDEN'] as const;

export const COMMUNITY_LIMITS = {
  publicationsPerUser: 100,
  publicationsPerDay: 30,
  /** Instantané sérialisé (octets UTF-8). */
  snapshotBytes: 4 * 1024 * 1024,
  playbookStrategies: 30,
  playbookLineups: 40,
  /** Captures publiées par compte (copies des captures de l'Utility Lab). */
  mediaBytesPerUser: 200 * 1024 * 1024,
  commentBody: 1000,
  commentsPerHour: 20,
  commentsPerPublication: 1000,
  commentLinks: 2,
  /** Même commentaire refusé pendant cette durée. */
  duplicateCommentMinutes: 10,
  reportsPerDay: 20,
  /** Ancienneté minimale du compte pour noter et commenter. */
  minAccountAgeHours: 24,
  /** Notes minimales pour figurer dans le tri « mieux notées ». */
  topMinRatings: 3,
  pageSize: 24,
} as const;

/** Jeton d'un lien de partage : 256 bits en base64url (43 caractères). */
export const shareTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Lien invalide');

/** Liens dans un texte (comptés pour limiter le spam). */
export function countLinks(text: string): number {
  return text.match(/(?:https?:\/\/|www\.)\S/gi)?.length ?? 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// Instantanés (JSON versionné stocké dans la publication)
// ─────────────────────────────────────────────────────────────────────────────

export const strategySnapshotSchema = z
  .object({
    title: safeText(1, 80),
    description: safeText(0, 1000).nullable(),
    mapSlug: mapSlugSchema,
    side: z.enum(['T', 'CT']),
    tags: strategyTagsSchema,
    document: boardDocumentSchema,
  })
  .strict();
export type StrategySnapshot = z.infer<typeof strategySnapshotSchema>;

export const snapshotMediaSchema = z
  .object({
    /** Ligne `community_media` (fichier propre à la publication). */
    id: idSchema,
    kind: z.enum(LINEUP_MEDIA_KINDS),
    caption: safeText(0, 120).nullable(),
    width: z.number().int().min(1),
    height: z.number().int().min(1),
  })
  .strict();

export const lineupSnapshotSchema = z
  .object({
    title: safeText(1, 80),
    description: safeText(0, 500).nullable(),
    mapSlug: mapSlugSchema,
    mapVersion: z.number().int().min(1),
    side: z.enum(LINEUP_SIDES),
    grenade: z.enum(GRENADE_TYPES),
    difficulty: z.enum(LINEUP_DIFFICULTIES),
    movement: z.enum(LINEUP_MOVEMENTS),
    click: z.enum(LINEUP_CLICKS),
    throw: lineupPointSchema,
    landing: lineupPointSchema,
    throwSpot: safeText(0, 120).nullable(),
    aim: safeText(0, 300).nullable(),
    instructions: safeText(0, 2000).nullable(),
    setpos: z.string().max(160).nullable(),
    videoUrl: z.string().max(500).nullable(),
    tags: strategyTagsSchema,
    /** Statut déclaré au moment de la publication (sans nom ni note). */
    verification: z.enum(LINEUP_VERIFICATIONS),
    media: z.array(snapshotMediaSchema).max(6),
  })
  .strict();
export type LineupSnapshot = z.infer<typeof lineupSnapshotSchema>;

export const playbookSnapshotSchema = z
  .object({
    name: safeText(1, 60),
    description: safeText(0, 500).nullable(),
    strategies: z
      .array(
        z.object({ note: safeText(0, 200).nullable(), strategy: strategySnapshotSchema }).strict(),
      )
      .max(COMMUNITY_LIMITS.playbookStrategies),
    lineups: z
      .array(z.object({ note: safeText(0, 200).nullable(), lineup: lineupSnapshotSchema }).strict())
      .max(COMMUNITY_LIMITS.playbookLineups),
  })
  .strict();
export type PlaybookSnapshot = z.infer<typeof playbookSnapshotSchema>;

export const exerciseSnapshotSchema = z
  .object({
    title: safeText(1, 80),
    description: safeText(0, 5000).nullable(),
    category: z.enum(EXERCISE_CATEGORIES),
    durationMinutes: z.number().int().min(1).max(600).nullable(),
    mapSlug: mapSlugSchema.nullable(),
  })
  .strict();
export type ExerciseSnapshot = z.infer<typeof exerciseSnapshotSchema>;

export const quizSnapshotSchema = z
  .object({
    title: safeText(1, 80),
    description: safeText(0, 1000).nullable(),
    theme: z.enum(QUIZ_THEMES),
    difficulty: z.enum(QUIZ_DIFFICULTIES),
    /** Questions sans lien vers une stratégie de l'espace d'origine. */
    questions: z
      .array(quizQuestionInputSchema.omit({ strategyId: true }))
      .min(1)
      .max(50),
  })
  .strict();
export type QuizSnapshot = z.infer<typeof quizSnapshotSchema>;

export const publicationSnapshotSchema = z.discriminatedUnion('kind', [
  z
    .object({ schema: z.literal(1), kind: z.literal('STRATEGY'), strategy: strategySnapshotSchema })
    .strict(),
  z
    .object({ schema: z.literal(1), kind: z.literal('PLAYBOOK'), playbook: playbookSnapshotSchema })
    .strict(),
  z
    .object({ schema: z.literal(1), kind: z.literal('LINEUP'), lineup: lineupSnapshotSchema })
    .strict(),
  z
    .object({ schema: z.literal(1), kind: z.literal('EXERCISE'), exercise: exerciseSnapshotSchema })
    .strict(),
  z.object({ schema: z.literal(1), kind: z.literal('QUIZ'), quiz: quizSnapshotSchema }).strict(),
]);
export type PublicationSnapshot = z.infer<typeof publicationSnapshotSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Entrées de l'API
// ─────────────────────────────────────────────────────────────────────────────

export const createPublicationSchema = z
  .object({
    kind: z.enum(PUBLICATION_KINDS),
    sourceId: idSchema,
    visibility: z.enum(PUBLICATION_VISIBILITIES),
    /** Titre affiché (par défaut celui de la ressource). */
    title: safeText(2, 80).optional(),
    summary: safeText(0, 500).nullable().optional(),
    tags: strategyTagsSchema.optional(),
    language: z.enum(COMMUNITY_LANGUAGES),
    allowComments: z.boolean().default(true),
    /** Confirmation explicite : tout le contenu de la ressource devient lisible. */
    confirm: z.literal(true),
  })
  .strict();
export type CreatePublicationInput = z.infer<typeof createPublicationSchema>;

export const updatePublicationSchema = z
  .object({
    visibility: z.enum(PUBLICATION_VISIBILITIES).optional(),
    title: safeText(2, 80).optional(),
    summary: safeText(0, 500).nullable().optional(),
    tags: strategyTagsSchema.optional(),
    language: z.enum(COMMUNITY_LANGUAGES).optional(),
    allowComments: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
export type UpdatePublicationInput = z.infer<typeof updatePublicationSchema>;

/** Nouvel instantané depuis la ressource d'origine (confirmation explicite). */
export const refreshPublicationSchema = z.object({ confirm: z.literal(true) }).strict();

export const publicationListQuerySchema = z.object({
  kind: z.enum(PUBLICATION_KINDS).optional(),
  mapSlug: mapSlugSchema.optional(),
  side: z.enum(['T', 'CT']).optional(),
  grenade: z.enum(GRENADE_TYPES).optional(),
  language: z.enum(COMMUNITY_LANGUAGES).optional(),
  tag: strategyTagSchema.optional(),
  q: z.string().trim().max(80).optional(),
  sort: z.enum(COMMUNITY_SORTS).default('recent'),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
export type PublicationListQuery = z.infer<typeof publicationListQuerySchema>;

/** Accès par lien : jeton dans la chaîne de requête (non journalisée par l'API). */
export const publicationAccessQuerySchema = z.object({ k: shareTokenSchema.optional() });

export const ratePublicationSchema = z.object({ value: z.number().int().min(1).max(5) }).strict();

const commentBody = safeText(1, COMMUNITY_LIMITS.commentBody).refine(
  (value) => countLinks(value) <= COMMUNITY_LIMITS.commentLinks,
  { message: `${COMMUNITY_LIMITS.commentLinks} liens au plus` },
);

export const createCommunityCommentSchema = z
  .object({ body: commentBody, parentId: idSchema.optional() })
  .strict();
export type CreateCommunityCommentInput = z.infer<typeof createCommunityCommentSchema>;

export const updateCommunityCommentSchema = z.object({ body: commentBody }).strict();

export const duplicatePublicationSchema = z
  .object({
    title: safeText(2, 80).optional(),
    target: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('personal') }).strict(),
      z.object({ kind: z.literal('team'), slug: slugSchema }).strict(),
    ]),
  })
  .strict();
export type DuplicatePublicationInput = z.infer<typeof duplicatePublicationSchema>;

export const createReportSchema = z
  .object({
    target: z.discriminatedUnion('type', [
      z.object({ type: z.literal('PUBLICATION'), id: idSchema }).strict(),
      z.object({ type: z.literal('COMMENT'), id: idSchema }).strict(),
      z.object({ type: z.literal('USER'), id: idSchema }).strict(),
    ]),
    reason: z.enum(REPORT_REASONS),
    details: safeText(0, 1000).nullable().optional(),
    /** Jeton du lien, pour signaler une publication partagée par lien. */
    k: shareTokenSchema.optional(),
  })
  .strict();
export type CreateReportInput = z.infer<typeof createReportSchema>;

export const moderationReportsQuerySchema = z.object({
  status: z.enum(REPORT_STATUSES).default('OPEN'),
  targetType: z.enum(REPORT_TARGETS).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});

export const resolveReportSchema = z
  .object({
    outcome: z.enum(['RESOLVED', 'DISMISSED']),
    note: safeText(0, 500).nullable().optional(),
  })
  .strict();

/** Motif d'une action de modération, montré à l'auteur du contenu. */
export const moderationReasonSchema = z.object({ reason: safeText(3, 300) }).strict();
