import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createHarness,
  createUser,
  CSRF,
  INTERNAL_TOKEN,
  resetData,
  type Harness,
} from './harness';

describe('profil, préférences et RGPD', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  it('met à jour pseudo et préférences, rejette les champs inconnus', async () => {
    const user = await createUser(h);
    const profile = await h.app.inject({
      method: 'PATCH',
      url: '/api/v1/users/me',
      headers: { cookie: user.cookie, ...CSRF },
      payload: { displayName: '  Pika  ' },
    });
    expect(profile.statusCode).toBe(200);
    expect(profile.json().name).toBe('Pika');

    const prefs = await h.app.inject({
      method: 'PATCH',
      url: '/api/v1/users/me/preferences',
      headers: { cookie: user.cookie, ...CSRF },
      payload: { locale: 'en', profileVisibility: 'PRIVATE' },
    });
    expect(prefs.json().preferences).toMatchObject({ locale: 'en', profileVisibility: 'PRIVATE' });

    const injection = await h.app.inject({
      method: 'PATCH',
      url: '/api/v1/users/me',
      headers: { cookie: user.cookie, ...CSRF },
      payload: { platformRole: 'ADMIN' },
    });
    expect(injection.statusCode).toBe(400);
    expect((await h.db.user.findUniqueOrThrow({ where: { id: user.id } })).platformRole).toBe(
      'USER',
    );
  });

  it('export : données propres, sans empreinte de session', async () => {
    const user = await createUser(h);
    const response = await h.app.inject({
      method: 'GET',
      url: '/api/v1/users/me/export',
      headers: { cookie: user.cookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-disposition']).toContain('attachment');
    expect(response.body).not.toContain('tokenHash');
    expect(response.json().user.steamId64).toBe(user.steamId64);
  });

  it('suppression : bloquée si propriétaire d’une équipe avec membres, puis anonymisation de l’audit', async () => {
    const owner = await createUser(h);
    const member = await createUser(h);
    const created = await h.app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { cookie: owner.cookie, ...CSRF },
      payload: { name: 'Team One', slug: 'team-one' },
    });
    const team = created.json();
    await h.db.teamMember.create({
      data: { teamId: team.id, userId: member.id, role: 'PLAYER', inGameRoles: [] },
    });

    const blocked = await h.app.inject({
      method: 'DELETE',
      url: '/api/v1/users/me',
      headers: { cookie: owner.cookie, ...CSRF },
      payload: { confirmation: 'DELETE' },
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error.details.teams).toEqual(['team-one']);

    await h.db.teamMember.deleteMany({ where: { userId: member.id } });
    const deleted = await h.app.inject({
      method: 'DELETE',
      url: '/api/v1/users/me',
      headers: { cookie: owner.cookie, ...CSRF },
      payload: { confirmation: 'DELETE' },
    });
    expect(deleted.statusCode).toBe(204);
    expect(await h.db.user.findUnique({ where: { id: owner.id } })).toBeNull();
    expect(await h.db.team.count()).toBe(0);
    expect(await h.db.session.count({ where: { userId: owner.id } })).toBe(0);
    expect(await h.db.auditLog.count({ where: { actorId: owner.id } })).toBe(0);
    expect(await h.db.auditLog.count({ where: { action: 'user.delete', actorId: null } })).toBe(1);
  });
});

describe('équipes : RBAC et isolation', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  async function setup() {
    const owner = await createUser(h);
    const player = await createUser(h);
    const outsider = await createUser(h);
    const created = await h.app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { cookie: owner.cookie, ...CSRF },
      payload: { name: 'Alpha', slug: 'alpha', tag: 'ALP' },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ myRole: 'OWNER', memberCount: 1 });
    await h.db.teamMember.create({
      data: {
        teamId: created.json().id,
        userId: player.id,
        role: 'PLAYER',
        inGameRoles: ['AWPER'],
      },
    });
    return { owner, player, outsider };
  }

  it('un non-membre ne voit ni ne modifie l’équipe (404, aucune divulgation)', async () => {
    const { outsider } = await setup();
    for (const [method, url] of [
      ['GET', '/api/v1/teams/alpha'],
      ['GET', '/api/v1/teams/alpha/members'],
      ['PATCH', '/api/v1/teams/alpha'],
      ['DELETE', '/api/v1/teams/alpha'],
    ] as const) {
      const response = await h.app.inject({
        method,
        url,
        headers: { cookie: outsider.cookie, ...CSRF },
        ...(method === 'PATCH' ? { payload: { name: 'Hijacked' } } : {}),
      });
      expect(response.statusCode, `${method} ${url}`).toBe(404);
    }
    const list = await h.app.inject({
      method: 'GET',
      url: '/api/v1/teams',
      headers: { cookie: outsider.cookie },
    });
    expect(list.json().teams).toEqual([]);
    expect((await h.db.team.findUniqueOrThrow({ where: { slug: 'alpha' } })).name).toBe('Alpha');
  });

  it('un PLAYER consulte mais ne modifie ni ne supprime', async () => {
    const { player } = await setup();
    const view = await h.app.inject({
      method: 'GET',
      url: '/api/v1/teams/alpha/members',
      headers: { cookie: player.cookie },
    });
    expect(view.statusCode).toBe(200);
    expect(view.json().members).toHaveLength(2);
    const update = await h.app.inject({
      method: 'PATCH',
      url: '/api/v1/teams/alpha',
      headers: { cookie: player.cookie, ...CSRF },
      payload: { name: 'X Team' },
    });
    expect(update.statusCode).toBe(403);
    const remove = await h.app.inject({
      method: 'DELETE',
      url: '/api/v1/teams/alpha',
      headers: { cookie: player.cookie, ...CSRF },
    });
    expect(remove.statusCode).toBe(403);
  });

  it('l’OWNER modifie puis supprime ; il ne peut pas quitter son équipe', async () => {
    const { owner, player } = await setup();
    const leave = await h.app.inject({
      method: 'DELETE',
      url: '/api/v1/teams/alpha/members/me',
      headers: { cookie: owner.cookie, ...CSRF },
    });
    expect(leave.statusCode).toBe(409);
    const update = await h.app.inject({
      method: 'PATCH',
      url: '/api/v1/teams/alpha',
      headers: { cookie: owner.cookie, ...CSRF },
      payload: { name: 'Alpha Prime' },
    });
    expect(update.json().name).toBe('Alpha Prime');
    const playerLeaves = await h.app.inject({
      method: 'DELETE',
      url: '/api/v1/teams/alpha/members/me',
      headers: { cookie: player.cookie, ...CSRF },
    });
    expect(playerLeaves.statusCode).toBe(204);
    const remove = await h.app.inject({
      method: 'DELETE',
      url: '/api/v1/teams/alpha',
      headers: { cookie: owner.cookie, ...CSRF },
    });
    expect(remove.statusCode).toBe(204);
    expect(await h.db.team.count()).toBe(0);
  });

  it('slug déjà utilisé : conflit', async () => {
    const { outsider } = await setup();
    const response = await h.app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { cookie: outsider.cookie, ...CSRF },
      payload: { name: 'Other', slug: 'alpha' },
    });
    expect(response.statusCode).toBe(409);
  });
});

