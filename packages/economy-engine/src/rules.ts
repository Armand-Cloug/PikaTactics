import { z } from 'zod';

/**
 * Référentiel économique versionné (ADR 0018).
 *
 * Les valeurs proviennent des fichiers officiels du jeu (extraction : prix,
 * primes, camps, règles de round). Les quelques règles absentes de ces
 * fichiers sont des **paramètres documentés** : chacun porte un statut
 * (`unconfirmed` tant qu'un administrateur ne l'a pas confirmé avec sa source)
 * et un référentiel ne peut pas être activé avec un paramètre non confirmé.
 */

export const ECONOMY_SIDES = ['T', 'CT'] as const;
export type EconomySide = (typeof ECONOMY_SIDES)[number];

export const ITEM_CATEGORIES = [
  'pistol',
  'smg',
  'rifle',
  'heavy',
  'sniper',
  'grenade',
  'equipment',
] as const;
export type ItemCategory = (typeof ITEM_CATEGORIES)[number];

export const ITEM_SLOTS = ['primary', 'secondary', 'grenade', 'armor', 'kit', 'taser'] as const;
export type ItemSlot = (typeof ITEM_SLOTS)[number];

export const ARMOR_LEVELS = ['none', 'kevlar', 'helmet'] as const;
export type ArmorLevel = (typeof ARMOR_LEVELS)[number];

/** Identifiant d'objet du jeu (`weapon_ak47`, `item_kevlar`…). */
export const itemIdSchema = z.string().regex(/^(weapon|item)_[a-z0-9_]{1,40}$/);
export type ItemId = z.infer<typeof itemIdSchema>;

const money = z.number().int().min(0).max(100_000);
const signedMoney = z.number().int().min(-100_000).max(100_000);
const label = z.string().trim().min(1).max(48);

export const economyItemSchema = z
  .object({
    id: itemIdSchema,
    name: z.object({ fr: label, en: label }).strict(),
    category: z.enum(ITEM_CATEGORIES),
    slot: z.enum(ITEM_SLOTS),
    /** Niveau de protection pour les objets d'armure. */
    armor: z.enum(['kevlar', 'helmet']).optional(),
    price: money,
    killAward: money,
    /** Camps autorisés à l'achat. */
    sides: z.array(z.enum(ECONOMY_SIDES)).min(1).max(2),
  })
  .strict();
export type EconomyItem = z.infer<typeof economyItemSchema>;

/** Paramètres absents des fichiers du jeu : à confirmer avant activation. */
export const DOCUMENTED_KEYS = [
  'lossBonus.maxSteps',
  'lossBonus.onWin',
  'grenades.perType',
  'match.overtime.startMoney',
  'match.overtime.maxRounds',
  'match.overtime.switchAtStart',
  'helmetUpgradePrice',
  'behaviors.plantBonus',
  'behaviors.timeExpiredSurvivors',
] as const;
export type DocumentedKey = (typeof DOCUMENTED_KEYS)[number];

export const documentedStatusSchema = z
  .object({
    status: z.enum(['confirmed', 'unconfirmed']),
    /** Source indiquée par l'administrateur (URL, note de mise à jour…). */
    source: z.string().trim().max(300).nullable(),
  })
  .strict();
export type DocumentedStatus = z.infer<typeof documentedStatusSchema>;

