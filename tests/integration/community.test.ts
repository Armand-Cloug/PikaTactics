import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { DELETE_ACCOUNT_CONFIRMATION } from '@pika-tactics/validation';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  lineupMediaStore,
  purgeOrphanMedia,
} from '../../apps/api/src/modules/lineups/lineups.service';
import { testScreenshotPng } from '../e2e/support/png';
import { CSRF, createHarness, createUser, resetData, type Harness } from './harness';

const FICTIONAL = 'dev-training-grounds';
const OLD = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

type User = Awaited<ReturnType<typeof createUser>>;
type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

function mediaFiles(h: Harness): string[] {
  const root = path.join(h.assetsDir, 'media');
  if (!existsSync(root)) return [];
  return readdirSync(root).flatMap((folder) => readdirSync(path.join(root, folder)));
}

describe('Community Hub (v0.9)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  const call = (user: User | null, method: Method, url: string, payload?: object) =>
    h.app.inject({
      method,
      url,
      headers: {
        ...(user ? { cookie: user.cookie } : {}),
        ...(method === 'GET' ? {} : CSRF),
      },
      ...(payload ? { payload } : {}),
    });

  async function setup() {
    const owner = await createUser(h, { name: 'Owner', createdAt: OLD });
    const analyst = await createUser(h, { name: 'Analyst', createdAt: OLD });
    const player = await createUser(h, { name: 'Player', createdAt: OLD });
    const reader = await createUser(h, { name: 'Reader', createdAt: OLD });
    const fresh = await createUser(h, { name: 'Fresh' });
    const moderator = await createUser(h, { name: 'Mod', role: 'MODERATOR', createdAt: OLD });
    const team = (
      await call(owner, 'POST', '/api/v1/teams', { name: 'Alpha', slug: 'alpha', tag: 'ALP' })
    ).json();
    await h.db.teamMember.createMany({
      data: [
        { teamId: team.id, userId: analyst.id, role: 'ANALYST', inGameRoles: [] },
        { teamId: team.id, userId: player.id, role: 'PLAYER', inGameRoles: [] },
      ],
    });
    return { owner, analyst, player, reader, fresh, moderator, teamId: team.id as string };
  }

  async function personalStrategy(user: User, title = 'Exec B rapide') {
    const response = await call(user, 'POST', '/api/v1/users/me/strategies', {
      title,
      mapSlug: FICTIONAL,
      side: 'T',
      description: 'Note privée de travail',
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string };
  }

  async function publish(user: User, payload: object) {
    return call(user, 'POST', '/api/v1/community/publications', {
      language: 'fr',
      confirm: true,
      ...payload,
    });
  }

  it('publication publique : confirmation, catalogue sans compte, instantané figé, doublon', async () => {
    const { reader } = await setup();
    const author = await createUser(h, { name: 'Author', createdAt: OLD });
    const strategy = await personalStrategy(author);

    const unconfirmed = await call(author, 'POST', '/api/v1/community/publications', {
      kind: 'STRATEGY',
      sourceId: strategy.id,
      visibility: 'PUBLIC',
      language: 'fr',
    });
    expect(unconfirmed.statusCode).toBe(400);
    // Ressource d'un autre compte : 404.
    expect(
      (await publish(reader, { kind: 'STRATEGY', sourceId: strategy.id, visibility: 'PUBLIC' }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await h.app.inject({
          method: 'POST',
          url: '/api/v1/community/publications',
          headers: { cookie: author.cookie },
          payload: {
            kind: 'STRATEGY',
            sourceId: strategy.id,
            visibility: 'PUBLIC',
            language: 'fr',
            confirm: true,
          },
        })
      ).statusCode,
    ).toBe(403);

    const created = await publish(author, {
      kind: 'STRATEGY',
      sourceId: strategy.id,
      visibility: 'PUBLIC',
      tags: ['exec', 'b site'],
      summary: 'Exécution rapide du site B',
    });
    expect(created.statusCode).toBe(201);
    const { publication, shareLink } = created.json();
    expect(shareLink).toBeNull();
    expect(publication).toMatchObject({
      kind: 'STRATEGY',
      visibility: 'PUBLIC',
      title: 'Exec B rapide',
      mapSlug: FICTIONAL,
      author: { name: 'Author' },
      team: null,
      contentVersion: 1,
    });

    const duplicate = await publish(author, {
      kind: 'STRATEGY',
      sourceId: strategy.id,
      visibility: 'PUBLIC',
    });
    expect(duplicate.statusCode).toBe(409);

    // Catalogue et détail lisibles sans compte ; aucun champ de gestion.
    const list = await call(null, 'GET', '/api/v1/community/publications?kind=STRATEGY&tag=exec');
    expect(list.statusCode).toBe(200);
    expect(list.json()).toMatchObject({ total: 1 });
    const anonymous = await call(null, 'GET', `/api/v1/community/publications/${publication.id}`);
    expect(anonymous.statusCode).toBe(200);
    expect(anonymous.json()).toMatchObject({
      manage: null,
      viewer: { authenticated: false, ratingBlocked: 'anonymous', commentBlocked: 'anonymous' },
      snapshot: { kind: 'STRATEGY', schema: 1 },
    });
    expect(JSON.stringify(anonymous.json())).not.toContain('shareTokenHash');
    expect(JSON.stringify(anonymous.json())).not.toContain(author.steamId64);

    // Instantané figé : la modification de la source ne change pas la publication.
    await call(author, 'PATCH', `/api/v1/strategies/${strategy.id}`, { title: 'Titre modifié' });
    const own = (
      await call(author, 'GET', `/api/v1/community/publications/${publication.id}`)
    ).json();
    expect(own.title).toBe('Exec B rapide');
    expect(own.snapshot.strategy.title).toBe('Exec B rapide');
    expect(own.manage).toMatchObject({ source: { id: strategy.id, updatedAfter: true } });

    const refreshed = await call(
      author,
      'POST',
      `/api/v1/community/publications/${publication.id}/refresh`,
      {
        confirm: true,
      },
    );
    expect(refreshed.statusCode).toBe(200);
    const after = (
      await call(null, 'GET', `/api/v1/community/publications/${publication.id}`)
    ).json();
    // Le titre de la publication est un champ propre ; l'instantané suit la source.
    expect(after).toMatchObject({
      title: 'Exec B rapide',
      contentVersion: 2,
      snapshot: { strategy: { title: 'Titre modifié' } },
    });

    const audit = await h.db.auditLog.findMany({ where: { action: { startsWith: 'community.' } } });
    expect(audit.map((entry) => entry.action).sort()).toEqual([
      'community.publish',
      'community.refresh',
    ]);
  });

  it('lien privé : jeton requis, empreinte seule en base, régénération et passage en public', async () => {
    const { reader } = await setup();
    const author = await createUser(h, { name: 'Author', createdAt: OLD });
    const strategy = await personalStrategy(author);
    const created = await publish(author, {
      kind: 'STRATEGY',
      sourceId: strategy.id,
      visibility: 'LINK',
    });
    expect(created.statusCode).toBe(201);
    const { publication, shareLink } = created.json();
    expect(shareLink.url).toBe(
      `http://pika.test/fr/community/p/${publication.id}?k=${shareLink.token}`,
    );
    const stored = await h.db.communityPublication.findUniqueOrThrow({
      where: { id: publication.id },
    });
    expect(stored.shareTokenHash).not.toBeNull();
    expect(stored.shareTokenHash).not.toContain(shareLink.token);

    const url = `/api/v1/community/publications/${publication.id}`;
    expect((await call(reader, 'GET', url)).statusCode).toBe(404);
    expect((await call(reader, 'GET', `${url}?k=${'A'.repeat(43)}`)).statusCode).toBe(404);
    const viaLink = await call(null, 'GET', `${url}?k=${shareLink.token}`);
    expect(viaLink.statusCode).toBe(200);
    expect(viaLink.json().viewer.viaLink).toBe(true);
    // Jamais au catalogue.
    expect((await call(null, 'GET', '/api/v1/community/publications')).json().total).toBe(0);

    const regenerated = await call(author, 'POST', `${url}/share-link`);
    expect(regenerated.statusCode).toBe(200);
    expect((await call(null, 'GET', `${url}?k=${shareLink.token}`)).statusCode).toBe(404);
    expect((await call(null, 'GET', `${url}?k=${regenerated.json().token}`)).statusCode).toBe(200);

    const toPublic = await call(author, 'PATCH', url, { visibility: 'PUBLIC' });
    expect(toPublic.statusCode).toBe(200);
    expect(
      (await h.db.communityPublication.findUniqueOrThrow({ where: { id: publication.id } }))
        .shareTokenHash,
    ).toBeNull();
    expect((await call(null, 'GET', '/api/v1/community/publications')).json().total).toBe(1);
  });

  it('ressource d’équipe : brouillon refusé, permission de publication, encadrement seul', async () => {
    const { owner, analyst, player } = await setup();
    const draft = (
      await call(analyst, 'POST', '/api/v1/teams/alpha/strategies', {
        title: 'Retake A',
        mapSlug: FICTIONAL,
        side: 'CT',
      })
    ).json();
    const draftPublish = await publish(owner, {
      kind: 'STRATEGY',
      sourceId: draft.id,
      visibility: 'PUBLIC',
    });
    expect(draftPublish.statusCode).toBe(409);
    await call(owner, 'PATCH', `/api/v1/strategies/${draft.id}`, { status: 'PUBLISHED' });

    expect(
      (await publish(analyst, { kind: 'STRATEGY', sourceId: draft.id, visibility: 'PUBLIC' }))
        .statusCode,
    ).toBe(403);
    expect(
      (await publish(player, { kind: 'STRATEGY', sourceId: draft.id, visibility: 'PUBLIC' }))
        .statusCode,
    ).toBe(403);
    const created = await publish(owner, {
      kind: 'STRATEGY',
      sourceId: draft.id,
      visibility: 'PUBLIC',
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().publication).toMatchObject({ team: { name: 'Alpha', tag: 'ALP' } });

    // L'équipe ne note pas sa propre publication.
    const id = created.json().publication.id;
    const rating = await call(player, 'PUT', `/api/v1/community/publications/${id}/rating`, {
      value: 5,
    });
    expect(rating.statusCode).toBe(403);
    const mine = (await call(owner, 'GET', '/api/v1/community/mine')).json();
    expect(mine.publications).toHaveLength(1);
    expect((await call(player, 'GET', '/api/v1/community/mine')).json().publications).toHaveLength(
      0,
    );
  });

  it('notes, favoris et commentaires : règles anti-abus et compteurs', async () => {
    const { reader, fresh, player } = await setup();
    const author = await createUser(h, { name: 'Author', createdAt: OLD });
    const strategy = await personalStrategy(author);
    const id = (
      await publish(author, { kind: 'STRATEGY', sourceId: strategy.id, visibility: 'PUBLIC' })
    ).json().publication.id;
    const base = `/api/v1/community/publications/${id}`;

    expect((await call(author, 'PUT', `${base}/rating`, { value: 5 })).statusCode).toBe(403);
    expect((await call(fresh, 'PUT', `${base}/rating`, { value: 5 })).statusCode).toBe(403);
    expect((await call(null, 'PUT', `${base}/rating`, { value: 5 })).statusCode).toBe(401);
    expect((await call(reader, 'PUT', `${base}/rating`, { value: 6 })).statusCode).toBe(400);
    expect((await call(reader, 'PUT', `${base}/rating`, { value: 4 })).json()).toEqual({
      rating: 4,
      ratingCount: 1,
      ratingAverage: 4,
    });
    expect((await call(reader, 'PUT', `${base}/rating`, { value: 2 })).json()).toMatchObject({
      ratingCount: 1,
      ratingAverage: 2,
    });
    expect((await call(player, 'PUT', `${base}/rating`, { value: 5 })).json()).toMatchObject({
      ratingCount: 2,
      ratingAverage: 3.5,
    });
    expect((await call(player, 'DELETE', `${base}/rating`)).json()).toMatchObject({
      rating: null,
      ratingCount: 1,
      ratingAverage: 2,
    });

    // Tri « mieux notées » : au moins 3 notes.
    expect((await call(null, 'GET', '/api/v1/community/publications?sort=top')).json().total).toBe(
      0,
    );

    expect((await call(reader, 'PUT', `${base}/favorite`)).json()).toEqual({
      favorite: true,
      favoriteCount: 1,
    });
    expect((await call(reader, 'PUT', `${base}/favorite`)).json().favoriteCount).toBe(1);
    expect(
      (await call(reader, 'GET', '/api/v1/community/favorites')).json().publications,
    ).toHaveLength(1);
    expect((await call(reader, 'DELETE', `${base}/favorite`)).json().favoriteCount).toBe(0);

    // Commentaires : compte récent refusé, liens limités, doublon, un niveau de réponse.
    expect((await call(fresh, 'POST', `${base}/comments`, { body: 'Bonjour' })).statusCode).toBe(
      403,
    );
    expect(
      (
        await call(reader, 'POST', `${base}/comments`, {
          body: 'https://a.test https://b.test https://c.test',
        })
      ).statusCode,
    ).toBe(400);
    const comment = await call(reader, 'POST', `${base}/comments`, {
      body: 'Très clair, merci <b>!</b>',
    });
    expect(comment.statusCode).toBe(201);
    expect(comment.json().body).toBe('Très clair, merci <b>!</b>');
    expect(
      (await call(reader, 'POST', `${base}/comments`, { body: 'Très clair, merci <b>!</b>' }))
        .statusCode,
    ).toBe(409);
    const reply = await call(author, 'POST', `${base}/comments`, {
      body: 'Merci !',
      parentId: comment.json().id,
    });
    expect(reply.statusCode).toBe(201);
    expect(
      (await call(reader, 'POST', `${base}/comments`, { body: 'Re', parentId: reply.json().id }))
        .statusCode,
    ).toBe(400);
    expect((await call(null, 'GET', `${base}/comments`)).json().comments).toHaveLength(2);
    expect((await call(null, 'GET', base)).json().stats.commentCount).toBe(2);

    // Édition par l'auteur seul ; suppression du parent : réponses comprises.
    expect(
      (
        await call(author, 'PATCH', `/api/v1/community/comments/${comment.json().id}`, {
          body: 'x',
        })
      ).statusCode,
    ).toBe(403);
    const edited = await call(reader, 'PATCH', `/api/v1/community/comments/${comment.json().id}`, {
      body: 'Très clair.',
    });
    expect(edited.json()).toMatchObject({ body: 'Très clair.', editedAt: expect.any(String) });
    expect(
      (await call(player, 'DELETE', `/api/v1/community/comments/${comment.json().id}`)).statusCode,
    ).toBe(403);
    expect(
      (await call(author, 'DELETE', `/api/v1/community/comments/${comment.json().id}`)).statusCode,
    ).toBe(204);
    expect((await call(null, 'GET', base)).json().stats.commentCount).toBe(0);

    // Commentaires désactivés par l'auteur.
    await call(author, 'PATCH', base, { allowComments: false });
    expect((await call(reader, 'POST', `${base}/comments`, { body: 'Encore' })).statusCode).toBe(
      403,
    );
  });

  it('duplication : copie indépendante en brouillon, captures recopiées, provenance', async () => {
    const { owner, player, reader } = await setup();
    const author = await createUser(h, { name: 'Author', createdAt: OLD });
    const lineup = await call(author, 'POST', '/api/v1/users/me/lineups', {
      title: 'Smoke Fenêtre',
      mapSlug: FICTIONAL,
      side: 'T',
      grenade: 'SMOKE',
      throw: { x: 512, y: 900 },
      landing: { x: 600, y: 400 },
      tags: ['exec b'],
    });
    expect(lineup.statusCode).toBe(201);
    const uploaded = await h.app.inject({
      method: 'POST',
      url: `/api/v1/lineups/${lineup.json().id}/media?kind=AIM`,
      headers: { cookie: author.cookie, ...CSRF, 'content-type': 'image/png' },
      payload: testScreenshotPng(),
    });
    expect(uploaded.statusCode).toBe(201);
    expect(mediaFiles(h)).toHaveLength(1);

    const created = await publish(author, {
      kind: 'LINEUP',
      sourceId: lineup.json().id,
      visibility: 'PUBLIC',
    });
    expect(created.statusCode).toBe(201);
    const publication = created.json().publication;
    expect(publication).toMatchObject({
      grenade: 'SMOKE',
      side: 'T',
      cover: { url: expect.any(String) },
    });
    expect(mediaFiles(h)).toHaveLength(2);
    const image = await call(null, 'GET', publication.cover.url);
    expect(image.statusCode).toBe(200);
    expect(image.headers['x-content-type-options']).toBe('nosniff');

    const base = `/api/v1/community/publications/${publication.id}`;
    expect(
      (await call(null, 'POST', `${base}/duplicate`, { target: { kind: 'personal' } })).statusCode,
    ).toBe(401);
    // Joueur sans droit d'édition dans l'équipe : 403.
    expect(
      (await call(player, 'POST', `${base}/duplicate`, { target: { kind: 'team', slug: 'alpha' } }))
        .statusCode,
    ).toBe(403);
    // Équipe dont on n'est pas membre : 404.
    expect(
      (await call(reader, 'POST', `${base}/duplicate`, { target: { kind: 'team', slug: 'alpha' } }))
        .statusCode,
    ).toBe(404);

    const copy = await call(reader, 'POST', `${base}/duplicate`, { target: { kind: 'personal' } });
    expect(copy.statusCode).toBe(201);
    expect(copy.json()).toMatchObject({ kind: 'LINEUP', path: `/utility/${copy.json().id}` });
    const teamCopy = await call(owner, 'POST', `${base}/duplicate`, {
      target: { kind: 'team', slug: 'alpha' },
      title: 'Smoke Fenêtre (copie)',
    });
    expect(teamCopy.statusCode).toBe(201);
    const copied = await h.db.lineup.findUniqueOrThrow({
      where: { id: teamCopy.json().id },
      include: { media: true },
    });
    expect(copied).toMatchObject({
      teamId: expect.any(String),
      status: 'DRAFT',
      title: 'Smoke Fenêtre (copie)',
    });
    expect(copied.media).toHaveLength(1);
    expect(mediaFiles(h)).toHaveLength(4);

    // Deux copies du même compte comptent une fois.
    await call(reader, 'POST', `${base}/duplicate`, { target: { kind: 'personal' } });
    expect((await call(null, 'GET', base)).json().stats.copyCount).toBe(2);

    const provenance = await call(
      reader,
      'GET',
      `/api/v1/community/provenance?kind=LINEUP&targetId=${copy.json().id}`,
    );
    expect(provenance.json().provenance).toMatchObject({
      publicationId: publication.id,
      title: 'Smoke Fenêtre',
      version: 1,
      available: true,
    });
    // La provenance d'une ressource d'autrui ne fuit pas.
    expect(
      (
        await call(
          author,
          'GET',
          `/api/v1/community/provenance?kind=LINEUP&targetId=${copy.json().id}`,
        )
      ).json().provenance,
    ).toBeNull();

    // Le nettoyage des fichiers orphelins conserve les captures des
    // publications (dossier partagé avec les lineups) et retire le reste.
    const store = lineupMediaStore(h.assetsDir);
    const everything = { olderThan: new Date(Date.now() + 60_000) };
    expect(await purgeOrphanMedia(h.db, store, { ...everything, dryRun: true })).toBe(0);
    const orphan = await store.putUnique(testScreenshotPng(), 'png');
    expect(mediaFiles(h)).toHaveLength(6);
    expect(await purgeOrphanMedia(h.db, store, { olderThan: new Date(0) })).toBe(0);
    expect(await purgeOrphanMedia(h.db, store, everything)).toBe(1);
    expect(await store.exists(orphan)).toBe(false);
    expect(mediaFiles(h)).toHaveLength(5);

    // La copie survit à la suppression de la publication.
    expect((await call(author, 'DELETE', base)).statusCode).toBe(204);
    expect(await h.db.lineup.count({ where: { id: copy.json().id } })).toBe(1);
    expect(mediaFiles(h)).toHaveLength(4);
  });

  it('signalements et modération : file, masquage motivé, rétablissement, annulation des notes', async () => {
    const { reader, player, moderator } = await setup();
    const author = await createUser(h, { name: 'Author', createdAt: OLD });
    const strategy = await personalStrategy(author);
    const id = (
      await publish(author, { kind: 'STRATEGY', sourceId: strategy.id, visibility: 'PUBLIC' })
    ).json().publication.id;
    const base = `/api/v1/community/publications/${id}`;

    const report = (payload: object, user: User = reader) =>
      call(user, 'POST', '/api/v1/community/reports', payload);
    expect(
      (await report({ target: { type: 'PUBLICATION', id }, reason: 'SPAM' }, author)).statusCode,
    ).toBe(403);
    const first = await report({
      target: { type: 'PUBLICATION', id },
      reason: 'CHEATING',
      details: 'Bug exploit',
    });
    expect(first.statusCode).toBe(201);
    expect((await report({ target: { type: 'PUBLICATION', id }, reason: 'SPAM' })).statusCode).toBe(
      409,
    );
    expect(
      (await report({ target: { type: 'PUBLICATION', id }, reason: 'ABUSE' }, player)).statusCode,
    ).toBe(201);
    expect(
      (await report({ target: { type: 'USER', id: reader.id }, reason: 'ABUSE' })).statusCode,
    ).toBe(403);

    // Aucun masquage automatique.
    expect((await call(null, 'GET', base)).statusCode).toBe(200);

    expect((await call(reader, 'GET', '/api/v1/admin/moderation/reports')).statusCode).toBe(403);
    const queue = await call(moderator, 'GET', '/api/v1/admin/moderation/reports');
    expect(queue.statusCode).toBe(200);
    expect(queue.json().total).toBe(2);
    expect(queue.json().reports[0]).toMatchObject({
      targetType: 'PUBLICATION',
      openOnTarget: 2,
      publication: { id, status: 'ACTIVE' },
    });
    expect((await call(moderator, 'GET', '/api/v1/admin/moderation/summary')).json().open).toEqual({
      PUBLICATION: 2,
      COMMENT: 0,
      USER: 0,
    });

    const hidden = await call(
      moderator,
      'POST',
      `/api/v1/admin/moderation/publications/${id}/hide`,
      {
        reason: 'Exploitation d’un bug du jeu',
      },
    );
    expect(hidden.statusCode).toBe(204);
    expect((await call(null, 'GET', base)).statusCode).toBe(404);
    expect((await call(null, 'GET', '/api/v1/community/publications')).json().total).toBe(0);
    // L'auteur voit le motif ; la visibilité est verrouillée.
    const own = (await call(author, 'GET', base)).json();
    expect(own).toMatchObject({
      status: 'HIDDEN',
      manage: { hiddenReason: 'Exploitation d’un bug du jeu' },
    });
    expect((await call(author, 'PATCH', base, { visibility: 'LINK' })).statusCode).toBe(409);
    // Signalements de la cible clos ensemble.
    expect((await call(moderator, 'GET', '/api/v1/admin/moderation/reports')).json().total).toBe(0);

    expect(
      (await call(moderator, 'POST', `/api/v1/admin/moderation/publications/${id}/restore`))
        .statusCode,
    ).toBe(204);
    expect((await call(null, 'GET', base)).statusCode).toBe(200);

    // Annulation des notes d'un compte.
    await call(reader, 'PUT', `${base}/rating`, { value: 1 });
    await call(player, 'PUT', `${base}/rating`, { value: 5 });
    const reset = await call(
      moderator,
      'DELETE',
      `/api/v1/admin/moderation/users/${reader.id}/ratings`,
    );
    expect(reset.json()).toEqual({ removed: 1 });
    expect((await call(null, 'GET', base)).json().stats).toMatchObject({
      ratingCount: 1,
      ratingAverage: 5,
    });

    // Commentaire masqué : texte réservé à son auteur et à la modération.
    const comment = (await call(reader, 'POST', `${base}/comments`, { body: 'Insulte' })).json();
    await call(moderator, 'POST', `/api/v1/admin/moderation/comments/${comment.id}/hide`, {
      reason: 'Propos injurieux',
    });
    const publicComments = (await call(null, 'GET', `${base}/comments`)).json().comments;
    expect(publicComments[0]).toMatchObject({ body: null, status: 'HIDDEN', hiddenReason: null });
    const ownComments = (await call(reader, 'GET', `${base}/comments`)).json().comments;
    expect(ownComments[0]).toMatchObject({ body: 'Insulte', hiddenReason: 'Propos injurieux' });

    // Le gestionnaire ne supprime pas par la modération ; le modérateur supprime.
    expect((await call(moderator, 'DELETE', base)).statusCode).toBe(403);
    expect(
      (
        await call(moderator, 'DELETE', `/api/v1/admin/moderation/publications/${id}`, {
          reason: 'Contenu interdit',
        })
      ).statusCode,
    ).toBe(204);
    expect(await h.db.communityPublication.count()).toBe(0);
    expect(await h.db.strategy.count({ where: { id: strategy.id } })).toBe(1);

    const actions = (
      await h.db.auditLog.findMany({ where: { action: { startsWith: 'moderation.' } } })
    )
      .map((entry) => entry.action)
      .sort();
    expect(actions).toEqual([
      'moderation.comment.hide',
      'moderation.publication.delete',
      'moderation.publication.hide',
      'moderation.publication.restore',
      'moderation.ratings.reset',
    ]);
  });

  it('playbook, exercice et quiz : brouillons signalés, copie vers l’espace adapté', async () => {
    const { owner, analyst, reader } = await setup();
    await call(reader, 'POST', '/api/v1/teams', { name: 'Beta', slug: 'beta' });
    const strategy = async (title: string) =>
      (
        await call(analyst, 'POST', '/api/v1/teams/alpha/strategies', {
          title,
          mapSlug: FICTIONAL,
          side: 'T',
        })
      ).json() as { id: string };
    const ready = await strategy('Exec A');
    const draft = await strategy('Exec B');
    await call(owner, 'PATCH', `/api/v1/strategies/${ready.id}`, { status: 'PUBLISHED' });
    const playbook = (
      await call(analyst, 'POST', '/api/v1/teams/alpha/playbooks', { name: 'Match' })
    ).json();
    await call(analyst, 'PATCH', `/api/v1/playbooks/${playbook.id}`, {
      items: [{ strategyId: ready.id, note: 'Round 1' }, { strategyId: draft.id }],
    });
    const blocked = await publish(owner, {
      kind: 'PLAYBOOK',
      sourceId: playbook.id,
      visibility: 'PUBLIC',
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error.details.drafts).toEqual(['Exec B']);
    await call(owner, 'PATCH', `/api/v1/strategies/${draft.id}`, { status: 'PUBLISHED' });
    const published = await publish(owner, {
      kind: 'PLAYBOOK',
      sourceId: playbook.id,
      visibility: 'PUBLIC',
    });
    expect(published.statusCode).toBe(201);
    const snapshot = (
      await call(null, 'GET', `/api/v1/community/publications/${published.json().publication.id}`)
    ).json().snapshot;
    expect(snapshot.playbook.strategies).toHaveLength(2);

    const copy = await call(
      reader,
      'POST',
      `/api/v1/community/publications/${published.json().publication.id}/duplicate`,
      { target: { kind: 'personal' } },
    );
    expect(copy.statusCode).toBe(201);
    expect(copy.json().path).toBe(`/playbook/${copy.json().id}`);
    expect(await h.db.strategy.count({ where: { ownerId: reader.id } })).toBe(2);

    // Exercice : publication par le propriétaire, copie dans une équipe uniquement.
    const exercise = (
      await call(owner, 'POST', '/api/v1/teams/alpha/exercises', {
        title: 'Retakes A',
        category: 'RETAKE',
        durationMinutes: 20,
      })
    ).json();
    const exercisePub = (
      await publish(owner, { kind: 'EXERCISE', sourceId: exercise.id, visibility: 'PUBLIC' })
    ).json().publication;
    const exerciseUrl = `/api/v1/community/publications/${exercisePub.id}/duplicate`;
    expect(
      (await call(reader, 'POST', exerciseUrl, { target: { kind: 'personal' } })).statusCode,
    ).toBe(400);
    const exerciseCopy = await call(reader, 'POST', exerciseUrl, {
      target: { kind: 'team', slug: 'beta' },
    });
    expect(exerciseCopy.statusCode).toBe(201);
    expect(exerciseCopy.json().path).toBe('/training/exercises');

    // Quiz d'équipe publié : copie personnelle en brouillon.
    const quiz = (
      await call(owner, 'POST', '/api/v1/teams/alpha/quizzes', {
        title: 'Callouts',
        theme: 'CALLOUTS',
      })
    ).json();
    await call(owner, 'PATCH', `/api/v1/quizzes/${quiz.id}`, {
      questions: [
        {
          prompt: 'Combien de joueurs ?',
          strategyId: ready.id,
          content: { type: 'NUMERIC', value: 5 },
        },
      ],
    });
    expect(
      (await publish(owner, { kind: 'QUIZ', sourceId: quiz.id, visibility: 'PUBLIC' })).statusCode,
    ).toBe(409);
    await call(owner, 'PATCH', `/api/v1/quizzes/${quiz.id}`, { status: 'PUBLISHED' });
    const quizPub = await publish(owner, { kind: 'QUIZ', sourceId: quiz.id, visibility: 'PUBLIC' });
    expect(quizPub.statusCode).toBe(201);
    const quizSnapshot = (
      await call(null, 'GET', `/api/v1/community/publications/${quizPub.json().publication.id}`)
    ).json().snapshot;
    expect(JSON.stringify(quizSnapshot)).not.toContain(ready.id);
    const quizCopy = await call(
      reader,
      'POST',
      `/api/v1/community/publications/${quizPub.json().publication.id}/duplicate`,
      { target: { kind: 'personal' } },
    );
    expect(quizCopy.statusCode).toBe(201);
    expect(quizCopy.json().path).toBe(`/academy/quizzes/${quizCopy.json().id}`);
    expect(await h.db.quiz.findUniqueOrThrow({ where: { id: quizCopy.json().id } })).toMatchObject({
      ownerId: reader.id,
      status: 'DRAFT',
    });
  });

  it('profil d’auteur, compte banni et RGPD (export, suppression, compteurs)', async () => {
    const { reader } = await setup();
    const author = await createUser(h, { name: 'Author', createdAt: OLD });
    const strategy = await personalStrategy(author);
    const id = (
      await publish(author, { kind: 'STRATEGY', sourceId: strategy.id, visibility: 'PUBLIC' })
    ).json().publication.id;
    const base = `/api/v1/community/publications/${id}`;

    const profile = await call(null, 'GET', `/api/v1/community/authors/${author.id}`);
    expect(profile.statusCode).toBe(200);
    expect(JSON.stringify(profile.json())).not.toContain(author.steamId64);
    expect((await call(null, 'GET', `/api/v1/community/authors/${reader.id}`)).statusCode).toBe(
      404,
    );

    // Lecteur : note, favori, commentaire, puis suppression du compte.
    await call(reader, 'PUT', `${base}/rating`, { value: 4 });
    await call(reader, 'PUT', `${base}/favorite`);
    await call(reader, 'POST', `${base}/comments`, { body: 'Super' });
    const exported = (await call(reader, 'GET', '/api/v1/users/me/export')).json();
    expect(exported.user).toMatchObject({
      communityRatings: [{ publicationId: id, value: 4 }],
      communityFavorites: [{ publicationId: id }],
      communityComments: [{ body: 'Super' }],
    });
    const deleted = await call(reader, 'DELETE', '/api/v1/users/me', {
      confirmation: DELETE_ACCOUNT_CONFIRMATION,
    });
    expect([200, 204]).toContain(deleted.statusCode);
    expect((await call(null, 'GET', base)).json().stats).toMatchObject({
      ratingCount: 0,
      ratingAverage: null,
      favoriteCount: 0,
      commentCount: 0,
    });

    // Auteur banni : ses publications disparaissent du catalogue.
    await h.db.user.update({ where: { id: author.id }, data: { bannedAt: new Date() } });
    expect((await call(null, 'GET', '/api/v1/community/publications')).json().total).toBe(0);
    expect((await call(null, 'GET', base)).statusCode).toBe(404);
    await h.db.user.update({ where: { id: author.id }, data: { bannedAt: null } });

    // Suppression de l'auteur : publications personnelles supprimées.
    const authorExport = (await call(author, 'GET', '/api/v1/users/me/export')).json();
    expect(authorExport.user.publications).toHaveLength(1);
    await call(author, 'DELETE', '/api/v1/users/me', { confirmation: DELETE_ACCOUNT_CONFIRMATION });
    expect(await h.db.communityPublication.count()).toBe(0);
  });
});
