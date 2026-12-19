import {
  evaluateBuy,
  shuffled,
  DIFFICULTY_SETTINGS,
  QUIZ_LIMITS,
  type BuyConstraint,
  type QuestionContent,
  type QuizDifficulty,
} from '@pika-tactics/validation';
import {
  lossBonusFor,
  type EconomyItem,
  type EconomyRules,
  type ItemCategory,
} from '@pika-tactics/economy-engine';

/**
 * Exercices générés (ADR 0021) à partir de données réelles uniquement :
 * callouts d'une carte, référentiel économique **actif**, lineups de l'espace
 * de l'utilisateur. Fonctions pures et déterministes (générateur pseudo-
 * aléatoire fourni) : la même graine produit les mêmes questions.
 */

export type Locale = 'fr' | 'en';

export interface GeneratedQuestion {
  prompt: string;
  explanation: string | null;
  content: QuestionContent;
}

export class GeneratorUnavailable extends Error {
  constructor(
    readonly reason: 'not-enough-callouts' | 'no-ruleset' | 'not-enough-lineups' | 'unknown-map',
  ) {
    super(reason);
  }
}

const money = (value: number, locale: Locale) =>
  locale === 'fr'
    ? `${value.toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} $`
    : `$${value.toLocaleString('en-US')}`;

function pick<T>(items: readonly T[], random: () => number): T {
  const item = items[Math.floor(random() * items.length)];
  if (item === undefined) throw new Error('liste vide');
  return item;
}

/** Propositions : la bonne réponse et des distracteurs distincts, mélangés. */
function choices(
  correct: string,
  pool: readonly string[],
  count: number,
  random: () => number,
): { choices: { id: string; label: string }[]; correct: string } {
  const distractors = shuffled(
    [...new Set(pool.filter((label) => label !== correct))],
    random,
  ).slice(0, Math.max(1, count - 1));
  const labels = shuffled([correct, ...distractors], random);
  const items = labels.map((label, index) => ({ id: `c${index + 1}`, label }));
  return { choices: items, correct: items.find((item) => item.label === correct)?.id ?? 'c1' };
}

/**
 * Assemble `count` questions à partir de fabriques ; une fabrique qui renvoie
 * null (donnée insuffisante) ou une question déjà posée est ignorée.
 */
