import { describe, expect, it } from 'vitest';
import { FIXTURE_RULES as rules } from './fixture';
import {
  checkPurchase,
  emptyLoadout,
  equipmentValue,
  simulateBuy,
  type Loadout,
  type PlayerMoney,
} from './purchase';

const player = (
  id: string,
  money: number,
  loadout: Partial<Loadout> = {},
  side: 'T' | 'CT' = 'T',
) => ({ id, money, loadout: { ...emptyLoadout(rules, side), ...loadout } }) satisfies PlayerMoney;

describe('achats individuels', () => {
  it('refuse un achat avec un budget insuffisant', () => {
    const buyer = player('p1', 2600);
    const check = checkPurchase(rules, 'T', buyer, buyer, 'weapon_ak47');
    expect(check).toMatchObject({ ok: false, issue: 'INSUFFICIENT_FUNDS', cost: 2700 });
    expect(
      checkPurchase(rules, 'T', player('p1', 2700), player('p1', 2700), 'weapon_ak47').ok,
    ).toBe(true);
  });

  it('applique les restrictions T/CT', () => {
    const t = player('p1', 16000);
    const ct = player('p2', 16000, {}, 'CT');
    expect(checkPurchase(rules, 'T', t, t, 'weapon_m4a1').issue).toBe('SIDE_RESTRICTED');
    expect(checkPurchase(rules, 'T', t, t, 'item_defuser').issue).toBe('SIDE_RESTRICTED');
    expect(checkPurchase(rules, 'T', t, t, 'weapon_incgrenade').issue).toBe('SIDE_RESTRICTED');
    expect(checkPurchase(rules, 'CT', ct, ct, 'weapon_ak47').issue).toBe('SIDE_RESTRICTED');
    expect(checkPurchase(rules, 'CT', ct, ct, 'weapon_molotov').issue).toBe('SIDE_RESTRICTED');
    expect(checkPurchase(rules, 'CT', ct, ct, 'item_defuser').ok).toBe(true);
    expect(checkPurchase(rules, 'T', t, t, 'weapon_awp').ok).toBe(true);
  });

  it('limite les grenades par type et au total', () => {
    const twoFlashes = player('p1', 16000, { grenades: ['weapon_flashbang', 'weapon_flashbang'] });
    expect(checkPurchase(rules, 'T', twoFlashes, twoFlashes, 'weapon_flashbang').issue).toBe(
      'GRENADE_TYPE_LIMIT',
    );
    const smoke = player('p1', 16000, { grenades: ['weapon_smokegrenade'] });
    expect(checkPurchase(rules, 'T', smoke, smoke, 'weapon_smokegrenade').issue).toBe(
      'GRENADE_TYPE_LIMIT',
    );
    const full = player('p1', 16000, {
      grenades: ['weapon_flashbang', 'weapon_flashbang', 'weapon_smokegrenade', 'weapon_molotov'],
    });
    expect(checkPurchase(rules, 'T', full, full, 'weapon_hegrenade').issue).toBe(
      'GRENADE_TOTAL_LIMIT',
    );
  });

  it('tient compte de l’équipement déjà possédé', () => {
    const armored = player('p1', 5000, { armor: 'kevlar' });
    expect(checkPurchase(rules, 'T', armored, armored, 'item_kevlar').issue).toBe('ALREADY_OWNED');
    // Casque seul quand le gilet est déjà porté (paramètre documenté).
    expect(checkPurchase(rules, 'T', armored, armored, 'item_assaultsuit')).toMatchObject({
      ok: true,
      cost: rules.helmetUpgradePrice,
    });
    const helmet = player('p1', 5000, { armor: 'helmet' });
    expect(checkPurchase(rules, 'T', helmet, helmet, 'item_assaultsuit').issue).toBe(
      'ALREADY_OWNED',
    );
    const ak = player('p1', 5000, { primary: 'weapon_ak47' });
    expect(checkPurchase(rules, 'T', ak, ak, 'weapon_ak47').issue).toBe('ALREADY_OWNED');
    expect(checkPurchase(rules, 'T', ak, ak, 'weapon_awp')).toMatchObject({
      ok: true,
      replaces: 'weapon_ak47',
    });
    const kit = player('p1', 5000, { kit: true }, 'CT');
    expect(checkPurchase(rules, 'CT', kit, kit, 'item_defuser').issue).toBe('ALREADY_OWNED');
  });

  it('refuse le taser si le mode l’interdit', () => {
    const buyer = player('p1', 5000);
    expect(checkPurchase(rules, 'T', buyer, buyer, 'weapon_taser').ok).toBe(true);
    const noZeus = { ...rules, taserAllowed: false };
    expect(checkPurchase(noZeus, 'T', buyer, buyer, 'weapon_taser').issue).toBe('TASER_DISABLED');
  });

  it('signale un objet inconnu', () => {
    const buyer = player('p1', 5000);
    expect(checkPurchase(rules, 'T', buyer, buyer, 'weapon_unknown').issue).toBe('UNKNOWN_ITEM');
  });
});

