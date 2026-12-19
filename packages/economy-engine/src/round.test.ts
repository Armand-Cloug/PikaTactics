import { describe, expect, it } from 'vitest';
import { FIXTURE_RULES as rules } from './fixture';
import { emptyLoadout, type Loadout } from './purchase';
import {
  isPistolRound,
  lossBonusFor,
  nextLossCounter,
  resolveRound,
  sideAtRound,
  type PlayerRound,
  type TeamRoundState,
} from './round';
import type { EconomyRules, EconomySide } from './rules';

const team = (
  round: number,
  side: EconomySide,
  lossCounter: number,
  money: number[] = [0, 0, 0, 0, 0],
  loadout?: Loadout,
): TeamRoundState => ({
  round,
  side,
  lossCounter,
  players: money.map((value, index) => ({
    id: `p${index + 1}`,
    money: value,
    loadout: loadout ?? emptyLoadout(rules, side),
  })),
});

const dead: PlayerRound = {
  survived: false,
  kills: [],
  teamKills: 0,
  planted: false,
  defused: false,
};
const alive: PlayerRound = { ...dead, survived: true };

describe('loss bonus', () => {
  it('progresse de 1900 à 3400 depuis le pistol (mp_starting_losses = 1)', () => {
    expect([1, 2, 3, 4, 5].map((counter) => lossBonusFor(rules, counter))).toEqual([
      1900, 2400, 2900, 3400, 3400,
    ]);
    expect(lossBonusFor(rules, 0)).toBe(1400);
  });

  it('enchaîne les défaites jusqu’au plafond', () => {
    let state = team(1, 'T', rules.lossBonus.startingLosses);
    const rewards: number[] = [];
    for (let index = 0; index < 6; index += 1) {
      const transition = resolveRound(
        rules,
        state,
        { winner: 'CT', reason: 'elimination', bombPlanted: false },
        {},
      );
      rewards.push(transition.teamReward);
      state = transition.next;
    }
    expect(rewards).toEqual([1900, 2400, 2900, 3400, 3400, 3400]);
    // 1900 + 2400 + 2900 + 3400 × 3 = 17400, plafonné.
    expect(state.players[0]?.money).toBe(16000);
  });

  it('une victoire réduit le compteur d’un cran (paramètre documenté)', () => {
    expect(nextLossCounter(rules, 5, true)).toBe(4);
    expect(nextLossCounter(rules, 2, true)).toBe(1);
    expect(nextLossCounter(rules, 0, true)).toBe(0);
    expect(nextLossCounter(rules, 5, false)).toBe(5);
  });

  it('remet le compteur à zéro si la règle est « reset »', () => {
    const resetRules: EconomyRules = {
      ...rules,
      lossBonus: { ...rules.lossBonus, onWin: 'reset' },
    };
    expect(nextLossCounter(resetRules, 4, true)).toBe(0);
    const win = resolveRound(
      resetRules,
      team(5, 'CT', 4),
      { winner: 'CT', reason: 'time', bombPlanted: false },
      {},
    );
    expect(win.next.lossCounter).toBe(0);
    const loss = resolveRound(
      resetRules,
      win.next,
      { winner: 'T', reason: 'bomb', bombPlanted: true },
      {},
    );
    expect(loss.teamReward).toBe(1400);
  });
});

