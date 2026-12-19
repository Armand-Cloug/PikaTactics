import { z } from 'zod';
import type { BuyResult } from './purchase';
import {
  WIN_REASONS,
  isPistolRound,
  lossBonusFor,
  nextLossCounter,
  resolveRound,
  roundPhase,
  switchesSideAt,
  type RoundEndReason,
  type TeamRoundState,
} from './round';
import { emptyLoadout } from './purchase';
import type { EconomyRules, EconomySide } from './rules';

export const BUY_CATEGORIES = ['pistol', 'eco', 'half', 'force', 'full', 'anti-eco'] as const;
export type BuyCategory = (typeof BUY_CATEGORIES)[number];

/**
 * Seuils de classement (convention de l'outil, modifiables par l'équipe) :
 * valeur moyenne de l'équipement par joueur et argent moyen restant.
 */
export const buyThresholdsSchema = z
  .object({
    ecoMax: z.number().int().min(0).max(20_000),
    fullMin: z.number().int().min(0).max(20_000),
    forceRemainingMax: z.number().int().min(0).max(20_000),
    /** Argent maximal par joueur adverse sous lequel l'adversaire est considéré en eco. */
    opponentEcoMax: z.number().int().min(0).max(20_000),
  })
  .strict()
  .refine((value) => value.ecoMax < value.fullMin, 'Seuils incohérents');
export type BuyThresholds = z.infer<typeof buyThresholdsSchema>;

export const DEFAULT_THRESHOLDS: BuyThresholds = {
  ecoMax: 1000,
  fullMin: 4000,
  forceRemainingMax: 1000,
  opponentEcoMax: 2000,
};

export interface BuyClassification {
  category: BuyCategory;
  averageValue: number;
  averageRemaining: number;
}

/** Classe un achat d'équipe ; « anti-eco » seulement si l'adversaire est estimé en eco. */
export function classifyBuy(
  rules: EconomyRules,
  round: number,
  buy: BuyResult,
  thresholds: BuyThresholds,
  opponentMaxPerPlayer?: number | null,
): BuyClassification {
  const count = Math.max(1, buy.players.length);
  const averageValue = Math.round(buy.equipmentValue / count);
  const averageRemaining = Math.round(buy.remaining / count);
  let category: BuyCategory;
  if (isPistolRound(rules, round)) category = 'pistol';
  else if (
    opponentMaxPerPlayer !== undefined &&
    opponentMaxPerPlayer !== null &&
    opponentMaxPerPlayer < thresholds.opponentEcoMax &&
    averageValue >= thresholds.ecoMax
  )
    category = 'anti-eco';
  else if (averageValue >= thresholds.fullMin) category = 'full';
  else if (averageValue < thresholds.ecoMax) category = 'eco';
  else if (averageRemaining <= thresholds.forceRemainingMax) category = 'force';
  else category = 'half';
  return { category, averageValue, averageRemaining };
}

/** Prime de victoire la plus faible du camp (prévision prudente). */
function minimumWinReason(rules: EconomyRules, side: EconomySide): RoundEndReason {
  const reward = (reason: RoundEndReason) =>
    ({
      elimination: rules.rewards.winElimination,
      bomb: rules.rewards.winBombExploded,
      defuse: rules.rewards.winDefuse,
      time: rules.rewards.winTime,
    })[reason];
  return [...WIN_REASONS[side]].sort((a, b) => reward(a) - reward(b))[0] ?? 'elimination';
}

export const FORECAST_ASSUMPTIONS = [
  'NO_KILL_REWARDS',
  'NO_SAVED_EQUIPMENT',
  'NO_SPENDING_BETWEEN',
  'MIN_WIN_REWARD',
  'PLANT_ON_LOSS',
  'NO_PLANT',
] as const;
export type ForecastAssumption = (typeof FORECAST_ASSUMPTIONS)[number];

