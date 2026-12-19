import { COORDINATE_SPACE } from '@pika-tactics/cs2-data';
import {
  ARMOR_LEVELS,
  ITEM_CATEGORIES,
  economyRulesSchema,
  emptyLoadout,
  itemIdSchema,
  simulateBuy,
  type EconomyRules,
  type ItemCategory,
  type Loadout,
  type PurchaseIssue,
} from '@pika-tactics/economy-engine';
import { z } from 'zod';
import { idSchema, safeText, slugSchema } from './common';
import { MAP_FLOORS } from './lineups';
import { mapSlugSchema } from './maps';
import { STRATEGY_STATUSES } from './strategies';

/**
 * Academy (v0.9, ADR 0021) : quiz personnels et d'équipe, exercices générés à
 * partir de données réelles (callouts, référentiel économique actif, lineups
 * de l'utilisateur), notation **côté serveur** : le navigateur ne reçoit que la
 * vue d'une question (`QuestionView`), jamais sa solution, avant d'avoir répondu.
 *
 * Pas de gamification : un point par question (associations : part des paires
 * correctes), un score « x / n », une progression par thème avec effectifs.
 */

export const QUIZ_THEMES = [
  'CALLOUTS',
  'MAPS',
  'EQUIPMENT',
  'GRENADES',
  'ECONOMY',
  'RULES',
  'COMMUNICATION',
  'STRATEGY',
  'OTHER',
] as const;
export type QuizTheme = (typeof QUIZ_THEMES)[number];

export const QUIZ_DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'] as const;
export type QuizDifficulty = (typeof QUIZ_DIFFICULTIES)[number];

