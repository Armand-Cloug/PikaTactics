import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, createUser, CSRF, PUBLIC_URL, resetData, type Harness } from './harness';

const STEAM_ID = '76561197960287930';
const VALID = 'ns:http://specs.openid.net/auth/2.0\nis_valid:true\n';
/** Profil public Steam simulé (format de steamcommunity.com/profiles/<id>?xml=1). */
const PROFILE = `<profile><steamID64>${STEAM_ID}</steamID64><steamID><![CDATA[Pika Player]]></steamID><avatarFull><![CDATA[https://avatars.steamstatic.com/test_full.jpg]]></avatarFull></profile>`;

function cookieValue(setCookie: string | string[] | undefined, name: string): string | undefined {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const entry of list) {
    const [pair] = entry.split(';');
    const [key, value] = (pair ?? '').split('=');
    if (key === name) return value;
  }
  return undefined;
}

function steamCallbackQuery(
  state: string,
  nonce = `${new Date().toISOString().slice(0, 19)}Z${Math.random()}`,
) {
  const returnTo = `${PUBLIC_URL}/api/v1/auth/steam/callback?state=${state}`;
  return new URLSearchParams({
    state,
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'id_res',
    'openid.op_endpoint': 'https://steamcommunity.com/openid/login',
    'openid.claimed_id': `https://steamcommunity.com/openid/id/${STEAM_ID}`,
    'openid.identity': `https://steamcommunity.com/openid/id/${STEAM_ID}`,
    'openid.return_to': returnTo,
    'openid.response_nonce': nonce,
    'openid.assoc_handle': '1234567890',
    'openid.signed': 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
    'openid.sig': 'c2ln',
  }).toString();
}

