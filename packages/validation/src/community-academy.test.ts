import { FIXTURE_RULES } from '@pika-tactics/economy-engine/fixture';
import { createDefaultDocument } from '@pika-tactics/tactical-engine';
import { describe, expect, it } from 'vitest';
import {
  createQuizSchema,
  evaluateBuy,
  freeTextMatches,
  gradeAnswer,
  normalizeFreeText,
  prepareQuestion,
  questionContentSchema,
  quizQuestionInputSchema,
  seededRandom,
  solutionOf,
  startAttemptSchema,
  updateQuizSchema,
  type QuestionContent,
} from './academy';
import {
  countLinks,
  createCommunityCommentSchema,
  createPublicationSchema,
  createReportSchema,
  publicationListQuerySchema,
  publicationSnapshotSchema,
  shareTokenSchema,
} from './community';

const ID = 'ckz0000000000000000000001';

function content(value: unknown): QuestionContent {
  return questionContentSchema.parse(value);
}

describe('Academy : questions', () => {
  it('refuse une bonne réponse absente des propositions', () => {
    const result = questionContentSchema.safeParse({
      type: 'SINGLE',
      choices: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      correct: 'c',
    });
    expect(result.success).toBe(false);
  });

  it('refuse les propositions en double et les bonnes réponses répétées', () => {
    expect(
      questionContentSchema.safeParse({
        type: 'SINGLE',
        choices: [
          { id: 'a', label: 'A' },
          { id: 'a', label: 'B' },
        ],
        correct: 'a',
      }).success,
    ).toBe(false);
    expect(
      questionContentSchema.safeParse({
        type: 'MULTIPLE',
        choices: [
          { id: 'a', label: 'A' },
          { id: 'b', label: 'B' },
        ],
        correct: ['a', 'a'],
      }).success,
    ).toBe(false);
  });

  it("réserve la simulation d'achat aux exercices générés", () => {
    const buy = {
      type: 'BUY',
      side: 'T',
      budget: 4000,
      constraint: {},
      ruleSetVersion: 1,
      rules: FIXTURE_RULES,
      example: [],
    };
    expect(questionContentSchema.safeParse(buy).success).toBe(true);
    expect(quizQuestionInputSchema.safeParse({ prompt: 'Achat ?', content: buy }).success).toBe(
      false,
    );
  });

  it('valide un quiz et ses questions', () => {
    expect(createQuizSchema.parse({ title: 'Callouts', theme: 'CALLOUTS' }).difficulty).toBe(
      'MEDIUM',
    );
    expect(updateQuizSchema.safeParse({}).success).toBe(false);
    expect(
      updateQuizSchema.safeParse({
        questions: [
          {
            prompt: 'Combien de rounds ?',
            content: { type: 'NUMERIC', value: 24 },
          },
        ],
      }).success,
    ).toBe(true);
  });

  it('borne les exercices générés', () => {
    expect(
      startAttemptSchema.safeParse({
        mode: 'GENERATED',
        generator: { kind: 'economy' },
        count: 50,
      }).success,
    ).toBe(false);
    const parsed = startAttemptSchema.parse({ mode: 'GENERATED', generator: { kind: 'rules' } });
    expect(parsed.mode === 'GENERATED' && parsed.count).toBe(10);
  });
});

