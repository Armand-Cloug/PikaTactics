import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testRadarPng, testScreenshotPng } from '../e2e/support/png';
import {
  CSRF,
  INTERNAL_TOKEN,
  createHarness,
  createUser,
  resetData,
  type Harness,
} from './harness';

const FICTIONAL = 'dev-training-grounds';

type User = Awaited<ReturnType<typeof createUser>>;

function at<T>(list: readonly T[], index: number): T {
  const value = list[index];
  if (value === undefined) throw new Error(`élément ${index} absent`);
  return value;
}

/** Fichiers de captures présents sur le disque. */
function mediaFiles(h: Harness): string[] {
  const root = path.join(h.assetsDir, 'media');
  if (!existsSync(root)) return [];
  return readdirSync(root).flatMap((folder) => readdirSync(path.join(root, folder)));
}

describe('Utility Lab : lineups (v0.5)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  const call = (
    user: User,
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url: string,
    payload?: object,
  ) =>
    h.app.inject({
      method,
      url,
      headers: method === 'GET' ? { cookie: user.cookie } : { cookie: user.cookie, ...CSRF },
      ...(payload ? { payload } : {}),
    });

  const upload = (user: User, lineupId: string, body: Buffer | string, type = 'image/png') =>
    h.app.inject({
      method: 'POST',
      url: `/api/v1/lineups/${lineupId}/media?kind=AIM`,
      headers: { cookie: user.cookie, ...CSRF, 'content-type': type },
      payload: body,
    });

  const lineup = (overrides: object = {}) => ({
    title: 'Smoke Fenêtre depuis T spawn',
    mapSlug: FICTIONAL,
    side: 'T',
    grenade: 'SMOKE',
    throw: { x: 512, y: 900 },
    landing: { x: 600, y: 400 },
    throwSpot: 'Coin de la caisse',
    aim: 'Viser le haut de l’antenne',
    tags: ['exec b'],
    ...overrides,
  });

  async function setup() {
    const owner = await createUser(h, { name: 'Owner' });
    const analyst = await createUser(h, { name: 'Analyst' });
    const player = await createUser(h, { name: 'Player' });
    const outsider = await createUser(h, { name: 'Outsider' });
    const team = (
      await call(owner, 'POST', '/api/v1/teams', { name: 'Alpha', slug: 'alpha' })
    ).json();
    await h.db.teamMember.createMany({
      data: [
        { teamId: team.id, userId: analyst.id, role: 'ANALYST', inGameRoles: [] },
        { teamId: team.id, userId: player.id, role: 'PLAYER', inGameRoles: [] },
      ],
    });
    await call(outsider, 'POST', '/api/v1/teams', { name: 'Beta', slug: 'beta' });
    return { owner, analyst, player, outsider, teamId: team.id as string };
  }

  it('droits, brouillons, isolation, favoris, recherche et filtres', async () => {
    const { owner, analyst, player, outsider } = await setup();

    expect((await call(player, 'POST', '/api/v1/teams/alpha/lineups', lineup())).statusCode).toBe(
      403,
    );
    expect((await call(outsider, 'POST', '/api/v1/teams/alpha/lineups', lineup())).statusCode).toBe(
      404,
    );
    expect(
      (
        await call(
          analyst,
          'POST',
          '/api/v1/teams/alpha/lineups',
          lineup({ landing: { x: 1, y: 1, floor: 'LOWER' } }),
        )
      ).statusCode,
    ).toBe(400);
    expect(
      (await call(analyst, 'POST', '/api/v1/teams/alpha/lineups', lineup({ mapSlug: 'de_nope' })))
        .statusCode,
    ).toBe(400);

    const created = await call(analyst, 'POST', '/api/v1/teams/alpha/lineups', lineup());
    expect(created.statusCode).toBe(201);
    const smoke = created.json();
    expect(smoke).toMatchObject({
      status: 'DRAFT',
      difficulty: 'MEDIUM',
      throw: { x: 512, y: 900, floor: 'MAIN' },
      verification: { status: 'UNVERIFIED', outdated: false, mapVersion: 1 },
      scope: { type: 'team', slug: 'alpha' },
      favorite: false,
    });
    const flash = (
      await call(
        analyst,
        'POST',
        '/api/v1/teams/alpha/lineups',
        lineup({ title: 'Flash pop A', grenade: 'FLASH', side: 'BOTH', tags: [] }),
      )
    ).json();

    // Brouillon : invisible du joueur et des autres équipes.
    expect((await call(player, 'GET', '/api/v1/teams/alpha/lineups')).json().lineups).toEqual([]);
    expect((await call(player, 'GET', `/api/v1/lineups/${smoke.id}`)).statusCode).toBe(404);
    expect((await call(outsider, 'GET', `/api/v1/lineups/${smoke.id}`)).statusCode).toBe(404);
    expect((await call(outsider, 'GET', '/api/v1/teams/alpha/lineups')).statusCode).toBe(404);

    // Publier exige le droit de publication.
    expect(
      (await call(analyst, 'PATCH', `/api/v1/lineups/${smoke.id}`, { status: 'PUBLISHED' }))
        .statusCode,
    ).toBe(403);
    const published = await call(owner, 'PATCH', `/api/v1/lineups/${smoke.id}`, {
      status: 'PUBLISHED',
    });
    expect(published.statusCode).toBe(200);
    expect(published.json().permissions).toEqual({
      edit: true,
      publish: true,
      delete: true,
      verify: true,
    });
    await call(owner, 'PATCH', `/api/v1/lineups/${flash.id}`, { status: 'PUBLISHED' });
    const audit = await h.db.auditLog.findMany({ where: { action: 'lineup.publish' } });
    expect(audit).toHaveLength(2);

    // Joueur : lecture seule, favoris personnels.
    const seen = await call(player, 'GET', `/api/v1/lineups/${smoke.id}`);
    expect(seen.json().permissions).toEqual({
      edit: false,
      publish: false,
      delete: false,
      verify: false,
    });
    expect(
      (await call(player, 'PATCH', `/api/v1/lineups/${smoke.id}`, { title: 'Pirate' })).statusCode,
    ).toBe(403);
    // Une lineup publiée n'est plus modifiable sans droit de publication.
    expect(
      (await call(analyst, 'PATCH', `/api/v1/lineups/${smoke.id}`, { title: 'Autre' })).statusCode,
    ).toBe(403);
    expect((await call(player, 'PUT', `/api/v1/lineups/${smoke.id}/favorite`)).statusCode).toBe(
      204,
    );
    expect((await call(outsider, 'PUT', `/api/v1/lineups/${smoke.id}/favorite`)).statusCode).toBe(
      404,
    );
    const favorites = await call(player, 'GET', '/api/v1/teams/alpha/lineups?favorite=true');
    expect(favorites.json().lineups.map((row: { id: string }) => row.id)).toEqual([smoke.id]);
    expect(favorites.json().lineups[0].favorite).toBe(true);
    // Favori propre à chaque utilisateur.
    expect((await call(owner, 'GET', `/api/v1/lineups/${smoke.id}`)).json().favorite).toBe(false);

    // Recherche sans accents, filtres.
    const search = async (query: string) =>
      (await call(player, 'GET', `/api/v1/teams/alpha/lineups?${query}`))
        .json()
        .lineups.map((row: { title: string }) => row.title);
    expect(await search('q=fenetre')).toEqual(['Smoke Fenêtre depuis T spawn']);
    // Repère de visée cherché aussi ; tous les mots doivent être présents.
    expect(await search('q=ANTENNE')).toHaveLength(2);
    expect(await search('q=antenne%20fen%C3%AAtre')).toEqual(['Smoke Fenêtre depuis T spawn']);
    expect(await search('grenade=FLASH')).toEqual(['Flash pop A']);
    // « Les deux camps » apparaît aussi pour les CT.
    expect(await search('side=CT')).toEqual(['Flash pop A']);
    expect(await search('tag=exec%20b')).toEqual(['Smoke Fenêtre depuis T spawn']);
    expect(await search('sort=title')).toEqual(['Flash pop A', 'Smoke Fenêtre depuis T spawn']);
    expect(await search('verification=VERIFIED')).toEqual([]);

    // Espace personnel : invisible des autres.
    const mine = (await call(outsider, 'POST', '/api/v1/users/me/lineups', lineup())).json();
    expect(mine.scope).toEqual({ type: 'personal' });
    expect((await call(analyst, 'GET', `/api/v1/lineups/${mine.id}`)).statusCode).toBe(404);
    expect((await call(analyst, 'DELETE', `/api/v1/lineups/${mine.id}`)).statusCode).toBe(404);

    // Duplication : copie indépendante, provenance, vérification remise à zéro.
    expect(
      (
        await call(player, 'POST', `/api/v1/lineups/${smoke.id}/duplicate`, {
          title: 'Copie',
          target: { kind: 'personal' },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call(analyst, 'POST', `/api/v1/lineups/${smoke.id}/duplicate`, {
          title: 'Copie',
          target: { kind: 'team', slug: 'beta' },
        })
      ).statusCode,
    ).toBe(404);
    await call(owner, 'POST', `/api/v1/lineups/${smoke.id}/verification`, { status: 'VERIFIED' });
    const copy = await call(analyst, 'POST', `/api/v1/lineups/${smoke.id}/duplicate`, {
      title: 'Ma copie',
      target: { kind: 'personal' },
    });
    expect(copy.statusCode).toBe(201);
    expect(copy.json()).toMatchObject({
      status: 'DRAFT',
      scope: { type: 'personal' },
      verification: { status: 'UNVERIFIED' },
    });
    const copyDetail = (await call(analyst, 'GET', `/api/v1/lineups/${copy.json().id}`)).json();
    expect(copyDetail.source).toEqual({ id: smoke.id, title: 'Smoke Fenêtre depuis T spawn' });
    await call(owner, 'DELETE', `/api/v1/lineups/${smoke.id}`);
    // L'original supprimé ne modifie pas la copie.
    const orphan = (await call(analyst, 'GET', `/api/v1/lineups/${copy.json().id}`)).json();
    expect(orphan).toMatchObject({ source: null, title: 'Ma copie', aim: copyDetail.aim });
  });

  it('vérification en jeu et obsolescence après une mise à jour de la carte', async () => {
    const { owner, analyst, player } = await setup();
    const admin = await createUser(h, { role: 'ADMIN' });
    const adminCall = (
      method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      url: string,
      payload?: object,
    ) => call(admin, method, url, payload);
    await adminCall('POST', '/api/v1/admin/maps', { slug: 'de_test', name: 'Test' });
    const background = (body: Buffer) =>
      h.app.inject({
        method: 'PUT',
        url: '/api/v1/admin/maps/de_test/background',
        headers: { cookie: admin.cookie, ...CSRF, 'content-type': 'image/png' },
        payload: body,
      });
    expect((await background(testRadarPng(512))).statusCode).toBe(200);
    await adminCall('PATCH', '/api/v1/admin/maps/de_test', { active: true });

    const created = await call(
      analyst,
      'POST',
      '/api/v1/teams/alpha/lineups',
      lineup({ mapSlug: 'de_test', setpos: 'setpos -100 200 -160;setang 3.2 -88.4 0' }),
    );
    expect(created.statusCode).toBe(201);
    const id = created.json().id;
    expect(created.json().hasSetpos).toBe(true);
    await call(owner, 'PATCH', `/api/v1/lineups/${id}`, { status: 'PUBLISHED' });

    expect(
      (await call(player, 'POST', `/api/v1/lineups/${id}/verification`, { status: 'VERIFIED' }))
        .statusCode,
    ).toBe(403);
    const verified = await call(analyst, 'POST', `/api/v1/lineups/${id}/verification`, {
      status: 'VERIFIED',
      note: 'Testée en serveur privé',
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json().verification).toMatchObject({
      status: 'VERIFIED',
      outdated: false,
      mapVersion: 1,
      currentMapVersion: 1,
      by: { name: 'Analyst' },
      note: 'Testée en serveur privé',
    });

    // Nouvelle version déclarée par l'administration : « à revérifier ».
    expect(
      (await adminCall('POST', '/api/v1/admin/maps/de_test/version', { confirmation: 'oops' }))
        .statusCode,
    ).toBe(400);
    expect(
      (await call(owner, 'POST', '/api/v1/admin/maps/de_test/version', { confirmation: 'de_test' }))
        .statusCode,
    ).toBe(403);
    const bumped = await adminCall('POST', '/api/v1/admin/maps/de_test/version', {
      confirmation: 'de_test',
    });
    expect(bumped.json()).toMatchObject({ layoutVersion: 2, lineupCount: 1 });
    const outdated = (await call(player, 'GET', `/api/v1/lineups/${id}`)).json();
    expect(outdated.verification).toMatchObject({
      status: 'VERIFIED',
      outdated: true,
      mapVersion: 1,
      currentMapVersion: 2,
    });
    const filter = async (value: string) =>
      (await call(player, 'GET', `/api/v1/teams/alpha/lineups?verification=${value}`)).json()
        .lineups.length;
    expect(await filter('OUTDATED')).toBe(1);
    expect(await filter('VERIFIED')).toBe(0);

    // Revérifiée sur la version actuelle.
    const again = await call(analyst, 'POST', `/api/v1/lineups/${id}/verification`, {
      status: 'VERIFIED',
    });
    expect(again.json().verification).toMatchObject({ outdated: false, mapVersion: 2 });

    // Le radar change (mise à jour du jeu) : nouvelle version automatique.
    await background(testRadarPng(1024));
    expect((await call(player, 'GET', `/api/v1/lineups/${id}`)).json().verification).toMatchObject({
      outdated: true,
      currentMapVersion: 3,
    });
    // Calibration modifiée : idem ; valeur identique : rien.
    await adminCall('PATCH', '/api/v1/admin/maps/de_test', { overviewScale: 5 });
    await adminCall('PATCH', '/api/v1/admin/maps/de_test', { overviewScale: 5 });
    expect(
      (await h.db.gameMap.findUniqueOrThrow({ where: { slug: 'de_test' } })).layoutVersion,
    ).toBe(4);

    // Modifier le lancer remet la vérification à zéro, sur la version actuelle.
    const moved = await call(owner, 'PATCH', `/api/v1/lineups/${id}`, {
      throw: { x: 100, y: 100 },
    });
    expect(moved.json().verification).toMatchObject({
      status: 'UNVERIFIED',
      outdated: false,
      mapVersion: 4,
      by: null,
    });
    // Le texte seul ne la touche pas.
    await call(analyst, 'POST', `/api/v1/lineups/${id}/verification`, { status: 'VERIFIED' });
    const renamed = await call(owner, 'PATCH', `/api/v1/lineups/${id}`, { title: 'Renommée' });
    expect(renamed.json().verification.status).toBe('VERIFIED');

    const broken = await call(analyst, 'POST', `/api/v1/lineups/${id}/verification`, {
      status: 'BROKEN',
      note: 'Bloquée par le nouveau mur',
    });
    expect(broken.json().verification).toMatchObject({
      status: 'BROKEN',
      note: 'Bloquée par le nouveau mur',
    });
    expect(await filter('BROKEN')).toBe(1);

    // Carte utilisée par une lineup : suppression refusée.
    expect((await adminCall('DELETE', '/api/v1/admin/maps/de_test')).statusCode).toBe(409);
  });

  it('captures : type réel, métadonnées retirées, limites, accès, suppression des fichiers', async () => {
    const { owner, analyst, player, outsider } = await setup();
    const id = (await call(analyst, 'POST', '/api/v1/teams/alpha/lineups', lineup())).json().id;

    expect((await upload(player, id, testScreenshotPng())).statusCode).toBe(404);
    expect(
      (await upload(analyst, id, '<svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml'))
        .statusCode,
    ).toBe(415);
    expect((await upload(analyst, id, '<html><script>1</script>')).statusCode).toBe(400);
    expect((await upload(analyst, id, testScreenshotPng(), 'image/jpeg')).statusCode).toBe(400);
    expect((await upload(analyst, id, testScreenshotPng(32, 32))).statusCode).toBe(400);

    const source = testScreenshotPng(320, 180, { Author: 'Jean Dupont', GPS: '48.85N 2.35E' });
    const added = await upload(analyst, id, source);
    expect(added.statusCode).toBe(201);
    const media = added.json();
    expect(media).toMatchObject({ kind: 'AIM', width: 320, height: 180 });
    expect(media.bytes).toBeLessThan(source.length);
    expect(mediaFiles(h)).toHaveLength(1);

    const file = await call(analyst, 'GET', media.url);
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(file.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
    expect(file.rawPayload.toString('latin1')).not.toContain('Jean Dupont');
    expect(file.rawPayload.toString('latin1')).not.toContain('48.85N');

    // Lecture : mêmes droits que la lineup.
    expect((await call(player, 'GET', media.url)).statusCode).toBe(404);
    await call(owner, 'PATCH', `/api/v1/lineups/${id}`, { status: 'PUBLISHED' });
    expect((await call(player, 'GET', media.url)).statusCode).toBe(200);
    expect((await call(outsider, 'GET', media.url)).statusCode).toBe(404);
    expect((await call(player, 'DELETE', media.url)).statusCode).toBe(403);

    // Six captures au plus.
    for (let index = 1; index < 6; index += 1) {
      expect((await upload(owner, id, testScreenshotPng(100 + index, 100))).statusCode).toBe(201);
    }
    expect((await upload(owner, id, testScreenshotPng(64, 64))).statusCode).toBe(409);
    expect(mediaFiles(h)).toHaveLength(6);

    // Réordonner, légender, supprimer.
    let detail = (await call(owner, 'GET', `/api/v1/lineups/${id}`)).json();
    const last = at(detail.media as { id: string }[], 5);
    const moved = await call(owner, 'PATCH', `/api/v1/lineups/${id}/media/${last.id}`, {
      position: 0,
      caption: 'Position de départ',
      kind: 'POSITION',
    });
    expect(moved.statusCode).toBe(200);
    detail = (await call(owner, 'GET', `/api/v1/lineups/${id}`)).json();
    expect(at(detail.media, 0)).toMatchObject({ id: last.id, caption: 'Position de départ' });
    expect(detail.cover.id).toBe(last.id);
    expect(detail.mediaCount).toBe(6);
    expect((await call(owner, 'DELETE', `/api/v1/lineups/${id}/media/${last.id}`)).statusCode).toBe(
      204,
    );
    expect(mediaFiles(h)).toHaveLength(5);
    detail = (await call(owner, 'GET', `/api/v1/lineups/${id}`)).json();
    expect(detail.media.map((row: { id: string }) => row.id)).not.toContain(last.id);

    // Une capture d'une autre lineup n'est pas accessible par ce chemin.
    const other = (await call(owner, 'POST', '/api/v1/users/me/lineups', lineup())).json().id;
    const foreign = (await upload(owner, other, testScreenshotPng())).json();
    expect((await call(owner, 'GET', `/api/v1/lineups/${id}/media/${foreign.id}`)).statusCode).toBe(
      404,
    );

    // Duplication : fichiers copiés (indépendants) ; suppression : fichiers retirés.
    const copy = (
      await call(owner, 'POST', `/api/v1/lineups/${id}/duplicate`, { title: 'Copie' })
    ).json();
    expect(mediaFiles(h)).toHaveLength(11);
    await call(owner, 'DELETE', `/api/v1/lineups/${id}`);
    expect(mediaFiles(h)).toHaveLength(6);
    expect((await call(owner, 'GET', `/api/v1/lineups/${copy.id}`)).json().mediaCount).toBe(5);
    // Équipe supprimée : ses captures aussi.
    await call(owner, 'DELETE', '/api/v1/teams/alpha');
    expect(mediaFiles(h)).toHaveLength(1);
  });

  it('playbooks, grenades liées dans les stratégies, export et suppression du compte', async () => {
    const { owner, analyst, player, outsider } = await setup();
    const id = (await call(analyst, 'POST', '/api/v1/teams/alpha/lineups', lineup())).json().id;
    const foreign = (await call(outsider, 'POST', '/api/v1/users/me/lineups', lineup())).json().id;

    // Playbook d'équipe : lineups du même espace seulement.
    const playbook = (
      await call(owner, 'POST', '/api/v1/teams/alpha/playbooks', { name: 'Match' })
    ).json();
    expect(
      (
        await call(owner, 'PATCH', `/api/v1/playbooks/${playbook.id}`, {
          lineups: [{ lineupId: foreign }],
        })
      ).statusCode,
    ).toBe(400);
    const updated = await call(owner, 'PATCH', `/api/v1/playbooks/${playbook.id}`, {
      lineups: [{ lineupId: id, note: 'Avant l’exec' }],
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      lineupCount: 1,
      lineups: [{ position: 0, note: 'Avant l’exec', lineup: { id } }],
    });
    // Brouillon masqué au joueur.
    const forPlayer = (await call(player, 'GET', `/api/v1/playbooks/${playbook.id}`)).json();
    expect(forPlayer).toMatchObject({ lineups: [], hiddenCount: 1 });

    // Stratégie : grenade liée à la lineup (même espace) ; un identifiant
    // d'un autre espace glissé dans le document ne crée aucun lien.
    const strategy = (
      await call(analyst, 'POST', '/api/v1/teams/alpha/strategies', {
        title: 'Exec B',
        mapSlug: FICTIONAL,
        side: 'T',
      })
    ).json();
    const full = (await call(analyst, 'GET', `/api/v1/strategies/${strategy.id}`)).json();
    const layerId = at(full.document.layers as { id: string }[], 1).id;
    const grenade = (gid: string, lineupId: string) => ({
      id: gid,
      layerId,
      type: 'grenade',
      kind: 'smoke',
      x: 600,
      y: 400,
      from: { x: 512, y: 900 },
      lineupId,
    });
    const document = {
      ...full.document,
      elements: [grenade('g1', id), grenade('g2', foreign)],
    };
    const saved = await call(analyst, 'PATCH', `/api/v1/strategies/${strategy.id}`, {
      revision: full.revision,
      document,
    });
    expect(saved.statusCode).toBe(200);
    expect((await call(analyst, 'GET', `/api/v1/lineups/${id}`)).json().strategies).toEqual([
      { id: strategy.id, title: 'Exec B' },
    ]);
    expect((await call(outsider, 'GET', `/api/v1/lineups/${foreign}`)).json().strategies).toEqual(
      [],
    );
    expect(await h.db.strategyLineup.count()).toBe(1);

    // Enregistrement par le service collaboratif : liens recalculés.
    const current = await h.db.strategy.findUniqueOrThrow({ where: { id: strategy.id } });
    const put = await h.app.inject({
      method: 'PUT',
      url: `/internal/collab/documents/strategy:${strategy.id}:${current.collabEpoch}`,
      headers: { authorization: `Bearer ${INTERNAL_TOKEN}` },
      payload: {
        state: Buffer.from([1, 2, 3]).toString('base64'),
        document: { ...document, elements: [] },
        editorId: analyst.id,
        kind: 'update',
      },
    });
    expect(put.statusCode).toBe(200);
    expect(await h.db.strategyLineup.count()).toBe(0);

    // Export des données : lineups personnelles et favoris.
    const mine = (await call(player, 'POST', '/api/v1/users/me/lineups', lineup())).json().id;
    await upload(player, mine, testScreenshotPng());
    await call(owner, 'PATCH', `/api/v1/lineups/${id}`, { status: 'PUBLISHED' });
    await call(player, 'PUT', `/api/v1/lineups/${id}/favorite`);
    const exported = (await call(player, 'GET', '/api/v1/users/me/export')).json();
    expect(exported.user.personalLineups).toHaveLength(1);
    expect(exported.user.personalLineups[0]).toMatchObject({
      title: 'Smoke Fenêtre depuis T spawn',
      media: [{ kind: 'AIM', mime: 'image/png' }],
    });
    expect(JSON.stringify(exported)).not.toContain('"key"');
    expect(exported.user.lineupFavorites).toEqual([
      { lineupId: id, createdAt: expect.any(String) },
    ]);

    // Suppression du compte : lineups personnelles et leurs fichiers retirés.
    const before = mediaFiles(h).length;
    const deleted = await call(player, 'DELETE', '/api/v1/users/me', { confirmation: 'DELETE' });
    expect(deleted.statusCode).toBe(204);
    expect(await h.db.lineup.count({ where: { id: mine } })).toBe(0);
    expect(mediaFiles(h)).toHaveLength(before - 1);
    expect(await h.db.lineupFavorite.count()).toBe(0);
  });
});
