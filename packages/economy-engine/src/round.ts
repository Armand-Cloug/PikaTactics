import { z } from 'zod';
import { emptyLoadout, type Loadout } from './purchase';
import { itemIdSchema, itemIndex, otherSide, type EconomyRules, type EconomySide } from './rules';

export const ROUND_END_REASONS = ['elimination', 'bomb', 'defuse', 'time'] as const;
export type RoundEndReason = (typeof ROUND_END_REASONS)[number];

/** Raisons de victoire possibles pour chaque camp (carte à bombe). */
export const WIN_REASONS: Record<EconomySide, readonly RoundEndReason[]> = {
  T: ['elimination', 'bomb'],
  CT: ['elimination', 'defuse', 'time'],
};

export const playerRoundSchema = z
  .object({
    survived: z.boolean(),
    /** Kills par arme (primes du référentiel). */
    kills: z
      .array(z.object({ item: itemIdSchema, count: z.number().int().min(1).max(5) }).strict())
      .max(10),
    teamKills: z.number().int().min(0).max(4).default(0),
    planted: z.boolean().default(false),
    defused: z.boolean().default(false),
  })
  .strict();
export type PlayerRound = z.infer<typeof playerRoundSchema>;

export interface RoundOutcome {
  winner: EconomySide;
  reason: RoundEndReason;
  bombPlanted: boolean;
}

export interface TeamRoundState {
  /** Numéro du round joué (1 = premier pistol). */
  round: number;
  side: EconomySide;
  /** Compteur de défaites (`mp_starting_losses` au début de chaque mi-temps). */
  lossCounter: number;
  players: { id: string; money: number; loadout: Loadout }[];
}

export interface RoundMoneyLine {
  id: string;
  team: number;
  kills: number;
  objective: number;
  /** Raison d'une prime d'équipe nulle (T survivants au temps). */
  withheld: boolean;
  capped: boolean;
}

export interface RoundTransition {
  next: TeamRoundState;
  won: boolean;
  teamReward: number;
  lines: RoundMoneyLine[];
  /** Changement de camp, argent remis à zéro (mi-temps ou prolongation). */
  reset: 'none' | 'halftime' | 'overtime';
}

export type HalfBoundary = 'none' | 'halftime' | 'overtime-start' | 'overtime-halftime';

/** Phase d'un round : temps réglementaire (mi-temps) ou prolongation. */
export function roundPhase(
  rules: EconomyRules,
  round: number,
): { overtime: boolean; half: number; firstOfHalf: boolean; boundary: HalfBoundary } {
  const { maxRounds, overtime } = rules.match;
  if (round <= maxRounds) {
    const halfLength = rules.match.halftime ? maxRounds / 2 : maxRounds;
    const half = Math.ceil(round / halfLength);
    const firstOfHalf = (round - 1) % halfLength === 0;
    return {
      overtime: false,
      half,
      firstOfHalf,
      boundary: firstOfHalf && round > 1 ? 'halftime' : 'none',
    };
  }
  const halfLength = overtime.maxRounds / 2;
  const index = round - maxRounds - 1;
  const firstOfHalf = index % halfLength === 0;
  const startsPeriod = index % overtime.maxRounds === 0;
  return {
    overtime: true,
    half: Math.floor(index / halfLength) + 1,
    firstOfHalf,
    boundary: !firstOfHalf ? 'none' : startsPeriod ? 'overtime-start' : 'overtime-halftime',
  };
}

/** Le round `round` commence-t-il par un changement de camp ? */
export function switchesSideAt(rules: EconomyRules, round: number): boolean {
  switch (roundPhase(rules, round).boundary) {
    case 'halftime':
      return rules.match.halftime;
    case 'overtime-start':
      return rules.match.overtime.switchAtStart;
    case 'overtime-halftime':
      return true;
    case 'none':
      return false;
  }
}

/** Camp au round `target`, connaissant le camp au round `from`. */
export function sideAtRound(
  rules: EconomyRules,
  from: { round: number; side: EconomySide },
  target: number,
): EconomySide {
  const [low, high] = from.round <= target ? [from.round, target] : [target, from.round];
  let switches = 0;
  for (let round = low + 1; round <= high; round += 1) {
    if (switchesSideAt(rules, round)) switches += 1;
  }
  return switches % 2 === 0 ? from.side : otherSide(from.side);
}

/** Round de pistolets : premier round de chaque mi-temps réglementaire. */
export function isPistolRound(rules: EconomyRules, round: number): boolean {
  const phase = roundPhase(rules, round);
  return !phase.overtime && phase.firstOfHalf;
}

