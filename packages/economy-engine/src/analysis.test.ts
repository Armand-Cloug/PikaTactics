import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THRESHOLDS,
  classifyBuy,
  estimateOpponent,
  forecast,
  type OpponentInput,
} from './analysis';
import { FIXTURE_RULES as rules } from './fixture';
import { emptyLoadout, simulateBuy, type Purchase } from './purchase';

const players = (money: number, side: 'T' | 'CT' = 'T') =>
  ['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => ({ id, money, loadout: emptyLoadout(rules, side) }));

const each = (items: string[]): Purchase[] =>
  ['p1', 'p2', 'p3', 'p4', 'p5'].flatMap((playerId) => items.map((item) => ({ playerId, item })));

describe('catégories d’achat', () => {
  it('pistol au premier round de chaque mi-temps', () => {
    const buy = simulateBuy(rules, 'T', players(800), each(['item_kevlar']));
    expect(classifyBuy(rules, 1, buy, DEFAULT_THRESHOLDS).category).toBe('pistol');
    expect(classifyBuy(rules, 13, buy, DEFAULT_THRESHOLDS).category).toBe('pistol');
  });

  it('eco, half, force, full', () => {
    const eco = simulateBuy(rules, 'T', players(2000), []);
    expect(classifyBuy(rules, 2, eco, DEFAULT_THRESHOLDS).category).toBe('eco');
    const half = simulateBuy(rules, 'T', players(3500), each(['weapon_mac10', 'item_kevlar']));
    expect(classifyBuy(rules, 2, half, DEFAULT_THRESHOLDS)).toMatchObject({
      category: 'half',
      averageValue: 1900,
      averageRemaining: 1800,
    });
    const force = simulateBuy(rules, 'T', players(2500), each(['weapon_galilar', 'item_kevlar']));
    expect(classifyBuy(rules, 2, force, DEFAULT_THRESHOLDS)).toMatchObject({
      category: 'force',
      averageRemaining: 50,
    });
    const full = simulateBuy(
      rules,
      'T',
      players(5000),
      each(['weapon_ak47', 'item_assaultsuit', 'weapon_smokegrenade', 'weapon_flashbang']),
    );
    expect(classifyBuy(rules, 3, full, DEFAULT_THRESHOLDS).category).toBe('full');
  });

  it('anti-eco seulement si l’adversaire est estimé en eco', () => {
    const buy = simulateBuy(rules, 'CT', players(3000, 'CT'), each(['weapon_mp9', 'item_kevlar']));
    expect(classifyBuy(rules, 2, buy, DEFAULT_THRESHOLDS, 1500).category).toBe('anti-eco');
    expect(classifyBuy(rules, 2, buy, DEFAULT_THRESHOLDS, 3000).category).not.toBe('anti-eco');
    expect(classifyBuy(rules, 2, buy, DEFAULT_THRESHOLDS, null).category).not.toBe('anti-eco');
  });
});

describe('prévisions multi-rounds', () => {
  const result = forecast(
    rules,
    { round: 2, side: 'T', lossCounter: 2, money: [0, 0, 0, 0, 0] },
    { horizon: 3, plantOnLoss: false, fullBuyCost: 4000 },
  );

  it('défaites successives : argent minimum garanti', () => {
    const losses = result.paths[0];
    expect(losses?.outcomes).toEqual(['L', 'L', 'L']);
    expect(losses?.steps.map((step) => step.perPlayer[0])).toEqual([2400, 5300, 8700]);
    expect(losses?.steps.map((step) => step.canFullBuy)).toEqual([0, 5, 5]);
    expect(losses?.steps[0]).toMatchObject({ round: 3, team: 12000 });
  });

  it('victoire puis défaites : prime de victoire minimale, compteur réduit', () => {
    const winThenLoss = result.paths[1];
    expect(winThenLoss?.outcomes).toEqual(['W', 'L', 'L']);
    expect(winThenLoss?.steps.map((step) => step.perPlayer[0])).toEqual([3250, 5150, 7550]);
  });

  it('hypothèses explicites', () => {
    expect(result.assumptions).toEqual([
      'NO_KILL_REWARDS',
      'NO_SAVED_EQUIPMENT',
      'NO_SPENDING_BETWEEN',
      'MIN_WIN_REWARD',
      'NO_PLANT',
    ]);
    const planted = forecast(
      rules,
      { round: 2, side: 'T', lossCounter: 2, money: [0, 0, 0, 0, 0] },
      { horizon: 1, plantOnLoss: true, fullBuyCost: 4000 },
    );
    expect(planted.paths[0]?.steps[0]?.perPlayer[0]).toBe(3000);
    expect(planted.assumptions).toContain('PLANT_ON_LOSS');
  });

  it('traverse la mi-temps', () => {
    const half = forecast(
      rules,
      { round: 11, side: 'CT', lossCounter: 3, money: [500, 500, 500, 500, 500] },
      { horizon: 3, plantOnLoss: false, fullBuyCost: 4000 },
    );
    const steps = half.paths[0]?.steps ?? [];
    expect(steps.map((step) => step.round)).toEqual([12, 13, 14]);
    expect(steps[1]).toMatchObject({ side: 'T', reset: 'halftime', team: 4000 });
    expect(steps[2]?.perPlayer[0]).toBe(800 + 1900);
  });
});

describe('estimation adverse', () => {
  const base: OpponentInput = {
    enabled: true,
    fromHalfStart: true,
    firstRound: 1,
    observations: [],
    notes: '',
  };

  it('début de mi-temps sans observation : argent connu', () => {
    const estimate = estimateOpponent(
      rules,
      { ...base, firstRound: 13 },
      'T',
      DEFAULT_THRESHOLDS,
      4000,
    );
    expect(estimate.team).toEqual({ min: 4000, likely: 4000, max: 4000 });
    expect(estimate.confidence).toBe('high');
    expect(estimate.unknowns).not.toContain('MONEY_BEFORE_OBSERVATION');
  });

  it('fourchette après un round observé, jamais une valeur exacte', () => {
    const estimate = estimateOpponent(
      rules,
      {
        ...base,
        observations: [
          {
            won: false,
            reason: 'elimination',
            bombPlanted: false,
            kills: 2,
            survivors: 0,
            buy: 'eco',
          },
        ],
      },
      'CT',
      DEFAULT_THRESHOLDS,
      4000,
    );
    // Dépense eco 0–1000/joueur, loss bonus 1900, 2 kills entre 100 et 900.
    expect(estimate.team).toEqual({ min: 9700, likely: 11600, max: 15300 });
    expect(estimate.perPlayer).toEqual({ min: 1940, likely: 2320, max: 3060 });
    expect(estimate.lossCounter).toEqual({ min: 2, max: 2 });
    expect(estimate.nextLossBonus).toEqual({ min: 2400, max: 2400 });
    expect(estimate.capacity).toBe('force');
    expect(estimate.confidence).toBe('medium');
    expect(estimate.round).toBe(2);
    expect(estimate.assumptions).toContain('KILL_AWARD_RANGE');
    expect(estimate.unknowns).toEqual(['INDIVIDUAL_MONEY', 'KILL_WEAPONS', 'SAVED_WEAPONS']);
  });

  it('historique incomplet : confiance faible et inconnues déclarées', () => {
    const estimate = estimateOpponent(
      rules,
      {
        ...base,
        fromHalfStart: false,
        firstRound: 5,
        observations: [
          {
            won: true,
            reason: 'elimination',
            bombPlanted: false,
            kills: 5,
            survivors: 3,
            buy: 'unknown',
          },
        ],
      },
      'T',
      DEFAULT_THRESHOLDS,
      4000,
    );
    expect(estimate.confidence).toBe('low');
    expect(estimate.unknowns).toContain('MONEY_BEFORE_OBSERVATION');
    expect(estimate.unknowns).toContain('UNOBSERVED_BUYS');
    expect(estimate.lossCounter).toEqual({ min: 0, max: 4 });
    expect(estimate.team.max).toBe(80000);
    expect(estimate.capacity).toBe('uncertain');
  });

  it('une mi-temps observée rend l’argent connu', () => {
    const estimate = estimateOpponent(
      rules,
      {
        ...base,
        fromHalfStart: false,
        firstRound: 12,
        observations: [
          { won: true, reason: 'bomb', bombPlanted: true, kills: 3, survivors: 2, buy: 'full' },
        ],
      },
      'T',
      DEFAULT_THRESHOLDS,
      4000,
    );
    expect(estimate.round).toBe(13);
    expect(estimate.side).toBe('CT');
    expect(estimate.team).toEqual({ min: 4000, likely: 4000, max: 4000 });
    expect(estimate.lossCounter).toEqual({ min: 1, max: 1 });
    expect(estimate.confidence).toBe('high');
  });

  it('T survivants au temps : pas de loss bonus pour eux', () => {
    const estimate = estimateOpponent(
      rules,
      {
        ...base,
        firstRound: 13,
        observations: [
          { won: false, reason: 'time', bombPlanted: false, kills: 0, survivors: 2, buy: 'eco' },
        ],
      },
      'T',
      { ...DEFAULT_THRESHOLDS, ecoMax: 0, fullMin: 1 },
      4000,
    );
    // Dépense eco bornée à 0 : 4000 + 3 × 1900.
    expect(estimate.team.min).toBe(4000 + 3 * 1900);
  });
});
