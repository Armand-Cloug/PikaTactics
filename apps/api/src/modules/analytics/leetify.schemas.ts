import { z } from 'zod';

/**
 * Réponses de l'API publique Leetify (OpenAPI 3.1 publiée sur
 * https://api-public-docs.cs-prod.leetify.com/swagger.json, relue le
 * 2026-12-19). Seuls les champs documentés sont conservés : tout champ
 * inconnu est retiré à la validation. Les métriques gardent leur nom et
 * leur valeur d'origine ; aucune n'est recalculée ni remise à l'échelle.
 *
 * Les nombres sont acceptés `null` ou absents : la spécification ne marque
 * aucun champ obligatoire, et une métrique manquante s'affiche « — » plutôt
 * que de rejeter tout le profil. Les types, eux, sont stricts : une valeur
 * d'un autre type n'est jamais transmise, elle est retirée (`parseLeetify`).
 */
const metric = z.number().finite().nullable().optional();
const text = z.string().max(256);
const isoDate = z.string().max(64);

export const PROFILE_STAT_KEYS = [
  'accuracy_enemy_spotted',
  'accuracy_head',
  'counter_strafing_good_shots_ratio',
  'ct_opening_aggression_success_rate',
  'ct_opening_duel_success_percentage',
  'flashbang_hit_foe_avg_duration',
  'flashbang_hit_foe_per_flashbang',
  'flashbang_hit_friend_per_flashbang',
  'flashbang_leading_to_kill',
  'flashbang_thrown',
  'he_foes_damage_avg',
  'he_friends_damage_avg',
  'preaim',
  'reaction_time_ms',
  'spray_accuracy',
  't_opening_aggression_success_rate',
  't_opening_duel_success_percentage',
  'traded_deaths_success_percentage',
  'trade_kill_opportunities_per_round',
  'trade_kills_success_percentage',
  'utility_on_death_avg',
] as const;

export const RATING_KEYS = [
  'aim',
  'positioning',
  'utility',
  'clutch',
  'opening',
  'ct_leetify',
  't_leetify',
] as const;

export const RANK_KEYS = [
  'leetify',
  'premier',
  'faceit',
  'faceit_elo',
  'wingman',
  'renown',
] as const;

export const PLAYER_STAT_KEYS = [
  'mvps',
  'preaim',
  'reaction_time',
  'accuracy',
  'accuracy_enemy_spotted',
  'accuracy_head',
  'shots_fired_enemy_spotted',
  'shots_fired',
  'shots_hit_enemy_spotted',
  'shots_hit_friend',
  'shots_hit_friend_head',
  'shots_hit_foe',
  'shots_hit_foe_head',
  'utility_on_death_avg',
  'he_foes_damage_avg',
  'he_friends_damage_avg',
  'he_thrown',
  'molotov_thrown',
  'smoke_thrown',
  'counter_strafing_shots_all',
  'counter_strafing_shots_bad',
  'counter_strafing_shots_good',
  'counter_strafing_shots_good_ratio',
  'flashbang_hit_foe',
  'flashbang_leading_to_kill',
  'flashbang_hit_foe_avg_duration',
  'flashbang_hit_friend',
  'flashbang_thrown',
  'flash_assist',
  'score',
  'initial_team_number',
  'spray_accuracy',
  'total_kills',
  'total_deaths',
  'kd_ratio',
  'rounds_survived',
  'rounds_survived_percentage',
  'dpr',
  'total_assists',
  'total_damage',
  'leetify_rating',
  'ct_leetify_rating',
  't_leetify_rating',
  'multi1k',
  'multi2k',
  'multi3k',
  'multi4k',
  'multi5k',
  'rounds_count',
  'rounds_won',
  'rounds_lost',
  'total_hs_kills',
  'trade_kill_opportunities',
  'trade_kill_attempts',
  'trade_kills_succeed',
  'trade_kill_attempts_percentage',
  'trade_kills_success_percentage',
  'trade_kill_opportunities_per_round',
  'traded_death_opportunities',
  'traded_death_attempts',
  'traded_deaths_succeed',
  'traded_death_attempts_percentage',
  'traded_deaths_success_percentage',
  'traded_deaths_opportunities_per_round',
] as const;

const RECENT_MATCH_METRIC_KEYS = [
  'leetify_rating',
  'preaim',
  'reaction_time_ms',
  'accuracy_enemy_spotted',
  'accuracy_head',
  'spray_accuracy',
] as const;

function metrics<const K extends readonly string[]>(keys: K) {
  return z.object(
    Object.fromEntries(keys.map((key) => [key, metric])) as { [P in K[number]]: typeof metric },
  );
}

export const leetifyRatingSchema = metrics(RATING_KEYS);
export const leetifyStatsSchema = metrics(PROFILE_STAT_KEYS);

export const leetifyRanksSchema = metrics(RANK_KEYS).extend({
  competitive: z
    .array(z.object({ map_name: text, rank: metric }))
    .max(64)
    .optional(),
});

export const leetifyRecentMatchSchema = metrics(RECENT_MATCH_METRIC_KEYS).extend({
  id: text,
  finished_at: isoDate.nullable().optional(),
  data_source: text.nullable().optional(),
  outcome: text.nullable().optional(),
  // `rank` et `rank_type` ne sont pas conservés : aucune fonctionnalité ne les
  // affiche, et l'API réelle envoie `rank_type` sous un autre type que la
  // chaîne documentée (constaté en préproduction le 19/12/2026).
  map_name: text.nullable().optional(),
  score: z.array(metric).max(2).optional(),
});

