import type { EconomyItem, EconomyRules } from './rules';

export type ItemChange = {
  id: string;
  field: 'price' | 'killAward' | 'sides' | 'category' | 'slot' | 'name';
  from: string | number;
  to: string | number;
};

export type RuleChange = {
  path: string;
  from: string | number | boolean | null;
  to: string | number | boolean | null;
};

export type RulesDiff = {
  added: string[];
  removed: string[];
  items: ItemChange[];
  rules: RuleChange[];
};

const ITEM_FIELDS = ['price', 'killAward', 'sides', 'category', 'slot', 'name'] as const;

function itemField(item: EconomyItem, field: ItemChange['field']): string | number {
  switch (field) {
    case 'sides':
      return item.sides.join('+');
    case 'name':
      return item.name.en;
    default:
      return item[field];
  }
}

type Scalar = string | number | boolean | null;

function flatten(value: unknown, prefix: string, out: Map<string, Scalar>): void {
  if (value === null || typeof value !== 'object') {
    out.set(prefix, value as Scalar);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    flatten(child, prefix ? `${prefix}.${key}` : key, out);
  }
}

/**
 * Écarts entre deux référentiels (historique des changements, ADR 0018) :
 * objets ajoutés ou retirés, champs d'objets modifiés, règles modifiées.
 * Le statut des paramètres documentés n'est pas une règle : il est ignoré.
 */
export function diffRules(previous: EconomyRules | null, next: EconomyRules): RulesDiff {
  if (!previous) {
    return { added: next.items.map((item) => item.id), removed: [], items: [], rules: [] };
  }
  const before = new Map(previous.items.map((item) => [item.id, item]));
  const after = new Map(next.items.map((item) => [item.id, item]));
  const added = [...after.keys()].filter((id) => !before.has(id));
  const removed = [...before.keys()].filter((id) => !after.has(id));
  const items: ItemChange[] = [];
  for (const [id, item] of after) {
    const old = before.get(id);
    if (!old) continue;
    for (const field of ITEM_FIELDS) {
      const from = itemField(old, field);
      const to = itemField(item, field);
      if (from !== to) items.push({ id, field, from, to });
    }
  }
  const strip = (rules: EconomyRules) => {
    const { items: _items, documented: _documented, ...rest } = rules;
    return rest;
  };
  const oldRules = new Map<string, Scalar>();
  const newRules = new Map<string, Scalar>();
  flatten(strip(previous), '', oldRules);
  flatten(strip(next), '', newRules);
  const rules: RuleChange[] = [];
  for (const path of new Set([...oldRules.keys(), ...newRules.keys()])) {
    const from = oldRules.get(path) ?? null;
    const to = newRules.get(path) ?? null;
    if (from !== to) rules.push({ path, from, to });
  }
  return { added, removed, items, rules };
}

export function isEmptyDiff(diff: RulesDiff): boolean {
  return !diff.added.length && !diff.removed.length && !diff.items.length && !diff.rules.length;
}
