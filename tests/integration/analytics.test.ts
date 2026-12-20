import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  fictiveGameId,
  fictiveMatch,
  fictiveMatches,
  fictiveProfile,
} from '../fixtures/leetify-fictive';
import {
  CSRF,
  LEETIFY_TEST_KEY,
  LEETIFY_TEST_URL,
  createHarness,
  createUser,
  resetData,
  type Harness,
} from './harness';

type User = Awaited<ReturnType<typeof createUser>>;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

/** Routeur de l'API Leetify simulée, par chemin. */
function serve(h: Harness, routes: Record<string, (url: URL) => Response | Promise<Response>>) {
  h.leetify.mockImplementation(async (input) => {
    const url = new URL(input);
    const route = routes[url.pathname];
    if (!route) return json({ error: 'not found' }, 404);
    return route(url);
  });
}

function standardRoutes(names: Record<string, string> = {}) {
  return {
    '/v3/profile': (url: URL) => {
      const steamId = url.searchParams.get('steam64_id') ?? '';
      return json(fictiveProfile(steamId, names[steamId] ?? 'Joueur fictif'));
    },
    '/v3/profile/matches': (url: URL) =>
      json(fictiveMatches(url.searchParams.get('steam64_id') ?? '')),
  };
}

const calls = (h: Harness, path: string) =>
  h.leetify.mock.calls.filter(([url]) => new URL(url).pathname === path).length;

async function team(h: Harness, members: { user: User; role?: 'OWNER' | 'PLAYER' }[]) {
  return h.db.team.create({
    data: {
      slug: `team-${Math.random().toString(36).slice(2, 8)}`,
      name: 'Équipe test',
      members: {
        create: members.map(({ user, role }) => ({
          userId: user.id,
          role: role ?? 'PLAYER',
          inGameRoles: [],
        })),
      },
    },
  });
}

