import { MAPS } from '@pika-tactics/cs2-data';
import { FIXTURE_RULES } from '@pika-tactics/economy-engine/fixture';
import {
  QUIZ_DIFFICULTIES,
  evaluateBuy,
  gradeAnswer,
  prepareQuestion,
  questionContentSchema,
  seededRandom,
} from '@pika-tactics/validation';
import { describe, expect, it } from 'vitest';
import {
  GeneratorUnavailable,
  buyQuestion,
  generateCallouts,
  generateEconomy,
  generateEquipment,
  generateLineups,
  generateRules,
  type CalloutMap,
  type GeneratedQuestion,
  type LineupInput,
} from './generators';

const RULES = { version: 3, rules: FIXTURE_RULES };

const fictional = MAPS.find((map) => map.id === 'dev-training-grounds');
if (!fictional) throw new Error('carte fictive absente');
const MAP: CalloutMap = {
  slug: fictional.id,
  name: fictional.name,
  callouts: fictional.callouts.map((callout, index) => ({
    id: callout.id,
    label: callout.label,
    x: 100 + index * 60,
    y: 200 + index * 40,
  })),
};

const LINEUPS: LineupInput[] = [1, 2, 3, 4].map((index) => ({
  id: `l${index}`,
  title: `Smoke ${index}`,
  mapSlug: MAP.slug,
  mapName: MAP.name,
  throw: { x: 100 * index, y: 900, floor: 'MAIN' },
  landing: { x: 150 * index, y: 300, floor: 'MAIN' },
}));

/** Toute question générée est valide et sa solution est jugée juste. */
function expectValid(questions: readonly GeneratedQuestion[]) {
  for (const question of questions) {
    const content = questionContentSchema.parse(question.content);
    expect(question.prompt.length).toBeGreaterThan(3);
    const prepared = prepareQuestion(content, seededRandom(7)).content;
    const answer = (() => {
      switch (prepared.type) {
        case 'SINGLE':
        case 'CALLOUT':
          return { type: prepared.type, choice: prepared.correct } as const;
        case 'MULTIPLE':
          return { type: 'MULTIPLE', choices: prepared.correct } as const;
        case 'MAP_POINT':
          return {
            type: 'MAP_POINT',
            x: prepared.zones[0]?.x ?? 0,
            y: prepared.zones[0]?.y ?? 0,
            floor: prepared.floor,
          } as const;
        case 'MATCHING':
          return {
            type: 'MATCHING',
            pairs: prepared.pairs.map((pair) => ({ left: pair.id, right: pair.rightKey ?? '' })),
          } as const;
        case 'NUMERIC':
          return { type: 'NUMERIC', value: prepared.value } as const;
        case 'FREE_TEXT':
          return { type: 'FREE_TEXT', text: prepared.accepted[0] ?? '' } as const;
        case 'BUY':
          return { type: 'BUY', items: prepared.example } as const;
      }
    })();
    expect(gradeAnswer(prepared, answer).correct, question.prompt).toBe(true);
  }
}

describe('générateurs d’exercices', () => {
  it('déterministes pour une même graine', () => {
    const first = generateEconomy(RULES, 'MEDIUM', 10, 'fr', seededRandom(42));
    const second = generateEconomy(RULES, 'MEDIUM', 10, 'fr', seededRandom(42));
    expect(second).toEqual(first);
    expect(generateEconomy(RULES, 'MEDIUM', 10, 'fr', seededRandom(43))).not.toEqual(first);
  });

  it.each(QUIZ_DIFFICULTIES)('questions valides et solvables (%s)', (difficulty) => {
    for (let seed = 1; seed <= 15; seed += 1) {
      for (const locale of ['fr', 'en'] as const) {
        expectValid(generateEconomy(RULES, difficulty, 12, locale, seededRandom(seed)));
        expectValid(generateEquipment(RULES, difficulty, 10, locale, seededRandom(seed)));
        expectValid(generateRules(RULES, difficulty, 8, locale, seededRandom(seed)));
        expectValid(generateCallouts(MAP, difficulty, 10, locale, seededRandom(seed)));
        expectValid(generateLineups(LINEUPS, difficulty, 6, locale, seededRandom(seed)));
      }
    }
  });

  it('sans doublon d’énoncé dans une même série', () => {
    const questions = generateCallouts(MAP, 'EASY', 10, 'fr', seededRandom(5));
    expect(new Set(questions.map((question) => question.prompt)).size).toBe(questions.length);
  });

  it('difficile : valeurs chiffrées à saisir ; facile : propositions', () => {
    const hard = generateRules(RULES, 'HARD', 8, 'fr', seededRandom(9));
    expect(hard.some((question) => question.content.type === 'NUMERIC')).toBe(true);
    const easy = generateEconomy(RULES, 'EASY', 10, 'fr', seededRandom(9));
    expect(easy.some((question) => question.content.type === 'SINGLE')).toBe(true);
  });

  it('achat sous contrainte : budget suffisant, contrainte vérifiée par le moteur économique', () => {
    let built = 0;
    for (let seed = 1; seed <= 60; seed += 1) {
      for (const difficulty of QUIZ_DIFFICULTIES) {
        const question = buyQuestion(RULES, difficulty, 'fr', seededRandom(seed));
        if (!question || question.content.type !== 'BUY') continue;
        built += 1;
        const { side, budget, constraint, example } = question.content;
        expect(budget).toBeLessThanOrEqual(FIXTURE_RULES.money.max);
        expect(evaluateBuy(FIXTURE_RULES, side, budget, constraint, example).ok).toBe(true);
        // Un achat vide ne satisfait jamais la contrainte.
        expect(evaluateBuy(FIXTURE_RULES, side, budget, constraint, []).ok).toBe(false);
      }
    }
    expect(built).toBeGreaterThan(100);
  });

  it('données insuffisantes : exercice indisponible plutôt qu’inventé', () => {
    const few = { ...MAP, callouts: MAP.callouts.slice(0, 3) };
    expect(() => generateCallouts(few, 'EASY', 5, 'fr', seededRandom(1))).toThrow(
      GeneratorUnavailable,
    );
    expect(() => generateLineups(LINEUPS.slice(0, 2), 'EASY', 5, 'fr', seededRandom(1))).toThrow(
      GeneratorUnavailable,
    );
  });

  it('citent la version du référentiel économique utilisé', () => {
    const questions = generateEconomy(RULES, 'EASY', 10, 'fr', seededRandom(3));
    expect(questions.every((question) => question.explanation?.includes('v3'))).toBe(true);
  });
});
