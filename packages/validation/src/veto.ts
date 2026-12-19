import { z } from 'zod';
import { safeText } from './common';
import { mapSlugSchema } from './maps';

/**
 * Veto des cartes (Match Center, v0.8, ADR 0020). Les règles dépendent de
 * chaque compétition : elles sont décrites par l'utilisateur (suite d'étapes),
 * éventuellement à partir d'un **exemple** à adapter. Aucune règle n'est
 * présentée comme universelle. Logique pure, partagée par l'API (contrôle) et
 * l'interface (simulation).
 */

export const MATCH_FORMATS = ['BO1', 'BO3', 'BO5'] as const;
export type MatchFormat = (typeof MATCH_FORMATS)[number];

/** Nombre de cartes jouées selon le format. */
export const FORMAT_MAP_COUNT: Record<MatchFormat, number> = { BO1: 1, BO3: 3, BO5: 5 };

/** Ordre dans le veto : l'équipe qui commence (FIRST) et l'autre (SECOND). */
export const VETO_TEAMS = ['FIRST', 'SECOND'] as const;
export type VetoTeam = (typeof VETO_TEAMS)[number];

export const VETO_ACTIONS = ['BAN', 'PICK'] as const;
export type VetoAction = (typeof VETO_ACTIONS)[number];

/** Choix du côté de départ d'une carte choisie (pick). */
export const PICK_SIDE_RULES = ['OPPONENT', 'PICKER', 'KNIFE', 'UNSPECIFIED'] as const;
export type PickSideRule = (typeof PICK_SIDE_RULES)[number];

/** Choix du côté de départ de la carte restante (décisive). */
export const DECIDER_SIDE_RULES = ['FIRST', 'SECOND', 'KNIFE', 'UNSPECIFIED'] as const;
export type DeciderSideRule = (typeof DECIDER_SIDE_RULES)[number];

/** Qui commence le veto, du point de vue de l'équipe. */
export const VETO_STARTERS = ['US', 'THEM'] as const;
export type VetoStarter = (typeof VETO_STARTERS)[number];

export const MAX_VETO_POOL = 12;
export const MAX_VETO_STEPS = MAX_VETO_POOL - 1;

export const vetoStepSchema = z
  .object({
    team: z.enum(VETO_TEAMS),
    action: z.enum(VETO_ACTIONS),
    /** Côté de départ d'une carte choisie ; ignoré pour un ban. */
    side: z.enum(PICK_SIDE_RULES).default('UNSPECIFIED'),
  })
  .strict();
export type VetoStep = z.infer<typeof vetoStepSchema>;

export const VETO_PRESET_IDS = [
  'bo1-alternate-bans',
  'bo3-ban-pick-ban',
  'bo5-ban-four-picks',
] as const;
export type VetoPresetId = (typeof VETO_PRESET_IDS)[number];

export const vetoRuleSchema = z
  .object({
    version: z.literal(1),
    /** Exemple d'origine (information) ; null = règle personnalisée. */
    preset: z.enum(VETO_PRESET_IDS).nullable(),
    steps: z.array(vetoStepSchema).max(MAX_VETO_STEPS),
    /** La carte restante après les étapes est jouée (décisive). */
    decider: z
      .object({ side: z.enum(DECIDER_SIDE_RULES) })
      .strict()
      .nullable(),
  })
  .strict();
export type VetoRule = z.infer<typeof vetoRuleSchema>;

/** Pool vide accepté (aucune carte Active Duty configurée) : signalé par `vetoRuleIssues`. */
export const vetoPoolSchema = z
  .array(mapSlugSchema)
  .max(MAX_VETO_POOL)
  .refine((pool) => new Set(pool).size === pool.length, 'Carte en double');

const preferenceSchema = z
  .array(mapSlugSchema)
  .max(MAX_VETO_POOL)
  .refine((list) => new Set(list).size === list.length, 'Carte en double');

