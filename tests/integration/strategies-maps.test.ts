import { createDefaultDocument } from '@pika-tactics/tactical-engine';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, createUser, CSRF, resetData, type Harness } from './harness';

const FICTIONAL = 'dev-training-grounds';

/** PNG minimal (signature + IHDR) : dimensions lues sans décodage. */
function fakePng(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0);
  buffer.writeUInt32BE(13, 8);
  buffer.write('IHDR', 12, 'latin1');
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

const documentFixture = () =>
  createDefaultDocument({ players: 'Joueurs', utility: 'Utilitaires', notes: 'Annotations' });

describe('référentiel cartographique', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  it('liste : catalogue des cartes actives lisible sans compte (v0.9), carte fictive intégrée', async () => {
    const anonymous = await h.app.inject({ method: 'GET', url: '/api/v1/maps' });
    expect(anonymous.statusCode).toBe(200);
    expect(anonymous.json().maps.map((map: { slug: string }) => map.slug)).toEqual([FICTIONAL]);
    const user = await createUser(h);
    const response = await h.app.inject({
      method: 'GET',
      url: '/api/v1/maps',
      headers: { cookie: user.cookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().maps).toEqual([
      expect.objectContaining({ slug: FICTIONAL, kind: 'fictional', background: null }),
    ]);
    const detail = await h.app.inject({
      method: 'GET',
      url: `/api/v1/maps/${FICTIONAL}`,
      headers: { cookie: user.cookie },
    });
    expect(detail.json().vector.zones.length).toBeGreaterThan(0);
    expect(detail.json().callouts.length).toBeGreaterThan(0);
  });

  it('administration : déclaration, import du fond, activation, contrôle des formats', async () => {
    const admin = await createUser(h, { role: 'ADMIN' });
    const user = await createUser(h);
    const headers = { cookie: admin.cookie, ...CSRF };

    const denied = await h.app.inject({
      method: 'POST',
      url: '/api/v1/admin/maps',
      headers: { cookie: user.cookie, ...CSRF },
      payload: { slug: 'de_test', name: 'Test' },
    });
    expect(denied.statusCode).toBe(403);

    const created = await h.app.inject({
      method: 'POST',
      url: '/api/v1/admin/maps',
      headers,
      payload: {
        slug: 'de_test',
        name: 'Test',
        sourcePath: 'panorama/images/overheadmaps/de_test_radar_psd.png',
        gameBuild: '14000',
        extractedAt: '2026-12-17',
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ active: false, background: null });

    const badSlug = await h.app.inject({
      method: 'POST',
      url: '/api/v1/admin/maps',
      headers,
      payload: { slug: '../etc', name: 'x' },
    });
    expect(badSlug.statusCode).toBe(400);

    const activateWithoutBackground = await h.app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/maps/de_test',
      headers,
      payload: { active: true },
    });
    expect(activateWithoutBackground.statusCode).toBe(400);

    const upload = (body: Buffer | string, type: string) =>
      h.app.inject({
        method: 'PUT',
        url: '/api/v1/admin/maps/de_test/background',
        headers: { ...headers, 'content-type': type },
        payload: body,
      });
    expect(
      (await upload('<svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml')).statusCode,
    ).toBe(415);
    expect((await upload('<html><script>1</script>', 'image/png')).statusCode).toBe(400);
    expect((await upload(fakePng(1024, 512), 'image/png')).statusCode).toBe(400);
    expect((await upload(fakePng(1024, 1024), 'image/webp')).statusCode).toBe(400);
    const uploaded = await upload(fakePng(1024, 1024), 'image/png');
    expect(uploaded.statusCode).toBe(200);
    expect(uploaded.json().background).toMatchObject({ mime: 'image/png', width: 1024 });

    // Inactive : invisible des utilisateurs, visible de l'administrateur.
    const hidden = await h.app.inject({
      method: 'GET',
      url: '/api/v1/maps/de_test/background',
      headers: { cookie: user.cookie },
    });
    expect(hidden.statusCode).toBe(404);
    for (const url of ['/api/v1/maps/de_test', '/api/v1/maps/de_test/background']) {
      expect((await h.app.inject({ method: 'GET', url })).statusCode).toBe(404);
    }
    const listedHidden = await h.app.inject({ method: 'GET', url: '/api/v1/maps' });
    expect(listedHidden.json().maps.map((map: { slug: string }) => map.slug)).not.toContain(
      'de_test',
    );

    const activated = await h.app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/maps/de_test',
      headers,
      payload: {
        active: true,
        callouts: [{ id: 'long', label: { fr: 'Long', en: 'Long' }, x: 100, y: 200 }],
      },
    });
    expect(activated.statusCode).toBe(200);

    const list = await h.app.inject({
      method: 'GET',
      url: '/api/v1/maps',
      headers: { cookie: user.cookie },
    });
    const official = list.json().maps.find((map: { slug: string }) => map.slug === 'de_test');
    expect(official).toMatchObject({ kind: 'official', background: { width: 1024 } });

    const image = await h.app.inject({
      method: 'GET',
      url: official.background.url,
      headers: { cookie: user.cookie },
    });
    expect(image.statusCode).toBe(200);
    expect(image.headers['content-type']).toBe('image/png');
    expect(image.headers['x-content-type-options']).toBe('nosniff');
    expect(image.rawPayload.equals(fakePng(1024, 1024))).toBe(true);
    // Carte active : fond lisible sans compte (vues publiques de la communauté).
    const publicImage = await h.app.inject({ method: 'GET', url: official.background.url });
    expect(publicImage.statusCode).toBe(200);

    const audit = await h.db.auditLog.findMany({ where: { action: { startsWith: 'admin.map' } } });
    expect(audit.map((entry) => entry.action).sort()).toEqual([
      'admin.map.background',
      'admin.map.create',
      // L'activation refusée (pas de fond) n'est pas journalisée : seule la réussie l'est.
      'admin.map.update',
    ]);
  });
});

