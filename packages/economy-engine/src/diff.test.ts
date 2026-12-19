import { describe, expect, it } from 'vitest';
import { diffRules, isEmptyDiff } from './diff';
import { FIXTURE_RULES } from './fixture';
import { applyDocumented, type EconomyRules } from './rules';

describe('écarts entre référentiels', () => {
  it('aucun écart avec lui-même ; le statut des paramètres documentés est ignoré', () => {
    expect(isEmptyDiff(diffRules(FIXTURE_RULES, FIXTURE_RULES))).toBe(true);
    const confirmed = applyDocumented(FIXTURE_RULES, 'helmetUpgradePrice', 350, 'source');
    expect(isEmptyDiff(diffRules(FIXTURE_RULES, confirmed))).toBe(true);
  });

  it('première version : tous les objets sont ajoutés', () => {
    expect(diffRules(null, FIXTURE_RULES).added).toHaveLength(FIXTURE_RULES.items.length);
  });

  it('détecte prix, objets et règles modifiés', () => {
    const next: EconomyRules = {
      ...FIXTURE_RULES,
      items: FIXTURE_RULES.items
        .filter((item) => item.id !== 'weapon_revolver')
        .map((item) => (item.id === 'weapon_awp' ? { ...item, price: 5000 } : item)),
      money: { ...FIXTURE_RULES.money, max: 15000 },
    };
    const diff = diffRules(FIXTURE_RULES, next);
    expect(diff.removed).toEqual(['weapon_revolver']);
    expect(diff.items).toEqual([{ id: 'weapon_awp', field: 'price', from: 4750, to: 5000 }]);
    expect(diff.rules).toEqual([{ path: 'money.max', from: 16000, to: 15000 }]);
  });
});
