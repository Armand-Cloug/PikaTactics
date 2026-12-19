import { describe, expect, it } from 'vitest';
import { FIXTURE_RULES } from './fixture';
import {
  DOCUMENTED_KEYS,
  DocumentedValueError,
  applyDocumented,
  inheritDocumented,
  economyRulesSchema,
  itemIndex,
  unconfirmedKeys,
} from './rules';

const items = itemIndex(FIXTURE_RULES);
const price = (id: string) => items.get(id)?.price;

describe('référentiel extrait (build 27459479) — régressions', () => {
  it('prix des armes principales', () => {
    expect(price('weapon_ak47')).toBe(2700);
    expect(price('weapon_m4a1')).toBe(2900);
    expect(price('weapon_m4a1_silencer')).toBe(2900);
    expect(price('weapon_awp')).toBe(4750);
    expect(price('weapon_famas')).toBe(1950);
    expect(price('weapon_galilar')).toBe(1800);
    expect(price('weapon_mac10')).toBe(1050);
    expect(price('weapon_mp9')).toBe(1250);
  });

  it('prix des pistolets, grenades et équipements', () => {
    expect(price('weapon_deagle')).toBe(700);
    expect(price('weapon_tec9')).toBe(500);
    expect(price('weapon_flashbang')).toBe(200);
    expect(price('weapon_smokegrenade')).toBe(300);
    expect(price('weapon_molotov')).toBe(400);
    expect(price('weapon_incgrenade')).toBe(500);
    expect(price('item_kevlar')).toBe(650);
    expect(price('item_assaultsuit')).toBe(1000);
    expect(price('item_defuser')).toBe(400);
    expect(price('weapon_taser')).toBe(200);
  });

  it('primes de kill par arme', () => {
    expect(items.get('weapon_awp')?.killAward).toBe(100);
    expect(items.get('weapon_mp9')?.killAward).toBe(600);
    expect(items.get('weapon_nova')?.killAward).toBe(900);
    expect(items.get('weapon_p90')?.killAward).toBe(300);
    expect(items.get('weapon_ak47')?.killAward).toBe(300);
  });

  it('camps autorisés', () => {
    expect(items.get('weapon_ak47')?.sides).toEqual(['T']);
    expect(items.get('weapon_m4a1')?.sides).toEqual(['CT']);
    expect(items.get('item_defuser')?.sides).toEqual(['CT']);
    expect(items.get('weapon_molotov')?.sides).toEqual(['T']);
    expect(items.get('weapon_awp')?.sides).toEqual(['T', 'CT']);
  });

  it('objets hors mode compétitif exclus', () => {
    expect(items.has('item_heavyassaultsuit')).toBe(false);
    expect(items.has('item_cutters')).toBe(false);
    expect(items.has('weapon_c4')).toBe(false);
    expect(items.has('weapon_knife')).toBe(false);
    expect(FIXTURE_RULES.items).toHaveLength(44);
  });

  it('règles du mode compétitif', () => {
    expect(FIXTURE_RULES.money).toEqual({ start: 800, max: 16000, afterRound: 0 });
    expect(FIXTURE_RULES.rewards.lossBase).toBe(1400);
    expect(FIXTURE_RULES.rewards.lossStep).toBe(500);
    expect(FIXTURE_RULES.rewards.winElimination).toBe(3250);
    expect(FIXTURE_RULES.rewards.winBombExploded).toBe(3500);
    expect(FIXTURE_RULES.rewards.plantedLoss).toBe(600);
    expect(FIXTURE_RULES.lossBonus.startingLosses).toBe(1);
    expect(FIXTURE_RULES.grenades.flashbang).toBe(2);
    expect(FIXTURE_RULES.grenades.total).toBe(4);
    expect(FIXTURE_RULES.match.maxRounds).toBe(24);
    expect(FIXTURE_RULES.defaults).toEqual({
      T: { secondary: 'weapon_glock' },
      CT: { secondary: 'weapon_hkp2000' },
    });
  });

  it('les paramètres absents des fichiers sont non confirmés', () => {
    expect(unconfirmedKeys(FIXTURE_RULES)).toEqual([...DOCUMENTED_KEYS]);
  });
});

