import type { useFormatter } from 'next-intl';
import type {
  LeetifyPlayerStatKey,
  LeetifyProfileStatKey,
  LeetifyRecentMatch,
  Metric,
} from '@/lib/api-types';

/**
 * Regroupements d'affichage (propres à Pika Tactics). Les métriques gardent
 * le nom et la valeur fournis par Leetify : aucune n'est renommée, remise à
 * l'échelle, convertie en pourcentage ni recalculée.
 */
export const PROFILE_STAT_GROUPS = [
  {
    key: 'aim',
    metrics: [
      'accuracy_enemy_spotted',
      'accuracy_head',
      'counter_strafing_good_shots_ratio',
      'preaim',
      'reaction_time_ms',
      'spray_accuracy',
    ],
  },
  {
    key: 'utility',
    metrics: [
      'flashbang_hit_foe_avg_duration',
      'flashbang_hit_foe_per_flashbang',
      'flashbang_hit_friend_per_flashbang',
      'flashbang_leading_to_kill',
      'flashbang_thrown',
      'he_foes_damage_avg',
      'he_friends_damage_avg',
      'utility_on_death_avg',
    ],
  },
  {
    key: 'opening',
    metrics: [
      'ct_opening_aggression_success_rate',
      'ct_opening_duel_success_percentage',
      't_opening_aggression_success_rate',
      't_opening_duel_success_percentage',
    ],
  },
  {
    key: 'trades',
    metrics: [
      'traded_deaths_success_percentage',
      'trade_kill_opportunities_per_round',
      'trade_kills_success_percentage',
    ],
  },
] as const satisfies readonly { key: string; metrics: readonly LeetifyProfileStatKey[] }[];

export const PLAYER_STAT_GROUPS = [
  {
    key: 'aim',
    metrics: [
      'accuracy',
      'accuracy_enemy_spotted',
      'accuracy_head',
      'preaim',
      'reaction_time',
      'spray_accuracy',
      'counter_strafing_shots_good_ratio',
      'shots_fired',
      'shots_hit_foe',
      'shots_hit_foe_head',
    ],
  },
  {
    key: 'utility',
    metrics: [
      'flashbang_thrown',
      'flashbang_hit_foe',
      'flashbang_hit_foe_avg_duration',
      'flashbang_leading_to_kill',
      'flashbang_hit_friend',
      'flash_assist',
      'he_thrown',
      'he_foes_damage_avg',
      'he_friends_damage_avg',
      'molotov_thrown',
      'smoke_thrown',
      'utility_on_death_avg',
    ],
  },
  {
    key: 'trades',
    metrics: [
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
    ],
  },
  {
    key: 'rounds',
    metrics: [
      'rounds_count',
      'rounds_won',
      'rounds_lost',
      'rounds_survived',
      'rounds_survived_percentage',
      'ct_leetify_rating',
      't_leetify_rating',
      'multi1k',
      'multi2k',
      'multi3k',
      'multi4k',
      'multi5k',
    ],
  },
] as const satisfies readonly { key: string; metrics: readonly LeetifyPlayerStatKey[] }[];

export const SCOREBOARD_COLUMNS = [
  'leetify_rating',
  'total_kills',
  'total_deaths',
  'total_assists',
  'kd_ratio',
  'dpr',
  'total_hs_kills',
  'mvps',
] as const satisfies readonly LeetifyPlayerStatKey[];

export const HISTORY_COLUMNS = [
  'leetify_rating',
  'total_kills',
  'total_deaths',
  'total_assists',
  'kd_ratio',
  'dpr',
] as const satisfies readonly LeetifyPlayerStatKey[];

/** Valeur affichée telle quelle (séparateur décimal de la langue), « — » si absente. */
export function metricText(format: ReturnType<typeof useFormatter>, value: Metric): string {
  return typeof value === 'number' ? format.number(value, { maximumFractionDigits: 2 }) : '—';
}

export interface MapBreakdown {
  map: string;
  matches: number;
  outcomes: Record<string, number>;
}

/**
 * Décompte par carte des matchs récents renvoyés par Leetify (calcul de
 * Pika Tactics, affiché comme tel) : nombre de matchs et résultats tels que
 * Leetify les nomme. Aucune métrique Leetify n'est moyennée ni recalculée.
 */
export function mapBreakdown(matches: readonly LeetifyRecentMatch[]): MapBreakdown[] {
  const byMap = new Map<string, MapBreakdown>();
  for (const match of matches) {
    const map = match.map_name ?? '—';
    const entry = byMap.get(map) ?? { map, matches: 0, outcomes: {} };
    entry.matches += 1;
    const outcome = match.outcome ?? '—';
    entry.outcomes[outcome] = (entry.outcomes[outcome] ?? 0) + 1;
    byMap.set(map, entry);
  }
  return [...byMap.values()].sort((a, b) => b.matches - a.matches || a.map.localeCompare(b.map));
}