describe('stratégies', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  async function setupTeam() {
    const owner = await createUser(h);
    const analyst = await createUser(h);
    const player = await createUser(h);
    const outsider = await createUser(h);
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
    return { owner, analyst, player, outsider };
  }

  it('cycle complet : création, lecture, sauvegarde avec révision, conflit 409', async () => {
    const { owner, analyst } = await setupTeam();
    const created = await h.app.inject({
      method: 'POST',
      url: '/api/v1/teams/alpha/strategies',
      headers: { cookie: analyst.cookie, ...CSRF },
      payload: { title: 'Exec A', mapSlug: FICTIONAL, side: 'T', tags: ['Rush', 'rush'] },
    });
    expect(created.statusCode).toBe(201);
    const strategy = created.json();
    expect(strategy).toMatchObject({ status: 'DRAFT', revision: 1, tags: ['rush'] });

    const detail = await h.app.inject({
      method: 'GET',
      url: `/api/v1/strategies/${strategy.id}`,
      headers: { cookie: owner.cookie },
    });
    expect(detail.statusCode).toBe(200);
    const document = detail.json().document;
    expect(document.layers).toHaveLength(3);

    const playersLayer = document.layers[2].id;
    const nextDocument = {
      ...document,
      elements: [
        {
          id: 'p1',
          layerId: playersLayer,
          type: 'player',
          side: 'T',
          label: '1',
          x: 500,
          y: 850,
          rotation: null,
        },
      ],
    };
    const saved = await h.app.inject({
      method: 'PATCH',
      url: `/api/v1/strategies/${strategy.id}`,
      headers: { cookie: analyst.cookie, ...CSRF },
      payload: { revision: 1, document: nextDocument },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ revision: 2, updatedBy: { id: analyst.id } });

    const stale = await h.app.inject({
      method: 'PATCH',
      url: `/api/v1/strategies/${strategy.id}`,
      headers: { cookie: owner.cookie, ...CSRF },
      payload: { revision: 1, title: 'Écrasement' },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.details).toEqual({ currentRevision: 2 });
    const stored = await h.db.strategy.findUniqueOrThrow({ where: { id: strategy.id } });
    expect(stored.title).toBe('Exec A');
  });

  it('document invalide refusé (coordonnées, élément inconnu, calque inconnu)', async () => {
    const user = await createUser(h);
    const base = documentFixture();
    const layerId = base.layers[0]?.id ?? '';
    for (const element of [
      { id: 'a', layerId, type: 'player', side: 'T', label: '1', x: 5000, y: 1, rotation: null },
      { id: 'b', layerId, type: 'script', code: 'alert(1)' },
      { id: 'c', layerId: 'ghost', type: 'object', kind: 'bomb', x: 1, y: 1 },
    ]) {
      const response = await h.app.inject({
        method: 'POST',
        url: '/api/v1/users/me/strategies',
        headers: { cookie: user.cookie, ...CSRF },
        payload: {
          title: 'X',
          mapSlug: FICTIONAL,
          side: 'CT',
          document: { ...base, elements: [element] },
        },
      });
      expect(response.statusCode).toBe(400);
    }
    const unknownMap = await h.app.inject({
      method: 'POST',
      url: '/api/v1/users/me/strategies',
      headers: { cookie: user.cookie, ...CSRF },
      payload: { title: 'X', mapSlug: 'de_unknown', side: 'CT' },
    });
    expect(unknownMap.statusCode).toBe(400);
  });

  it('versions : création, restauration (sauvegarde automatique, 409), droits, limite', async () => {
    const { owner, analyst, player, outsider } = await setupTeam();
    const created = await h.app.inject({
      method: 'POST',
      url: '/api/v1/teams/alpha/strategies',
      headers: { cookie: analyst.cookie, ...CSRF },
      payload: { title: 'Retake B', mapSlug: FICTIONAL, side: 'CT' },
    });
    const id = created.json().id as string;
    const url = `/api/v1/strategies/${id}`;
    const as = (user: { cookie: string }) => ({ cookie: user.cookie, ...CSRF });
    const detail = (await h.app.inject({ method: 'GET', url, headers: as(analyst) })).json();
    expect(detail.permissions).toMatchObject({ edit: true, versions: true });
    const layerId = detail.document.layers[2].id;
    const withPlayer = (x: number) => ({
      ...detail.document,
      elements: [
        { id: 'p1', layerId, type: 'player', side: 'CT', label: '1', x, y: 500, rotation: null },
      ],
    });
    const save = (revision: number, x: number) =>
      h.app.inject({
        method: 'PATCH',
        url,
        headers: as(analyst),
        payload: { revision, document: withPlayer(x) },
      });
    expect((await save(1, 100)).statusCode).toBe(200);

    const first = await h.app.inject({
      method: 'POST',
      url: `${url}/versions`,
      headers: as(analyst),
      payload: { name: 'Avant exec' },
    });
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ number: 1, name: 'Avant exec', automatic: false });
    expect((await save(2, 700)).statusCode).toBe(200);

    const version = await h.app.inject({
      method: 'GET',
      url: `${url}/versions/${first.json().id}`,
      headers: as(analyst),
    });
    expect(version.json().document.elements[0]).toMatchObject({ x: 100 });

    // Révision périmée : 409, aucune version automatique conservée.
    const restoreUrl = `${url}/versions/${first.json().id}/restore`;
    const stale = await h.app.inject({
      method: 'POST',
      url: restoreUrl,
      headers: as(analyst),
      payload: { revision: 2 },
    });
    expect(stale.statusCode).toBe(409);
    expect(await h.db.strategyVersion.count({ where: { strategyId: id } })).toBe(1);

    const restored = await h.app.inject({
      method: 'POST',
      url: restoreUrl,
      headers: as(analyst),
      payload: { revision: 3 },
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toMatchObject({ revision: 4 });
    expect(restored.json().document.elements[0]).toMatchObject({ x: 100 });
    const list = (
      await h.app.inject({ method: 'GET', url: `${url}/versions`, headers: as(analyst) })
    ).json().versions;
    expect(list).toEqual([
      expect.objectContaining({ number: 2, name: '#1', automatic: true }),
      expect.objectContaining({ number: 1, name: 'Avant exec', createdBy: expect.anything() }),
    ]);
    const backup = await h.app.inject({
      method: 'GET',
      url: `${url}/versions/${list[0].id}`,
      headers: as(analyst),
    });
    expect(backup.json().document.elements[0]).toMatchObject({ x: 700 });

    // Publiée : le joueur la lit mais pas son historique ; l'analyste ne peut
    // plus supprimer (droit de publication requis) ; un non-membre reçoit 404.
    await h.app.inject({
      method: 'PATCH',
      url,
      headers: as(owner),
      payload: { revision: 4, status: 'PUBLISHED' },
    });
    expect(
      (await h.app.inject({ method: 'GET', url, headers: as(player) })).json().permissions,
    ).toMatchObject({ versions: false });
    expect(
      (await h.app.inject({ method: 'GET', url: `${url}/versions`, headers: as(player) }))
        .statusCode,
    ).toBe(403);
    expect(
      (await h.app.inject({ method: 'GET', url: `${url}/versions`, headers: as(outsider) }))
        .statusCode,
    ).toBe(404);
    const versionUrl = `${url}/versions/${first.json().id}`;
    expect(
      (await h.app.inject({ method: 'DELETE', url: versionUrl, headers: as(analyst) })).statusCode,
    ).toBe(403);
    expect(
      (await h.app.inject({ method: 'DELETE', url: versionUrl, headers: as(owner) })).statusCode,
    ).toBe(204);
    expect(
      (await h.app.inject({ method: 'GET', url: versionUrl, headers: as(owner) })).statusCode,
    ).toBe(404);
    const actions = (
      await h.db.auditLog.findMany({ where: { targetId: id }, select: { action: true } })
    ).map((entry) => entry.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'strategy.version.create',
        'strategy.version.restore',
        'strategy.version.delete',
      ]),
    );

    // Limite de 50 versions.
    await h.db.strategyVersion.createMany({
      data: Array.from({ length: 49 }, (_, index) => ({
        strategyId: id,
        number: 10 + index,
        name: `V${index}`,
        title: 'Retake B',
        document: detail.document,
      })),
    });
    const full = await h.app.inject({
      method: 'POST',
      url: `${url}/versions`,
      headers: as(owner),
      payload: { name: 'Une de trop' },
    });
    expect(full.statusCode).toBe(409);
    const invalid = await h.app.inject({
      method: 'POST',
      url: `${url}/versions`,
      headers: as(owner),
      payload: { name: '' },
    });
    expect(invalid.statusCode).toBe(400);
  });

  it('variantes et étages : document accepté, origine invalide refusée', async () => {
    const owner = await createUser(h, { name: 'Coach Variantes' });
    const headers = { cookie: owner.cookie, ...CSRF };
    const base = documentFixture();
    const layerId = base.layers[2]?.id ?? '';
    const phase = (phaseId: string, x: number) => ({
      id: phaseId,
      name: phaseId,
      duration: 1000,
      notes: '',
      keyframes: { p1: { x, level: 'lower' } },
    });
    const document = {
      ...base,
      elements: [
        {
          id: 'p1',
          layerId,
          type: 'player',
          side: 'T',
          label: '1',
          x: 100,
          y: 100,
          rotation: null,
        },
      ],
      phases: [phase('main-1', 100), phase('main-2', 200)],
      branches: [
        { id: 'b1', name: 'Rotation B', fromPhaseId: 'main-1', phases: [phase('b1-1', 900)] },
      ],
    };
    const created = await h.app.inject({
      method: 'POST',
      url: '/api/v1/users/me/strategies',
      headers,
      payload: { title: 'Split A', mapSlug: FICTIONAL, side: 'T', document },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as string;
    const saved = (
      await h.app.inject({ method: 'GET', url: `/api/v1/strategies/${id}`, headers })
    ).json();
    expect(saved.document.branches).toHaveLength(1);
    expect(saved.document.phases[1].keyframes.p1).toEqual({ x: 200, level: 'lower' });

    const orphan = await h.app.inject({
      method: 'PATCH',
      url: `/api/v1/strategies/${id}`,
      headers,
      payload: {
        revision: 1,
        document: {
          ...document,
          branches: [{ ...document.branches[0], fromPhaseId: 'b1-1' }],
        },
      },
    });
    expect(orphan.statusCode).toBe(400);
    const badLevel = await h.app.inject({
      method: 'PATCH',
      url: `/api/v1/strategies/${id}`,
      headers,
      payload: {
        revision: 1,
        document: { ...document, elements: [{ ...document.elements[0], level: 'basement' }] },
      },
    });
    expect(badLevel.statusCode).toBe(400);
  });

  it('timeline : document v1 converti, phases enregistrées, image clé invalide refusée', async () => {
    const user = await createUser(h);
    const base = documentFixture();
    const layerId = base.layers[2]?.id ?? '';
    const player = {
      id: 'p1',
      layerId,
      type: 'player',
      side: 'T',
      label: '1',
      x: 100,
      y: 100,
      rotation: null,
    };
    const { phases: _phases, ...v1 } = { ...base, schemaVersion: 1, elements: [player] };
    const created = await h.app.inject({
      method: 'POST',
      url: '/api/v1/users/me/strategies',
      headers: { cookie: user.cookie, ...CSRF },
      payload: { title: 'Ancien format', mapSlug: FICTIONAL, side: 'T', document: v1 },
    });
    expect(created.statusCode).toBe(201);
    const url = `/api/v1/strategies/${created.json().id}`;
    const detail = (
      await h.app.inject({ method: 'GET', url, headers: { cookie: user.cookie } })
    ).json().document;
    expect(detail).toMatchObject({ schemaVersion: 2, elements: [player] });
    expect(detail.phases).toHaveLength(1);

    const phases = [
      ...detail.phases,
      {
        id: 'exec',
        name: 'Exec',
        duration: 1500,
        notes: 'Smoke CT\nFlash A',
        keyframes: { p1: { x: 400, rotation: 90 } },
      },
    ];
    const saved = await h.app.inject({
      method: 'PATCH',
      url,
      headers: { cookie: user.cookie, ...CSRF },
      payload: { revision: 1, document: { ...detail, phases } },
    });
    expect(saved.statusCode).toBe(200);
    const stored = await h.db.strategy.findUniqueOrThrow({ where: { id: created.json().id } });
    expect((stored.document as { phases: unknown[] }).phases[1]).toMatchObject({
      name: 'Exec',
      keyframes: { p1: { x: 400, rotation: 90 } },
    });

    for (const keyframes of [
      { ghost: { hidden: true } },
      { p1: { x: 99_999 } },
      { p1: { color: 'red' } },
    ]) {
      const invalid = await h.app.inject({
        method: 'PATCH',
        url,
        headers: { cookie: user.cookie, ...CSRF },
        payload: {
          revision: 2,
          document: { ...detail, phases: [{ ...phases[1], keyframes }] },
        },
      });
      expect(invalid.statusCode).toBe(400);
    }
    const tooMany = Array.from({ length: 25 }, (_, index) => ({ ...phases[0], id: `ph${index}` }));
    const rejected = await h.app.inject({
      method: 'PATCH',
      url,
      headers: { cookie: user.cookie, ...CSRF },
      payload: { revision: 2, document: { ...detail, phases: tooMany } },
    });
    expect(rejected.statusCode).toBe(400);
  });

  it('droits : non-membre 404, joueur ne voit que le publié, publication réservée', async () => {
    const { owner, analyst, player, outsider } = await setupTeam();
    const strategy = (
      await h.app.inject({
        method: 'POST',
        url: '/api/v1/teams/alpha/strategies',
        headers: { cookie: analyst.cookie, ...CSRF },
        payload: { title: 'Retake B', mapSlug: FICTIONAL, side: 'CT' },
      })
    ).json();
    const url = `/api/v1/strategies/${strategy.id}`;

    expect(
      (await h.app.inject({ method: 'GET', url, headers: { cookie: outsider.cookie } })).statusCode,
    ).toBe(404);
    expect(
      (
        await h.app.inject({
          method: 'GET',
          url: '/api/v1/teams/alpha/strategies',
          headers: { cookie: outsider.cookie },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await h.app.inject({ method: 'GET', url, headers: { cookie: player.cookie } })).statusCode,
    ).toBe(404);
    const playerList = await h.app.inject({
      method: 'GET',
      url: '/api/v1/teams/alpha/strategies',
      headers: { cookie: player.cookie },
    });
    expect(playerList.json().strategies).toHaveLength(0);
    expect(
      (
        await h.app.inject({
          method: 'POST',
          url: '/api/v1/teams/alpha/strategies',
          headers: { cookie: player.cookie, ...CSRF },
          payload: { title: 'Nope', mapSlug: FICTIONAL, side: 'T' },
        })
      ).statusCode,
    ).toBe(403);

    // L'analyste ne peut pas publier ; le propriétaire si.
    const analystPublish = await h.app.inject({
      method: 'PATCH',
      url,
      headers: { cookie: analyst.cookie, ...CSRF },
      payload: { revision: 1, status: 'PUBLISHED' },
    });
    expect(analystPublish.statusCode).toBe(403);
    const published = await h.app.inject({
      method: 'PATCH',
      url,
      headers: { cookie: owner.cookie, ...CSRF },
      payload: { revision: 1, status: 'PUBLISHED' },
    });
    expect(published.statusCode).toBe(200);

    // Publiée : lisible par le joueur (lecture seule), plus modifiable par l'analyste.
    const playerView = await h.app.inject({
      method: 'GET',
      url,
      headers: { cookie: player.cookie },
    });
    expect(playerView.json().permissions).toEqual({
      edit: false,
      publish: false,
      delete: false,
      versions: false,
    });
    const analystEdit = await h.app.inject({
      method: 'PATCH',
      url,
      headers: { cookie: analyst.cookie, ...CSRF },
      payload: { revision: 2, title: 'Modifiée' },
    });
    expect(analystEdit.statusCode).toBe(403);
    expect(
      (await h.app.inject({ method: 'DELETE', url, headers: { cookie: analyst.cookie, ...CSRF } }))
        .statusCode,
    ).toBe(403);

    const actions = (await h.db.auditLog.findMany({ where: { targetId: strategy.id } })).map(
      (entry) => entry.action,
    );
    expect(actions.sort()).toEqual(['strategy.create', 'strategy.publish']);

    expect(
      (await h.app.inject({ method: 'DELETE', url, headers: { cookie: owner.cookie, ...CSRF } }))
        .statusCode,
    ).toBe(204);
  });

  it('stratégies personnelles : privées, dupliquées, exportées, supprimées avec le compte', async () => {
    const me = await createUser(h);
    const other = await createUser(h);
    const created = (
      await h.app.inject({
        method: 'POST',
        url: '/api/v1/users/me/strategies',
        headers: { cookie: me.cookie, ...CSRF },
        payload: {
          title: 'Idée perso',
          mapSlug: FICTIONAL,
          side: 'T',
          document: documentFixture(),
        },
      })
    ).json();
    expect(created.scope).toEqual({ type: 'personal' });
    expect(
      (
        await h.app.inject({
          method: 'GET',
          url: `/api/v1/strategies/${created.id}`,
          headers: { cookie: other.cookie },
        })
      ).statusCode,
    ).toBe(404);

    const copy = await h.app.inject({
      method: 'POST',
      url: `/api/v1/strategies/${created.id}/duplicate`,
      headers: { cookie: me.cookie, ...CSRF },
      payload: { title: 'Idée perso (copie)' },
    });
    expect(copy.statusCode).toBe(201);
    const mine = await h.app.inject({
      method: 'GET',
      url: '/api/v1/users/me/strategies',
      headers: { cookie: me.cookie },
    });
    expect(mine.json().strategies).toHaveLength(2);
    const others = await h.app.inject({
      method: 'GET',
      url: '/api/v1/users/me/strategies',
      headers: { cookie: other.cookie },
    });
    expect(others.json().strategies).toHaveLength(0);

    const exported = await h.app.inject({
      method: 'GET',
      url: '/api/v1/users/me/export',
      headers: { cookie: me.cookie },
    });
    expect(exported.json().user.personalStrategies).toHaveLength(2);

    await h.app.inject({
      method: 'DELETE',
      url: '/api/v1/users/me',
      headers: { cookie: me.cookie, ...CSRF },
      payload: { confirmation: 'DELETE' },
    });
    expect(await h.db.strategy.count()).toBe(0);
  });

  it('carte du référentiel utilisée : suppression refusée', async () => {
    const admin = await createUser(h, { role: 'ADMIN' });
    const headers = { cookie: admin.cookie, ...CSRF };
    await h.app.inject({
      method: 'POST',
      url: '/api/v1/admin/maps',
      headers,
      payload: { slug: 'de_used', name: 'Used' },
    });
    await h.app.inject({
      method: 'PUT',
      url: '/api/v1/admin/maps/de_used/background',
      headers: { ...headers, 'content-type': 'image/png' },
      payload: fakePng(1024, 1024),
    });
    await h.app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/maps/de_used',
      headers,
      payload: { active: true },
    });
    const strategy = await h.app.inject({
      method: 'POST',
      url: '/api/v1/users/me/strategies',
      headers,
      payload: { title: 'Sur carte réelle', mapSlug: 'de_used', side: 'T' },
    });
    expect(strategy.statusCode).toBe(201);
    const removal = await h.app.inject({
      method: 'DELETE',
      url: '/api/v1/admin/maps/de_used',
      headers,
    });
    expect(removal.statusCode).toBe(409);
  });
});