/** Document de veto d'un match (JSON versionné, colonne `matches.veto`). */
export const matchVetoSchema = z
  .object({
    version: z.literal(1),
    rule: vetoRuleSchema,
    pool: vetoPoolSchema,
    /** Qui commence (inconnu tant que le tirage n'a pas eu lieu). */
    starter: z.enum(VETO_STARTERS).nullable(),
    /** Planification : préférences (meilleure carte d'abord), jamais publiées. */
    plan: z
      .object({
        ours: preferenceSchema,
        theirs: preferenceSchema,
        notes: safeText(0, 1000),
      })
      .strict(),
    /** Veto réel : carte de chaque étape, dans l'ordre. null = pas encore saisi. */
    result: z.array(mapSlugSchema).max(MAX_VETO_STEPS).nullable(),
  })
  .strict();
export type MatchVeto = z.infer<typeof matchVetoSchema>;

const alternate = (count: number, action: VetoAction, side: PickSideRule = 'UNSPECIFIED') =>
  Array.from({ length: count }, (_, index): VetoStep => ({
    team: index % 2 === 0 ? 'FIRST' : 'SECOND',
    action,
    side,
  }));

/**
 * Exemples courants, **à vérifier dans le règlement de chaque compétition** :
 * ordre des bans et des picks, nombre de cartes et choix des côtés varient.
 */
export const VETO_PRESETS: readonly {
  id: VetoPresetId;
  format: MatchFormat;
  poolSize: number;
  rule: VetoRule;
}[] = [
  {
    id: 'bo1-alternate-bans',
    format: 'BO1',
    poolSize: 7,
    rule: {
      version: 1,
      preset: 'bo1-alternate-bans',
      steps: alternate(6, 'BAN'),
      decider: { side: 'UNSPECIFIED' },
    },
  },
  {
    id: 'bo3-ban-pick-ban',
    format: 'BO3',
    poolSize: 7,
    rule: {
      version: 1,
      preset: 'bo3-ban-pick-ban',
      steps: [...alternate(2, 'BAN'), ...alternate(2, 'PICK', 'OPPONENT'), ...alternate(2, 'BAN')],
      decider: { side: 'UNSPECIFIED' },
    },
  },
  {
    id: 'bo5-ban-four-picks',
    format: 'BO5',
    poolSize: 7,
    rule: {
      version: 1,
      preset: 'bo5-ban-four-picks',
      steps: [...alternate(2, 'BAN'), ...alternate(4, 'PICK', 'OPPONENT')],
      decider: { side: 'UNSPECIFIED' },
    },
  },
];

export function presetFor(format: MatchFormat) {
  const preset = VETO_PRESETS.find((entry) => entry.format === format);
  if (!preset) throw new Error(`Aucun exemple pour ${format}`);
  return preset;
}

export type VetoIssue =
  | { code: 'PLAYED_COUNT'; expected: number; actual: number }
  | { code: 'POOL_SIZE'; expected: number; actual: number }
  | { code: 'PLAN_OUTSIDE_POOL'; maps: string[] }
  | { code: 'RESULT_INVALID'; index: number; reason: VetoReplayError['code'] }
  | { code: 'RESULT_INCOMPLETE' }
  | { code: 'RESULT_WITHOUT_STARTER' };

/** Cartes jouées selon la règle (picks + décisive). */
export function playedCount(rule: VetoRule): number {
  return rule.steps.filter((step) => step.action === 'PICK').length + (rule.decider ? 1 : 0);
}

/** Taille de pool attendue par la règle (chaque étape retire une carte). */
export function requiredPoolSize(rule: VetoRule): number {
  return rule.steps.length + (rule.decider ? 1 : 0);
}

/** Cohérence d'une règle avec le format et la taille du pool. */
export function vetoRuleIssues(rule: VetoRule, format: MatchFormat, poolSize: number): VetoIssue[] {
  const issues: VetoIssue[] = [];
  const played = playedCount(rule);
  if (played !== FORMAT_MAP_COUNT[format]) {
    issues.push({ code: 'PLAYED_COUNT', expected: FORMAT_MAP_COUNT[format], actual: played });
  }
  const required = requiredPoolSize(rule);
  if (required !== poolSize) {
    issues.push({ code: 'POOL_SIZE', expected: required, actual: poolSize });
  }
  return issues;
}

