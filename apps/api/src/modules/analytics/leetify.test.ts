import { describe, expect, it } from 'vitest';
import { parseRetryAfter } from './leetify.client';
import { compactMatches, leetifyGameIdSchema, leetifyProfileSchema } from './leetify.schemas';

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