export interface ForecastStep {
  round: number;
  side: EconomySide;
  perPlayer: number[];
  team: number;
  /** Joueurs pouvant dépenser `fullBuyCost`. */
  canFullBuy: number;
  reset: 'none' | 'halftime' | 'overtime';
}

export interface ForecastPath {
  outcomes: ('W' | 'L')[];
  steps: ForecastStep[];
}

export interface ForecastResult {
  paths: ForecastPath[];
  assumptions: ForecastAssumption[];
}

/**
 * Argent **minimum garanti** au début des prochains rounds, après l'achat du
 * round courant : défaites successives, victoire puis défaites, victoires
 * successives. Hypothèses prudentes et explicites (aucun kill, aucun
 * équipement conservé, aucune dépense entre-temps, plus petite prime de
 * victoire du camp).
 */
export function forecast(
  rules: EconomyRules,
  start: { round: number; side: EconomySide; lossCounter: number; money: number[] },
  options: { horizon: number; plantOnLoss: boolean; fullBuyCost: number },
): ForecastResult {
  const horizon = Math.min(Math.max(options.horizon, 1), 5);
  const patterns: ('W' | 'L')[][] = [
    Array.from({ length: horizon }, () => 'L' as const),
    Array.from({ length: horizon }, (_, index) => (index === 0 ? 'W' : 'L') as 'W' | 'L'),
    Array.from({ length: horizon }, () => 'W' as const),
  ];
  const paths = patterns.map((outcomes): ForecastPath => {
    let state: TeamRoundState = {
      round: start.round,
      side: start.side,
      lossCounter: start.lossCounter,
      players: start.money.map((money, index) => ({
        id: `p${index}`,
        money,
        loadout: emptyLoadout(rules, start.side),
      })),
    };
    const steps: ForecastStep[] = [];
    for (const outcome of outcomes) {
      const won = outcome === 'W';
      const winner = won ? state.side : state.side === 'T' ? 'CT' : 'T';
      const plant = !won && state.side === 'T' && options.plantOnLoss;
      const transition = resolveRound(
        rules,
        state,
        {
          winner,
          reason: won ? minimumWinReason(rules, state.side) : plant ? 'defuse' : 'elimination',
          bombPlanted: plant,
        },
        {},
      );
      state = transition.next;
      const perPlayer = state.players.map((player) => player.money);
      steps.push({
        round: state.round,
        side: state.side,
        perPlayer,
        team: perPlayer.reduce((sum, value) => sum + value, 0),
        canFullBuy: perPlayer.filter((value) => value >= options.fullBuyCost).length,
        reset: transition.reset,
      });
    }
    return { outcomes, steps };
  });
  return {
    paths,
    assumptions: [
      'NO_KILL_REWARDS',
      'NO_SAVED_EQUIPMENT',
      'NO_SPENDING_BETWEEN',
      'MIN_WIN_REWARD',
      start.side === 'T' && options.plantOnLoss ? 'PLANT_ON_LOSS' : 'NO_PLANT',
    ],
  };
}

/* ------------------------------------------------------------------------ */
/* Estimation de l'économie adverse                                         */
/* ------------------------------------------------------------------------ */

export const OBSERVED_BUYS = ['unknown', 'eco', 'half', 'force', 'full'] as const;
export type ObservedBuy = (typeof OBSERVED_BUYS)[number];

export const opponentObservationSchema = z
  .object({
    /** L'adversaire a gagné le round. */
    won: z.boolean(),
    reason: z.enum(['elimination', 'bomb', 'defuse', 'time']),
    bombPlanted: z.boolean(),
    /** Kills réalisés par l'adversaire. */
    kills: z.number().int().min(0).max(5),
    /** Joueurs adverses vivants à la fin du round. */
    survivors: z.number().int().min(0).max(5),
    buy: z.enum(OBSERVED_BUYS),
  })
  .strict();
export type OpponentObservation = z.infer<typeof opponentObservationSchema>;