/**
 * Loss bonus d'une défaite, selon le compteur **avant** le round : base +
 * palier × min(compteur, paliers max). Avec `mp_starting_losses` = 1, perdre
 * le pistol rapporte base + un palier.
 */
export function lossBonusFor(rules: EconomyRules, counter: number): number {
  const steps = Math.min(Math.max(counter, 0), rules.lossBonus.maxSteps);
  return rules.rewards.lossBase + rules.rewards.lossStep * steps;
}

/** Compteur après le round. */
export function nextLossCounter(rules: EconomyRules, counter: number, won: boolean): number {
  if (won) return rules.lossBonus.onWin === 'reset' ? 0 : Math.max(0, counter - 1);
  return Math.min(counter + 1, rules.lossBonus.maxSteps + 1);
}

function winReward(rules: EconomyRules, reason: RoundEndReason): number {
  switch (reason) {
    case 'elimination':
      return rules.rewards.winElimination;
    case 'bomb':
      return rules.rewards.winBombExploded;
    case 'defuse':
      return rules.rewards.winDefuse;
    case 'time':
      return rules.rewards.winTime;
  }
}

/** Début de mi-temps ou de prolongation : argent et compteur remis, équipement retiré. */
function resetFor(
  rules: EconomyRules,
  round: number,
): { money: number; reset: 'halftime' | 'overtime' } | null {
  const phase = roundPhase(rules, round);
  if (phase.boundary === 'none') return null;
  if (phase.overtime) return { money: rules.match.overtime.startMoney, reset: 'overtime' };
  return rules.match.halftime ? { money: rules.money.start, reset: 'halftime' } : null;
}

/**
 * Argent et équipement d'une équipe au round suivant. Les survivants gardent
 * leur équipement ; les morts repartent avec le pistolet par défaut. Primes
 * plafonnées à `money.max`.
 */
export function resolveRound(
  rules: EconomyRules,
  state: TeamRoundState,
  outcome: RoundOutcome,
  results: Record<string, PlayerRound | undefined>,
): RoundTransition {
  const items = itemIndex(rules);
  const won = outcome.winner === state.side;
  const lossBonus = lossBonusFor(rules, state.lossCounter);
  const plantBonus =
    state.side === 'T' &&
    !won &&
    outcome.bombPlanted &&
    (rules.behaviors.plantBonus === 'any-loss-after-plant' || outcome.reason === 'defuse')
      ? rules.rewards.plantedLoss
      : 0;
  const teamReward = won ? winReward(rules, outcome.reason) : lossBonus + plantBonus;
  const nextRound = state.round + 1;
  const reset = resetFor(rules, nextRound);
  const nextSide = switchesSideAt(rules, nextRound) ? otherSide(state.side) : state.side;

  const lines: RoundMoneyLine[] = [];
  const players = state.players.map((player) => {
    const result = results[player.id];
    const survived = result?.survived ?? false;
    // T encore en vie quand le temps expire sans pose : pas de prime d'équipe.
    const withheld =
      !won &&
      state.side === 'T' &&
      outcome.reason === 'time' &&
      !outcome.bombPlanted &&
      survived &&
      rules.behaviors.timeExpiredSurvivors === 'no-reward';
    const team = withheld ? 0 : teamReward;
    const kills = (result?.kills ?? []).reduce(
      (sum, kill) =>
        sum +
        Math.round(
          (items.get(kill.item)?.killAward ?? rules.rewards.killDefault) * rules.rewards.killFactor,
        ) *
          kill.count,
      0,
    );
    const objective =
      (result?.planted ? rules.rewards.bombPlanted : 0) +
      (result?.defused ? rules.rewards.bombDefused : 0) +
      (result?.teamKills ?? 0) * rules.rewards.killTeammate;
    const raw = Math.max(0, player.money + team + kills + objective + rules.money.afterRound);
    const capped = raw > rules.money.max;
    lines.push({ id: player.id, team, kills, objective, withheld, capped });
    if (reset) {
      return { id: player.id, money: reset.money, loadout: emptyLoadout(rules, nextSide) };
    }
    return {
      id: player.id,
      money: Math.min(raw, rules.money.max),
      loadout: survived ? player.loadout : emptyLoadout(rules, state.side),
    };
  });

  return {
    won,
    teamReward,
    lines,
    reset: reset?.reset ?? 'none',
    next: {
      round: nextRound,
      side: nextSide,
      lossCounter: reset
        ? rules.lossBonus.startingLosses
        : nextLossCounter(rules, state.lossCounter, won),
      players,
    },
  };
}