export const QUESTION_TYPES = [
  'SINGLE',
  'MULTIPLE',
  'MAP_POINT',
  'CALLOUT',
  'MATCHING',
  'NUMERIC',
  'FREE_TEXT',
  'BUY',
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

/** Types proposés dans l'éditeur de quiz (BUY est réservé aux exercices générés). */
export const AUTHORED_QUESTION_TYPES = [
  'SINGLE',
  'MULTIPLE',
  'MAP_POINT',
  'CALLOUT',
  'MATCHING',
  'NUMERIC',
  'FREE_TEXT',
] as const satisfies readonly QuestionType[];

export const ATTEMPT_MODES = ['QUIZ', 'GENERATED', 'REVIEW'] as const;
export type AttemptMode = (typeof ATTEMPT_MODES)[number];

export const GENERATOR_KINDS = ['callouts', 'economy', 'equipment', 'rules', 'lineups'] as const;
export type GeneratorKind = (typeof GENERATOR_KINDS)[number];

/** Thème d'un exercice généré. */
export const GENERATOR_THEMES: Record<GeneratorKind, QuizTheme> = {
  callouts: 'CALLOUTS',
  economy: 'ECONOMY',
  equipment: 'EQUIPMENT',
  rules: 'RULES',
  lineups: 'GRENADES',
};

export const QUIZ_LIMITS = {
  questions: 50,
  perPersonal: 50,
  perTeam: 200,
  choices: { min: 2, max: 8 },
  zones: { min: 1, max: 5 },
  pairs: { min: 2, max: 8 },
  accepted: { min: 1, max: 10 },
  /** Questions d'un exercice généré. */
  generated: { min: 5, max: 20, default: 10 },
  /** Questions d'une révision des erreurs. */
  review: 20,
  attemptsPerDay: 100,
  /** Callouts nécessaires pour générer un exercice sur une carte. */
  minCallouts: 4,
  /** Lineups nécessaires pour un exercice sur les lineups. */
  minLineups: 3,
  /** Fenêtre de la progression (jours). */
  progressDays: 90,
} as const;

/** Réglages des exercices générés selon la difficulté. */
export const DIFFICULTY_SETTINGS: Record<
  QuizDifficulty,
  { choices: number; radius: number; tolerance: number; slack: number }
> = {
  EASY: { choices: 3, radius: 80, tolerance: 0, slack: 600 },
  MEDIUM: { choices: 4, radius: 55, tolerance: 0, slack: 250 },
  HARD: { choices: 6, radius: 35, tolerance: 0, slack: 50 },
};

const coordinate = z.number().finite().min(0).max(COORDINATE_SPACE.width);
const pointSchema = z.object({ x: coordinate, y: coordinate }).strict();
const keySchema = z.string().regex(/^[a-z0-9]{1,12}$/, 'Identifiant invalide');
const choiceSchema = z.object({ id: keySchema, label: safeText(1, 160) }).strict();

function uniqueIds<T extends { id: string }>(items: readonly T[]): boolean {
  return new Set(items.map((item) => item.id)).size === items.length;
}

const choicesSchema = z
  .array(choiceSchema)
  .min(QUIZ_LIMITS.choices.min)
  .max(QUIZ_LIMITS.choices.max)
  .refine(uniqueIds, 'Proposition en double');

/** Contrainte d'une simulation d'achat (vérifiée sur l'inventaire final). */
export const buyConstraintSchema = z
  .object({
    /** Arme principale exigée, parmi ces catégories. */
    primaryCategories: z.array(z.enum(ITEM_CATEGORIES)).max(5).optional(),
    /** Armure minimale. */
    armor: z.enum(ARMOR_LEVELS).optional(),
    /** Kit de désamorçage exigé (CT). */
    kit: z.boolean().optional(),
    /** Grenades exigées (nombre minimal par objet). */
    grenades: z
      .array(z.object({ item: itemIdSchema, count: z.number().int().min(1).max(5) }).strict())
      .max(6)
      .optional(),
    /** Argent à conserver après l'achat. */
    minRemaining: z.number().int().min(0).max(100_000).optional(),
  })
  .strict();
export type BuyConstraint = z.infer<typeof buyConstraintSchema>;

/** Contenu d'une question, solution comprise (jamais envoyé avant la réponse). */
export const questionContentSchema = z.discriminatedUnion('type', [
  z
    .object({ type: z.literal('SINGLE'), choices: choicesSchema, correct: keySchema })
    .strict()
    .refine((value) => value.choices.some((choice) => choice.id === value.correct), {
      message: 'Bonne réponse absente des propositions',
    }),
  z
    .object({
      type: z.literal('MULTIPLE'),
      choices: choicesSchema,
      correct: z.array(keySchema).min(1).max(QUIZ_LIMITS.choices.max),
    })
    .strict()
    .refine(
      (value) =>
        new Set(value.correct).size === value.correct.length &&
        value.correct.every((id) => value.choices.some((choice) => choice.id === id)),
      { message: 'Bonnes réponses invalides' },
    ),
  z
    .object({
      type: z.literal('MAP_POINT'),
      mapSlug: mapSlugSchema,
      floor: z.enum(MAP_FLOORS).default('MAIN'),
      /** Repère affiché (point de départ d'une lineup, par exemple). */
      marker: pointSchema.nullable().default(null),
      /** Zones acceptées : un clic dans l'une d'elles est juste. */
      zones: z
        .array(
          z.object({ x: coordinate, y: coordinate, radius: z.number().min(8).max(300) }).strict(),
        )
        .min(QUIZ_LIMITS.zones.min)
        .max(QUIZ_LIMITS.zones.max),
    })
    .strict(),
  z
    .object({
      type: z.literal('CALLOUT'),
      mapSlug: mapSlugSchema,
      floor: z.enum(MAP_FLOORS).default('MAIN'),
      marker: pointSchema,
      choices: choicesSchema,
      correct: keySchema,
    })
    .strict()
    .refine((value) => value.choices.some((choice) => choice.id === value.correct), {
      message: 'Bonne réponse absente des propositions',
    }),
  z
    .object({
      type: z.literal('MATCHING'),
      pairs: z
        .array(
          z
            .object({
              id: keySchema,
              left: safeText(1, 120),
              right: safeText(1, 120),
              /** Identifiant de la colonne de droite, attribué au service de la question. */
              rightKey: keySchema.optional(),
            })
            .strict(),
        )
        .min(QUIZ_LIMITS.pairs.min)
        .max(QUIZ_LIMITS.pairs.max)
        .refine(uniqueIds, 'Paire en double'),
    })
    .strict(),
  z
    .object({
      type: z.literal('NUMERIC'),
      value: z.number().finite().min(-1_000_000).max(1_000_000),
      tolerance: z.number().finite().min(0).max(100_000).default(0),
      unit: safeText(0, 16).nullable().default(null),
    })
    .strict(),
  z
    .object({
      type: z.literal('FREE_TEXT'),
      accepted: z
        .array(safeText(1, 80))
        .min(QUIZ_LIMITS.accepted.min)
        .max(QUIZ_LIMITS.accepted.max),
    })
    .strict(),
  z
    .object({
      type: z.literal('BUY'),
      side: z.enum(['T', 'CT']),
      budget: z.number().int().min(0).max(100_000),
      constraint: buyConstraintSchema,
      /** Référentiel économique utilisé (copie figée, version affichée). */
      ruleSetVersion: z.number().int().min(1),
      rules: economyRulesSchema,
      /** Un achat possible, montré après la réponse. */
      example: z.array(itemIdSchema).max(12),
    })
    .strict(),
]);
export type QuestionContent = z.infer<typeof questionContentSchema>;
export type QuestionContentOf<T extends QuestionType> = Extract<QuestionContent, { type: T }>;

/** Question saisie dans l'éditeur (types de l'éditeur uniquement). */
export const quizQuestionInputSchema = z
  .object({
    prompt: safeText(3, 500),
    explanation: safeText(0, 1000).nullable().optional(),
    /** Stratégie de l'équipe à revoir (même espace que le quiz). */
    strategyId: idSchema.nullable().optional(),
    content: questionContentSchema.refine(
      (content) => (AUTHORED_QUESTION_TYPES as readonly string[]).includes(content.type),
      { message: 'Type de question réservé aux exercices générés' },
    ),
  })
  .strict();
export type QuizQuestionInput = z.infer<typeof quizQuestionInputSchema>;

export const createQuizSchema = z
  .object({
    title: safeText(2, 80),
    description: safeText(0, 1000).nullable().optional(),
    theme: z.enum(QUIZ_THEMES),
    difficulty: z.enum(QUIZ_DIFFICULTIES).default('MEDIUM'),
  })
  .strict();
export type CreateQuizInput = z.infer<typeof createQuizSchema>;

export const updateQuizSchema = z
  .object({
    title: safeText(2, 80).optional(),
    description: safeText(0, 1000).nullable().optional(),
    theme: z.enum(QUIZ_THEMES).optional(),
    difficulty: z.enum(QUIZ_DIFFICULTIES).optional(),
    status: z.enum(STRATEGY_STATUSES).optional(),
    /** Liste complète et ordonnée des questions (remplace la précédente). */
    questions: z.array(quizQuestionInputSchema).max(QUIZ_LIMITS.questions).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
export type UpdateQuizInput = z.infer<typeof updateQuizSchema>;

export const quizListQuerySchema = z.object({
  theme: z.enum(QUIZ_THEMES).optional(),
  q: z.string().trim().max(80).optional(),
});

const spaceTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('personal') }).strict(),
  z.object({ kind: z.literal('team'), slug: slugSchema }).strict(),
]);