export const opponentInputSchema = z
  .object({
    enabled: z.boolean(),
    /** Les observations commencent au premier round d'une mi-temps (argent connu). */
    fromHalfStart: z.boolean(),
    /** Premier round observé. */
    firstRound: z.number().int().min(1).max(60),
    observations: z.array(opponentObservationSchema).max(30),
    notes: z.string().max(500),
  })
  .strict();
export type OpponentInput = z.infer<typeof opponentInputSchema>;

export interface Range {
  min: number;
  likely: number;
  max: number;
}

export const OPPONENT_ASSUMPTIONS = [
  'SPEND_FROM_OBSERVED_BUY',
  'KILL_AWARD_RANGE',
  'SAVED_EQUIPMENT_IGNORED',
  'EVEN_DISTRIBUTION',
] as const;
export const OPPONENT_UNKNOWNS = [
  'MONEY_BEFORE_OBSERVATION',
  'UNOBSERVED_BUYS',
  'INDIVIDUAL_MONEY',
  'KILL_WEAPONS',
  'SAVED_WEAPONS',
] as const;

export interface OpponentEstimate {
  round: number;
  side: EconomySide;
  team: Range;
  perPlayer: Range;
  lossCounter: { min: number; max: number };
  /** Loss bonus par joueur s'ils perdent le prochain round. */
  nextLossBonus: { min: number; max: number };
  /** Capacité d'achat probable : full buy possible, force, eco, ou indéterminée. */
  capacity: 'full' | 'force' | 'eco' | 'uncertain';
  confidence: 'high' | 'medium' | 'low';
  assumptions: (typeof OPPONENT_ASSUMPTIONS)[number][];
  unknowns: (typeof OPPONENT_UNKNOWNS)[number][];
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/**
 * Fourchette de l'argent adverse au début du round suivant les observations.
 * Jamais une valeur exacte présentée comme certaine : minimum, valeur
 * probable et maximum, avec hypothèses et inconnues.
 */
export function estimateOpponent(
  rules: EconomyRules,
  input: OpponentInput,
  side: EconomySide,
  thresholds: BuyThresholds,
  fullBuyCost: number,
): OpponentEstimate {
  const players = 5;
  const teamMax = rules.money.max * players;
  const weaponAwards = rules.items
    .filter((item) => item.category !== 'grenade' && item.category !== 'equipment')
    .map((item) => item.killAward);
  const awardMin = Math.min(...weaponAwards, rules.rewards.killDefault);
  const awardMax = Math.max(...weaponAwards, rules.rewards.killDefault);

  const phase = roundPhase(rules, input.firstRound);
  const knownStart = input.fromHalfStart && phase.firstOfHalf;
  const startMoney = phase.overtime ? rules.match.overtime.startMoney : rules.money.start;
  let team: Range = knownStart
    ? { min: startMoney * players, likely: startMoney * players, max: startMoney * players }
    : { min: 0, likely: Math.round(teamMax / 2), max: teamMax };
  let counter = knownStart
    ? { min: rules.lossBonus.startingLosses, max: rules.lossBonus.startingLosses }
    : { min: 0, max: rules.lossBonus.maxSteps + 1 };
  let currentSide = side;
  let round = input.firstRound;
  let unobserved = false;
  // Argent connu exactement à un moment de l'historique (début de mi-temps).
  let known = knownStart;

  const spendPerPlayer: Record<ObservedBuy, [number, number]> = {
    unknown: [0, rules.money.max],
    eco: [0, thresholds.ecoMax],
    half: [thresholds.ecoMax, thresholds.fullMin],
    force: [thresholds.ecoMax, thresholds.fullMin + 1000],
    full: [thresholds.fullMin, rules.money.max],
  };

  for (const observation of input.observations) {
    if (observation.buy === 'unknown') unobserved = true;
    const [low, high] = spendPerPlayer[observation.buy];
    const spendMin = Math.min(low * players, team.min);
    const spendMax = Math.min(high * players, team.max);
    const spendLikely = Math.min(Math.round(((low + high) / 2) * players), team.likely);
    team = {
      min: Math.max(0, team.min - spendMax),
      likely: Math.max(0, team.likely - spendLikely),
      max: Math.max(0, team.max - spendMin),
    };

    let reward: Range;
    if (observation.won) {
      const value =
        {
          elimination: rules.rewards.winElimination,
          bomb: rules.rewards.winBombExploded,
          defuse: rules.rewards.winDefuse,
          time: rules.rewards.winTime,
        }[observation.reason] * players;
      reward = { min: value, likely: value, max: value };
    } else {
      const withheld =
        currentSide === 'T' &&
        observation.reason === 'time' &&
        !observation.bombPlanted &&
        rules.behaviors.timeExpiredSurvivors === 'no-reward'
          ? observation.survivors
          : 0;
      const plant =
        currentSide === 'T' &&
        observation.bombPlanted &&
        (rules.behaviors.plantBonus === 'any-loss-after-plant' || observation.reason === 'defuse')
          ? rules.rewards.plantedLoss * players
          : 0;
      const paid = players - withheld;
      const low = lossBonusFor(rules, counter.min) * paid + plant;
      const high = lossBonusFor(rules, counter.max) * paid + plant;
      reward = { min: low, likely: Math.round((low + high) / 2), max: high };
    }
    const kills = {
      min: observation.kills * awardMin,
      likely: observation.kills * rules.rewards.killDefault,
      max: observation.kills * awardMax,
    };
    team = {
      min: clamp(team.min + reward.min + kills.min, 0, teamMax),
      likely: clamp(team.likely + reward.likely + kills.likely, 0, teamMax),
      max: clamp(team.max + reward.max + kills.max, 0, teamMax),
    };
    counter = {
      min: nextLossCounter(rules, counter.min, observation.won),
      max: nextLossCounter(rules, counter.max, observation.won),
    };
    round += 1;
    const next = roundPhase(rules, round);
    if (next.boundary !== 'none' && (next.overtime || rules.match.halftime)) {
      // Mi-temps ou prolongation : argent et compteur connus à nouveau.
      const money = next.overtime ? rules.match.overtime.startMoney : rules.money.start;
      team = { min: money * players, likely: money * players, max: money * players };
      counter = { min: rules.lossBonus.startingLosses, max: rules.lossBonus.startingLosses };
      known = true;
      unobserved = false;
    }
    if (switchesSideAt(rules, round)) currentSide = currentSide === 'T' ? 'CT' : 'T';
  }
  team = { ...team, likely: clamp(team.likely, team.min, team.max) };
  const perPlayer = {
    min: Math.floor(team.min / players),
    likely: Math.round(team.likely / players),
    max: Math.ceil(team.max / players),
  };
  // Full buy certain seulement si même le minimum le permet ; impossible si le maximum ne suffit pas.
  const capacity: OpponentEstimate['capacity'] =
    perPlayer.min >= fullBuyCost
      ? 'full'
      : perPlayer.max < fullBuyCost
        ? perPlayer.max <= thresholds.opponentEcoMax
          ? 'eco'
          : 'force'
        : 'uncertain';
  const exact = team.min === team.max;
  return {
    round,
    side: currentSide,
    team,
    perPlayer,
    lossCounter: counter,
    nextLossBonus: {
      min: lossBonusFor(rules, counter.min),
      max: lossBonusFor(rules, counter.max),
    },
    capacity,
    confidence: !known ? 'low' : unobserved || !exact ? 'medium' : 'high',
    assumptions: [
      'SPEND_FROM_OBSERVED_BUY',
      'KILL_AWARD_RANGE',
      'SAVED_EQUIPMENT_IGNORED',
      'EVEN_DISTRIBUTION',
    ],
    unknowns: [
      ...(known ? [] : (['MONEY_BEFORE_OBSERVATION'] as const)),
      ...(unobserved ? (['UNOBSERVED_BUYS'] as const) : []),
      'INDIVIDUAL_MONEY',
      'KILL_WEAPONS',
      'SAVED_WEAPONS',
    ],
  };
}