describe('administration', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  it('refuse l’administration aux utilisateurs et modérateurs non habilités', async () => {
    const user = await createUser(h);
    const moderator = await createUser(h, { role: 'MODERATOR' });
    for (const actor of [user, moderator]) {
      const users = await h.app.inject({
        method: 'GET',
        url: '/api/v1/admin/users',
        headers: { cookie: actor.cookie },
      });
      expect(users.statusCode).toBe(403);
      const audit = await h.app.inject({
        method: 'GET',
        url: '/api/v1/admin/audit',
        headers: { cookie: actor.cookie },
      });
      expect(audit.statusCode).toBe(403);
    }
    const anonymous = await h.app.inject({ method: 'GET', url: '/api/v1/admin/users' });
    expect(anonymous.statusCode).toBe(401);
  });

  it('bannissement : sessions révoquées, auto-bannissement et bannissement d’admin interdits', async () => {
    const admin = await createUser(h, { role: 'ADMIN' });
    const otherAdmin = await createUser(h, { role: 'ADMIN' });
    const target = await createUser(h);

    const self = await h.app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${admin.id}/ban`,
      headers: { cookie: admin.cookie, ...CSRF },
      payload: { reason: 'test' },
    });
    expect(self.statusCode).toBe(403);
    const peer = await h.app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${otherAdmin.id}/ban`,
      headers: { cookie: admin.cookie, ...CSRF },
      payload: { reason: 'test' },
    });
    expect(peer.statusCode).toBe(403);

    const ban = await h.app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${target.id}/ban`,
      headers: { cookie: admin.cookie, ...CSRF },
      payload: { reason: 'Spam répété' },
    });
    expect(ban.statusCode).toBe(204);
    const targetMe = await h.app.inject({
      method: 'GET',
      url: '/api/v1/users/me',
      headers: { cookie: target.cookie },
    });
    expect(targetMe.statusCode).toBe(401);

    const audit = await h.app.inject({
      method: 'GET',
      url: '/api/v1/admin/audit?action=admin.user.ban',
      headers: { cookie: admin.cookie },
    });
    expect(audit.json().entries).toHaveLength(1);
    expect(audit.json().entries[0].actor.id).toBe(admin.id);

    const unban = await h.app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${target.id}/unban`,
      headers: { cookie: admin.cookie, ...CSRF },
    });
    expect(unban.statusCode).toBe(204);
  });

  it('changement de rôle : tracé, impossible sur soi-même', async () => {
    const admin = await createUser(h, { role: 'ADMIN' });
    const target = await createUser(h);
    const self = await h.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${admin.id}/role`,
      headers: { cookie: admin.cookie, ...CSRF },
      payload: { role: 'USER' },
    });
    expect(self.statusCode).toBe(403);
    const promote = await h.app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${target.id}/role`,
      headers: { cookie: admin.cookie, ...CSRF },
      payload: { role: 'MODERATOR' },
    });
    expect(promote.statusCode).toBe(204);
    const entry = await h.db.auditLog.findFirstOrThrow({ where: { action: 'admin.user.role' } });
    expect(entry.metadata).toEqual({ from: 'USER', to: 'MODERATOR' });
  });
});

