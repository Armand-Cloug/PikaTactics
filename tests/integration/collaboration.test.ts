import { encodeBoardDocument } from '@pika-tactics/tactical-engine/yjs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CSRF,
  INTERNAL_TOKEN,
  createHarness,
  createUser,
  resetData,
  type Harness,
} from './harness';

const FICTIONAL = 'dev-training-grounds';
const INTERNAL = { authorization: `Bearer ${INTERNAL_TOKEN}` };

describe('collaboration temps réel (v0.4)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  async function setup() {
    const owner = await createUser(h, { name: 'Owner' });
    const analyst = await createUser(h, { name: 'Analyst' });
    const player = await createUser(h, { name: 'Player' });
    const outsider = await createUser(h, { name: 'Outsider' });
    const team = (
      await h.app.inject({
        method: 'POST',
        url: '/api/v1/teams',
        headers: { cookie: owner.cookie, ...CSRF },
        payload: { name: 'Alpha', slug: 'alpha' },
      })
    ).json();
    await h.db.teamMember.createMany({
      data: [
        { teamId: team.id, userId: analyst.id, role: 'ANALYST', inGameRoles: [] },
        { teamId: team.id, userId: player.id, role: 'PLAYER', inGameRoles: [] },
      ],
    });
    const strategy = (
      await h.app.inject({
        method: 'POST',
        url: '/api/v1/teams/alpha/strategies',
        headers: { cookie: analyst.cookie, ...CSRF },
        payload: { title: 'Exec A', mapSlug: FICTIONAL, side: 'T' },
      })
    ).json();
    return { owner, analyst, player, outsider, strategy };
  }

  const tokenOf = (cookie: string) => cookie.split('=')[1] ?? '';

  async function authorize(cookie: string, documentName: string) {
    const response = await h.app.inject({
      method: 'POST',
      url: '/internal/collab/authorize',
      headers: INTERNAL,
      payload: { sessionToken: tokenOf(cookie), documentName },
    });
    expect(response.statusCode).toBe(200);
    return response.json() as { allowed: boolean; readOnly: boolean; reason?: string };
  }

  async function detail(cookie: string, id: string) {
    return (
      await h.app.inject({ method: 'GET', url: `/api/v1/strategies/${id}`, headers: { cookie } })
    ).json();
  }

  it('autorisation : rôle, brouillon, non-membre, époque périmée', async () => {
    const { owner, analyst, player, outsider, strategy } = await setup();
    expect((await detail(analyst.cookie, strategy.id)).collabEpoch).toBe(0);
    const name = `strategy:${strategy.id}:0`;

    expect(await authorize(analyst.cookie, name)).toMatchObject({
      allowed: true,
      readOnly: false,
      user: { id: analyst.id, name: 'Analyst' },
    });
    expect(await authorize(owner.cookie, name)).toMatchObject({ allowed: true, readOnly: false });
    // Brouillon : invisible pour un joueur ; non-membre : refus sans détail.
    expect(await authorize(player.cookie, name)).toMatchObject({
      allowed: false,
      reason: 'NOT_FOUND',
    });
    expect(await authorize(outsider.cookie, name)).toMatchObject({
      allowed: false,
      reason: 'NOT_FOUND',
    });
    expect(await authorize(analyst.cookie, `strategy:${strategy.id}:1`)).toMatchObject({
      allowed: false,
      reason: 'STALE',
    });

    // Publiée : le joueur lit, sans pouvoir modifier.
    const published = await h.app.inject({
      method: 'PATCH',
      url: `/api/v1/strategies/${strategy.id}`,
      headers: { cookie: owner.cookie, ...CSRF },
      payload: { status: 'PUBLISHED' },
    });
    expect(published.statusCode).toBe(200);
    expect(h.collab.revalidate).toHaveBeenCalledWith(`strategy:${strategy.id}:`);
    expect(await authorize(player.cookie, name)).toMatchObject({ allowed: true, readOnly: true });
    // Analyste : une stratégie publiée se modifie avec le droit de publier.
    expect(await authorize(analyst.cookie, name)).toMatchObject({ allowed: true, readOnly: true });

    // Membre retiré : accès refusé et service averti.
    h.collab.revalidate.mockClear();
    const members = (
      await h.app.inject({
        method: 'GET',
        url: '/api/v1/teams/alpha/members',
        headers: { cookie: owner.cookie },
      })
    ).json();
    const membership = members.members.find(
      (member: { user: { id: string } }) => member.user.id === player.id,
    );
    const removed = await h.app.inject({
      method: 'DELETE',
      url: `/api/v1/teams/alpha/members/${membership.id}`,
      headers: { cookie: owner.cookie, ...CSRF },
    });
    expect(removed.statusCode).toBe(204);
    expect(h.collab.revalidate).toHaveBeenCalled();
    expect(await authorize(player.cookie, name)).toMatchObject({ allowed: false });

    // Session révoquée (déconnexion) : refus.
    await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: owner.cookie, ...CSRF },
    });
    expect(await authorize(owner.cookie, name)).toMatchObject({
      allowed: false,
      reason: 'UNAUTHENTICATED',
    });
  });

  it('documents : chargement, état initial, enregistrement, compaction, époque', async () => {
    const { analyst, strategy } = await setup();
    const name = `strategy:${strategy.id}:0`;
    const url = `/internal/collab/documents/${encodeURIComponent(name)}`;

    expect((await h.app.inject({ method: 'GET', url })).statusCode).toBe(404);
    const loaded = await h.app.inject({ method: 'GET', url, headers: INTERNAL });
    expect(loaded.statusCode).toBe(200);
    expect(loaded.json()).toMatchObject({ epoch: 0, state: null });
    const document = loaded.json().document;

    const initialState = Buffer.from(encodeBoardDocument(document)).toString('base64');
    const initial = await h.app.inject({
      method: 'PUT',
      url,
      headers: INTERNAL,
      payload: { state: initialState, document, editorId: null, kind: 'initial' },
    });
    expect(initial.statusCode).toBe(200);
    // État initial : ni révision ni auteur modifiés.
    expect(initial.json()).toEqual({ revision: 1, epoch: 0 });
    const reloaded = await h.app.inject({ method: 'GET', url, headers: INTERNAL });
    expect(reloaded.json().state).toBe(initialState);

    const changed = {
      ...document,
      elements: [
        {
          id: 'p1',
          layerId: document.layers[2].id,
          type: 'player',
          side: 'T',
          label: '1',
          x: 500,
          y: 850,
          rotation: null,
        },
      ],
    };
    const state = Buffer.from(encodeBoardDocument(changed)).toString('base64');
    const stored = await h.app.inject({
      method: 'PUT',
      url,
      headers: INTERNAL,
      payload: { state, document: changed, editorId: analyst.id, kind: 'update' },
    });
    expect(stored.json()).toEqual({ revision: 2, epoch: 0 });
    const after = await detail(analyst.cookie, strategy.id);
    expect(after).toMatchObject({ revision: 2, updatedBy: { id: analyst.id }, collabEpoch: 0 });
    expect(after.document.elements).toHaveLength(1);

    // Document invalide ou état vide refusés.
    const invalid = await h.app.inject({
      method: 'PUT',
      url,
      headers: INTERNAL,
      payload: {
        state,
        document: { ...changed, elements: [{ id: 'x', type: 'nope' }] },
        editorId: null,
        kind: 'update',
      },
    });
    expect(invalid.statusCode).toBe(400);
    const empty = await h.app.inject({
      method: 'PUT',
      url,
      headers: INTERNAL,
      payload: { state: '', document: changed, editorId: null, kind: 'update' },
    });
    expect(empty.statusCode).toBe(400);

    // Compaction : nouvelle époque, l'ancienne session est périmée.
    const compacted = await h.app.inject({
      method: 'PUT',
      url,
      headers: INTERNAL,
      payload: { state, document: changed, editorId: null, kind: 'compact' },
    });
    expect(compacted.json()).toEqual({ revision: 3, epoch: 1 });
    expect((await h.app.inject({ method: 'GET', url, headers: INTERNAL })).statusCode).toBe(409);
    const stale = await h.app.inject({
      method: 'PUT',
      url,
      headers: INTERNAL,
      payload: { state, document: changed, editorId: null, kind: 'update' },
    });
    expect(stale.statusCode).toBe(409);
    const next = await h.app.inject({
      method: 'GET',
      url: `/internal/collab/documents/${encodeURIComponent(`strategy:${strategy.id}:1`)}`,
      headers: INTERNAL,
    });
    expect(next.json()).toMatchObject({ epoch: 1, state });
  });

  it('écritures REST du document : nouvelle époque, état collaboratif effacé', async () => {
    const { analyst, strategy } = await setup();
    const name = `strategy:${strategy.id}:0`;
    const url = `/internal/collab/documents/${encodeURIComponent(name)}`;
    const { document } = (await h.app.inject({ method: 'GET', url, headers: INTERNAL })).json();
    await h.app.inject({
      method: 'PUT',
      url,
      headers: INTERNAL,
      payload: {
        state: Buffer.from(encodeBoardDocument(document)).toString('base64'),
        document,
        editorId: null,
        kind: 'initial',
      },
    });
    expect(await h.db.strategyCollabState.count()).toBe(1);

    // Métadonnées sans révision : acceptées, époque inchangée.
    const renamed = await h.app.inject({
      method: 'PATCH',
      url: `/api/v1/strategies/${strategy.id}`,
      headers: { cookie: analyst.cookie, ...CSRF },
      payload: { title: 'Exec B' },
    });
    expect(renamed.json()).toMatchObject({ title: 'Exec B', revision: 2, collabEpoch: 0 });
    // Document sans révision : refusé.
    const noRevision = await h.app.inject({
      method: 'PATCH',
      url: `/api/v1/strategies/${strategy.id}`,
      headers: { cookie: analyst.cookie, ...CSRF },
      payload: { document },
    });
    expect(noRevision.statusCode).toBe(400);

    h.collab.revalidate.mockClear();
    const replaced = await h.app.inject({
      method: 'PATCH',
      url: `/api/v1/strategies/${strategy.id}`,
      headers: { cookie: analyst.cookie, ...CSRF },
      payload: { revision: 2, document },
    });
    expect(replaced.json()).toMatchObject({ revision: 3, collabEpoch: 1 });
    expect(await h.db.strategyCollabState.count()).toBe(0);
    expect(h.collab.revalidate).toHaveBeenCalledWith(`strategy:${strategy.id}:`);
    expect(await authorize(analyst.cookie, name)).toMatchObject({ reason: 'STALE' });

    // Restauration d'une version : nouvelle époque également.
    const version = (
      await h.app.inject({
        method: 'POST',
        url: `/api/v1/strategies/${strategy.id}/versions`,
        headers: { cookie: analyst.cookie, ...CSRF },
        payload: { name: 'Base' },
      })
    ).json();
    const restored = await h.app.inject({
      method: 'POST',
      url: `/api/v1/strategies/${strategy.id}/versions/${version.id}/restore`,
      headers: { cookie: analyst.cookie, ...CSRF },
      payload: { revision: 3 },
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toMatchObject({ collabEpoch: 2 });
  });

  it('commentaires : lecteurs, réponses, modération, isolation, export', async () => {
    const { owner, analyst, player, outsider, strategy } = await setup();
    const base = `/api/v1/strategies/${strategy.id}/comments`;
    const post = (cookie: string, payload: Record<string, unknown>) =>
      h.app.inject({ method: 'POST', url: base, headers: { cookie, ...CSRF }, payload });

    // Brouillon : le joueur ne le voit pas, donc ne le commente pas.
    expect((await post(player.cookie, { body: 'Vu' })).statusCode).toBe(404);
    expect((await post(outsider.cookie, { body: 'Intrus' })).statusCode).toBe(404);
    expect(
      (await h.app.inject({ method: 'GET', url: base, headers: { cookie: outsider.cookie } }))
        .statusCode,
    ).toBe(404);

    const phaseId = (await detail(analyst.cookie, strategy.id)).document.phases[0].id;
    const first = await post(analyst.cookie, {
      body: 'Smoke trop tôt ?',
      phaseId,
      elementId: 'p1',
    });
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({
      body: 'Smoke trop tôt ?',
      phaseId,
      elementId: 'p1',
      author: { id: analyst.id, name: 'Analyst' },
      resolved: false,
      permissions: { edit: true, resolve: true, delete: true },
    });
    const comment = first.json();

    await h.app.inject({
      method: 'PATCH',
      url: `/api/v1/strategies/${strategy.id}`,
      headers: { cookie: owner.cookie, ...CSRF },
      payload: { status: 'PUBLISHED' },
    });
    // Publiée : le joueur lit et répond, sans modérer.
    const reply = await post(player.cookie, { body: 'Non, ok pour moi', parentId: comment.id });
    expect(reply.statusCode).toBe(201);
    expect(reply.json()).toMatchObject({ parentId: comment.id, phaseId: null });
    const nested = await post(player.cookie, { body: 'Niveau 2', parentId: reply.json().id });
    expect(nested.statusCode).toBe(400);
    const list = (
      await h.app.inject({ method: 'GET', url: base, headers: { cookie: player.cookie } })
    ).json();
    expect(list.permissions).toEqual({ create: true, moderate: false });
    expect(list.comments).toHaveLength(2);
    expect(list.comments[0].permissions).toEqual({ edit: false, resolve: false, delete: false });

    const patch = (cookie: string, id: string, payload: Record<string, unknown>) =>
      h.app.inject({
        method: 'PATCH',
        url: `${base}/${id}`,
        headers: { cookie, ...CSRF },
        payload,
      });
    expect((await patch(player.cookie, comment.id, { body: 'Réécrit' })).statusCode).toBe(403);
    expect((await patch(player.cookie, comment.id, { resolved: true })).statusCode).toBe(403);
    expect((await patch(owner.cookie, comment.id, { body: 'Réécrit' })).statusCode).toBe(403);
    const resolved = await patch(owner.cookie, comment.id, { resolved: true });
    expect(resolved.json()).toMatchObject({
      resolved: true,
      resolvedBy: { id: owner.id, name: 'Owner' },
    });
    const edited = await patch(analyst.cookie, comment.id, { body: 'Smoke à 1:40' });
    expect(edited.json()).toMatchObject({ body: 'Smoke à 1:40' });

    // Isolation : un commentaire d'une autre stratégie est introuvable ici.
    const other = (
      await h.app.inject({
        method: 'POST',
        url: '/api/v1/teams/alpha/strategies',
        headers: { cookie: analyst.cookie, ...CSRF },
        payload: { title: 'Autre', mapSlug: FICTIONAL, side: 'CT' },
      })
    ).json();
    const foreign = await h.app.inject({
      method: 'DELETE',
      url: `/api/v1/strategies/${other.id}/comments/${comment.id}`,
      headers: { cookie: analyst.cookie, ...CSRF },
    });
    expect(foreign.statusCode).toBe(404);

    // Export des données personnelles : commentaires de l'auteur inclus.
    const exported = (
      await h.app.inject({
        method: 'GET',
        url: '/api/v1/users/me/export',
        headers: { cookie: player.cookie },
      })
    ).json();
    expect(exported.user.strategyComments).toEqual([
      expect.objectContaining({ body: 'Non, ok pour moi', parentId: comment.id }),
    ]);

    // Suppression par la modération : réponses comprises, journalisée.
    const deleted = await h.app.inject({
      method: 'DELETE',
      url: `${base}/${comment.id}`,
      headers: { cookie: owner.cookie, ...CSRF },
    });
    expect(deleted.statusCode).toBe(204);
    expect(await h.db.strategyComment.count({ where: { strategyId: strategy.id } })).toBe(0);
    const audit = await h.db.auditLog.findFirst({ where: { action: 'strategy.comment.delete' } });
    expect(audit).toMatchObject({ actorId: owner.id, targetId: strategy.id });
    expect(JSON.stringify(audit?.metadata)).not.toContain('Smoke');

    // Limite par stratégie.
    await h.db.strategyComment.createMany({
      data: Array.from({ length: 500 }, (_, index) => ({
        strategyId: strategy.id,
        authorId: analyst.id,
        body: `#${index}`,
      })),
    });
    expect((await post(analyst.cookie, { body: 'De trop' })).statusCode).toBe(409);
  });
});
