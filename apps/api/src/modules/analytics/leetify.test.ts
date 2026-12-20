import { describe, expect, it } from 'vitest';
import { parseRetryAfter } from './leetify.client';
import {
  compactMatches,
  leetifyGameIdSchema,
  leetifyMatchListSchema,
  leetifyProfileSchema,
  parseLeetify,
} from './leetify.schemas';

describe('Retry-After', () => {
  it('secondes, date HTTP, bornes et défaut', () => {
    expect(parseRetryAfter('120')).toBe(120);
    expect(parseRetryAfter('0')).toBe(1);
    expect(parseRetryAfter('999999')).toBe(86_400);
    const now = Date.parse('2026-12-19T10:00:00Z');
    expect(parseRetryAfter('Sat, 19 Dec 2026 10:01:30 GMT', now)).toBe(90);
    expect(parseRetryAfter(null)).toBe(60);
    expect(parseRetryAfter('bientôt')).toBe(60);
  });
});

describe('schémas Leetify', () => {
  it('retire les champs non documentés ou non utilisés, garde les valeurs telles quelles', () => {
    const parsed = leetifyProfileSchema.parse({
      steam64_id: '76561197960265001',
      name: 'Joueur fictif',
      rating: { aim: 70.1, positioning: null },
      bans: [{ platform: 'x', platform_nickname: 'y', banned_since: 'z' }],
      unknown_field: 1,
    });
    expect(parsed).toEqual({
      steam64_id: '76561197960265001',
      name: 'Joueur fictif',
      rating: { aim: 70.1, positioning: null },
    });
  });

  it('rejette un type incorrect', () => {
    expect(
      leetifyProfileSchema.safeParse({ steam64_id: '1', rating: { aim: 'élevé' } }).success,
    ).toBe(false);
    expect(leetifyProfileSchema.safeParse({ steam64_id: 'abc' }).success).toBe(false);
  });

  it('champ d’un type inattendu : retiré seul, anomalies sans valeur', () => {
    const match = (id: string) => ({
      id,
      map_name: 'dev-training-grounds',
      rank: 987654,
      rank_type: 987654,
      leetify_rating: 0.04,
      score: [13, 'onze'],
    });
    const result = parseLeetify(leetifyProfileSchema, {
      steam64_id: '76561197960265001',
      rating: { aim: 'élevé', positioning: 55.2 },
      recent_matches: [match('a'), match('b')],
    });
    expect(result.success).toBe(true);
    if (!result.success) throw new Error('profil rejeté');
    // `rank` et `rank_type` ne sont pas conservés ; les autres valeurs sont intactes.
    expect(result.data).toEqual({
      steam64_id: '76561197960265001',
      rating: { positioning: 55.2 },
      recent_matches: [
        { id: 'a', map_name: 'dev-training-grounds', leetify_rating: 0.04, score: [13, null] },
        { id: 'b', map_name: 'dev-training-grounds', leetify_rating: 0.04, score: [13, null] },
      ],
    });
    expect(result.issues).toEqual([
      {
        path: 'rating.aim',
        code: 'invalid_type',
        expected: 'number',
        received: 'string',
        count: 1,
      },
      {
        path: 'recent_matches.*.score.*',
        code: 'invalid_type',
        expected: 'number',
        received: 'string',
        count: 2,
      },
    ]);
    // Aucune valeur reçue ne figure dans ce qui est journalisé.
    expect(JSON.stringify(result.issues)).not.toMatch(/élevé|onze|987654/);
  });

  it('structure différente ou identifiant absent : réponse rejetée', () => {
    const missingId = parseLeetify(leetifyProfileSchema, { name: 'Joueur fictif' });
    expect(missingId).toMatchObject({
      success: false,
      blocking: [{ path: 'steam64_id', code: 'invalid_type', received: 'undefined' }],
    });
    expect(parseLeetify(leetifyProfileSchema, 'texte').success).toBe(false);
    expect(parseLeetify(leetifyMatchListSchema, [{ map_name: 'x' }]).success).toBe(false);
    // Un historique conforme passe sans anomalie.
    expect(parseLeetify(leetifyMatchListSchema, [{ id: 'm1' }])).toEqual({
      success: true,
      data: [{ id: 'm1' }],
      issues: [],
    });
  });

  it('identifiant de match : pas de séparateur de chemin', () => {
    expect(leetifyGameIdSchema.safeParse('fff00000-0000-4000-8000-000000000001').success).toBe(
      true,
    );
    expect(leetifyGameIdSchema.safeParse('../v3/profile').success).toBe(false);
  });

  it('compaction : ligne du joueur seulement, plus récent d’abord', () => {
    const row = (steam64_id: string) => ({ steam64_id, total_kills: 10 });
    const compact = compactMatches(
      [
        { id: 'a', finished_at: '2026-12-01T00:00:00Z', stats: [row('1'), row('2')] },
        { id: 'b', finished_at: '2026-12-05T00:00:00Z', stats: [row('2')] },
      ],
      '1',
    );
    expect(compact.map((match) => match.id)).toEqual(['b', 'a']);
    expect(compact[0]?.player).toBeNull();
    expect(compact[1]?.player).toEqual(row('1'));
    expect(compact[1]).not.toHaveProperty('stats');
  });
});