export const economyRulesSchema = z
  .object({
    schemaVersion: z.literal(1),
    items: z
      .array(economyItemSchema)
      .min(4)
      .max(80)
      .refine(
        (items) => new Set(items.map((item) => item.id)).size === items.length,
        'Objet en double',
      ),
    /** Pistolet donné en début de round (`mp_t_default_secondary`…). */
    defaults: z
      .object({
        T: z.object({ secondary: itemIdSchema.nullable() }).strict(),
        CT: z.object({ secondary: itemIdSchema.nullable() }).strict(),
      })
      .strict(),
    money: z
      .object({
        start: money,
        max: money.min(1),
        afterRound: money,
      })
      .strict(),
    rewards: z
      .object({
        killDefault: money,
        killFactor: z.number().min(0).max(10),
        killTeammate: signedMoney,
        bombPlanted: money,
        bombDefused: money,
        winElimination: money,
        winBombExploded: money,
        winDefuse: money,
        winTime: money,
        lossBase: money,
        lossStep: money,
        plantedLoss: money,
      })
      .strict(),
    lossBonus: z
      .object({
        startingLosses: z.number().int().min(0).max(10),
        maxSteps: z.number().int().min(0).max(10),
        onWin: z.enum(['decrement', 'reset']),
      })
      .strict(),
    grenades: z
      .object({
        perType: z.number().int().min(1).max(5),
        flashbang: z.number().int().min(1).max(5),
        total: z.number().int().min(1).max(10),
      })
      .strict(),
    match: z
      .object({
        maxRounds: z.number().int().min(2).max(60),
        halftime: z.boolean(),
        overtime: z
          .object({
            startMoney: money,
            maxRounds: z.number().int().min(2).max(30),
            /** Changement de camp au début de chaque prolongation. */
            switchAtStart: z.boolean(),
          })
          .strict(),
      })
      .strict(),
    taserAllowed: z.boolean(),
    /** Prix du casque pour un joueur qui a déjà un gilet intact. */
    helmetUpgradePrice: money,
    behaviors: z
      .object({
        /** Bonus de pose versé aux T perdants : après toute pose, ou seulement si désamorcée. */
        plantBonus: z.enum(['any-loss-after-plant', 'defuse-only']),
        /** T vivants quand le temps expire sans pose : aucune prime, ou le loss bonus. */
        timeExpiredSurvivors: z.enum(['no-reward', 'loss-bonus']),
      })
      .strict(),
    documented: z
      .object(
        Object.fromEntries(DOCUMENTED_KEYS.map((key) => [key, documentedStatusSchema])) as Record<
          DocumentedKey,
          typeof documentedStatusSchema
        >,
      )
      .strict(),
  })
  .strict()
  .superRefine((rules, ctx) => {
    const ids = new Set(rules.items.map((item) => item.id));
    for (const side of ECONOMY_SIDES) {
      const secondary = rules.defaults[side].secondary;
      if (secondary && !ids.has(secondary)) {
        ctx.addIssue({ code: 'custom', path: ['defaults', side], message: 'Pistolet inconnu' });
      }
    }
    for (const level of ['kevlar', 'helmet'] as const) {
      if (!rules.items.some((item) => item.slot === 'armor' && item.armor === level)) {
        ctx.addIssue({ code: 'custom', path: ['items'], message: `Armure ${level} absente` });
      }
    }
    if (
      rules.match.overtime.maxRounds % 2 !== 0 ||
      (rules.match.halftime && rules.match.maxRounds % 2 !== 0)
    ) {
      ctx.addIssue({ code: 'custom', path: ['match'], message: 'Nombre de rounds impair' });
    }
    if (
      rules.grenades.flashbang > rules.grenades.total ||
      rules.grenades.perType > rules.grenades.total
    ) {
      ctx.addIssue({ code: 'custom', path: ['grenades'], message: 'Limites incohérentes' });
    }
  });
export type EconomyRules = z.infer<typeof economyRulesSchema>;

/** Valeur courante d'un paramètre documenté (pour l'affichage et les écarts). */
export function documentedValue(rules: EconomyRules, key: DocumentedKey): string | number {
  switch (key) {
    case 'lossBonus.maxSteps':
      return rules.lossBonus.maxSteps;
    case 'lossBonus.onWin':
      return rules.lossBonus.onWin;
    case 'grenades.perType':
      return rules.grenades.perType;
    case 'match.overtime.startMoney':
      return rules.match.overtime.startMoney;
    case 'match.overtime.maxRounds':
      return rules.match.overtime.maxRounds;
    case 'match.overtime.switchAtStart':
      return rules.match.overtime.switchAtStart ? 'true' : 'false';
    case 'helmetUpgradePrice':
      return rules.helmetUpgradePrice;
    case 'behaviors.plantBonus':
      return rules.behaviors.plantBonus;
    case 'behaviors.timeExpiredSurvivors':
      return rules.behaviors.timeExpiredSurvivors;
  }
}

