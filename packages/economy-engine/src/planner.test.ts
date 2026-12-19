import { describe, expect, it } from 'vitest';
import { FIXTURE_RULES as rules } from './fixture';
import { planBuy, type PlannerPlayer } from './planner';
import { emptyLoadout, simulateBuy } from './purchase';

const player = (
  id: string,
  money: number,
  priorities: string[],
  keepMinimum = 0,
): PlannerPlayer => ({
  id,
  money,
  loadout: emptyLoadout(rules, 'T'),
  priorities,
  keepMinimum,
});

const team = (keep = 0) => [
  player(
    'p1',
    6000,
    ['weapon_ak47', 'item_assaultsuit', 'weapon_smokegrenade', 'weapon_flashbang'],
    keep,
  ),
  player('p2', 1500, ['weapon_ak47', 'item_assaultsuit']),
  player('p3', 4000, ['weapon_awp', 'item_kevlar']),
  player('p4', 0, []),
  player('p5', 0, []),
];

describe('achat automatique', () => {
  it('suit les priorités et fait dropper le plus riche', () => {
    const purchases = planBuy(rules, 'T', team(), { allowDrops: true });
    expect(purchases).toEqual([
      { playerId: 'p1', item: 'weapon_ak47' },
      { playerId: 'p3', item: 'weapon_ak47', forPlayerId: 'p2' },
      { playerId: 'p1', item: 'item_assaultsuit' },
      { playerId: 'p1', item: 'weapon_smokegrenade' },
      { playerId: 'p1', item: 'weapon_flashbang' },
      { playerId: 'p2', item: 'item_assaultsuit' },
      { playerId: 'p3', item: 'item_kevlar' },
    ]);
    const result = simulateBuy(rules, 'T', team(), purchases);
    expect(result.lines.every((line) => line.ok)).toBe(true);
    expect(result.players.map((entry) => entry.remaining)).toEqual([1800, 500, 650, 0, 0]);
  });

  it('sans drops, chacun n’achète que pour lui', () => {
    const purchases = planBuy(rules, 'T', team(), { allowDrops: false });
    expect(purchases.some((purchase) => purchase.forPlayerId)).toBe(false);
    expect(purchases).toContainEqual({ playerId: 'p2', item: 'item_assaultsuit' });
    expect(purchases).not.toContainEqual({ playerId: 'p2', item: 'weapon_ak47' });
  });

  it('respecte l’argent minimum à garder', () => {
    const purchases = planBuy(rules, 'T', team(3000), { allowDrops: true });
    const own = purchases.filter((purchase) => purchase.playerId === 'p1');
    expect(own).toEqual([
      { playerId: 'p1', item: 'weapon_ak47' },
      { playerId: 'p1', item: 'weapon_smokegrenade' },
    ]);
  });

  it('ignore les objets interdits au camp', () => {
    const purchases = planBuy(rules, 'T', [player('p1', 16000, ['weapon_m4a1', 'item_defuser'])], {
      allowDrops: true,
    });
    expect(purchases).toEqual([]);
  });

  it('est déterministe', () => {
    expect(planBuy(rules, 'T', team(), { allowDrops: true })).toEqual(
      planBuy(rules, 'T', team(), { allowDrops: true }),
    );
  });
});
