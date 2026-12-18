import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, createUser, CSRF, resetData, type Harness } from './harness';

/**
 * v0.4 : invitations, gestion des membres, transfert de propriété, rosters,
 * playbooks partagés et duplication entre espaces. Chaque accès interdit est
 * vérifié (rôle insuffisant : 403 ; non-membre : 404).
 */

const FICTIONAL = 'dev-training-grounds';

type User = Awaited<ReturnType<typeof createUser>>;

describe('gestion d’équipe v0.4', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  const as = (user: User) => ({ cookie: user.cookie, ...CSRF });
  const call = (
    user: User,
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    payload?: object,
  ) => h.app.inject({ method, url, headers: as(user), ...(payload ? { payload } : {}) });

  /** Équipe « alpha » : un compte par rôle utile, et un non-membre. */
  async function setup() {
    const users = {
      owner: await createUser(h, { name: 'Owner' }),
      manager: await createUser(h, { name: 'Manager' }),
      coach: await createUser(h, { name: 'Coach' }),
      analyst: await createUser(h, { name: 'Analyst' }),
      player: await createUser(h, { name: 'Player' }),
      outsider: await createUser(h, { name: 'Outsider' }),
    };
    const team = (
      await call(users.owner, 'POST', '/api/v1/teams', { name: 'Alpha', slug: 'alpha' })
    ).json();
    const roles = {
      manager: 'MANAGER',
      coach: 'COACH',
      analyst: 'ANALYST',
      player: 'PLAYER',
    } as const;
    for (const [key, role] of Object.entries(roles)) {
      await h.db.teamMember.create({
        data: {
          teamId: team.id,
          userId: users[key as keyof typeof roles].id,
          role,
          inGameRoles: [],
        },
      });
    }
    const members = (await call(users.owner, 'GET', '/api/v1/teams/alpha/members')).json()
      .members as { id: string; role: string; user: { id: string } }[];
    const memberOf = (user: User) => members.find((member) => member.user.id === user.id)!.id;
    return { ...users, team, memberOf };
  }

  it('invitations : lien unique, aperçu, acceptation, réservation, révocation, expiration', async () => {
    const { owner, manager, player, outsider } = await setup();
    const guest = await createUser(h, { name: 'Guest' });

    // Droits : rôle d'invitation borné par le rang ; joueur 403 ; non-membre 404.
    expect(
      (await call(manager, 'POST', '/api/v1/teams/alpha/invitations', { role: 'MANAGER' }))
        .statusCode,
    ).toBe(403);
    expect((await call(player, 'GET', '/api/v1/teams/alpha/invitations')).statusCode).toBe(403);
    expect((await call(outsider, 'GET', '/api/v1/teams/alpha/invitations')).statusCode).toBe(404);

    const created = await call(manager, 'POST', '/api/v1/teams/alpha/invitations', {
      role: 'COACH',
      maxUses: 1,
      expiresInHours: 24,
    });
    expect(created.statusCode).toBe(201);
    const { token, invitation } = created.json();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = await h.db.teamInvitation.findUniqueOrThrow({ where: { id: invitation.id } });
    expect(stored.tokenHash).toHaveLength(64);
    expect(stored.tokenHash).not.toContain(token);

    const preview = await call(outsider, 'POST', '/api/v1/invitations/preview', { token });
    expect(preview.json()).toMatchObject({
      team: { name: 'Alpha', slug: null },
      role: 'COACH',
      alreadyMember: false,
    });
    expect(
      (await call(outsider, 'POST', '/api/v1/invitations/preview', { token: 'x'.repeat(43) }))
        .statusCode,
    ).toBe(404);
    expect(
      (await call(outsider, 'POST', '/api/v1/invitations/preview', { token: 'court' })).statusCode,
    ).toBe(400);
    expect((await call(player, 'POST', '/api/v1/invitations/accept', { token })).statusCode).toBe(
      409,
    );
    const accepted = await call(outsider, 'POST', '/api/v1/invitations/accept', { token });
    expect(accepted.json()).toEqual({ team: { slug: 'alpha', name: 'Alpha' } });
    expect(
      await h.db.teamMember.findFirst({ where: { userId: outsider.id }, select: { role: true } }),
    ).toEqual({ role: 'COACH' });
    // Utilisation unique : épuisée pour tout le monde.
    expect((await call(guest, 'POST', '/api/v1/invitations/accept', { token })).statusCode).toBe(
      404,
    );

    // Réservée à un compte : 404 pour les autres, acceptée par le bon.
    const reserved = (
      await call(owner, 'POST', '/api/v1/teams/alpha/invitations', {
        steamId64: guest.steamId64,
        maxUses: 5,
      })
    ).json();
    const intruder = await createUser(h, { name: 'Intruder' });
    expect(
      (await call(intruder, 'POST', '/api/v1/invitations/preview', { token: reserved.token }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await call(owner, 'POST', '/api/v1/teams/alpha/invitations', {
          steamId64: player.steamId64,
        })
      ).statusCode,
    ).toBe(409);

    // Révoquée puis expirée : 404.
    await call(owner, 'DELETE', `/api/v1/teams/alpha/invitations/${reserved.invitation.id}`);
    expect(
      (await call(guest, 'POST', '/api/v1/invitations/accept', { token: reserved.token }))
        .statusCode,
    ).toBe(404);
    const late = (await call(owner, 'POST', '/api/v1/teams/alpha/invitations', {})).json();
    await h.db.teamInvitation.update({
      where: { id: late.invitation.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(
      (await call(guest, 'POST', '/api/v1/invitations/accept', { token: late.token })).statusCode,
    ).toBe(404);

    const list = (await call(owner, 'GET', '/api/v1/teams/alpha/invitations')).json().invitations;
    expect(list.map((item: { status: string }) => item.status).sort()).toEqual([
      'expired',
      'revoked',
      'used',
    ]);
    expect(JSON.stringify(list)).not.toContain(token);
    const actions = (await h.db.auditLog.findMany({ select: { action: true } })).map(
      (entry) => entry.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining([
        'team.invitation.create',
        'team.invitation.accept',
        'team.invitation.revoke',
      ]),
    );
  });

  it('membres : rôles bornés par le rang, retrait, rôles in-game, isolation entre équipes', async () => {
    const { owner, manager, coach, player, outsider, memberOf } = await setup();
    const url = (member: string) => `/api/v1/teams/alpha/members/${member}`;

    expect(
      (await call(owner, 'PATCH', url(memberOf(player)), { role: 'IGL' })).json(),
    ).toMatchObject({ role: 'IGL' });
    // Manager : pas de promotion à son rang, pas de gestion d'un pair, pas de soi-même.
    expect(
      (await call(manager, 'PATCH', url(memberOf(coach)), { role: 'MANAGER' })).statusCode,
    ).toBe(403);
    expect(
      (await call(manager, 'PATCH', url(memberOf(manager)), { role: 'COACH' })).statusCode,
    ).toBe(403);
    expect((await call(coach, 'PATCH', url(memberOf(player)), { role: 'PLAYER' })).statusCode).toBe(
      403,
    );
    // Rôles in-game : soi-même, ou gestion des rosters.
    expect(
      (
        await call(player, 'PATCH', url(memberOf(player)), { inGameRoles: ['AWPER', 'ANCHOR'] })
      ).json(),
    ).toMatchObject({ inGameRoles: ['AWPER', 'ANCHOR'] });
    expect(
      (await call(player, 'PATCH', url(memberOf(coach)), { inGameRoles: ['IGL'] })).statusCode,
    ).toBe(403);
    expect(
      (await call(coach, 'PATCH', url(memberOf(player)), { inGameRoles: ['ENTRY'] })).statusCode,
    ).toBe(200);
    expect(
      (await call(player, 'PATCH', url(memberOf(player)), { inGameRoles: ['IGL', 'IGL'] }))
        .statusCode,
    ).toBe(400);

    // Membre d'une autre équipe : introuvable ici.
    await call(outsider, 'POST', '/api/v1/teams', { name: 'Bravo', slug: 'bravo' });
    const foreign = (await call(outsider, 'GET', '/api/v1/teams/bravo/members')).json().members[0]
      .id;
    expect((await call(owner, 'DELETE', url(foreign))).statusCode).toBe(404);
    expect((await call(outsider, 'DELETE', url(memberOf(player)))).statusCode).toBe(404);

    // Retrait : rang supérieur requis ; jamais le propriétaire.
    expect((await call(coach, 'DELETE', url(memberOf(player)))).statusCode).toBe(403);
    expect((await call(manager, 'DELETE', url(memberOf(owner)))).statusCode).toBe(403);
    expect((await call(manager, 'DELETE', url(memberOf(player)))).statusCode).toBe(204);
    expect((await call(player, 'GET', '/api/v1/teams/alpha')).statusCode).toBe(404);
  });

  it('transfert de propriété : confirmation, un seul propriétaire, ancien propriétaire MANAGER', async () => {
    const { owner, manager, player, memberOf } = await setup();
    const url = '/api/v1/teams/alpha/ownership';
    expect(
      (await call(manager, 'POST', url, { memberId: memberOf(player), confirmation: 'alpha' }))
        .statusCode,
    ).toBe(403);
    expect(
      (await call(owner, 'POST', url, { memberId: memberOf(player), confirmation: 'alfa' }))
        .statusCode,
    ).toBe(400);
    const done = await call(owner, 'POST', url, {
      memberId: memberOf(player),
      confirmation: 'alpha',
    });
    expect(done.json()).toMatchObject({ myRole: 'MANAGER' });
    const owners = await h.db.teamMember.findMany({ where: { role: 'OWNER' } });
    expect(owners.map((member) => member.userId)).toEqual([player.id]);
    // L'ancien propriétaire peut désormais quitter l'équipe.
    expect((await call(owner, 'DELETE', '/api/v1/teams/alpha/members/me')).statusCode).toBe(204);
  });

  it('rosters : gestion par l’encadrement, membres de l’équipe uniquement, limites', async () => {
    const { owner, coach, analyst, player, outsider, memberOf } = await setup();
    const url = '/api/v1/teams/alpha/rosters';
    const body = {
      name: 'Main',
      members: [
        { memberId: memberOf(player), slot: 'STARTER' },
        { memberId: memberOf(analyst), slot: 'STAFF' },
      ],
    };
    expect((await call(player, 'POST', url, body)).statusCode).toBe(403);
    expect((await call(outsider, 'GET', url)).statusCode).toBe(404);
    const created = await call(coach, 'POST', url, body);
    expect(created.statusCode).toBe(201);
    expect(created.json().members.map((entry: { slot: string }) => entry.slot)).toEqual([
      'STARTER',
      'STAFF',
    ]);
    expect((await call(coach, 'POST', url, body)).statusCode).toBe(409);

    await call(outsider, 'POST', '/api/v1/teams', { name: 'Bravo', slug: 'bravo' });
    const foreign = (await call(outsider, 'GET', '/api/v1/teams/bravo/members')).json().members[0]
      .id;
    const rosterUrl = `${url}/${created.json().id}`;
    expect(
      (
        await call(coach, 'PATCH', rosterUrl, {
          members: [{ memberId: foreign, slot: 'STARTER' }],
        })
      ).statusCode,
    ).toBe(400);
    const six = Array.from({ length: 6 }, () => ({ memberId: memberOf(player), slot: 'STARTER' }));
    expect((await call(coach, 'PATCH', rosterUrl, { members: six })).statusCode).toBe(400);

    const rosters = (await call(player, 'GET', url)).json().rosters;
    expect(rosters).toHaveLength(1);
    // Un membre retiré de l'équipe disparaît du roster.
    await call(owner, 'DELETE', `/api/v1/teams/alpha/members/${memberOf(player)}`);
    const after = (await call(coach, 'GET', url)).json().rosters[0];
    expect(after.members).toHaveLength(1);
    expect((await call(coach, 'DELETE', rosterUrl)).statusCode).toBe(204);
    expect((await call(coach, 'DELETE', rosterUrl)).statusCode).toBe(404);
  });

  it('playbooks : partagés en équipe, brouillons masqués aux joueurs, isolation des espaces', async () => {
    const { analyst, player, outsider, owner } = await setup();
    const strategy = async (title: string) =>
      (
        await call(analyst, 'POST', '/api/v1/teams/alpha/strategies', {
          title,
          mapSlug: FICTIONAL,
          side: 'T',
        })
      ).json();
    const draft = await strategy('Brouillon');
    const published = await strategy('Exec A');
    await call(owner, 'PATCH', `/api/v1/strategies/${published.id}`, {
      revision: 1,
      status: 'PUBLISHED',
    });

    expect(
      (await call(player, 'POST', '/api/v1/teams/alpha/playbooks', { name: 'Anti-eco' }))
        .statusCode,
    ).toBe(403);
    const playbook = (
      await call(analyst, 'POST', '/api/v1/teams/alpha/playbooks', { name: 'Match vs Bravo' })
    ).json();
    const url = `/api/v1/playbooks/${playbook.id}`;
    const patched = await call(analyst, 'PATCH', url, {
      items: [{ strategyId: published.id, note: 'Round 1' }, { strategyId: draft.id }],
    });
    expect(
      patched.json().items.map((item: { strategy: { id: string } }) => item.strategy.id),
    ).toEqual([published.id, draft.id]);

    const playerView = (await call(player, 'GET', url)).json();
    expect(playerView).toMatchObject({
      hiddenCount: 1,
      itemCount: 1,
      permissions: { edit: false },
    });
    expect(playerView.items[0]).toMatchObject({ note: 'Round 1', strategy: { id: published.id } });
    expect(
      (await call(player, 'GET', '/api/v1/teams/alpha/playbooks')).json().playbooks[0],
    ).toMatchObject({ itemCount: 1 });
    expect((await call(player, 'PATCH', url, { name: 'X' })).statusCode).toBe(403);
    expect((await call(outsider, 'GET', url)).statusCode).toBe(404);

    // Stratégie d'un autre espace refusée ; playbook personnel invisible aux autres.
    const personal = (
      await call(outsider, 'POST', '/api/v1/users/me/strategies', {
        title: 'Perso',
        mapSlug: FICTIONAL,
        side: 'CT',
      })
    ).json();
    expect(
      (await call(analyst, 'PATCH', url, { items: [{ strategyId: personal.id }] })).statusCode,
    ).toBe(400);
    const mine = (
      await call(outsider, 'POST', '/api/v1/users/me/playbooks', { name: 'Perso' })
    ).json();
    expect((await call(analyst, 'GET', `/api/v1/playbooks/${mine.id}`)).statusCode).toBe(404);

    // Supprimer une stratégie la retire des playbooks.
    await call(analyst, 'DELETE', `/api/v1/strategies/${draft.id}`);
    expect((await call(analyst, 'GET', url)).json().items).toHaveLength(1);
    expect((await call(analyst, 'DELETE', url)).statusCode).toBe(204);
  });

  it('duplication entre espaces : partage d’une stratégie personnelle avec l’équipe', async () => {
    const { analyst, player, outsider } = await setup();
    const personal = (
      await call(analyst, 'POST', '/api/v1/users/me/strategies', {
        title: 'Idée perso',
        mapSlug: FICTIONAL,
        side: 'T',
      })
    ).json();
    const url = `/api/v1/strategies/${personal.id}/duplicate`;
    const shared = await call(analyst, 'POST', url, {
      title: 'Idée partagée',
      target: { kind: 'team', slug: 'alpha' },
    });
    expect(shared.statusCode).toBe(201);
    expect(shared.json()).toMatchObject({
      status: 'DRAFT',
      scope: { type: 'team', slug: 'alpha' },
    });

    // Équipe sans droit de modification : 403 ; équipe inconnue : 404.
    const playerOwn = (
      await call(player, 'POST', '/api/v1/users/me/strategies', {
        title: 'Joueur',
        mapSlug: FICTIONAL,
        side: 'T',
      })
    ).json();
    expect(
      (
        await call(player, 'POST', `/api/v1/strategies/${playerOwn.id}/duplicate`, {
          title: 'Copie',
          target: { kind: 'team', slug: 'alpha' },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await call(outsider, 'POST', url, { title: 'Vol', target: { kind: 'team', slug: 'alpha' } }))
        .statusCode,
    ).toBe(404);
  });
});