describe('authentification Steam et sessions', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());
  beforeEach(async () => {
    await resetData(h);
    h.steam.mockReset();
    h.steam.mockImplementation(async (url) =>
      url.startsWith('https://steamcommunity.com/profiles/')
        ? new Response(PROFILE)
        : new Response(VALID),
    );
  });

  async function startLogin(returnTo = '/en/teams') {
    const response = await h.app.inject({
      method: 'GET',
      url: `/api/v1/auth/steam/login?returnTo=${encodeURIComponent(returnTo)}`,
    });
    expect(response.statusCode).toBe(303);
    const state = cookieValue(response.headers['set-cookie'], 'pika_auth_state');
    expect(state).toBeTruthy();
    return state as string;
  }

  it('connexion complète : assertion vérifiée, compte créé, session ouverte, redirection locale', async () => {
    const state = await startLogin('/en/teams');
    const callback = await h.app.inject({
      method: 'GET',
      url: `/api/v1/auth/steam/callback?${steamCallbackQuery(state)}`,
      headers: { cookie: `pika_auth_state=${state}` },
    });
    expect(callback.statusCode).toBe(303);
    expect(callback.headers.location).toBe(`${PUBLIC_URL}/en/teams`);
    const token = cookieValue(callback.headers['set-cookie'], 'pika_session');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Vérification OpenID puis profil public (pas de clé Steam Web API configurée).
    expect(h.steam).toHaveBeenCalledTimes(2);
    expect(h.steam.mock.calls[1]?.[0]).toBe(
      `https://steamcommunity.com/profiles/${STEAM_ID}/?xml=1`,
    );

    const user = await h.db.user.findUniqueOrThrow({
      where: { steamId64: STEAM_ID },
      include: { preference: true },
    });
    expect(user.personaName).toBe('Pika Player');
    expect(user.avatarUrl).toBe('https://avatars.steamstatic.com/test_full.jpg');
    expect(user.platformRole).toBe('USER');
    expect(user.preference?.locale).toBe('en');
    const stored = await h.db.session.findFirstOrThrow({ where: { userId: user.id } });
    expect(stored.tokenHash).not.toContain(token as string);

    const session = await h.app.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: { cookie: `pika_session=${token}` },
    });
    expect(session.json().user.steamId64).toBe(STEAM_ID);
    expect(session.json().user.permissions).toEqual([]);
    expect(await h.db.auditLog.count({ where: { action: 'auth.login' } })).toBe(1);
  });

  it('refuse un état absent ou ne correspondant pas au cookie (login CSRF)', async () => {
    const state = await startLogin();
    const response = await h.app.inject({
      method: 'GET',
      url: `/api/v1/auth/steam/callback?${steamCallbackQuery(state)}`,
      headers: { cookie: 'pika_auth_state=another-state' },
    });
    expect(response.statusCode).toBe(303);
    expect(response.headers.location).toContain('/login?error=state');
    expect(h.steam).not.toHaveBeenCalled();
    expect(await h.db.user.count()).toBe(0);
  });

  it('un état ne peut servir qu’une fois et un nonce rejoué est refusé', async () => {
    // Même nonce pour les deux connexions (calculé une seule fois : deux
    // calculs pourraient tomber de part et d'autre d'une seconde).
    const nonce = `${new Date().toISOString().slice(0, 19)}Zfixed`;
    const state = await startLogin();
    const query = steamCallbackQuery(state, nonce);
    const first = await h.app.inject({
      method: 'GET',
      url: `/api/v1/auth/steam/callback?${query}`,
      headers: { cookie: `pika_auth_state=${state}` },
    });
    expect(first.headers.location).toBe(`${PUBLIC_URL}/en/teams`);
    const replayState = await h.app.inject({
      method: 'GET',
      url: `/api/v1/auth/steam/callback?${query}`,
      headers: { cookie: `pika_auth_state=${state}` },
    });
    expect(replayState.headers.location).toContain('error=state');

    const second = await startLogin();
    const secondQuery = steamCallbackQuery(second, nonce);
    const replayNonce = await h.app.inject({
      method: 'GET',
      url: `/api/v1/auth/steam/callback?${secondQuery}`,
      headers: { cookie: `pika_auth_state=${second}` },
    });
    expect(replayNonce.headers.location).toContain('error=steam');
  });

  it('refuse l’ouverture de session si Steam invalide la signature', async () => {
    h.steam.mockImplementation(
      async () => new Response('ns:http://specs.openid.net/auth/2.0\nis_valid:false\n'),
    );
    const state = await startLogin();
    const response = await h.app.inject({
      method: 'GET',
      url: `/api/v1/auth/steam/callback?${steamCallbackQuery(state)}`,
      headers: { cookie: `pika_auth_state=${state}` },
    });
    expect(response.headers.location).toContain('error=steam');
    expect(cookieValue(response.headers['set-cookie'], 'pika_session')).toBeUndefined();
    expect(await h.db.session.count()).toBe(0);
  });

  it('refuse la connexion d’un compte banni', async () => {
    await h.db.user.create({
      data: { steamId64: STEAM_ID, bannedAt: new Date(), banReason: 'test' },
    });
    const state = await startLogin();
    const response = await h.app.inject({
      method: 'GET',
      url: `/api/v1/auth/steam/callback?${steamCallbackQuery(state)}`,
      headers: { cookie: `pika_auth_state=${state}` },
    });
    expect(response.headers.location).toContain('error=banned');
    expect(await h.db.session.count()).toBe(0);
  });

  it('ignore une destination de retour externe', async () => {
    const state = await startLogin('https://evil.example/steal');
    const response = await h.app.inject({
      method: 'GET',
      url: `/api/v1/auth/steam/callback?${steamCallbackQuery(state)}`,
      headers: { cookie: `pika_auth_state=${state}` },
    });
    expect(response.headers.location).toBe(`${PUBLIC_URL}/fr/dashboard`);
  });

  it('déconnexion : CSRF exigé, session révoquée côté serveur', async () => {
    const user = await createUser(h);
    const noHeader = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: user.cookie },
    });
    expect(noHeader.statusCode).toBe(403);
    const badOrigin = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: user.cookie, 'x-pika-csrf': '1', origin: 'https://evil.example' },
    });
    expect(badOrigin.statusCode).toBe(403);
    const crossSite = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: user.cookie, 'x-pika-csrf': '1', 'sec-fetch-site': 'cross-site' },
    });
    expect(crossSite.statusCode).toBe(403);

    const ok = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: user.cookie, ...CSRF },
    });
    expect(ok.statusCode).toBe(204);
    const after = await h.app.inject({
      method: 'GET',
      url: '/api/v1/users/me',
      headers: { cookie: user.cookie },
    });
    expect(after.statusCode).toBe(401);
  });

  it('liste et révocation des autres sessions', async () => {
    const user = await createUser(h);
    const other = await h.app.sessions.create(user.id, 'other-device');
    const list = await h.app.inject({
      method: 'GET',
      url: '/api/v1/auth/sessions',
      headers: { cookie: user.cookie },
    });
    expect(list.json().sessions).toHaveLength(2);
    expect(list.json().sessions.filter((s: { current: boolean }) => s.current)).toHaveLength(1);

    const revoke = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/sessions/revoke-others',
      headers: { cookie: user.cookie, ...CSRF },
    });
    expect(revoke.json().revoked).toBe(1);
    expect(await h.app.sessions.resolve(other.token)).toBeNull();
    const me = await h.app.inject({
      method: 'GET',
      url: '/api/v1/users/me',
      headers: { cookie: user.cookie },
    });
    expect(me.statusCode).toBe(200);
  });

  it('un utilisateur ne peut pas révoquer la session d’un autre', async () => {
    const alice = await createUser(h);
    const bob = await createUser(h);
    const bobSession = await h.db.session.findFirstOrThrow({ where: { userId: bob.id } });
    const response = await h.app.inject({
      method: 'DELETE',
      url: `/api/v1/auth/sessions/${bobSession.id}`,
      headers: { cookie: alice.cookie, ...CSRF },
    });
    expect(response.statusCode).toBe(404);
    const stillValid = await h.app.inject({
      method: 'GET',
      url: '/api/v1/users/me',
      headers: { cookie: bob.cookie },
    });
    expect(stillValid.statusCode).toBe(200);
  });

  it('session expirée par inactivité refusée', async () => {
    const user = await createUser(h);
    await h.db.session.updateMany({
      where: { userId: user.id },
      data: { lastSeenAt: new Date(Date.now() - 8 * 86400000) },
    });
    const response = await h.app.inject({
      method: 'GET',
      url: '/api/v1/users/me',
      headers: { cookie: user.cookie },
    });
    expect(response.statusCode).toBe(401);
  });
});