export const leetifyProfileSchema = z.object({
  privacy_mode: text.nullable().optional(),
  winrate: metric,
  total_matches: metric,
  first_match_date: isoDate.nullable().optional(),
  name: text.nullable().optional(),
  steam64_id: z.string().regex(/^[0-9]{1,20}$/),
  id: text.nullable().optional(),
  ranks: leetifyRanksSchema.nullable().optional(),
  rating: leetifyRatingSchema.nullable().optional(),
  stats: leetifyStatsSchema.nullable().optional(),
  recent_matches: z.array(leetifyRecentMatchSchema).max(500).optional(),
  // `bans` (sanctions sur d'autres plateformes) et `recent_teammates` ne sont
  // pas conservés : ils ne servent aucune fonctionnalité de Pika Tactics.
});
export type LeetifyProfile = z.infer<typeof leetifyProfileSchema>;

export const leetifyPlayerStatsSchema = metrics(PLAYER_STAT_KEYS).extend({
  steam64_id: z.string().regex(/^[0-9]{1,20}$/),
  name: text.nullable().optional(),
});
export type LeetifyPlayerStats = z.infer<typeof leetifyPlayerStatsSchema>;

export const leetifyTeamScoreSchema = z.object({ team_number: metric, score: metric });

export const leetifyMatchSchema = z.object({
  id: text,
  finished_at: isoDate.nullable().optional(),
  data_source: text.nullable().optional(),
  map_name: text.nullable().optional(),
  has_banned_player: z.boolean().nullable().optional(),
  team_scores: z.array(leetifyTeamScoreSchema).max(2).optional(),
  stats: z.array(leetifyPlayerStatsSchema).max(20).optional(),
});
export type LeetifyMatch = z.infer<typeof leetifyMatchSchema>;

export const leetifyMatchListSchema = z.array(leetifyMatchSchema).max(1000);

/**
 * Historique compacté pour le cache : chaque match ne garde que la ligne du
 * joueur concerné (le détail complet est demandé à l'ouverture d'un match).
 */
export const compactMatchSchema = leetifyMatchSchema.omit({ stats: true }).extend({
  player: leetifyPlayerStatsSchema.nullable(),
});
export type CompactMatch = z.infer<typeof compactMatchSchema>;

export function compactMatches(matches: LeetifyMatch[], steamId: string): CompactMatch[] {
  return matches
    .map(({ stats, ...match }) => ({
      ...match,
      player: stats?.find((row) => row.steam64_id === steamId) ?? null,
    }))
    .sort((a, b) => (b.finished_at ?? '').localeCompare(a.finished_at ?? ''));
}

/** Anomalie d'une réponse Leetify : chemin générique et types, jamais la valeur reçue. */
export interface LeetifyIssue {
  path: string;
  code: string;
  expected?: string;
  received: string;
  count: number;
}

export type LeetifyParseResult<T> =
  | { success: true; data: T; issues: LeetifyIssue[] }
  | { success: false; issues: LeetifyIssue[]; blocking: LeetifyIssue[] };

function jsonType(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function valueAt(root: unknown, path: readonly PropertyKey[]): unknown {
  let current = root;
  for (const key of path) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<PropertyKey, unknown>)[key];
  }
  return current;
}

function summarize(issues: readonly z.core.$ZodIssue[], input: unknown): LeetifyIssue[] {
  const summary = new Map<string, LeetifyIssue>();
  for (const issue of issues) {
    const path = issue.path.map((key) => (typeof key === 'number' ? '*' : String(key))).join('.');
    const received = jsonType(valueAt(input, issue.path));
    const expected = 'expected' in issue ? String(issue.expected) : undefined;
    const id = `${path}|${issue.code}|${received}`;
    const existing = summary.get(id);
    if (existing) existing.count += 1;
    else summary.set(id, { path, code: issue.code, expected, received, count: 1 });
  }
  return [...summary.values()];
}

/** Retire un champ d'objet ou remplace un élément de liste par `null`. */
function discard(root: unknown, path: readonly PropertyKey[]): void {
  const key = path.at(-1);
  if (key === undefined) return;
  const parent = valueAt(root, path.slice(0, -1));
  if (Array.isArray(parent) && typeof key === 'number') parent[key] = null;
  else if (parent !== null && typeof parent === 'object') Reflect.deleteProperty(parent, key);
}

/**
 * Validation champ par champ d'une réponse Leetify. Un champ dont le type
 * diffère de la spécification est retiré (il s'affiche « — ») au lieu de
 * faire rejeter toute la réponse ; la réponse est alors revalidée. Elle n'est
 * rejetée que si elle reste invalide : structure différente ou champ requis
 * absent (identifiant du joueur ou du match). Les anomalies sont regroupées
 * par chemin générique (`recent_matches.*.rank_type`) avec le type reçu :
 * aucune valeur Leetify n'en sort, elles peuvent être journalisées.
 */
export function parseLeetify<S extends z.ZodType>(
  schema: S,
  input: unknown,
): LeetifyParseResult<z.infer<S>> {
  const first = schema.safeParse(input);
  if (first.success) return { success: true, data: first.data, issues: [] };
  const issues = summarize(first.error.issues, input);
  const repaired: unknown = structuredClone(input);
  for (const issue of first.error.issues) discard(repaired, issue.path);
  const second = schema.safeParse(repaired);
  if (second.success) return { success: true, data: second.data, issues };
  return { success: false, issues, blocking: summarize(second.error.issues, repaired) };
}

/** Identifiant de match Leetify (UUID dans la pratique), validé avant tout appel. */
export const leetifyGameIdSchema = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);
