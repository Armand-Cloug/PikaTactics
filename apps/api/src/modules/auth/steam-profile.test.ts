import { describe, expect, it, vi } from 'vitest';
import {
  fetchSteamCommunityProfile,
  fetchSteamProfile,
  loadSteamProfile,
  sanitizeAvatarUrl,
} from './steam-profile';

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

const ID = '76561197960287930';
/** Réponse au format du profil public Steam (valeurs de test). */
const communityXml = (overrides: { id?: string; name?: string; avatar?: string } = {}) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<profile>
	<steamID64>${overrides.id ?? ID}</steamID64>
	<steamID>${overrides.name ?? '<![CDATA[Pika & Co]]>'}</steamID>
	<privacyState>private</privacyState>
	<avatarIcon><![CDATA[https://avatars.steamstatic.com/x.jpg]]></avatarIcon>
	<avatarFull>${overrides.avatar ?? '<![CDATA[https://avatars.steamstatic.com/x_full.jpg]]>'}</avatarFull>
</profile>`;

describe('fetchSteamCommunityProfile', () => {
  it('lit pseudo et avatar du profil public, sans clé', async () => {
    const fetchImpl = vi.fn(async () => new Response(communityXml()));
    await expect(fetchSteamCommunityProfile(ID, fetchImpl)).resolves.toEqual({
      personaName: 'Pika & Co',
      avatarUrl: 'https://avatars.steamstatic.com/x_full.jpg',
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      `https://steamcommunity.com/profiles/${ID}/?xml=1`,
      expect.objectContaining({ redirect: 'error' }),
    );
  });

  it('texte hors CDATA : entités décodées ; avatar hors CDN Steam ignoré', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(communityXml({ name: 'A &amp; B', avatar: 'https://evil.example/a.jpg' })),
    );
    await expect(fetchSteamCommunityProfile(ID, fetchImpl)).resolves.toEqual({
      personaName: 'A & B',
      avatarUrl: null,
    });
  });

  it('autre SteamID, page d’erreur, statut HTTP ou identifiant invalide : null', async () => {
    const other = vi.fn(async () => new Response(communityXml({ id: '76561197960287931' })));
    await expect(fetchSteamCommunityProfile(ID, other)).resolves.toBeNull();
    const error = vi.fn(
      async () =>
        new Response(
          '<response><error><![CDATA[The specified profile could not be found.]]></error></response>',
        ),
    );
    await expect(fetchSteamCommunityProfile(ID, error)).resolves.toBeNull();
    const limited = vi.fn(async () => new Response('busy', { status: 429 }));
    await expect(fetchSteamCommunityProfile(ID, limited)).resolves.toBeNull();
    const never = vi.fn(async () => new Response(communityXml()));
    await expect(fetchSteamCommunityProfile('../../x', never)).resolves.toBeNull();
    expect(never).not.toHaveBeenCalled();
  });
});

describe('loadSteamProfile', () => {
  it('API officielle avec clé, profil public sinon ou en cas d’échec', async () => {
    const official = vi.fn(async () =>
      Response.json({ response: { players: [{ steamid: ID, personaname: 'Officiel' }] } }),
    );
    await expect(loadSteamProfile(ID, 'key', official)).resolves.toMatchObject({
      personaName: 'Officiel',
    });
    expect(official).toHaveBeenCalledTimes(1);

    const community = vi.fn(async () => new Response(communityXml()));
    await expect(loadSteamProfile(ID, undefined, community)).resolves.toMatchObject({
      personaName: 'Pika & Co',
    });

    const fallback = vi.fn(async (url: string) =>
      url.startsWith('https://api.steampowered.com/')
        ? new Response('forbidden', { status: 403 })
        : new Response(communityXml()),
    );
    await expect(loadSteamProfile(ID, 'bad-key', fallback)).resolves.toMatchObject({
      personaName: 'Pika & Co',
    });
    expect(fallback).toHaveBeenCalledTimes(2);
  });
});