export const generatorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('callouts'), mapSlug: mapSlugSchema }).strict(),
  z.object({ kind: z.literal('economy') }).strict(),
  z.object({ kind: z.literal('equipment') }).strict(),
  z.object({ kind: z.literal('rules') }).strict(),
  z
    .object({
      kind: z.literal('lineups'),
      scope: spaceTargetSchema,
      mapSlug: mapSlugSchema.optional(),
    })
    .strict(),
]);
export type GeneratorInput = z.infer<typeof generatorSchema>;

export const startAttemptSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('QUIZ'), quizId: idSchema }).strict(),
  z
    .object({
      mode: z.literal('GENERATED'),
      generator: generatorSchema,
      difficulty: z.enum(QUIZ_DIFFICULTIES).default('MEDIUM'),
      count: z
        .number()
        .int()
        .min(QUIZ_LIMITS.generated.min)
        .max(QUIZ_LIMITS.generated.max)
        .default(QUIZ_LIMITS.generated.default),
    })
    .strict(),
  z.object({ mode: z.literal('REVIEW') }).strict(),
]);
export type StartAttemptInput = z.infer<typeof startAttemptSchema>;

/** Réponse de l'utilisateur, selon le type de la question. */
export const answerContentSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('SINGLE'), choice: keySchema }).strict(),
  z
    .object({
      type: z.literal('MULTIPLE'),
      choices: z.array(keySchema).max(QUIZ_LIMITS.choices.max),
    })
    .strict(),
  z
    .object({
      type: z.literal('MAP_POINT'),
      x: coordinate,
      y: coordinate,
      floor: z.enum(MAP_FLOORS).default('MAIN'),
    })
    .strict(),
  z.object({ type: z.literal('CALLOUT'), choice: keySchema }).strict(),
  z
    .object({
      type: z.literal('MATCHING'),
      pairs: z
        .array(z.object({ left: keySchema, right: keySchema }).strict())
        .max(QUIZ_LIMITS.pairs.max),
    })
    .strict(),
  z.object({ type: z.literal('NUMERIC'), value: z.number().finite() }).strict(),
  z.object({ type: z.literal('FREE_TEXT'), text: safeText(1, 120) }).strict(),
  z.object({ type: z.literal('BUY'), items: z.array(itemIdSchema).max(16) }).strict(),
]);
export type AnswerContent = z.infer<typeof answerContentSchema>;