describe('validation du référentiel', () => {
  it('refuse un objet en double', () => {
    const [first] = FIXTURE_RULES.items;
    const result = economyRulesSchema.safeParse({
      ...FIXTURE_RULES,
      items: [...FIXTURE_RULES.items, first],
    });
    expect(result.success).toBe(false);
  });

  it('refuse un référentiel sans gilet', () => {
    const result = economyRulesSchema.safeParse({
      ...FIXTURE_RULES,
      items: FIXTURE_RULES.items.filter((item) => item.id !== 'item_kevlar'),
    });
    expect(result.success).toBe(false);
  });

  it('refuse un pistolet par défaut inconnu', () => {
    const result = economyRulesSchema.safeParse({
      ...FIXTURE_RULES,
      defaults: { ...FIXTURE_RULES.defaults, T: { secondary: 'weapon_unknown' } },
    });
    expect(result.success).toBe(false);
  });

  it('refuse des limites de grenades incohérentes', () => {
    const result = economyRulesSchema.safeParse({
      ...FIXTURE_RULES,
      grenades: { perType: 1, flashbang: 6, total: 4 },
    });
    expect(result.success).toBe(false);
  });
});

describe('paramètres documentés', () => {
  it('confirme une valeur avec sa source', () => {
    const next = applyDocumented(
      FIXTURE_RULES,
      'helmetUpgradePrice',
      350,
      'Menu d’achat, test en jeu',
    );
    expect(next.documented.helmetUpgradePrice).toEqual({
      status: 'confirmed',
      source: 'Menu d’achat, test en jeu',
    });
    expect(unconfirmedKeys(next)).not.toContain('helmetUpgradePrice');
    // L'original reste intact.
    expect(FIXTURE_RULES.documented.helmetUpgradePrice.status).toBe('unconfirmed');
  });

  it('modifie la valeur en confirmant', () => {
    const next = applyDocumented(FIXTURE_RULES, 'lossBonus.onWin', 'reset', 'source');
    expect(next.lossBonus.onWin).toBe('reset');
    const ot = applyDocumented(FIXTURE_RULES, 'match.overtime.switchAtStart', 'true', 'source');
    expect(ot.match.overtime.switchAtStart).toBe(true);
  });

  it('refuse une valeur hors domaine', () => {
    expect(() => applyDocumented(FIXTURE_RULES, 'lossBonus.onWin', 'never', 'source')).toThrow(
      DocumentedValueError,
    );
    expect(() => applyDocumented(FIXTURE_RULES, 'grenades.perType', 'deux', 'source')).toThrow(
      DocumentedValueError,
    );
    expect(() => applyDocumented(FIXTURE_RULES, 'match.overtime.maxRounds', 5, 'source')).toThrow(
      DocumentedValueError,
    );
  });

  it('une nouvelle extraction reprend les paramètres déjà confirmés', () => {
    const confirmed = applyDocumented(
      applyDocumented(FIXTURE_RULES, 'match.overtime.startMoney', 10000, 'Source A'),
      'lossBonus.onWin',
      'reset',
      'Source B',
    );
    const extracted = { ...FIXTURE_RULES, money: { ...FIXTURE_RULES.money, max: 15000 } };
    const next = inheritDocumented(extracted, confirmed);
    expect(next.match.overtime.startMoney).toBe(10000);
    expect(next.lossBonus.onWin).toBe('reset');
    expect(next.documented['match.overtime.startMoney']).toEqual({
      status: 'confirmed',
      source: 'Source A',
    });
    expect(next.documented.helmetUpgradePrice.status).toBe('unconfirmed');
    // Les valeurs lues dans les fichiers du jeu restent celles de l'extraction.
    expect(next.money.max).toBe(15000);
  });
});