function assemble(
  count: number,
  factories: readonly (() => GeneratedQuestion | null)[],
  random: () => number,
): GeneratedQuestion[] {
  const result: GeneratedQuestion[] = [];
  const seen = new Set<string>();
  let attempts = 0;
  while (result.length < count && attempts < count * 25) {
    attempts += 1;
    const question = pick(factories, random)();
    if (!question || seen.has(question.prompt)) continue;
    seen.add(question.prompt);
    result.push(question);
  }
  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// Callouts
// ─────────────────────────────────────────────────────────────────────────────

export interface CalloutMap {
  slug: string;
  name: { fr: string; en: string };
  callouts: { id: string; label: { fr: string; en: string }; x: number; y: number }[];
}

export function generateCallouts(
  map: CalloutMap,
  difficulty: QuizDifficulty,
  count: number,
  locale: Locale,
  random: () => number,
): GeneratedQuestion[] {
  if (map.callouts.length < QUIZ_LIMITS.minCallouts) {
    throw new GeneratorUnavailable('not-enough-callouts');
  }
  const settings = DIFFICULTY_SETTINGS[difficulty];
  const labels = map.callouts.map((callout) => callout.label[locale]);
  const mapName = map.name[locale];
  const identify = () => {
    const callout = pick(map.callouts, random);
    const options = choices(callout.label[locale], labels, settings.choices, random);
    return {
      prompt:
        locale === 'fr'
          ? `${mapName} : quel est le nom de l’emplacement marqué ?`
          : `${mapName}: what is the marked location called?`,
      explanation:
        locale === 'fr'
          ? `Le repère désigne « ${callout.label.fr} » (callouts de la carte sur Pika Tactics).`
          : `The marker shows “${callout.label.en}” (map callouts on Pika Tactics).`,
      content: {
        type: 'CALLOUT' as const,
        mapSlug: map.slug,
        floor: 'MAIN' as const,
        marker: { x: callout.x, y: callout.y },
        ...options,
      },
    };
  };
  const locate = () => {
    const callout = pick(map.callouts, random);
    return {
      prompt:
        locale === 'fr'
          ? `${mapName} : cliquez sur « ${callout.label.fr} ».`
          : `${mapName}: click on “${callout.label.en}”.`,
      explanation:
        locale === 'fr'
          ? `Zone acceptée : ${settings.radius} unités autour du repère « ${callout.label.fr} ».`
          : `Accepted area: ${settings.radius} units around the “${callout.label.en}” marker.`,
      content: {
        type: 'MAP_POINT' as const,
        mapSlug: map.slug,
        floor: 'MAIN' as const,
        marker: null,
        zones: [{ x: callout.x, y: callout.y, radius: settings.radius }],
      },
    };
  };
  return assemble(count, [identify, locate], random);
}

// ─────────────────────────────────────────────────────────────────────────────
// Référentiel économique (prix, primes, règles, achat sous contrainte)
// ─────────────────────────────────────────────────────────────────────────────

const CATEGORY_LABELS: Record<ItemCategory, { fr: string; en: string }> = {
  pistol: { fr: 'Pistolet', en: 'Pistol' },
  smg: { fr: 'Pistolet-mitrailleur', en: 'SMG' },
  rifle: { fr: 'Fusil', en: 'Rifle' },
  heavy: { fr: 'Arme lourde', en: 'Heavy' },
  sniper: { fr: 'Fusil de précision', en: 'Sniper rifle' },
  grenade: { fr: 'Grenade', en: 'Grenade' },
  equipment: { fr: 'Équipement', en: 'Equipment' },
};

const WEAPON_CATEGORIES: readonly ItemCategory[] = ['pistol', 'smg', 'rifle', 'heavy', 'sniper'];

function sideLabel(sides: readonly ('T' | 'CT')[], locale: Locale): string {
  if (sides.length === 2) return locale === 'fr' ? 'Les deux camps' : 'Both sides';
  return sides[0] === 'T' ? 'T' : 'CT';
}

function numericOrChoice(
  value: number,
  pool: readonly number[],
  difficulty: QuizDifficulty,
  locale: Locale,
  random: () => number,
): QuestionContent {
  if (difficulty === 'HARD' || pool.filter((other) => other !== value).length < 2) {
    return { type: 'NUMERIC', value, tolerance: 0, unit: '$' };
  }
  const labels = [...new Set(pool)].map((item) => money(item, locale));
  return {
    type: 'SINGLE',
    ...choices(money(value, locale), labels, DIFFICULTY_SETTINGS[difficulty].choices, random),
  };
}

export interface RuleSetInput {
  version: number;
  rules: EconomyRules;
}

function name(item: EconomyItem, locale: Locale): string {
  return item.name[locale];
}

export function generateEconomy(
  input: RuleSetInput,
  difficulty: QuizDifficulty,
  count: number,
  locale: Locale,
  random: () => number,
): GeneratedQuestion[] {
  const { rules } = input;
  const fr = locale === 'fr';
  const weapons = rules.items.filter(
    (item) => WEAPON_CATEGORIES.includes(item.category) && item.price > 0,
  );
  const prices = weapons.map((item) => item.price);
  const awards = weapons.map((item) => item.killAward);
  const source = fr
    ? `Référentiel économique v${input.version} (fichiers du jeu).`
    : `Economy referential v${input.version} (game files).`;

  const price = (): GeneratedQuestion => {
    const item = pick(weapons, random);
    return {
      prompt: fr ? `Prix de l’arme ${name(item, locale)} ?` : `Price of the ${name(item, locale)}?`,
      explanation: `${name(item, locale)} : ${money(item.price, locale)}. ${source}`,
      content: numericOrChoice(item.price, prices, difficulty, locale, random),
    };
  };
  const award = (): GeneratedQuestion => {
    const item = pick(weapons, random);
    return {
      prompt: fr
        ? `Prime d’élimination avec l’arme ${name(item, locale)} (mode compétitif) ?`
        : `Kill reward with the ${name(item, locale)} (competitive)?`,
      explanation: `${name(item, locale)} : ${money(item.killAward, locale)}. ${source}`,
      content: numericOrChoice(item.killAward, awards, difficulty, locale, random),
    };
  };
  const lossBonus = (): GeneratedQuestion => {
    const counter = Math.floor(random() * (rules.lossBonus.maxSteps + 2));
    const value = lossBonusFor(rules, counter);
    const pool = Array.from({ length: rules.lossBonus.maxSteps + 2 }, (_, step) =>
      lossBonusFor(rules, step),
    );
    return {
      prompt: fr
        ? `Compteur de défaites à ${counter} avant le round : combien rapporte une défaite à chaque joueur ?`
        : `Loss counter at ${counter} before the round: how much does a loss pay each player?`,
      explanation: fr
        ? `Base ${money(rules.rewards.lossBase, locale)} + ${money(rules.rewards.lossStep, locale)} × min(${counter}, ${rules.lossBonus.maxSteps}) = ${money(value, locale)}. ${source}`
        : `Base ${money(rules.rewards.lossBase, locale)} + ${money(rules.rewards.lossStep, locale)} × min(${counter}, ${rules.lossBonus.maxSteps}) = ${money(value, locale)}. ${source}`,
      content: numericOrChoice(value, pool, difficulty, locale, random),
    };
  };
  const rewardFacts: { fr: string; en: string; value: number }[] = [
    {
      fr: 'Prime de victoire par élimination',
      en: 'Round win by elimination',
      value: rules.rewards.winElimination,
    },
    {
      fr: 'Prime de victoire des T par explosion de la bombe',
      en: 'T win by bomb detonation',
      value: rules.rewards.winBombExploded,
    },
    {
      fr: 'Prime de victoire des CT par désamorçage',
      en: 'CT win by defuse',
      value: rules.rewards.winDefuse,
    },
    { fr: 'Prime de victoire des CT au temps', en: 'CT win on time', value: rules.rewards.winTime },
    {
      fr: 'Prime du joueur qui pose la bombe',
      en: 'Reward for planting the bomb',
      value: rules.rewards.bombPlanted,
    },
    {
      fr: 'Prime du joueur qui désamorce la bombe',
      en: 'Reward for defusing the bomb',
      value: rules.rewards.bombDefused,
    },
    { fr: 'Argent de départ', en: 'Starting money', value: rules.money.start },
    { fr: 'Argent maximal d’un joueur', en: 'Maximum money per player', value: rules.money.max },
  ];
  const rewardPool = rewardFacts.map((fact) => fact.value);
  const reward = (): GeneratedQuestion => {
    const fact = pick(rewardFacts, random);
    return {
      prompt: `${fact[locale]} ?`,
      explanation: `${fact[locale]} : ${money(fact.value, locale)}. ${source}`,
      content: numericOrChoice(fact.value, rewardPool, difficulty, locale, random),
    };
  };
  const buy = (): GeneratedQuestion | null => buyQuestion(input, difficulty, locale, random);
  return assemble(count, [price, award, lossBonus, reward, buy], random);
}

/** Achat sous contrainte : une solution est construite, le budget laisse une marge selon la difficulté. */
export function buyQuestion(
  input: RuleSetInput,
  difficulty: QuizDifficulty,
  locale: Locale,
  random: () => number,
): GeneratedQuestion | null {
  const { rules } = input;
  const fr = locale === 'fr';
  const side = random() < 0.5 ? ('T' as const) : ('CT' as const);
  const allowed = (item: EconomyItem) => item.sides.includes(side) && item.price > 0;
  const template = pick(['full', 'force', 'utility'] as const, random);
  const find = (id: string) => rules.items.find((item) => item.id === id && allowed(item));
  const smoke = find('weapon_smokegrenade');
  const flash = find('weapon_flashbang');
  const kit = rules.items.find((item) => item.slot === 'kit' && allowed(item));
  const helmet = rules.items.find((item) => item.slot === 'armor' && item.armor === 'helmet');
  const kevlar = rules.items.find((item) => item.slot === 'armor' && item.armor === 'kevlar');
  let constraint: BuyConstraint;
  let example: string[];
  let description: string;
  if (template === 'full' || template === 'utility') {
    const rifles = rules.items.filter((item) => item.category === 'rifle' && allowed(item));
    if (rifles.length === 0 || !helmet) return null;
    const rifle = pick(rifles, random);
    example = [rifle.id, helmet.id];
    constraint = { primaryCategories: ['rifle'], armor: 'helmet' };
    description = fr ? 'un fusil, un gilet avec casque' : 'a rifle, kevlar and helmet';
    if (side === 'CT' && kit) {
      example.push(kit.id);
      constraint.kit = true;
      description += fr ? ', un kit de désamorçage' : ', a defuse kit';
    }
    if (template === 'utility' && smoke && flash) {
      example.push(smoke.id, flash.id, flash.id);
      constraint.grenades = [
        { item: smoke.id, count: 1 },
        { item: flash.id, count: Math.min(2, rules.grenades.flashbang) },
      ];
      if (constraint.grenades[1]?.count === 1) example.pop();
      description += fr
        ? `, une smoke et ${constraint.grenades[1]?.count ?? 1} flash`
        : `, one smoke and ${constraint.grenades[1]?.count ?? 1} flash`;
    }
  } else {
    const smgs = rules.items.filter((item) => item.category === 'smg' && allowed(item));
    if (smgs.length === 0 || !kevlar) return null;
    const smg = pick(smgs, random);
    example = [smg.id, kevlar.id];
    constraint = { primaryCategories: ['smg', 'rifle'], armor: 'kevlar' };
    description = fr
      ? 'un pistolet-mitrailleur ou un fusil et au moins un gilet'
      : 'an SMG or rifle and at least kevlar';
  }
  const check = evaluateBuy(rules, side, 100_000, constraint, example);
  if (!check.ok) return null;
  const slack = DIFFICULTY_SETTINGS[difficulty].slack;
  let budget = check.spent + Math.round((random() * slack) / 50) * 50;
  if (template === 'force') {
    // Garder de quoi acheter au round suivant.
    const keep = Math.round((500 + random() * 1000) / 100) * 100;
    constraint.minRemaining = keep;
    budget += keep;
    description += fr
      ? ` en gardant au moins ${money(keep, locale)}`
      : ` while keeping at least ${money(keep, locale)}`;
  }
  budget = Math.min(budget, rules.money.max);
  if (!evaluateBuy(rules, side, budget, constraint, example).ok) return null;
  return {
    prompt: fr
      ? `Côté ${side}, ${money(budget, locale)} en poche : achetez ${description}.`
      : `${side} side, ${money(budget, locale)} available: buy ${description}.`,
    explanation: fr
      ? `Vérifié par le moteur économique (référentiel v${input.version}) : camp, budget, limites de grenades et inventaire final.`
      : `Checked by the economy engine (referential v${input.version}): side, budget, grenade limits and final loadout.`,
    content: {
      type: 'BUY',
      side,
      budget,
      constraint,
      ruleSetVersion: input.version,
      rules,
      example,
    },
  };
}

export function generateEquipment(
  input: RuleSetInput,
  difficulty: QuizDifficulty,
  count: number,
  locale: Locale,
  random: () => number,
): GeneratedQuestion[] {
  const { rules } = input;
  const fr = locale === 'fr';
  const settings = DIFFICULTY_SETTINGS[difficulty];
  const weapons = rules.items.filter(
    (item) => WEAPON_CATEGORIES.includes(item.category) && item.price > 0,
  );
  const source = fr
    ? `Référentiel économique v${input.version} (fichiers du jeu).`
    : `Economy referential v${input.version} (game files).`;
  const categories = [...new Set(weapons.map((item) => item.category))].map(
    (category) => CATEGORY_LABELS[category][locale],
  );
  const category = (): GeneratedQuestion => {
    const item = pick(weapons, random);
    const label = CATEGORY_LABELS[item.category][locale];
    return {
      prompt: fr
        ? `Catégorie de l’arme ${name(item, locale)} ?`
        : `Category of the ${name(item, locale)}?`,
      explanation: `${name(item, locale)} : ${label}. ${source}`,
      content: { type: 'SINGLE', ...choices(label, categories, settings.choices, random) },
    };
  };
  const sidesQuestion = (): GeneratedQuestion => {
    const item = pick(weapons, random);
    const correct = sideLabel(item.sides, locale);
    const options = ['T', 'CT', fr ? 'Les deux camps' : 'Both sides'];
    const items = options.map((label, index) => ({ id: `c${index + 1}`, label }));
    return {
      prompt: fr
        ? `Quel camp peut acheter l’arme ${name(item, locale)} ?`
        : `Which side can buy the ${name(item, locale)}?`,
      explanation: `${name(item, locale)} : ${correct}. ${source}`,
      content: {
        type: 'SINGLE',
        choices: items,
        correct: items.find((option) => option.label === correct)?.id ?? 'c3',
      },
    };
  };
  const matching = (): GeneratedQuestion | null => {
    const size = difficulty === 'EASY' ? 3 : difficulty === 'MEDIUM' ? 4 : 5;
    const byPrice = new Map<number, EconomyItem>();
    for (const item of shuffled(weapons, random)) {
      if (!byPrice.has(item.price)) byPrice.set(item.price, item);
    }
    const selection = [...byPrice.values()].slice(0, size);
    if (selection.length < 3) return null;
    return {
      prompt: fr ? 'Associez chaque arme à son prix.' : 'Match each weapon with its price.',
      explanation: selection
        .map((item) => `${name(item, locale)} : ${money(item.price, locale)}`)
        .join(' · '),
      content: {
        type: 'MATCHING',
        pairs: selection.map((item, index) => ({
          id: `p${index + 1}`,
          left: name(item, locale),
          right: money(item.price, locale),
        })),
      },
    };
  };
  const restricted = (): GeneratedQuestion | null => {
    const side = random() < 0.5 ? ('T' as const) : ('CT' as const);
    const exclusive = weapons.filter((item) => item.sides.length === 1 && item.sides[0] === side);
    const others = weapons.filter((item) => !(item.sides.length === 1 && item.sides[0] === side));
    if (exclusive.length < 2 || others.length < 2) return null;
    const correct = shuffled(exclusive, random).slice(0, 2 + Math.floor(random() * 2));
    const wrong = shuffled(others, random).slice(0, settings.choices + 1 - correct.length);
    const all = shuffled([...correct, ...wrong], random);
    const items = all.map((item, index) => ({ id: `c${index + 1}`, label: name(item, locale) }));
    return {
      prompt: fr
        ? `Sélectionnez les armes réservées aux ${side}.`
        : `Select the weapons only the ${side} side can buy.`,
      explanation: `${correct.map((item) => name(item, locale)).join(', ')}. ${source}`,
      content: {
        type: 'MULTIPLE',
        choices: items,
        correct: items
          .filter((option) => correct.some((item) => name(item, locale) === option.label))
          .map((option) => option.id),
      },
    };
  };
  return assemble(count, [category, sidesQuestion, matching, restricted], random);
}

export function generateRules(
  input: RuleSetInput,
  difficulty: QuizDifficulty,
  count: number,
  locale: Locale,
  random: () => number,
): GeneratedQuestion[] {
  const { rules } = input;
  const fr = locale === 'fr';
  const source = fr
    ? `Référentiel économique v${input.version} (fichiers du jeu, paramètres confirmés par l’administration).`
    : `Economy referential v${input.version} (game files, parameters confirmed by the administrators).`;
  const facts: { fr: string; en: string; value: number; unit: string | null }[] = [
    {
      fr: 'Nombre maximal de rounds d’un match, hors prolongation',
      en: 'Maximum rounds in a match, excluding overtime',
      value: rules.match.maxRounds,
      unit: null,
    },
    {
      fr: 'Nombre maximal de rounds d’une prolongation',
      en: 'Maximum rounds in one overtime',
      value: rules.match.overtime.maxRounds,
      unit: null,
    },
    {
      fr: 'Argent de départ en prolongation',
      en: 'Starting money in overtime',
      value: rules.match.overtime.startMoney,
      unit: '$',
    },
    {
      fr: 'Grenades portées au maximum par un joueur',
      en: 'Maximum grenades carried by a player',
      value: rules.grenades.total,
      unit: null,
    },
    {
      fr: 'Flashbangs portées au maximum',
      en: 'Maximum flashbangs carried',
      value: rules.grenades.flashbang,
      unit: null,
    },
    {
      fr: 'Prix du casque pour un joueur qui a déjà un gilet',
      en: 'Helmet price for a player who already has kevlar',
      value: rules.helmetUpgradePrice,
      unit: '$',
    },
    {
      fr: 'Argent maximal d’un joueur',
      en: 'Maximum money per player',
      value: rules.money.max,
      unit: '$',
    },
  ];
  if (rules.match.halftime) {
    facts.push({
      fr: 'Round après lequel les équipes changent de camp (mi-temps)',
      en: 'Round after which teams switch sides (halftime)',
      value: rules.match.maxRounds / 2,
      unit: null,
    });
  }
  const factories = facts.map((fact) => (): GeneratedQuestion => {
    const display = fact.unit === '$' ? money(fact.value, locale) : String(fact.value);
    const pool = facts.filter((other) => other.unit === fact.unit).map((other) => other.value);
    const content: QuestionContent =
      fact.unit === '$'
        ? numericOrChoice(fact.value, pool, difficulty, locale, random)
        : difficulty === 'HARD'
          ? { type: 'NUMERIC', value: fact.value, tolerance: 0, unit: null }
          : {
              type: 'SINGLE',
              ...choices(
                String(fact.value),
                [fact.value - 2, fact.value - 1, fact.value + 1, fact.value + 2, ...pool]
                  .filter((value) => value > 0)
                  .map(String),
                DIFFICULTY_SETTINGS[difficulty].choices,
                random,
              ),
            };
    return {
      prompt: `${fact[locale]} ?`,
      explanation: `${fact[locale]} : ${display}. ${source}`,
      content,
    };
  });
  const switchQuestion = (): GeneratedQuestion => {
    const yes = fr ? 'Oui' : 'Yes';
    const no = fr ? 'Non' : 'No';
    const correct = rules.match.overtime.switchAtStart ? yes : no;
    return {
      prompt: fr
        ? 'Les équipes changent-elles de camp au début de chaque prolongation ?'
        : 'Do teams switch sides at the start of each overtime?',
      explanation: `${correct}. ${source}`,
      content: {
        type: 'SINGLE',
        choices: [
          { id: 'c1', label: yes },
          { id: 'c2', label: no },
        ],
        correct: correct === yes ? 'c1' : 'c2',
      },
    };
  };
  return assemble(count, [...factories, switchQuestion], random);
}

// ─────────────────────────────────────────────────────────────────────────────
// Lineups de l'espace de l'utilisateur (« quel stuff, où ? »)
// ─────────────────────────────────────────────────────────────────────────────

export interface LineupInput {
  id: string;
  title: string;
  mapSlug: string;
  mapName: { fr: string; en: string };
  throw: { x: number; y: number; floor: 'MAIN' | 'LOWER' };
  landing: { x: number; y: number; floor: 'MAIN' | 'LOWER' };
}

export function generateLineups(
  lineups: readonly LineupInput[],
  difficulty: QuizDifficulty,
  count: number,
  locale: Locale,
  random: () => number,
): GeneratedQuestion[] {
  if (lineups.length < QUIZ_LIMITS.minLineups) throw new GeneratorUnavailable('not-enough-lineups');
  const fr = locale === 'fr';
  const radius = DIFFICULTY_SETTINGS[difficulty].radius;
  const landing = (): GeneratedQuestion => {
    const lineup = pick(lineups, random);
    const sameFloor = lineup.throw.floor === lineup.landing.floor;
    return {
      prompt: fr
        ? `${lineup.mapName.fr} : où atterrit « ${lineup.title} » ?`
        : `${lineup.mapName.en}: where does “${lineup.title}” land?`,
      explanation: fr
        ? `Point d’impact de la lineup (zone de ${radius} unités). Le repère indique le lancer.`
        : `Landing point of the lineup (${radius}-unit area). The marker shows the throw.`,
      content: {
        type: 'MAP_POINT',
        mapSlug: lineup.mapSlug,
        floor: lineup.landing.floor,
        marker: sameFloor ? { x: lineup.throw.x, y: lineup.throw.y } : null,
        zones: [{ x: lineup.landing.x, y: lineup.landing.y, radius }],
      },
    };
  };
  const origin = (): GeneratedQuestion => {
    const lineup = pick(lineups, random);
    const sameFloor = lineup.throw.floor === lineup.landing.floor;
    return {
      prompt: fr
        ? `${lineup.mapName.fr} : d’où se lance « ${lineup.title} » ?`
        : `${lineup.mapName.en}: where is “${lineup.title}” thrown from?`,
      explanation: fr
        ? `Position de lancer de la lineup (zone de ${radius} unités). Le repère indique l’impact.`
        : `Throw position of the lineup (${radius}-unit area). The marker shows the landing.`,
      content: {
        type: 'MAP_POINT',
        mapSlug: lineup.mapSlug,
        floor: lineup.throw.floor,
        marker: sameFloor ? { x: lineup.landing.x, y: lineup.landing.y } : null,
        zones: [{ x: lineup.throw.x, y: lineup.throw.y, radius }],
      },
    };
  };
  return assemble(count, [landing, origin], random);
}
