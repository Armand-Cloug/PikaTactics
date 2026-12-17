import { describe, expect, it, vi } from 'vitest';
import { fetchSteamProfile, sanitizeAvatarUrl } from './steam-profile';

describe('sanitizeAvatarUrl', () => {
  it('accepte uniquement le CDN Steam en HTTPS', () => {
    expect(sanitizeAvatarUrl('https://avatars.steamstatic.com/abc_full.jpg')).toBe(
      'https://avatars.steamstatic.com/abc_full.jpg',
    );
    expect(sanitizeAvatarUrl('http://avatars.steamstatic.com/abc.jpg')).toBeNull();
    expect(sanitizeAvatarUrl('https://steamstatic.com.evil.example/a.jpg')).toBeNull();
    expect(sanitizeAvatarUrl('javascript:alert(1)')).toBeNull();
  });
});

describe('fetchSteamProfile', () => {
  it('extrait nom et avatar du joueur demandé', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({
        response: {
          players: [
            {
              steamid: '76561197960287930',
              personaname: ' Pika\u0007 ',
              avatarfull: 'https://avatars.steamstatic.com/x_full.jpg',
            },
          ],
        },
      }),
    );
    await expect(fetchSteamProfile('76561197960287930', 'key', fetchImpl)).resolves.toEqual({
      personaName: 'Pika',
      avatarUrl: 'https://avatars.steamstatic.com/x_full.jpg',
    });
  });

  it('retourne null sur réponse invalide ou erreur réseau', async () => {
    await expect(
      fetchSteamProfile(
        '76561197960287930',
        'key',
        vi.fn(async () => Response.json({ nope: 1 })),
      ),
    ).resolves.toBeNull();
    await expect(
      fetchSteamProfile(
        '76561197960287930',
        'key',
        vi.fn(async () => {
          throw new Error('down');
        }),
      ),
    ).resolves.toBeNull();
  });
});