describe('Academy : préparation sans solution', () => {
  it('mélange les propositions sans changer la bonne réponse', () => {
    const question = content({
      type: 'SINGLE',
      choices: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, label: id.toUpperCase() })),
      correct: 'c',
    });
    const prepared = prepareQuestion(question, seededRandom(7));
    expect(prepared.view).not.toHaveProperty('correct');
    expect(JSON.stringify(prepared.view)).not.toContain('correct');
    expect(gradeAnswer(prepared.content, { type: 'SINGLE', choice: 'c' }).correct).toBe(true);
  });

  it('ne révèle pas les associations par les identifiants', () => {
    const question = content({
      type: 'MATCHING',
      pairs: [
        { id: 'a', left: 'AK-47', right: '2700' },
        { id: 'b', left: 'M4A4', right: '2900' },
        { id: 'c', left: 'AWP', right: '4750' },
      ],
    });
    const prepared = prepareQuestion(question, seededRandom(3));
    if (prepared.view.type !== 'MATCHING' || prepared.content.type !== 'MATCHING') {
      throw new Error('type inattendu');
    }
    const leftIds = new Set(prepared.view.left.map((item) => item.id));
    expect(prepared.view.right.every((item) => !leftIds.has(item.id))).toBe(true);
    const pairs = prepared.content.pairs.map((pair) => ({
      left: pair.id,
      right: pair.rightKey ?? '',
    }));
    expect(gradeAnswer(prepared.content, { type: 'MATCHING', pairs })).toMatchObject({
      correct: true,
      score: 1,
    });
    const [first, second, third] = pairs;
    if (!first || !second || !third) throw new Error('trois paires attendues');
    const partial = gradeAnswer(prepared.content, {
      type: 'MATCHING',
      pairs: [first, { left: second.left, right: third.right }],
    });
    expect(partial.correct).toBe(false);
    expect(partial.score).toBeCloseTo(1 / 3);
  });

  it('ne montre pas les zones d’une question de carte', () => {
    const question = content({
      type: 'MAP_POINT',
      mapSlug: 'dev-training-grounds',
      zones: [{ x: 500, y: 500, radius: 40 }],
    });
    const prepared = prepareQuestion(question, seededRandom(1));
    expect(prepared.view).toEqual({
      type: 'MAP_POINT',
      mapSlug: 'dev-training-grounds',
      floor: 'MAIN',
      marker: null,
    });
    expect(solutionOf(question)).toEqual({ zones: [{ x: 500, y: 500, radius: 40 }] });
  });
});

describe('Academy : notation', () => {
  it('note une sélection multiple exacte uniquement', () => {
    const question = content({
      type: 'MULTIPLE',
      choices: ['a', 'b', 'c'].map((id) => ({ id, label: id })),
      correct: ['a', 'c'],
    });
    expect(gradeAnswer(question, { type: 'MULTIPLE', choices: ['c', 'a'] }).correct).toBe(true);
    expect(gradeAnswer(question, { type: 'MULTIPLE', choices: ['a'] }).correct).toBe(false);
    expect(gradeAnswer(question, { type: 'MULTIPLE', choices: ['a', 'b', 'c'] }).correct).toBe(
      false,
    );
  });

  it('note un clic sur la carte selon les zones et l’étage', () => {
    const question = content({
      type: 'MAP_POINT',
      mapSlug: 'dev-training-grounds',
      zones: [
        { x: 100, y: 100, radius: 30 },
        { x: 800, y: 800, radius: 30 },
      ],
    });
    expect(
      gradeAnswer(question, { type: 'MAP_POINT', x: 120, y: 110, floor: 'MAIN' }).correct,
    ).toBe(true);
    expect(
      gradeAnswer(question, { type: 'MAP_POINT', x: 790, y: 820, floor: 'MAIN' }).correct,
    ).toBe(true);
    expect(
      gradeAnswer(question, { type: 'MAP_POINT', x: 140, y: 140, floor: 'MAIN' }).correct,
    ).toBe(false);
    expect(
      gradeAnswer(question, { type: 'MAP_POINT', x: 100, y: 100, floor: 'LOWER' }).correct,
    ).toBe(false);
  });

  it('applique la tolérance numérique', () => {
    const question = content({ type: 'NUMERIC', value: 1400, tolerance: 50 });
    expect(gradeAnswer(question, { type: 'NUMERIC', value: 1450 }).correct).toBe(true);
    expect(gradeAnswer(question, { type: 'NUMERIC', value: 1451 }).correct).toBe(false);
  });

  it('compare les réponses libres sans casse, accents ni ponctuation', () => {
    expect(normalizeFreeText('  Fenêtre (Mid)! ')).toBe('fenetre mid');
    expect(freeTextMatches('fenetre mid', ['Fenêtre — Mid'])).toBe(true);
    expect(freeTextMatches('connecteur', ['Connector', 'Connecteur'])).toBe(true);
    expect(freeTextMatches('conector', ['Connector'])).toBe(true);
    expect(freeTextMatches('ct', ['CT spawn'])).toBe(false);
    expect(freeTextMatches('mid', ['Top'])).toBe(false);
  });

  it('refuse une réponse d’un autre type', () => {
    const question = content({ type: 'NUMERIC', value: 3 });
    expect(gradeAnswer(question, { type: 'FREE_TEXT', text: '3' })).toEqual({
      correct: false,
      score: 0,
    });
  });
});