export const submitAnswerSchema = z
  .object({
    position: z.number().int().min(0).max(QUIZ_LIMITS.questions),
    answer: answerContentSchema,
  })
  .strict();
export type SubmitAnswerInput = z.infer<typeof submitAnswerSchema>;

export const attemptListQuerySchema = z.object({
  theme: z.enum(QUIZ_THEMES).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});

// ─────────────────────────────────────────────────────────────────────────────
// Vue d'une question (envoyée avant la réponse) et préparation
// ─────────────────────────────────────────────────────────────────────────────

export interface BuyItemView {
  id: string;
  name: { fr: string; en: string };
  category: ItemCategory;
  slot: string;
  price: number;
  sides: ('T' | 'CT')[];
}

export type QuestionView =
  | { type: 'SINGLE' | 'MULTIPLE'; choices: { id: string; label: string }[] }
  | {
      type: 'MAP_POINT';
      mapSlug: string;
      floor: 'MAIN' | 'LOWER';
      marker: { x: number; y: number } | null;
    }
  | {
      type: 'CALLOUT';
      mapSlug: string;
      floor: 'MAIN' | 'LOWER';
      marker: { x: number; y: number };
      choices: { id: string; label: string }[];
    }
  | {
      type: 'MATCHING';
      left: { id: string; label: string }[];
      right: { id: string; label: string }[];
    }
  | { type: 'NUMERIC'; unit: string | null }
  | { type: 'FREE_TEXT' }
  | {
      type: 'BUY';
      side: 'T' | 'CT';
      budget: number;
      constraint: BuyConstraint;
      ruleSetVersion: number;
      items: BuyItemView[];
      limits: { grenadesTotal: number; perType: number; flashbang: number };
      defaultSecondary: string | null;
    };

/** Générateur pseudo-aléatoire déterministe (mulberry32) : tests reproductibles. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other] as T, copy[index] as T];
  }
  return copy;
}

/**
 * Prépare une question pour une tentative : ordre des propositions mélangé,
 * colonne de droite des associations mélangée avec des identifiants distincts
 * de ceux de la gauche (sinon la correspondance se lirait dans les identifiants).
 */