describe('drops entre joueurs', () => {
  it('autorise le drop d’armes, refuse le reste', () => {
    const rich = player('p1', 10000);
    const poor = player('p2', 0);
    expect(checkPurchase(rules, 'T', rich, poor, 'weapon_ak47').ok).toBe(true);
    expect(checkPurchase(rules, 'T', rich, poor, 'weapon_deagle').ok).toBe(true);
    expect(checkPurchase(rules, 'T', rich, poor, 'item_assaultsuit').issue).toBe('NOT_DROPPABLE');
    expect(checkPurchase(rules, 'T', rich, poor, 'weapon_smokegrenade').issue).toBe(
      'NOT_DROPPABLE',
    );
  });

  it('débite l’acheteur et équipe le receveur', () => {
    const result = simulateBuy(
      rules,
      'T',
      [player('p1', 6000), player('p2', 700)],
      [{ playerId: 'p1', item: 'weapon_ak47', forPlayerId: 'p2' }],
    );
    const [buyer, receiver] = result.players;
    expect(buyer).toMatchObject({ spent: 2700, remaining: 3300 });
    expect(receiver).toMatchObject({ spent: 0, remaining: 700 });
    expect(receiver?.loadout.primary).toBe('weapon_ak47');
    expect(buyer?.loadout.primary).toBeNull();
  });
});

describe('simulation collective', () => {
  it('applique les achats dans l’ordre ; un refus est sans effet', () => {
    const result = simulateBuy(
      rules,
      'T',
      [player('p1', 3700)],
      [
        { playerId: 'p1', item: 'weapon_ak47' },
        { playerId: 'p1', item: 'weapon_awp' },
        { playerId: 'p1', item: 'item_assaultsuit' },
        { playerId: 'p1', item: 'weapon_flashbang' },
      ],
    );
    expect(result.lines.map((line) => line.ok)).toEqual([true, false, true, false]);
    expect(result.lines[1]?.issue).toBe('INSUFFICIENT_FUNDS');
    expect(result.lines[3]?.issue).toBe('INSUFFICIENT_FUNDS');
    expect(result.players[0]).toMatchObject({ spent: 3700, remaining: 0 });
    expect(result.spent).toBe(3700);
  });

  it('signale un joueur inconnu', () => {
    const result = simulateBuy(
      rules,
      'T',
      [player('p1', 800)],
      [{ playerId: 'p9', item: 'weapon_p250' }],
    );
    expect(result.lines[0]).toMatchObject({ ok: false, issue: 'UNKNOWN_PLAYER' });
  });

  it('calcule la valeur d’équipement (pistolet par défaut compris)', () => {
    const loadout: Loadout = {
      ...emptyLoadout(rules, 'CT'),
      primary: 'weapon_m4a1_silencer',
      armor: 'helmet',
      grenades: ['weapon_smokegrenade', 'weapon_flashbang'],
      kit: true,
    };
    expect(equipmentValue(rules, loadout)).toBe(2900 + 200 + 1000 + 300 + 200 + 400);
  });
});
