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
 * que de rejeter tout le profil. Les types, eux, sont stricts.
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
  rank: metric,
  rank_type: text.nullable().optional(),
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

/** Identifiant de match Leetify (UUID dans la pratique), validé avant tout appel. */
export const leetifyGameIdSchema = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);