describe('Academy : simulation d’achat (moteur économique)', () => {
  const constraint = {
    primaryCategories: ['rifle' as const],
    armor: 'helmet' as const,
    grenades: [{ item: 'weapon_smokegrenade', count: 1 }],
  };

  it('accepte un achat complet dans le budget', () => {
    const result = evaluateBuy(FIXTURE_RULES, 'T', 4100, constraint, [
      'weapon_ak47',
      'item_assaultsuit',
      'weapon_smokegrenade',
    ]);
    expect(result).toMatchObject({ ok: true, missing: [], issue: null });
    expect(result.remaining).toBe(4100 - result.spent);
  });

  it('signale le budget dépassé, le camp et les exigences manquantes', () => {
    expect(
      evaluateBuy(FIXTURE_RULES, 'T', 3000, constraint, ['weapon_ak47', 'item_assaultsuit']).issue
        ?.issue,
    ).toBe('INSUFFICIENT_FUNDS');
    expect(evaluateBuy(FIXTURE_RULES, 'T', 9000, constraint, ['weapon_m4a1']).issue?.issue).toBe(
      'SIDE_RESTRICTED',
    );
    expect(
      evaluateBuy(FIXTURE_RULES, 'T', 9000, constraint, ['weapon_ak47', 'item_kevlar']).missing,
    ).toEqual(['armor', 'grenades']);
    expect(
      evaluateBuy(FIXTURE_RULES, 'CT', 9000, { kit: true, minRemaining: 8000 }, [
        'item_defuser',
        'weapon_awp',
      ]).missing,
    ).toEqual(['remaining']);
  });

  it('note une question BUY avec le référentiel figé', () => {
    const question = content({
      type: 'BUY',
      side: 'T',
      budget: 4100,
      constraint,
      ruleSetVersion: 3,
      rules: FIXTURE_RULES,
      example: ['weapon_ak47', 'item_assaultsuit', 'weapon_smokegrenade'],
    });
    const prepared = prepareQuestion(question, seededRandom(1));
    expect(prepared.view).not.toHaveProperty('rules');
    expect(prepared.view).not.toHaveProperty('example');
    expect(
      gradeAnswer(question, {
        type: 'BUY',
        items: ['weapon_smokegrenade', 'weapon_ak47', 'item_assaultsuit'],
      }).correct,
    ).toBe(true);
  });
});

describe('Community : entrées', () => {
  it('exige une confirmation explicite pour publier', () => {
    const base = {
      kind: 'STRATEGY',
      sourceId: ID,
      visibility: 'PUBLIC',
      language: 'fr',
    };
    expect(createPublicationSchema.safeParse(base).success).toBe(false);
    expect(createPublicationSchema.safeParse({ ...base, confirm: false }).success).toBe(false);
    expect(createPublicationSchema.parse({ ...base, confirm: true }).allowComments).toBe(true);
  });

  it('limite les liens dans un commentaire', () => {
    expect(countLinks('voir https://a.example et www.b.example et http://c.example')).toBe(3);
    expect(
      createCommunityCommentSchema.safeParse({ body: 'https://a.example https://b.example' })
        .success,
    ).toBe(true);
    expect(
      createCommunityCommentSchema.safeParse({
        body: 'https://a.example https://b.example https://c.example',
      }).success,
    ).toBe(false);
  });

  it('valide les jetons de lien et les filtres du catalogue', () => {
    expect(shareTokenSchema.safeParse('a'.repeat(43)).success).toBe(true);
    expect(shareTokenSchema.safeParse('a'.repeat(42)).success).toBe(false);
    expect(publicationListQuerySchema.parse({}).sort).toBe('recent');
    expect(publicationListQuerySchema.safeParse({ sort: 'views' }).success).toBe(false);
  });

  it('valide un signalement', () => {
    expect(
      createReportSchema.safeParse({
        target: { type: 'COMMENT', id: ID },
        reason: 'SPAM',
      }).success,
    ).toBe(true);
    expect(
      createReportSchema.safeParse({ target: { type: 'TEAM', id: ID }, reason: 'SPAM' }).success,
    ).toBe(false);
  });

  it('valide un instantané de stratégie (document revalidé)', () => {
    const document = createDefaultDocument({ players: 'J', utility: 'U', notes: 'N' });
    const snapshot = {
      schema: 1,
      kind: 'STRATEGY',
      strategy: {
        title: 'Exécution B',
        description: null,
        mapSlug: 'dev-training-grounds',
        side: 'T',
        tags: [],
        document,
      },
    };
    expect(publicationSnapshotSchema.safeParse(snapshot).success).toBe(true);
    expect(
      publicationSnapshotSchema.safeParse({
        ...snapshot,
        strategy: { ...snapshot.strategy, document: { broken: true } },
      }).success,
    ).toBe(false);
  });
});