export function prepareQuestion(
  content: QuestionContent,
  random: () => number,
): { content: QuestionContent; view: QuestionView } {
  switch (content.type) {
    case 'SINGLE':
    case 'MULTIPLE': {
      const choices = shuffled(content.choices, random);
      return { content: { ...content, choices }, view: { type: content.type, choices } };
    }
    case 'CALLOUT': {
      const choices = shuffled(content.choices, random);
      return {
        content: { ...content, choices },
        view: {
          type: 'CALLOUT',
          mapSlug: content.mapSlug,
          floor: content.floor,
          marker: content.marker,
          choices,
        },
      };
    }
    case 'MAP_POINT':
      return {
        content,
        view: {
          type: 'MAP_POINT',
          mapSlug: content.mapSlug,
          floor: content.floor,
          marker: content.marker,
        },
      };
    case 'MATCHING': {
      const keys = shuffled(
        content.pairs.map((_, index) => `r${index + 1}`),
        random,
      );
      const pairs = content.pairs.map((pair, index) => ({ ...pair, rightKey: keys[index] }));
      const left = shuffled(pairs, random).map((pair) => ({ id: pair.id, label: pair.left }));
      const right = shuffled(pairs, random).map((pair) => ({
        id: pair.rightKey ?? '',
        label: pair.right,
      }));
      return { content: { ...content, pairs }, view: { type: 'MATCHING', left, right } };
    }
    case 'NUMERIC':
      return { content, view: { type: 'NUMERIC', unit: content.unit } };
    case 'FREE_TEXT':
      return { content, view: { type: 'FREE_TEXT' } };
    case 'BUY':
      return { content, view: buyView(content) };
  }
}

export function buyView(content: QuestionContentOf<'BUY'>): QuestionView {
  return {
    type: 'BUY',
    side: content.side,
    budget: content.budget,
    constraint: content.constraint,
    ruleSetVersion: content.ruleSetVersion,
    items: content.rules.items.map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      slot: item.slot,
      price: item.price,
      sides: [...item.sides],
    })),
    limits: {
      grenadesTotal: content.rules.grenades.total,
      perType: content.rules.grenades.perType,
      flashbang: content.rules.grenades.flashbang,
    },
    defaultSecondary: content.rules.defaults[content.side].secondary,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Notation
// ─────────────────────────────────────────────────────────────────────────────

/** Comparaison des réponses libres : casse, accents, ponctuation et espaces ignorés. */
export function normalizeFreeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0] ?? 0;
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = previous[j] ?? 0;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      previous[j] = Math.min(above + 1, (previous[j - 1] ?? 0) + 1, diagonal + cost);
      diagonal = above;
    }
  }
  return previous[b.length] ?? 0;
}

/** Une faute de frappe tolérée pour les réponses attendues d'au moins 6 caractères. */
export function freeTextMatches(answer: string, accepted: readonly string[]): boolean {
  const given = normalizeFreeText(answer);
  if (!given) return false;
  return accepted.some((candidate) => {
    const expected = normalizeFreeText(candidate);
    if (given === expected) return true;
    return expected.length >= 6 && levenshtein(given, expected) <= 1;
  });
}

export interface BuyEvaluation {
  ok: boolean;
  spent: number;
  remaining: number;
  loadout: Loadout;
  /** Premier achat refusé (budget, camp, limites…). */
  issue: { item: string; issue: PurchaseIssue } | null;
  /** Exigences non satisfaites. */
  missing: ('primary' | 'armor' | 'kit' | 'grenades' | 'remaining')[];
}

const ARMOR_RANK: Record<(typeof ARMOR_LEVELS)[number], number> = { none: 0, kevlar: 1, helmet: 2 };

/** Vérifie un achat avec le moteur économique, puis la contrainte sur l'inventaire final. */
export function evaluateBuy(
  rules: EconomyRules,
  side: 'T' | 'CT',
  budget: number,
  constraint: BuyConstraint,
  items: readonly string[],
): BuyEvaluation {
  const player = { id: 'p1', money: budget, loadout: emptyLoadout(rules, side) };
  const result = simulateBuy(
    rules,
    side,
    [player],
    items.map((item) => ({ playerId: 'p1', item })),
  );
  const refused = result.lines.find((line) => !line.ok);
  const final = result.players[0];
  const loadout = final?.loadout ?? player.loadout;
  const remaining = final?.remaining ?? budget;
  const missing: BuyEvaluation['missing'] = [];
  const index = new Map(rules.items.map((item) => [item.id, item]));
  if (constraint.primaryCategories?.length) {
    const primary = loadout.primary ? index.get(loadout.primary) : undefined;
    if (!primary || !constraint.primaryCategories.includes(primary.category)) {
      missing.push('primary');
    }
  }
  if (constraint.armor && ARMOR_RANK[loadout.armor] < ARMOR_RANK[constraint.armor]) {
    missing.push('armor');
  }
  if (constraint.kit && !loadout.kit) missing.push('kit');
  if (
    constraint.grenades?.some(
      (wanted) => loadout.grenades.filter((id) => id === wanted.item).length < wanted.count,
    )
  ) {
    missing.push('grenades');
  }
  if (constraint.minRemaining !== undefined && remaining < constraint.minRemaining) {
    missing.push('remaining');
  }
  return {
    ok: !refused && missing.length === 0,
    spent: result.spent,
    remaining,
    loadout,
    issue: refused?.issue ? { item: refused.purchase.item, issue: refused.issue } : null,
    missing,
  };
}