/** Valeur saisie pour un paramètre documenté (chaîne ou nombre selon la clé). */
export const documentedInputSchema = z.union([
  z.number().int().min(0).max(100_000),
  z.string().max(40),
]);

export class DocumentedValueError extends Error {
  override readonly name = 'DocumentedValueError';
  constructor(readonly key: DocumentedKey) {
    super(`Valeur invalide pour ${key}`);
  }
}

/**
 * Fixe et confirme un paramètre documenté, avec sa source. Le référentiel
 * résultant est revalidé ; une valeur hors domaine lève `DocumentedValueError`.
 */
export function applyDocumented(
  rules: EconomyRules,
  key: DocumentedKey,
  value: string | number,
  source: string,
): EconomyRules {
  const next = structuredClone(rules);
  const asNumber = () => (typeof value === 'number' ? value : Number.NaN);
  switch (key) {
    case 'lossBonus.maxSteps':
      next.lossBonus.maxSteps = asNumber();
      break;
    case 'lossBonus.onWin':
      next.lossBonus.onWin = value as EconomyRules['lossBonus']['onWin'];
      break;
    case 'grenades.perType':
      next.grenades.perType = asNumber();
      break;
    case 'match.overtime.startMoney':
      next.match.overtime.startMoney = asNumber();
      break;
    case 'match.overtime.maxRounds':
      next.match.overtime.maxRounds = asNumber();
      break;
    case 'match.overtime.switchAtStart':
      if (value !== 'true' && value !== 'false') throw new DocumentedValueError(key);
      next.match.overtime.switchAtStart = value === 'true';
      break;
    case 'helmetUpgradePrice':
      next.helmetUpgradePrice = asNumber();
      break;
    case 'behaviors.plantBonus':
      next.behaviors.plantBonus = value as EconomyRules['behaviors']['plantBonus'];
      break;
    case 'behaviors.timeExpiredSurvivors':
      next.behaviors.timeExpiredSurvivors =
        value as EconomyRules['behaviors']['timeExpiredSurvivors'];
      break;
  }
  next.documented[key] = { status: 'confirmed', source };
  const parsed = economyRulesSchema.safeParse(next);
  if (!parsed.success) throw new DocumentedValueError(key);
  return parsed.data;
}

/**
 * Reprend les paramètres documentés (valeur, statut, source) d'un autre
 * référentiel : une nouvelle extraction conserve ce que l'administration a
 * déjà confirmé, puisque ces règles ne figurent pas dans les fichiers du jeu.
 */
export function inheritDocumented(target: EconomyRules, source: EconomyRules): EconomyRules {
  let next = structuredClone(target);
  for (const key of DOCUMENTED_KEYS) {
    try {
      next = applyDocumented(
        next,
        key,
        documentedValue(source, key),
        source.documented[key].source ?? '',
      );
    } catch {
      continue;
    }
    next.documented[key] = { ...source.documented[key] };
  }
  return economyRulesSchema.parse(next);
}

/** Paramètres encore non confirmés (activation impossible tant qu'il en reste). */
export function unconfirmedKeys(rules: EconomyRules): DocumentedKey[] {
  return DOCUMENTED_KEYS.filter((key) => rules.documented[key].status !== 'confirmed');
}

export function itemIndex(rules: EconomyRules): Map<string, EconomyItem> {
  return new Map(rules.items.map((item) => [item.id, item]));
}

export function armorItem(rules: EconomyRules, level: 'kevlar' | 'helmet'): EconomyItem {
  const item = rules.items.find(
    (candidate) => candidate.slot === 'armor' && candidate.armor === level,
  );
  if (!item) throw new Error(`Armure ${level} absente du référentiel`);
  return item;
}

export function otherSide(side: EconomySide): EconomySide {
  return side === 'T' ? 'CT' : 'T';
}