export interface VetoTurn {
  index: number;
  team: VetoTeam;
  action: VetoAction;
  side: PickSideRule;
}

export interface PlayedMap {
  map: string;
  /** Équipe qui a choisi la carte, ou carte restante. */
  pickedBy: VetoTeam | 'DECIDER';
  side: PickSideRule | DeciderSideRule;
}

export interface VetoState {
  remaining: string[];
  done: (VetoTurn & { map: string })[];
  next: VetoTurn | null;
  played: PlayedMap[];
  complete: boolean;
}

export interface VetoReplayError {
  index: number;
  code: 'UNKNOWN_MAP' | 'MAP_UNAVAILABLE' | 'TOO_MANY_CHOICES';
}

/** Rejoue une suite de choix ; s'arrête à la première erreur (état du préfixe valide). */
export function replayVeto(
  rule: VetoRule,
  pool: readonly string[],
  choices: readonly string[],
): { state: VetoState; error: VetoReplayError | null } {
  const remaining = [...pool];
  const done: VetoState['done'] = [];
  const played: PlayedMap[] = [];
  let error: VetoReplayError | null = null;
  for (const [index, map] of choices.entries()) {
    const step = rule.steps[index];
    if (!step) {
      error = { index, code: 'TOO_MANY_CHOICES' };
      break;
    }
    if (!pool.includes(map)) {
      error = { index, code: 'UNKNOWN_MAP' };
      break;
    }
    const position = remaining.indexOf(map);
    if (position === -1) {
      error = { index, code: 'MAP_UNAVAILABLE' };
      break;
    }
    remaining.splice(position, 1);
    done.push({ index, ...step, map });
    if (step.action === 'PICK') played.push({ map, pickedBy: step.team, side: step.side });
  }
  const nextIndex = done.length;
  const nextStep = rule.steps[nextIndex];
  const next = nextStep ? { index: nextIndex, ...nextStep } : null;
  let complete = false;
  if (!next) {
    if (rule.decider) {
      const [decider] = remaining;
      if (remaining.length === 1 && decider) {
        played.push({ map: decider, pickedBy: 'DECIDER', side: rule.decider.side });
        complete = true;
      }
    } else {
      complete = true;
    }
  }
  return { state: { remaining, done, next, played, complete }, error };
}

/** Équipe (nous / eux) qui joue un rôle du veto, selon qui commence. */
export function vetoSideOf(team: VetoTeam, starter: VetoStarter): VetoStarter {
  if (team === 'FIRST') return starter;
  return starter === 'US' ? 'THEM' : 'US';
}

function rank(preference: readonly string[], map: string): number {
  const index = preference.indexOf(map);
  return index === -1 ? Number.POSITIVE_INFINITY : index;
}

/**
 * Choix suggéré par un ordre de préférence (meilleure carte d'abord) : un ban
 * retire la carte la moins souhaitée (cartes non classées d'abord), un pick
 * prend la plus souhaitée. Égalité : ordre du pool. `null` sans carte restante.
 */
export function suggestChoice(
  remaining: readonly string[],
  action: VetoAction,
  preference: readonly string[],
): string | null {
  let best: string | null = null;
  let bestRank = action === 'BAN' ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
  for (const map of remaining) {
    const value = rank(preference, map);
    if (best === null || (action === 'BAN' ? value > bestRank : value < bestRank)) {
      best = map;
      bestRank = value;
    }
  }
  return best;
}

export interface VetoSimulation {
  choices: string[];
  state: VetoState;
  /** Étape où la simulation s'arrête faute de préférences pour l'équipe concernée. */
  waitingFor: (VetoTurn & { actor: VetoStarter }) | null;
  error: VetoReplayError | null;
}

/**
 * Simulation : rejoue les choix fixés, puis complète chaque étape avec les
 * préférences de l'équipe concernée (les nôtres, ou celles supposées de
 * l'adversaire). S'arrête si une équipe n'a aucune préférence.
 */
