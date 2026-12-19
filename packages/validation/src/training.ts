import { z } from 'zod';
import { idSchema, safeText } from './common';
import { mapSlugSchema } from './maps';
import { TEAM_LIMITS } from './teams';

/**
 * Training Center (v0.8, ADR 0020) : sessions d'entraînement et scrims,
 * disponibilités, plan de séance, checklists, comptes rendus, évaluations
 * manuelles, exercices et objectifs. Données propres à Pika Tactics, saisies
 * par les utilisateurs ; aucune donnée Leetify n'y est recopiée.
 */

export const TRAINING_KINDS = ['PRACTICE', 'SCRIM'] as const;
export type TrainingKind = (typeof TRAINING_KINDS)[number];

export const TRAINING_STATUSES = ['PLANNED', 'DONE', 'CANCELLED'] as const;
export type TrainingStatus = (typeof TRAINING_STATUSES)[number];

/** Réponse d'un participant (session ou match). */
export const AVAILABILITIES = ['UNKNOWN', 'AVAILABLE', 'MAYBE', 'UNAVAILABLE'] as const;
export type Availability = (typeof AVAILABILITIES)[number];

/** Présence constatée après la séance (saisie par l'encadrement). */
export const ATTENDANCES = ['PRESENT', 'LATE', 'ABSENT'] as const;
export type Attendance = (typeof ATTENDANCES)[number];

export const TRAINING_ITEM_KINDS = ['STRATEGY', 'LINEUP', 'PLAYBOOK', 'EXERCISE', 'FREE'] as const;
export type TrainingItemKind = (typeof TRAINING_ITEM_KINDS)[number];

export const TRAINING_ITEM_STATUSES = ['TODO', 'DONE', 'SKIPPED'] as const;
export type TrainingItemStatus = (typeof TRAINING_ITEM_STATUSES)[number];

export const EXERCISE_CATEGORIES = [
  'AIM',
  'UTILITY',
  'EXECUTE',
  'RETAKE',
  'DEFENSE',
  'COMMUNICATION',
  'ECONOMY',
  'OTHER',
] as const;
export type ExerciseCategory = (typeof EXERCISE_CATEGORIES)[number];

export const OBJECTIVE_MEASURES = ['CHECK', 'NUMERIC'] as const;
export type ObjectiveMeasure = (typeof OBJECTIVE_MEASURES)[number];

export const OBJECTIVE_STATUSES = ['ACTIVE', 'ACHIEVED', 'ABANDONED'] as const;
export type ObjectiveStatus = (typeof OBJECTIVE_STATUSES)[number];

/**
 * Évaluation manuelle : échelle fixe de 1 (à retravailler) à 5 (maîtrisé).
 * Les moyennes affichées sont celles des notes saisies, avec leur nombre.
 */
export const EVALUATION_SCALE = { min: 1, max: 5 } as const;
export const ratingSchema = z.number().int().min(EVALUATION_SCALE.min).max(EVALUATION_SCALE.max);

/**
 * Métriques Leetify qu'un objectif individuel peut **afficher** (valeur
 * actuelle lue dans le cache temporaire, consentement appliqué). Aucune valeur
 * Leetify n'est enregistrée : ni point de suivi automatique, ni historique.
 */
export const LEETIFY_OBJECTIVE_METRICS = [
  'rating.aim',
  'rating.positioning',
  'rating.utility',
  'rating.clutch',
  'rating.opening',
  'rating.ct_leetify',
  'rating.t_leetify',
  'ranks.leetify',
  'ranks.premier',
  'ranks.faceit',
  'ranks.faceit_elo',
  'ranks.wingman',
  'ranks.renown',
] as const;
export type LeetifyObjectiveMetric = (typeof LEETIFY_OBJECTIVE_METRICS)[number];

export const TRAINING_LIMITS = {
  sessionsPerTeam: 2000,
  itemsPerSession: 40,
  checklistItems: 40,
  commentsPerEvent: 300,
  exercisesPerTeam: 300,
  objectivesPerTeam: 300,
  checkpointsPerObjective: 200,
  matchesPerTeam: 1000,
  prepItemsPerMatch: 60,
  /** Fenêtre maximale d'une requête d'agenda (jours). */
  agendaDays: 93,
} as const;

const MIN_INSTANT = Date.UTC(2020, 0, 1);
const MAX_INSTANT = Date.UTC(2100, 0, 1);

/** Instant ISO 8601 avec fuseau (converti depuis l'heure murale par l'interface). */
export const instantSchema = z.iso.datetime({ offset: true }).refine((value) => {
  const time = Date.parse(value);
  return time >= MIN_INSTANT && time < MAX_INSTANT;
}, 'Date hors limites');

export const memberIdsSchema = z
  .array(idSchema)
  .max(TEAM_LIMITS.members)
  .refine((ids) => new Set(ids).size === ids.length, 'Membre en double');

const optionalText = (max: number) => safeText(0, max).nullable().optional();

