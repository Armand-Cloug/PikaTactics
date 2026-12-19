/**
 * Réponses Leetify FICTIVES, réservées aux tests (intégration et E2E).
 *
 * Elles suivent la forme documentée de l'API publique Leetify mais ne
 * proviennent d'aucun joueur ni d'aucun match réel : noms « fictif », carte
 * fictive `dev-training-grounds`, identifiants de match préfixés `fff`.
 * Elles ne sont jamais chargées par l'application elle-même.
 */

export const FICTIVE_MAP = 'dev-training-grounds';

const PROFILE_STATS = {
  accuracy_enemy_spotted: 31.5,
  accuracy_head: 18.02,
  counter_strafing_good_shots_ratio: 74.2,
  ct_opening_aggression_success_rate: 41.3,
  ct_opening_duel_success_percentage: 52.1,
  flashbang_hit_foe_avg_duration: 2.41,
  flashbang_hit_foe_per_flashbang: 0.72,
  flashbang_hit_friend_per_flashbang: 0.18,
  flashbang_leading_to_kill: 0.09,
  flashbang_thrown: 4.2,
  he_foes_damage_avg: 11.3,
  he_friends_damage_avg: 1.2,
  preaim: 9.8,
  reaction_time_ms: 512,
  spray_accuracy: 33.4,
  t_opening_aggression_success_rate: 38.7,
  t_opening_duel_success_percentage: 47.9,
  traded_deaths_success_percentage: 35.5,
  trade_kill_opportunities_per_round: 0.21,
  trade_kills_success_percentage: 44.4,
  utility_on_death_avg: 210.5,
};

export function fictiveGameId(index: number): string {
  return `fff00000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

export function fictivePlayerStats(steamId: string, name: string, team: number, seed = 1) {
  return {
    steam64_id: steamId,
    name,
    mvps: 2 + seed,
    preaim: 9.5,
    reaction_time: 0.55,
    accuracy: 0.21,
    accuracy_enemy_spotted: 0.3,
    accuracy_head: 0.17,
    shots_fired_enemy_spotted: 210,
    shots_fired: 420,
    shots_hit_enemy_spotted: 63,
    shots_hit_friend: 2,
    shots_hit_friend_head: 0,
    shots_hit_foe: 88,
    shots_hit_foe_head: 15,
    utility_on_death_avg: 180,
    he_foes_damage_avg: 12,
    he_friends_damage_avg: 0,
    he_thrown: 5,
    molotov_thrown: 4,
    smoke_thrown: 6,
    counter_strafing_shots_all: 120,
    counter_strafing_shots_bad: 30,
    counter_strafing_shots_good: 90,
    counter_strafing_shots_good_ratio: 0.75,
    flashbang_hit_foe: 9,
    flashbang_leading_to_kill: 2,
    flashbang_hit_foe_avg_duration: 2.3,
    flashbang_hit_friend: 1,
    flashbang_thrown: 8,
    flash_assist: 1,
    score: 40 + seed,
    initial_team_number: team,
    spray_accuracy: 0.32,
    total_kills: 15 + seed,
    total_deaths: 14,
    kd_ratio: Number(((15 + seed) / 14).toFixed(2)),
    rounds_survived: 8,
    rounds_survived_percentage: 36.4,
    dpr: 78.5 + seed,
    total_assists: 4,
    total_damage: 1727,
    leetify_rating: 0.02 * seed,
    ct_leetify_rating: 0.03,
    t_leetify_rating: 0.01,
    multi1k: 6,
    multi2k: 3,
    multi3k: 1,
    multi4k: 0,
    multi5k: 0,
    rounds_count: 22,
    rounds_won: team === 2 ? 13 : 9,
    rounds_lost: team === 2 ? 9 : 13,
    total_hs_kills: 7,
    trade_kill_opportunities: 5,
    trade_kill_attempts: 4,
    trade_kills_succeed: 2,
    trade_kill_attempts_percentage: 80,
    trade_kills_success_percentage: 50,
    trade_kill_opportunities_per_round: 0.23,
    traded_death_opportunities: 6,
    traded_death_attempts: 4,
    traded_deaths_succeed: 3,
    traded_death_attempts_percentage: 66.7,
    traded_deaths_success_percentage: 75,
    traded_deaths_opportunities_per_round: 0.27,
  };
}

/** Match fictif : le joueur suivi dans l'équipe 2, un adversaire fictif dans l'équipe 3. */
export function fictiveMatch(index: number, steamId: string, name: string) {
  return {
    id: fictiveGameId(index),
    finished_at: new Date(Date.UTC(2026, 11, 18 - index, 20, 0, 0)).toISOString(),
    data_source: 'matchmaking',
    map_name: FICTIVE_MAP,
    has_banned_player: false,
    team_scores: [
      { team_number: 2, score: 13 },
      { team_number: 3, score: 9 },
    ],
    stats: [
      fictivePlayerStats(steamId, name, 2, index),
      fictivePlayerStats('76561197960265999', 'Adversaire fictif', 3, 0),
    ],
  };
}

export function fictiveProfile(steamId: string, name = 'Joueur fictif') {
  return {
    privacy_mode: 'public',
    winrate: 0.52,
    total_matches: 120,
    first_match_date: '2025-01-04T18:00:00.000Z',
    name,
    steam64_id: steamId,
    id: `fictive-${steamId}`,
    // Champs documentés mais non conservés par Pika Tactics (doivent disparaître).
    bans: [
      { platform: 'fictive', platform_nickname: 'fictif', banned_since: '2025-02-01T00:00:00Z' },
    ],
    recent_teammates: [{ steam64_id: '76561197960265998', recent_matches_count: 3 }],
    ranks: {
      leetify: 1.23,
      premier: 15234,
      faceit: 7,
      faceit_elo: 1520,
      wingman: 12,
      renown: null,
      competitive: [{ map_name: FICTIVE_MAP, rank: 12 }],
    },
    rating: {
      aim: 70.1,
      positioning: 55.2,
      utility: 48.3,
      clutch: 0.12,
      opening: 0.03,
      ct_leetify: 0.01,
      t_leetify: -0.02,
    },
    stats: PROFILE_STATS,
    recent_matches: [1, 2, 3].map((index) => ({
      id: fictiveGameId(index),
      finished_at: new Date(Date.UTC(2026, 11, 18 - index, 20, 0, 0)).toISOString(),
      data_source: 'matchmaking',
      outcome: index === 2 ? 'loss' : 'win',
      rank: 15234,
      rank_type: 'premier',
      map_name: FICTIVE_MAP,
      leetify_rating: 0.02 * index,
      score: index === 2 ? [9, 13] : [13, 9],
      preaim: 9.5,
      reaction_time_ms: 540,
      accuracy_enemy_spotted: 30.2,
      accuracy_head: 17.1,
      spray_accuracy: 31.9,
    })),
  };
}

export function fictiveMatches(steamId: string, name = 'Joueur fictif', count = 3) {
  return Array.from({ length: count }, (_, index) => fictiveMatch(index + 1, steamId, name));
}