export function simulateVeto(
  rule: VetoRule,
  pool: readonly string[],
  options: {
    starter: VetoStarter;
    ours: readonly string[];
    theirs: readonly string[];
    fixed?: readonly string[];
  },
): VetoSimulation {
  const choices = [...(options.fixed ?? [])];
  let replay = replayVeto(rule, pool, choices);
  if (replay.error) {
    return {
      choices: choices.slice(0, replay.state.done.length),
      state: replay.state,
      waitingFor: null,
      error: replay.error,
    };
  }
  while (replay.state.next) {
    const turn = replay.state.next;
    const actor = vetoSideOf(turn.team, options.starter);
    const preference = actor === 'US' ? options.ours : options.theirs;
    if (preference.length === 0) {
      return { choices, state: replay.state, waitingFor: { ...turn, actor }, error: null };
    }
    const choice = suggestChoice(replay.state.remaining, turn.action, preference);
    if (!choice) break;
    choices.push(choice);
    replay = replayVeto(rule, pool, choices);
  }
  return { choices, state: replay.state, waitingFor: null, error: replay.error };
}

/** Contrôles complets d'un document de veto pour un format donné. */
export function matchVetoIssues(veto: MatchVeto, format: MatchFormat): VetoIssue[] {
  const issues = vetoRuleIssues(veto.rule, format, veto.pool.length);
  const outside = [...veto.plan.ours, ...veto.plan.theirs].filter(
    (map) => !veto.pool.includes(map),
  );
  if (outside.length > 0) issues.push({ code: 'PLAN_OUTSIDE_POOL', maps: [...new Set(outside)] });
  if (veto.result) {
    if (!veto.starter) issues.push({ code: 'RESULT_WITHOUT_STARTER' });
    const replay = replayVeto(veto.rule, veto.pool, veto.result);
    if (replay.error) {
      issues.push({ code: 'RESULT_INVALID', index: replay.error.index, reason: replay.error.code });
    } else if (!replay.state.complete) {
      issues.push({ code: 'RESULT_INCOMPLETE' });
    }
  }
  return issues;
}

/** Cartes jouées issues du veto réel, avec l'équipe qui les a choisies (nous / eux). */
export function playedMapsFromResult(
  veto: MatchVeto,
): { map: string; pickedBy: VetoStarter | 'DECIDER' }[] | null {
  if (!veto.result || !veto.starter) return null;
  const replay = replayVeto(veto.rule, veto.pool, veto.result);
  if (replay.error || !replay.state.complete) return null;
  const starter = veto.starter;
  return replay.state.played.map((entry) => ({
    map: entry.map,
    pickedBy: entry.pickedBy === 'DECIDER' ? 'DECIDER' : vetoSideOf(entry.pickedBy, starter),
  }));
}

/**
 * Règle générique pour un pool quelconque (règle personnalisée, pas un
 * exemple) : bans alternés jusqu'à ce qu'il reste autant de cartes que le
 * format en joue, puis picks alternés, puis carte restante.
 */
export function genericRule(format: MatchFormat, poolSize: number): VetoRule {
  const maps = FORMAT_MAP_COUNT[format];
  if (poolSize < maps) return { version: 1, preset: null, steps: [], decider: null };
  return {
    version: 1,
    preset: null,
    steps: [...alternate(poolSize - maps, 'BAN'), ...alternate(maps - 1, 'PICK', 'OPPONENT')],
    decider: { side: 'UNSPECIFIED' },
  };
}

/** Document de veto initial d'un match : exemple du format si le pool convient. */
export function initialMatchVeto(format: MatchFormat, pool: readonly string[]): MatchVeto {
  const preset = presetFor(format);
  const rule = preset.poolSize === pool.length ? preset.rule : genericRule(format, pool.length);
  return {
    version: 1,
    rule,
    pool: [...pool],
    starter: null,
    plan: { ours: [], theirs: [], notes: '' },
    result: null,
  };
}