const sessionFields = {
  kind: z.enum(TRAINING_KINDS),
  title: safeText(2, 80),
  startsAt: instantSchema,
  durationMinutes: z.number().int().min(15).max(720),
  /** Adversaire d'un scrim (texte libre). */
  opponent: safeText(1, 64).nullable(),
  /** Lieu, serveur ou salon vocal (texte libre, jamais d'identifiant de connexion). */
  location: safeText(1, 120).nullable(),
  /** Objectifs de la séance (texte). */
  goals: safeText(0, 2000).nullable(),
  /** Notes de préparation. */
  notes: safeText(0, 5000).nullable(),
  /** Match préparé par cette séance (même équipe). */
  matchId: idSchema.nullable(),
};

export const createTrainingSessionSchema = z
  .object({
    kind: sessionFields.kind.default('PRACTICE'),
    title: sessionFields.title,
    startsAt: sessionFields.startsAt,
    durationMinutes: sessionFields.durationMinutes.default(120),
    opponent: sessionFields.opponent.optional(),
    location: sessionFields.location.optional(),
    goals: sessionFields.goals.optional(),
    notes: sessionFields.notes.optional(),
    matchId: sessionFields.matchId.optional(),
    /** Participants : membres du roster, sinon liste explicite, sinon toute l'équipe. */
    rosterId: idSchema.nullable().optional(),
    participantIds: memberIdsSchema.optional(),
  })
  .strict();
export type CreateTrainingSessionInput = z.infer<typeof createTrainingSessionSchema>;

