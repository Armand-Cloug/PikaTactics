import { describe, expect, it } from 'vitest';
import {
  EconomyExtractionError,
  buildEconomyRules,
  itemDefinitions,
  localizationTokens,
  parseCfg,
} from './economy';
import { Kv3Error, parseKv3 } from './kv3';
import { COMPETITIVE_CFG, ITEMS_GAME, economySources } from './test-support/economy-sources';

describe('KeyValues3 texte', () => {
  it('lit objets, tableaux, nombres, booléens, valeurs typées et chaînes multilignes', () => {
    const value = parseKv3(`<!-- kv3 encoding:text:version{x} format:generic:version{y} -->
{
  // commentaire
  name = "AK-47"
  price = 2700
  ratio = -0.5
  enabled = true
  missing = null
  model = resource_name:"weapons/ak.vmdl"
  tags = [ "rifle", 2, false, ]
  /* bloc */
  nested = { "quoted key" = 1, inner = [ { a = 1 } ] }
  text = """
ligne 1
ligne 2
"""
  flags = FLAG_A|FLAG_B
}`);
    expect(value).toMatchObject({
      name: 'AK-47',
      price: 2700,
      ratio: -0.5,
      enabled: true,
      missing: null,
      model: 'weapons/ak.vmdl',
      tags: ['rifle', 2, false],
      nested: { 'quoted key': 1, inner: [{ a: 1 }] },
      text: 'ligne 1\nligne 2',
      flags: 'FLAG_A|FLAG_B',
    });
  });

  it('refuse un document mal formé', () => {
    expect(() => parseKv3('{ a = 1')).toThrow(Kv3Error);
    expect(() => parseKv3('{ a = "x }')).toThrow(Kv3Error);
    expect(() => parseKv3('[1, 2]')).toThrow(Kv3Error);
    expect(() => parseKv3('{ a = 1 } extra')).toThrow(Kv3Error);
    expect(() => parseKv3(`${'{ a = '.repeat(40)}1${' }'.repeat(40)}`)).toThrow(Kv3Error);
  });

  it('ne pollue pas le prototype', () => {
    const value = parseKv3('{ __proto__ = { polluted = true } }');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(value)).toEqual(['__proto__']);
  });
});

describe('fichiers de configuration et de langue', () => {
  it('lit les variables du mode compétitif', () => {
    const cfg = parseCfg(COMPETITIVE_CFG);
    expect(cfg.get('mp_startmoney')).toBe('800');
    expect(cfg.get('mp_maxrounds')).toBe('24');
    expect(cfg.get('mp_ct_default_secondary')).toBe('weapon_hkp2000');
    expect(cfg.get('cash_player_killed_teammate')).toBe('-300');
  });

  it('ne garde que les jetons demandés', () => {
    const tokens = localizationTokens(
      '"A" "Un"\n"b" "Deux \\"x\\""\n"c" "Trois"',
      new Set(['a', 'b']),
    );
    expect([...tokens]).toEqual([
      ['a', 'Un'],
      ['b', 'Deux "x"'],
    ]);
  });

  it('résout camps et emplacements à travers les prefabs et les sections répétées', () => {
    const definitions = itemDefinitions(ITEMS_GAME);
    expect(definitions.get('weapon_ak47')).toMatchObject({ sides: ['T'], slot: 'rifle1' });
    expect(definitions.get('weapon_awp')).toMatchObject({ sides: ['T', 'CT'] });
    expect(definitions.get('item_defuser')).toMatchObject({
      sides: ['CT'],
      animClass: 'defuse_kit',
    });
    expect(definitions.get('item_kevlar')?.itemName).toBe('SFUI_WPNHUD_KEVLAR');
  });
});

describe('assemblage du référentiel', () => {
  it('combine prix, camps, règles et noms', () => {
    const { rules, skipped } = buildEconomyRules(economySources());
    const byId = new Map(rules.items.map((item) => [item.id, item]));
    expect(byId.get('weapon_ak47')).toMatchObject({
      price: 2700,
      killAward: 300,
      sides: ['T'],
      category: 'rifle',
      slot: 'primary',
      name: { en: 'AK-47', fr: 'AK-47' },
    });
    expect(byId.get('weapon_flashbang')?.name).toEqual({ en: 'Flashbang', fr: 'GSS' });
    expect(byId.get('item_assaultsuit')).toMatchObject({ slot: 'armor', armor: 'helmet' });
    expect(byId.get('item_assaultsuit')?.name.en).toBe('Kevlar "&" Helmet');
    expect(byId.get('weapon_nova')).toMatchObject({ category: 'heavy', killAward: 900 });
    expect(byId.get('weapon_taser')).toMatchObject({ slot: 'taser', category: 'equipment' });
    expect(rules.money).toEqual({ start: 800, max: 16000, afterRound: 0 });
    expect(rules.defaults.CT.secondary).toBe('weapon_hkp2000');
    expect(rules.taserAllowed).toBe(true);
    expect(Object.values(rules.documented).every((entry) => entry.status === 'unconfirmed')).toBe(
      true,
    );
    expect(skipped).toEqual(
      expect.arrayContaining([
        { id: 'item_cutters', reason: 'équipement non pris en charge' },
        { id: 'item_heavyassaultsuit', reason: 'hors menu d’achat' },
        { id: 'weapon_unlisted', reason: 'absent de items_game' },
      ]),
    );
    expect(byId.has('weapon_c4')).toBe(false);
  });

  it('échoue si une règle manque dans le fichier du mode', () => {
    const competitive = COMPETITIVE_CFG.replace(/^mp_maxmoney.*$/m, '');
    expect(() => buildEconomyRules(economySources({ competitive }))).toThrow(
      EconomyExtractionError,
    );
  });

  it('échoue si le référentiel est incohérent (pas de gilet)', () => {
    const itemsGame = ITEMS_GAME.replace('"anim_class" "kevlar_vest"', '"anim_class" "other"');
    expect(() => buildEconomyRules(economySources({ itemsGame }))).toThrow(/kevlar/);
  });

  it('noms anglais à défaut de traduction française', () => {
    const { rules } = buildEconomyRules(economySources({ french: null }));
    expect(rules.items.find((item) => item.id === 'item_kevlar')?.name).toEqual({
      en: 'Kevlar Vest',
      fr: 'Kevlar Vest',
    });
  });
});