describe('routes système et internes', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  it('readiness vérifie MariaDB et Redis', async () => {
    const response = await h.app.inject({ method: 'GET', url: '/api/health/ready' });
    expect(response.json()).toEqual({ status: 'ready', checks: { database: 'ok', cache: 'ok' } });
  });

  it('metrics exige le jeton', async () => {
    expect((await h.app.inject({ method: 'GET', url: '/api/metrics' })).statusCode).toBe(404);
    const ok = await h.app.inject({
      method: 'GET',
      url: '/api/metrics',
      headers: { authorization: 'Bearer integration-metrics-token-0123456789abcdef' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toHaveProperty('uptimeSeconds');
  });

  it('autorisation collaborative : jeton interne exigé, identifiant de document jamais suffisant', async () => {
    const user = await createUser(h);
    const token = user.cookie.split('=')[1];
    const noAuth = await h.app.inject({
      method: 'POST',
      url: '/internal/collab/authorize',
      payload: { sessionToken: token, documentName: 'strategy:abcdefghijklmnopqrstu' },
    });
    expect(noAuth.statusCode).toBe(404);
    const denied = await h.app.inject({
      method: 'POST',
      url: '/internal/collab/authorize',
      headers: { authorization: `Bearer ${INTERNAL_TOKEN}` },
      payload: { sessionToken: token, documentName: 'strategy:abcdefghijklmnopqrstu' },
    });
    // Nom sans époque : invalide ; nom valide d'une stratégie inexistante : refusé.
    expect(denied.json()).toMatchObject({ allowed: false, reason: 'INVALID_DOCUMENT' });
    const unknown = await h.app.inject({
      method: 'POST',
      url: '/internal/collab/authorize',
      headers: { authorization: `Bearer ${INTERNAL_TOKEN}` },
      payload: { sessionToken: token, documentName: 'strategy:abcdefghijklmnopqrstu:0' },
    });
    expect(unknown.json()).toMatchObject({ allowed: false, reason: 'NOT_FOUND' });
    const anonymous = await h.app.inject({
      method: 'POST',
      url: '/internal/collab/authorize',
      headers: { authorization: `Bearer ${INTERNAL_TOKEN}` },
      payload: { sessionToken: 'x'.repeat(43), documentName: 'strategy:abcdefghijklmnopqrstu' },
    });
    expect(anonymous.json()).toMatchObject({ allowed: false, reason: 'UNAUTHENTICATED' });
  });

  it('erreurs uniformes avec identifiant de requête, corps trop volumineux refusé', async () => {
    const notFound = await h.app.inject({
      method: 'GET',
      url: '/api/v1/nope',
      headers: { 'x-request-id': 'req-12345678' },
    });
    expect(notFound.json()).toEqual({
      error: { code: 'NOT_FOUND', message: 'Ressource introuvable', requestId: 'req-12345678' },
    });
    const user = await createUser(h);
    const big = await h.app.inject({
      method: 'PATCH',
      url: '/api/v1/users/me',
      headers: { cookie: user.cookie, ...CSRF, 'content-type': 'application/json' },
      payload: JSON.stringify({ bio: 'x'.repeat(300 * 1024) }),
    });
    expect(big.statusCode).toBe(413);
  });
});