export const updateTrainingSessionSchema = z
  .object({
    kind: sessionFields.kind.optional(),
    title: sessionFields.title.optional(),
    startsAt: sessionFields.startsAt.optional(),
    durationMinutes: sessionFields.durationMinutes.optional(),
    opponent: sessionFields.opponent.optional(),
    location: sessionFields.location.optional(),
    goals: sessionFields.goals.optional(),
    notes: sessionFields.notes.optional(),
    matchId: sessionFields.matchId.optional(),
    status: z.enum(TRAINING_STATUSES).optional(),
    /** Compte rendu après la séance. */
    report: optionalText(5000),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
export type UpdateTrainingSessionInput = z.infer<typeof updateTrainingSessionSchema>;

export const trainingListQuerySchema = z.object({
  from: instantSchema.optional(),
  to: instantSchema.optional(),
  status: z.enum(TRAINING_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const replaceParticipantsSchema = z.object({ memberIds: memberIdsSchema }).strict();

export const availabilitySchema = z
  .object({
    availability: z.enum(AVAILABILITIES),
    note: safeText(0, 200).nullable().optional(),
  })
  .strict();
export type AvailabilityInput = z.infer<typeof availabilitySchema>;

/** Évaluation d'un participant par l'encadrement. */
export const evaluateParticipantSchema = z
  .object({
    attendance: z.enum(ATTENDANCES).nullable().optional(),
    rating: ratingSchema.nullable().optional(),
    feedback: optionalText(1000),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
export type EvaluateParticipantInput = z.infer<typeof evaluateParticipantSchema>;

export const createTrainingItemSchema = z
  .object({
    kind: z.enum(TRAINING_ITEM_KINDS),
    /** Stratégie, lineup, playbook ou exercice de la même équipe (selon `kind`). */
    refId: idSchema.optional(),
    /** Obligatoire pour un élément libre ; sinon titre de la ressource. */
    title: safeText(2, 80).optional(),
    durationMinutes: z.number().int().min(1).max(240).nullable().optional(),
    instructions: optionalText(1000),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.kind === 'FREE' && !value.title) {
      context.addIssue({ code: 'custom', path: ['title'], message: 'Titre requis' });
    }
    if (value.kind !== 'FREE' && !value.refId) {
      context.addIssue({ code: 'custom', path: ['refId'], message: 'Ressource requise' });
    }
    if (value.kind === 'FREE' && value.refId) {
      context.addIssue({ code: 'custom', path: ['refId'], message: 'Aucune ressource attendue' });
    }
  });
export type CreateTrainingItemInput = z.infer<typeof createTrainingItemSchema>;

export const updateTrainingItemSchema = z
  .object({
    title: safeText(2, 80).optional(),
    durationMinutes: z.number().int().min(1).max(240).nullable().optional(),
    instructions: optionalText(1000),
    status: z.enum(TRAINING_ITEM_STATUSES).optional(),
    rating: ratingSchema.nullable().optional(),
    ratingNote: optionalText(500),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
export type UpdateTrainingItemInput = z.infer<typeof updateTrainingItemSchema>;

export const reorderSchema = z
  .object({
    ids: z
      .array(idSchema)
      .max(TRAINING_LIMITS.prepItemsPerMatch)
      .refine((ids) => new Set(ids).size === ids.length, 'Élément en double'),
  })
  .strict();

export const fromPlaybookSchema = z.object({ playbookId: idSchema }).strict();

export const createChecklistItemSchema = z.object({ label: safeText(1, 160) }).strict();
export const updateChecklistItemSchema = z
  .object({ label: safeText(1, 160).optional(), done: z.boolean().optional() })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });

export const eventCommentSchema = z.object({ body: safeText(1, 1000) }).strict();

const exerciseFields = {
  title: safeText(2, 80),
  description: safeText(0, 2000).nullable(),
  category: z.enum(EXERCISE_CATEGORIES),
  durationMinutes: z.number().int().min(1).max(240).nullable(),
  mapSlug: mapSlugSchema.nullable(),
};

export const createExerciseSchema = z
  .object({
    title: exerciseFields.title,
    description: exerciseFields.description.optional(),
    category: exerciseFields.category.default('OTHER'),
    durationMinutes: exerciseFields.durationMinutes.optional(),
    mapSlug: exerciseFields.mapSlug.optional(),
  })
  .strict();
export type CreateExerciseInput = z.infer<typeof createExerciseSchema>;

export const updateExerciseSchema = z
  .object({
    title: exerciseFields.title.optional(),
    description: exerciseFields.description.optional(),
    category: exerciseFields.category.optional(),
    durationMinutes: exerciseFields.durationMinutes.optional(),
    mapSlug: exerciseFields.mapSlug.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });

const measurable = z.number().finite().min(-1_000_000).max(1_000_000);
const dateOnly = z.iso.date();

const objectiveFields = {
  title: safeText(2, 120),
  description: safeText(0, 1000).nullable(),
  measure: z.enum(OBJECTIVE_MEASURES),
  unit: safeText(1, 24).nullable(),
  baseline: measurable.nullable(),
  target: measurable.nullable(),
  dueDate: dateOnly.nullable(),
  leetifyMetric: z.enum(LEETIFY_OBJECTIVE_METRICS).nullable(),
};

function checkObjective(
  value: {
    measure?: ObjectiveMeasure;
    target?: number | null;
    leetifyMetric?: string | null;
    memberId?: string | null;
  },
  context: z.RefinementCtx,
) {
  if (value.measure === 'NUMERIC' && (value.target === undefined || value.target === null)) {
    context.addIssue({ code: 'custom', path: ['target'], message: 'Cible requise' });
  }
  if (value.leetifyMetric && value.measure === 'CHECK') {
    context.addIssue({
      code: 'custom',
      path: ['leetifyMetric'],
      message: 'Métrique réservée aux objectifs chiffrés',
    });
  }
  if (value.leetifyMetric && value.memberId === null) {
    context.addIssue({
      code: 'custom',
      path: ['leetifyMetric'],
      message: 'Métrique réservée aux objectifs individuels',
    });
  }
}

export const createObjectiveSchema = z
  .object({
    /** Membre concerné ; null = objectif collectif. */
    memberId: idSchema.nullable().default(null),
    title: objectiveFields.title,
    description: objectiveFields.description.optional(),
    measure: objectiveFields.measure.default('CHECK'),
    unit: objectiveFields.unit.optional(),
    baseline: objectiveFields.baseline.optional(),
    target: objectiveFields.target.optional(),
    dueDate: objectiveFields.dueDate.optional(),
    leetifyMetric: objectiveFields.leetifyMetric.optional(),
  })
  .strict()
  .superRefine(checkObjective);
export type CreateObjectiveInput = z.infer<typeof createObjectiveSchema>;

export const updateObjectiveSchema = z
  .object({
    title: objectiveFields.title.optional(),
    description: objectiveFields.description.optional(),
    unit: objectiveFields.unit.optional(),
    baseline: objectiveFields.baseline.optional(),
    target: objectiveFields.target.optional(),
    dueDate: objectiveFields.dueDate.optional(),
    status: z.enum(OBJECTIVE_STATUSES).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
export type UpdateObjectiveInput = z.infer<typeof updateObjectiveSchema>;

export const objectiveListQuerySchema = z.object({
  memberId: idSchema.optional(),
  status: z.enum(OBJECTIVE_STATUSES).optional(),
  scope: z.enum(['all', 'team', 'individual']).default('all'),
});

/** Point de suivi saisi à la main (valeur pour un objectif chiffré). */
export const createCheckpointSchema = z
  .object({
    value: measurable.nullable().default(null),
    note: safeText(0, 500).nullable().optional(),
    recordedOn: dateOnly,
    /** Séance d'entraînement associée (même équipe). */
    sessionId: idSchema.nullable().optional(),
  })
  .strict();
export type CreateCheckpointInput = z.infer<typeof createCheckpointSchema>;

/**
 * Progression d'un objectif chiffré, méthode affichée telle quelle :
 * (dernière valeur − valeur de départ) ÷ (cible − valeur de départ), bornée
 * à [0, 1]. `null` sans valeur de départ, sans valeur actuelle ou si la cible
 * égale la valeur de départ.
 */
export function objectiveProgress(
  baseline: number | null,
  target: number | null,
  current: number | null,
): number | null {
  if (baseline === null || target === null || current === null) return null;
  if (target === baseline) return null;
  const ratio = (current - baseline) / (target - baseline);
  return Math.min(1, Math.max(0, ratio));
}