export interface Grade {
  correct: boolean;
  /** Part du point obtenue (0 à 1). */
  score: number;
  /** Détail utile à l'affichage de la correction. */
  detail?: { buy?: BuyEvaluation; pairs?: { left: string; right: string; correct: boolean }[] };
}

/** Note une réponse. Une réponse d'un autre type que la question vaut 0. */
export function gradeAnswer(content: QuestionContent, answer: AnswerContent): Grade {
  if (answer.type !== content.type) return { correct: false, score: 0 };
  switch (content.type) {
    case 'SINGLE':
    case 'CALLOUT': {
      const choice = (answer as { choice: string }).choice;
      const correct = choice === content.correct;
      return { correct, score: correct ? 1 : 0 };
    }
    case 'MULTIPLE': {
      const given = new Set((answer as { choices: string[] }).choices);
      const correct =
        given.size === content.correct.length && content.correct.every((id) => given.has(id));
      return { correct, score: correct ? 1 : 0 };
    }
    case 'MAP_POINT': {
      const point = answer as { x: number; y: number; floor: 'MAIN' | 'LOWER' };
      const correct =
        point.floor === content.floor &&
        content.zones.some((zone) => Math.hypot(point.x - zone.x, point.y - zone.y) <= zone.radius);
      return { correct, score: correct ? 1 : 0 };
    }
    case 'MATCHING': {
      const given = new Map(
        (answer as { pairs: { left: string; right: string }[] }).pairs.map((pair) => [
          pair.left,
          pair.right,
        ]),
      );
      const pairs = content.pairs.map((pair) => {
        const right = given.get(pair.id) ?? '';
        return { left: pair.id, right, correct: right !== '' && right === pair.rightKey };
      });
      const good = pairs.filter((pair) => pair.correct).length;
      const score = content.pairs.length ? good / content.pairs.length : 0;
      return { correct: good === content.pairs.length, score, detail: { pairs } };
    }
    case 'NUMERIC': {
      const value = (answer as { value: number }).value;
      const correct = Math.abs(value - content.value) <= content.tolerance;
      return { correct, score: correct ? 1 : 0 };
    }
    case 'FREE_TEXT': {
      const correct = freeTextMatches((answer as { text: string }).text, content.accepted);
      return { correct, score: correct ? 1 : 0 };
    }
    case 'BUY': {
      const buy = evaluateBuy(
        content.rules,
        content.side,
        content.budget,
        content.constraint,
        (answer as { items: string[] }).items,
      );
      return { correct: buy.ok, score: buy.ok ? 1 : 0, detail: { buy } };
    }
  }
}

/**
 * Solution montrée après la réponse (sans le référentiel complet d'une
 * simulation d'achat, déjà présent dans la vue).
 */
export function solutionOf(content: QuestionContent): unknown {
  switch (content.type) {
    case 'SINGLE':
    case 'CALLOUT':
      return { correct: content.correct };
    case 'MULTIPLE':
      return { correct: content.correct };
    case 'MAP_POINT':
      return { zones: content.zones };
    case 'MATCHING':
      return { pairs: content.pairs.map((pair) => ({ left: pair.id, right: pair.rightKey })) };
    case 'NUMERIC':
      return { value: content.value, tolerance: content.tolerance };
    case 'FREE_TEXT':
      return { accepted: content.accepted };
    case 'BUY':
      return { example: content.example };
  }
}
