import { describe, expect, it } from 'vitest';
import { FIXTURE_RULES as rules } from './fixture';
import {
  createScenarioDocument,
  evaluateScenario,
  scenarioDocumentSchema,
  scenarioItems,
  type ScenarioDocument,
} from './scenario';

const base = () => createScenarioDocument(rules, 'T', ['Alpha', 'Bravo'], 'Proposition A');

describe('document de scénario', () => {
  it('le scénario initial est valide', () => {
    const document = base();
    expect(scenarioDocumentSchema.parse(document)).toEqual(document);
    expect(document.players).toHaveLength(5);
    expect(document.players[0]).toMatchObject({ name: 'Alpha', money: 800 });
    expect(document.players[2]?.name).toBe('P3');
    expect(document.lossCounter).toBe(1);
  });

  it('exige exactement cinq joueurs', () => {
    const document = base();
    expect(
      scenarioDocumentSchema.safeParse({ ...document, players: document.players.slice(0, 4) })
        .success,
    ).toBe(false);
  });

  it('refuse un achat pour un joueur inconnu', () => {
    const document: ScenarioDocument = {
      ...base(),
      proposals: [{ id: 'a', name: 'A', purchases: [{ playerId: 'p9', item: 'weapon_p250' }] }],
    };
    expect(scenarioDocumentSchema.safeParse(document).success).toBe(false);
  });

  it('refuse une proposition active inconnue', () => {
    expect(scenarioDocumentSchema.safeParse({ ...base(), activeProposal: 'z' }).success).toBe(
      false,
    );
  });

  it('liste les objets cités', () => {
    const document: ScenarioDocument = {
      ...base(),
      proposals: [{ id: 'a', name: 'A', purchases: [{ playerId: 'p1', item: 'weapon_deagle' }] }],
    };
    expect([...scenarioItems(document)].sort()).toEqual(['weapon_deagle', 'weapon_glock']);
  });
});

describe('évaluation des propositions', () => {
  const ids = ['p1', 'p2', 'p3', 'p4', 'p5'];
  const document: ScenarioDocument = {
    ...base(),
    proposals: [
      {
        id: 'a',
        name: 'Gilets',
        purchases: ids.map((playerId) => ({ playerId, item: 'item_kevlar' })),
      },
      {
        id: 'b',
        name: 'Deagle + gilet',
        purchases: ids.flatMap((playerId) => [
          { playerId, item: 'weapon_deagle' },
          { playerId, item: 'item_kevlar' },
        ]),
      },
    ],
  };

  it('compare dépenses, budget restant et achats impossibles', () => {
    const evaluation = evaluateScenario(rules, document);
    const [a, b] = evaluation.proposals;
    expect(a).toMatchObject({ id: 'a', rejected: 0 });
    expect(a?.buy).toMatchObject({ spent: 3250, remaining: 750 });
    expect(a?.classification.category).toBe('pistol');
    expect(b).toMatchObject({ id: 'b', rejected: 5 });
    expect(b?.buy).toMatchObject({ spent: 3500, remaining: 500 });
    expect(a?.forecast.paths).toHaveLength(3);
    expect(a?.forecast.paths[0]?.steps[0]?.perPlayer[0]).toBe(150 + 1900);
    expect(evaluation.opponent).toBeNull();
  });

  it('estime l’adversaire quand c’est demandé', () => {
    const evaluation = evaluateScenario(rules, {
      ...document,
      opponent: { ...document.opponent, enabled: true },
    });
    expect(evaluation.opponent).toMatchObject({
      side: 'CT',
      round: 1,
      team: { min: 4000, likely: 4000, max: 4000 },
      confidence: 'high',
    });
  });
});