describe('transitions entre rounds', () => {
  it('prime de victoire selon la raison', () => {
    const outcomes = [
      ['T', 'elimination', 3250],
      ['T', 'bomb', 3500],
      ['CT', 'defuse', 3500],
      ['CT', 'time', 3250],
    ] as const;
    for (const [side, reason, reward] of outcomes) {
      const transition = resolveRound(
        rules,
        team(3, side, 2),
        { winner: side, reason, bombPlanted: reason !== 'time' && reason !== 'elimination' },
        {},
      );
      expect(transition.teamReward).toBe(reward);
      expect(transition.won).toBe(true);
    }
  });

  it('primes de kill par arme et objectifs', () => {
    const transition = resolveRound(
      rules,
      team(4, 'CT', 1),
      { winner: 'CT', reason: 'defuse', bombPlanted: true },
      {
        p1: { ...alive, kills: [{ item: 'weapon_mp9', count: 2 }] },
        p2: { ...alive, kills: [{ item: 'weapon_awp', count: 1 }], defused: true },
        p3: { ...dead, teamKills: 1 },
      },
    );
    expect(transition.lines[0]).toMatchObject({ team: 3500, kills: 1200, objective: 0 });
    expect(transition.lines[1]).toMatchObject({ kills: 100, objective: 300 });
    expect(transition.lines[2]).toMatchObject({ objective: -300 });
    expect(transition.next.players.map((player) => player.money)).toEqual([
      4700, 3900, 3200, 3500, 3500,
    ]);
  });

  it('plafonne l’argent à 16000', () => {
    const transition = resolveRound(
      rules,
      team(6, 'T', 0, [15000, 12750, 0, 0, 0]),
      { winner: 'T', reason: 'elimination', bombPlanted: false },
      { p1: { ...alive, kills: [{ item: 'weapon_ak47', count: 3 }] } },
    );
    expect(transition.next.players[0]?.money).toBe(16000);
    expect(transition.lines[0]?.capped).toBe(true);
    expect(transition.next.players[1]?.money).toBe(16000);
    expect(transition.lines[1]?.capped).toBe(false);
  });

  it('les survivants gardent leur équipement, les morts repartent au pistolet', () => {
    const loadout: Loadout = {
      ...emptyLoadout(rules, 'T'),
      primary: 'weapon_ak47',
      armor: 'helmet',
      grenades: ['weapon_smokegrenade'],
    };
    const transition = resolveRound(
      rules,
      team(7, 'T', 0, [0, 0, 0, 0, 0], loadout),
      { winner: 'CT', reason: 'elimination', bombPlanted: false },
      { p1: alive },
    );
    expect(transition.next.players[0]?.loadout).toEqual(loadout);
    expect(transition.next.players[1]?.loadout).toEqual(emptyLoadout(rules, 'T'));
  });

  it('bonus de pose pour les T perdants', () => {
    const transition = resolveRound(
      rules,
      team(8, 'T', 1),
      { winner: 'CT', reason: 'defuse', bombPlanted: true },
      { p1: { ...dead, planted: true } },
    );
    expect(transition.teamReward).toBe(1900 + 600);
    expect(transition.lines[0]?.objective).toBe(300);
    const elimination = resolveRound(
      rules,
      team(8, 'T', 1),
      { winner: 'CT', reason: 'elimination', bombPlanted: true },
      {},
    );
    expect(elimination.teamReward).toBe(2500);
    const defuseOnly: EconomyRules = {
      ...rules,
      behaviors: { ...rules.behaviors, plantBonus: 'defuse-only' },
    };
    expect(
      resolveRound(
        defuseOnly,
        team(8, 'T', 1),
        { winner: 'CT', reason: 'elimination', bombPlanted: true },
        {},
      ).teamReward,
    ).toBe(1900);
  });

  it('T survivants au temps sans pose : aucune prime d’équipe', () => {
    const transition = resolveRound(
      rules,
      team(9, 'T', 2, [1000, 1000, 0, 0, 0]),
      { winner: 'CT', reason: 'time', bombPlanted: false },
      { p1: alive },
    );
    expect(transition.lines[0]).toMatchObject({ team: 0, withheld: true });
    expect(transition.lines[1]).toMatchObject({ team: 2400, withheld: false });
    expect(transition.next.players[0]?.money).toBe(1000);
  });

  it('jamais d’argent négatif', () => {
    const harsh: EconomyRules = { ...rules, rewards: { ...rules.rewards, killTeammate: -2000 } };
    const transition = resolveRound(
      harsh,
      team(10, 'T', 0, [100, 0, 0, 0, 0]),
      { winner: 'T', reason: 'elimination', bombPlanted: false },
      { p1: { ...alive, teamKills: 4 } },
    );
    expect(transition.next.players[0]?.money).toBe(0);
  });
});

describe('mi-temps et prolongations', () => {
  it('mi-temps : changement de camp, argent et compteur remis, équipement retiré', () => {
    const loadout: Loadout = { ...emptyLoadout(rules, 'T'), primary: 'weapon_ak47' };
    const transition = resolveRound(
      rules,
      team(12, 'T', 3, [9000, 9000, 9000, 9000, 9000], loadout),
      { winner: 'T', reason: 'bomb', bombPlanted: true },
      { p1: alive },
    );
    expect(transition.reset).toBe('halftime');
    expect(transition.next).toMatchObject({ round: 13, side: 'CT', lossCounter: 1 });
    expect(transition.next.players.every((player) => player.money === 800)).toBe(true);
    expect(transition.next.players[0]?.loadout).toEqual(emptyLoadout(rules, 'CT'));
  });

  it('prolongation : argent de prolongation, camps selon les paramètres', () => {
    const start = resolveRound(
      rules,
      team(24, 'CT', 2),
      { winner: 'CT', reason: 'time', bombPlanted: false },
      {},
    );
    expect(start.reset).toBe('overtime');
    expect(start.next.side).toBe('CT');
    expect(start.next.players[0]?.money).toBe(rules.match.overtime.startMoney);
    const half = resolveRound(
      rules,
      team(27, 'CT', 2),
      { winner: 'T', reason: 'bomb', bombPlanted: true },
      {},
    );
    expect(half.reset).toBe('overtime');
    expect(half.next.side).toBe('T');
  });

  it('camp à n’importe quel round', () => {
    const from = { round: 1, side: 'T' as const };
    expect(sideAtRound(rules, from, 12)).toBe('T');
    expect(sideAtRound(rules, from, 13)).toBe('CT');
    expect(sideAtRound(rules, from, 25)).toBe('CT');
    expect(sideAtRound(rules, from, 28)).toBe('T');
    expect(sideAtRound(rules, from, 31)).toBe('T');
    expect(sideAtRound(rules, from, 34)).toBe('CT');
    expect(sideAtRound(rules, { round: 13, side: 'CT' }, 1)).toBe('T');
  });

  it('rounds de pistolets', () => {
    expect(isPistolRound(rules, 1)).toBe(true);
    expect(isPistolRound(rules, 13)).toBe(true);
    expect(isPistolRound(rules, 2)).toBe(false);
    expect(isPistolRound(rules, 25)).toBe(false);
  });
});