describe('Analytics Leetify (v0.7)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  const get = (user: User, url: string) =>
    h.app.inject({ method: 'GET', url, headers: { cookie: user.cookie } });
  const post = (user: User, url: string, payload?: object) =>
    h.app.inject({
      method: 'POST',
      url,
      headers: { cookie: user.cookie, ...CSRF },
      ...(payload ? { payload } : {}),
    });

  it('profil : appel authentifié, champs non documentés retirés, cache temporaire ≤ 8 h', async () => {
    serve(h, standardRoutes());
    const user = await createUser(h);
    expect((await get(user, '/api/v1/analytics/status')).json()).toEqual({
      configured: true,
      shareWithTeams: false,
    });

    const first = await get(user, '/api/v1/analytics/players/me');
    expect(first.statusCode).toBe(200);
    const body = first.json();
    expect(body.subject).toMatchObject({ userId: user.id, steamId64: user.steamId64, self: true });
    expect(body.profile).toMatchObject({
      steam64_id: user.steamId64,
      rating: { aim: 70.1, positioning: 55.2 },
      stats: { reaction_time_ms: 512, accuracy_head: 18.02 },
    });
    expect(body.profile.bans).toBeUndefined();
    expect(body.profile.recent_teammates).toBeUndefined();
    expect(first.body).not.toContain(LEETIFY_TEST_KEY);
    const age = Date.parse(body.source.expiresAt) - Date.parse(body.source.fetchedAt);
    expect(age).toBeGreaterThan(0);
    expect(age).toBeLessThanOrEqual(8 * 3600 * 1000);

    const [url, init] = h.leetify.mock.calls[0] ?? [];
    expect(url).toBe(`${LEETIFY_TEST_URL}/v3/profile?steam64_id=${user.steamId64}`);
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${LEETIFY_TEST_KEY}`);

    // Deuxième lecture : servie par le cache (aucun nouvel appel).
    expect((await get(user, '/api/v1/analytics/players/me')).statusCode).toBe(200);
    expect(h.leetify).toHaveBeenCalledTimes(1);
    const ttl = await h.redis.ttl(`pika:leetify:c:profile:${user.steamId64}`);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(28_800);
    const raw = await h.redis.get(`pika:leetify:c:profile:${user.steamId64}`);
    expect(raw).not.toContain('platform_nickname');
    // Aucune donnée Leetify en base.
    const audit = await h.db.auditLog.findMany();
    expect(JSON.stringify(audit)).not.toContain('Joueur fictif');
  });

  it('requêtes identiques simultanées dédupliquées', async () => {
    const user = await createUser(h);
    h.leetify.mockImplementation(async (input) => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      const steamId = new URL(input).searchParams.get('steam64_id') ?? '';
      return json(fictiveProfile(steamId));
    });
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => get(user, '/api/v1/analytics/players/me')),
    );
    expect(responses.map((response) => response.statusCode)).toEqual([200, 200, 200, 200, 200]);
    expect(h.leetify).toHaveBeenCalledTimes(1);
  });

  it('429 : Retry-After respecté, plus aucun appel pendant la pause', async () => {
    const [a, b] = [await createUser(h), await createUser(h)];
    h.leetify.mockResolvedValue(json({ message: 'slow down' }, 429, { 'retry-after': '120' }));
    const limited = await get(a, '/api/v1/analytics/players/me');
    expect(limited.statusCode).toBe(503);
    expect(limited.json().error.details).toEqual({
      reason: 'LEETIFY_RATE_LIMITED',
      retryAfterSeconds: 120,
    });
    expect(limited.headers['retry-after']).toBe('120');

    const paused = await get(b, '/api/v1/analytics/players/me');
    expect(paused.statusCode).toBe(503);
    expect(paused.json().error.details.reason).toBe('LEETIFY_RATE_LIMITED');
    expect(paused.json().error.details.retryAfterSeconds).toBeGreaterThan(100);
    expect(h.leetify).toHaveBeenCalledTimes(1);
  });

  it('champ non conforme retiré seul ; réponse sans identifiant rejetée et non mise en cache ; 404 = aucune donnée, cache effacé', async () => {
    const user = await createUser(h);
    const profile = fictiveProfile(user.steamId64);
    // Type différent de la spécification (constaté avec l'API réelle sur
    // `rank_type`) : le champ est retiré, le reste du profil est servi.
    h.leetify.mockResolvedValueOnce(
      json({
        ...profile,
        rating: { ...profile.rating, aim: 'élevé' },
        recent_matches: profile.recent_matches.map((match) => ({ ...match, rank_type: 11 })),
      }),
    );
    const partial = await get(user, '/api/v1/analytics/players/me');
    expect(partial.statusCode).toBe(200);
    expect(partial.json().profile.rating).toMatchObject({ positioning: 55.2 });
    expect(partial.json().profile.rating.aim).toBeUndefined();
    expect(partial.json().profile.recent_matches).toHaveLength(3);
    expect(partial.json().profile.recent_matches[0].rank_type).toBeUndefined();
    await h.redis.del(`pika:leetify:c:profile:${user.steamId64}`);

    const { steam64_id: _omitted, ...withoutId } = profile;
    h.leetify.mockResolvedValueOnce(json(withoutId));
    const invalid = await get(user, '/api/v1/analytics/players/me');
    expect(invalid.statusCode).toBe(503);
    expect(invalid.json().error.details.reason).toBe('LEETIFY_INVALID_RESPONSE');
    expect(await h.redis.exists(`pika:leetify:c:profile:${user.steamId64}`)).toBe(0);

    // Historique en cache, puis le profil disparaît chez Leetify.
    serve(h, standardRoutes());
    expect((await get(user, '/api/v1/analytics/players/me/matches')).statusCode).toBe(200);
    expect(await h.redis.exists(`pika:leetify:c:matches:${user.steamId64}`)).toBe(1);
    h.leetify.mockResolvedValueOnce(json({ message: 'not found' }, 404));
    const missing = await get(user, '/api/v1/analytics/players/me');
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.details.reason).toBe('LEETIFY_NO_DATA');
    expect(await h.redis.exists(`pika:leetify:c:matches:${user.steamId64}`)).toBe(0);
  });

  it('pannes répétées : coupe-circuit, plus d’appel pendant 30 s', async () => {
    const users = await Promise.all(Array.from({ length: 6 }, () => createUser(h)));
    h.leetify.mockResolvedValue(json({ message: 'boom' }, 502));
    for (const user of users.slice(0, 5)) {
      const response = await get(user, '/api/v1/analytics/players/me');
      expect(response.json().error.details.reason).toBe('LEETIFY_UNAVAILABLE');
    }
    const blocked = await get(users[5] as User, '/api/v1/analytics/players/me');
    expect(blocked.statusCode).toBe(503);
    expect(blocked.json().error.details.reason).toBe('LEETIFY_UNAVAILABLE');
    expect(h.leetify).toHaveBeenCalledTimes(5);
  });

  it('coéquipiers : visibles seulement avec partage activé et équipe commune', async () => {
    serve(h, standardRoutes());
    const [a, b, outsider] = [await createUser(h), await createUser(h), await createUser(h)];
    await team(h, [{ user: a, role: 'OWNER' }, { user: b }]);

    const hidden = await get(a, `/api/v1/analytics/players/${b.id}`);
    expect(hidden.statusCode).toBe(404);
    expect(h.leetify).not.toHaveBeenCalled();

    const enabled = await h.app.inject({
      method: 'PATCH',
      url: '/api/v1/users/me/preferences',
      headers: { cookie: b.cookie, ...CSRF },
      payload: { shareLeetifyWithTeams: true },
    });
    expect(enabled.statusCode).toBe(200);
    expect(enabled.json().preferences.shareLeetifyWithTeams).toBe(true);
    expect(
      await h.db.auditLog.count({ where: { action: 'user.analytics.sharing', actorId: b.id } }),
    ).toBe(1);

    const visible = await get(a, `/api/v1/analytics/players/${b.id}`);
    expect(visible.statusCode).toBe(200);
    expect(visible.json().subject).toMatchObject({ userId: b.id, self: false });
    // Hors équipe commune : introuvable, même avec le partage activé.
    expect((await get(outsider, `/api/v1/analytics/players/${b.id}`)).statusCode).toBe(404);
  });

  it('historique compacté ; détail servi seulement pour un match de l’historique', async () => {
    serve(h, {
      ...standardRoutes(),
      '/v2/matches/fff00000-0000-4000-8000-000000000002': () =>
        json(fictiveMatch(2, '76561197960265001', 'Joueur fictif')),
    });
    const user = await createUser(h);
    const history = await get(user, '/api/v1/analytics/players/me/matches');
    expect(history.statusCode).toBe(200);
    const matches = history.json().matches;
    expect(matches).toHaveLength(3);
    expect(matches[0].player.steam64_id).toBe(user.steamId64);
    expect(matches[0].stats).toBeUndefined();
    expect(history.body).not.toContain('Adversaire fictif');

    const detail = await get(user, `/api/v1/analytics/players/me/matches/${fictiveGameId(2)}`);
    expect(detail.statusCode).toBe(200);
    expect(detail.json().match.stats).toHaveLength(2);

    const unknown = await get(user, `/api/v1/analytics/players/me/matches/${fictiveGameId(99)}`);
    expect(unknown.statusCode).toBe(404);
    expect(calls(h, `/v2/matches/${fictiveGameId(99)}`)).toBe(0);
    expect(
      (await get(user, '/api/v1/analytics/players/me/matches/..%2Fv3%2Fprofile')).statusCode,
    ).toBe(400);
  });

  it('équipe : statut par membre, non-membre 404', async () => {
    const [owner, sharing, privateOne, absent, outsider] = await Promise.all(
      Array.from({ length: 5 }, () => createUser(h)),
    );
    serve(h, {
      ...standardRoutes(),
      '/v3/profile': (url) =>
        url.searchParams.get('steam64_id') === absent?.steamId64
          ? json({ message: 'not found' }, 404)
          : json(fictiveProfile(url.searchParams.get('steam64_id') ?? '')),
    });
    const created = await team(h, [
      { user: owner as User, role: 'OWNER' },
      { user: sharing as User },
      { user: privateOne as User },
      { user: absent as User },
    ]);
    await h.db.userPreference.updateMany({
      where: { userId: { in: [sharing?.id ?? '', absent?.id ?? ''] } },
      data: { shareLeetifyWithTeams: true },
    });

    const response = await get(owner as User, `/api/v1/teams/${created.slug}/analytics`);
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.configured).toBe(true);
    expect(body.truncated).toBe(false);
    const status = Object.fromEntries(
      body.members.map((member: { user: { id: string }; status: string }) => [
        member.user.id,
        member.status,
      ]),
    );
    expect(status).toEqual({
      [owner?.id ?? '']: 'not_shared',
      [sharing?.id ?? '']: 'ok',
      [privateOne?.id ?? '']: 'not_shared',
      [absent?.id ?? '']: 'no_data',
    });
    const ok = body.members.find((member: { status: string }) => member.status === 'ok');
    expect(ok.summary.rating.aim).toBe(70.1);
    expect(ok.summary.ranks.premier).toBe(15234);
    expect(calls(h, '/v3/profile')).toBe(2);

    expect(
      (await get(outsider as User, `/api/v1/teams/${created.slug}/analytics`)).statusCode,
    ).toBe(404);
  });

  it('rafraîchissement manuel : CSRF exigé, délai minimal respecté', async () => {
    serve(h, standardRoutes());
    const user = await createUser(h);
    expect((await get(user, '/api/v1/analytics/players/me')).statusCode).toBe(200);
    const noCsrf = await h.app.inject({
      method: 'POST',
      url: '/api/v1/analytics/me/refresh',
      headers: { cookie: user.cookie },
    });
    expect(noCsrf.statusCode).toBe(403);
    const refreshed = await post(user, '/api/v1/analytics/me/refresh');
    expect(refreshed.statusCode).toBe(200);
    expect(calls(h, '/v3/profile')).toBe(2);
    const again = await post(user, '/api/v1/analytics/me/refresh');
    expect(again.statusCode).toBe(429);
    expect(Number(again.headers['retry-after'])).toBeGreaterThan(0);
    expect(calls(h, '/v3/profile')).toBe(2);
  });

  it('administration : usage, vérification de clé, purge du cache (journalisées)', async () => {
    serve(h, {
      ...standardRoutes(),
      '/api-key/validate': () => json({ ok: true }),
    });
    const [admin, user] = [await createUser(h, { role: 'ADMIN' }), await createUser(h)];
    await get(user, '/api/v1/analytics/players/me');
    await get(user, '/api/v1/analytics/players/me');

    expect((await get(user, '/api/v1/admin/leetify')).statusCode).toBe(403);
    const status = await get(admin, '/api/v1/admin/leetify');
    expect(status.statusCode).toBe(200);
    const body = status.json();
    expect(body).toMatchObject({
      configured: true,
      limits: { perMinute: 50, perDay: 9000, host: 'leetify.test' },
      budget: { minuteUsed: 1, dayUsed: 1 },
      cooldownUntil: null,
      cachedEntries: 1,
    });
    expect(body.usage[0]).toMatchObject({ calls: 1, cacheHits: 1, success: 1 });
    expect(status.body).not.toContain(LEETIFY_TEST_KEY);
    expect(status.body).not.toContain('Joueur fictif');

    const valid = await post(admin, '/api/v1/admin/leetify/validate');
    expect(valid.json()).toEqual({ valid: true });
    h.leetify.mockResolvedValueOnce(json({ message: 'invalid key' }, 401));
    expect((await post(admin, '/api/v1/admin/leetify/validate')).json()).toEqual({
      valid: false,
    });

    const purge = await post(admin, '/api/v1/admin/leetify/cache/purge');
    expect(purge.json()).toEqual({ deleted: 1 });
    expect(await h.redis.exists(`pika:leetify:c:profile:${user.steamId64}`)).toBe(0);
    const actions = (await h.db.auditLog.findMany({ where: { actorId: admin.id } })).map(
      (entry) => entry.action,
    );
    expect(actions.sort()).toEqual([
      'admin.leetify.purge',
      'admin.leetify.validate',
      'admin.leetify.validate',
    ]);
  });

  it('suppression du compte : cache Leetify effacé', async () => {
    serve(h, standardRoutes());
    const user = await createUser(h);
    await get(user, '/api/v1/analytics/players/me');
    await get(user, '/api/v1/analytics/players/me/matches');
    const deleted = await h.app.inject({
      method: 'DELETE',
      url: '/api/v1/users/me',
      headers: { cookie: user.cookie, ...CSRF },
      payload: { confirmation: 'DELETE' },
    });
    expect(deleted.statusCode).toBe(204);
    expect(
      await h.redis.exists(
        `pika:leetify:c:profile:${user.steamId64}`,
        `pika:leetify:c:matches:${user.steamId64}`,
      ),
    ).toBe(0);
  });
});

describe('Analytics Leetify : budget et délai', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness({
      env: { LEETIFY_RATE_PER_MINUTE: '2', LEETIFY_TIMEOUT_MS: '100' },
    });
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  it('budget par minute : appel refusé localement, sans solliciter Leetify', async () => {
    serve(h, standardRoutes());
    const users = await Promise.all(Array.from({ length: 3 }, () => createUser(h)));
    for (const user of users.slice(0, 2)) {
      const response = await h.app.inject({
        method: 'GET',
        url: '/api/v1/analytics/players/me',
        headers: { cookie: user.cookie },
      });
      expect(response.statusCode).toBe(200);
    }
    const refused = await h.app.inject({
      method: 'GET',
      url: '/api/v1/analytics/players/me',
      headers: { cookie: (users[2] as User).cookie },
    });
    expect(refused.statusCode).toBe(503);
    expect(refused.json().error.details.reason).toBe('LEETIFY_BUDGET_EXHAUSTED');
    expect(h.leetify).toHaveBeenCalledTimes(2);
  });

  it('délai dépassé : indisponible', async () => {
    h.leetify.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const user = await createUser(h);
    const response = await h.app.inject({
      method: 'GET',
      url: '/api/v1/analytics/players/me',
      headers: { cookie: user.cookie },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.details.reason).toBe('LEETIFY_UNAVAILABLE');
  });
});

describe('Analytics Leetify : non configuré', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness({ leetifyKey: null });
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  it('état de configuration propre, aucune statistique simulée, aucun appel', async () => {
    const user = await createUser(h);
    const status = await h.app.inject({
      method: 'GET',
      url: '/api/v1/analytics/status',
      headers: { cookie: user.cookie },
    });
    expect(status.json()).toEqual({ configured: false, shareWithTeams: false });
    const profile = await h.app.inject({
      method: 'GET',
      url: '/api/v1/analytics/players/me',
      headers: { cookie: user.cookie },
    });
    expect(profile.statusCode).toBe(503);
    expect(profile.json().error.details).toEqual({ reason: 'LEETIFY_NOT_CONFIGURED' });
    expect(h.leetify).not.toHaveBeenCalled();
  });
});
