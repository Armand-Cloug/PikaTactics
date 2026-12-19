import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createHarness,
  createUser,
  CSRF,
  INTERNAL_TOKEN,
  MAP_EXTRACTOR_TOKEN,
  resetData,
  type Harness,
} from './harness';

const ADMIN_URL = '/api/v1/admin/map-extractions';
const INTERNAL_URL = '/internal/map-extractor';
const BEARER = { authorization: `Bearer ${MAP_EXTRACTOR_TOKEN}` };

/** PNG minimal (signature + IHDR) : dimensions lues sans décodage. */
function fakePng(width: number, height: number, seed = 0): Buffer {
  const buffer = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0);
  buffer.writeUInt32BE(13, 8);
  buffer.write('IHDR', 12, 'latin1');
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  buffer.writeUInt8(seed, 63);
  return buffer;
}

/** Radar tel que le service l'envoie (valeurs de test, pas de données réelles). */
function extractedMap(options: { seed?: number; width?: number; overview?: boolean } = {}) {
  return {
    name: 'Test Site',
    sourcePath: 'game/csgo/pak01_dir.vpk:panorama/images/overheadmaps/de_test_radar_psd.vtex_c',
    gameBuild: '123456',
    overview: options.overview === false ? null : { posX: -2000, posY: 3000, scale: 4 },
    markers: [
      { kind: 'ct-spawn', x: 256, y: 512 },
      { kind: 'bomb-a', x: 700, y: 300 },
    ],
    image: {
      mime: 'image/png',
      data: fakePng(options.width ?? 1024, 1024, options.seed ?? 0).toString('base64'),
    },
  };
}

describe('extraction automatique des radars', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  async function admin() {
    const user = await createUser(h, { role: 'ADMIN', name: 'Admin Maps' });
    return { ...user, headers: { cookie: user.cookie, ...CSRF } };
  }
  const claim = (version = '0.2.1') =>
    h.app.inject({
      method: 'POST',
      url: `${INTERNAL_URL}/claim`,
      headers: BEARER,
      payload: { version },
    });
  const progress = (id: string, payload: object) =>
    h.app.inject({
      method: 'POST',
      url: `${INTERNAL_URL}/jobs/${id}/progress`,
      headers: BEARER,
      payload,
    });
  const upload = (id: string, slug: string, payload: object) =>
    h.app.inject({
      method: 'PUT',
      url: `${INTERNAL_URL}/jobs/${id}/maps/${slug}`,
      headers: BEARER,
      payload,
    });
  const finish = (id: string, payload: object) =>
    h.app.inject({
      method: 'POST',
      url: `${INTERNAL_URL}/jobs/${id}/finish`,
      headers: BEARER,
      payload,
    });

  it('routes internes : 404 sans le bon jeton, y compris avec le jeton du service collaboratif', async () => {
    for (const headers of [
      {},
      { authorization: `Bearer ${INTERNAL_TOKEN}` },
      { authorization: 'Bearer nope' },
    ]) {
      const response = await h.app.inject({
        method: 'POST',
        url: `${INTERNAL_URL}/claim`,
        headers,
        payload: { version: 'x' },
      });
      expect(response.statusCode).toBe(404);
    }
    expect((await claim()).statusCode).toBe(200);
  });

  it('administration : permission requise, état du service, refus si hors ligne', async () => {
    const user = await createUser(h);
    expect(
      (await h.app.inject({ method: 'GET', url: ADMIN_URL, headers: { cookie: user.cookie } }))
        .statusCode,
    ).toBe(403);
    const { headers } = await admin();

    const offline = await h.app.inject({ method: 'GET', url: ADMIN_URL, headers });
    expect(offline.json()).toEqual({
      extractor: { configured: true, online: false, version: null, lastSeenAt: null },
      jobs: [],
    });
    const refused = await h.app.inject({ method: 'POST', url: ADMIN_URL, headers, payload: {} });
    expect(refused.statusCode).toBe(503);
    expect(refused.json().error).toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      details: { reason: 'OFFLINE' },
    });

    // Le service se signale en interrogeant l'API.
    expect((await claim('0.2.1')).json()).toEqual({ job: null });
    const online = await h.app.inject({ method: 'GET', url: ADMIN_URL, headers });
    expect(online.json().extractor).toMatchObject({
      configured: true,
      online: true,
      version: '0.2.1',
    });
  });

  it('parcours complet : demande, prise en charge, progression, import, clôture, audit', async () => {
    const { headers, id: adminId } = await admin();
    await claim();
    const created = await h.app.inject({ method: 'POST', url: ADMIN_URL, headers, payload: {} });
    expect(created.statusCode).toBe(202);
    const job = created.json();
    expect(job).toMatchObject({
      status: 'QUEUED',
      activateNew: false,
      requestedBy: { name: 'Admin Maps' },
    });

    // Une seule extraction active à la fois.
    const duplicate = await h.app.inject({ method: 'POST', url: ADMIN_URL, headers, payload: {} });
    expect(duplicate.statusCode).toBe(409);

    expect((await claim()).json()).toEqual({
      job: { id: job.id, activateNew: false, kind: 'MAPS' },
    });
    expect((await claim()).json()).toEqual({ job: null });

    const step = await progress(job.id, {
      step: 'download',
      done: 3,
      total: 10,
      gameBuild: '123456',
      manifestId: '987654321',
      downloadedBytes: 1_500_000,
    });
    expect(step.json()).toEqual({ cancelRequested: false });

    // Création : inactive par défaut, provenance, calibration, repères en callouts.
    expect((await upload(job.id, 'de_test', extractedMap())).json()).toEqual({
      outcome: 'created',
    });
    const map = await h.db.gameMap.findUniqueOrThrow({ where: { slug: 'de_test' } });
    expect(map).toMatchObject({
      name: 'Test Site',
      active: false,
      gameBuild: '123456',
      backgroundWidth: 1024,
      overviewPosX: -2000,
      overviewScale: 4,
    });
    expect(map.callouts).toEqual([
      expect.objectContaining({
        id: 'ct-spawn',
        label: { fr: 'Spawn CT', en: 'CT spawn' },
        x: 256,
        y: 512,
      }),
      expect.objectContaining({
        id: 'site-a',
        label: { fr: 'Site A', en: 'A site' },
        x: 700,
        y: 300,
      }),
    ]);

    // Même radar : inchangé. Image refusée (non carrée) : 400, rien n'est modifié.
    expect((await upload(job.id, 'de_test', extractedMap())).json()).toEqual({
      outcome: 'unchanged',
    });
    expect((await upload(job.id, 'de_bad', extractedMap({ width: 800 }))).statusCode).toBe(400);
    expect(await h.db.gameMap.count({ where: { slug: 'de_bad' } })).toBe(0);
    // Nom technique hors convention : refusé par la validation.
    expect((await upload(job.id, 'workshop_preview', extractedMap())).statusCode).toBe(400);

    expect(
      (
        await finish(job.id, {
          status: 'SUCCEEDED',
          skipped: [{ name: 'de_test_lower', reason: 'LOWER_LEVEL' }],
        })
      ).statusCode,
    ).toBe(204);
    const detail = (
      await h.app.inject({ method: 'GET', url: `${ADMIN_URL}/${job.id}`, headers })
    ).json();
    expect(detail).toMatchObject({
      status: 'SUCCEEDED',
      step: 'download',
      done: 3,
      total: 10,
      gameBuild: '123456',
      downloadedBytes: 1_500_000,
      results: [{ slug: 'de_test', name: 'Test Site', outcome: 'unchanged' }],
      skipped: [{ name: 'de_test_lower', reason: 'LOWER_LEVEL' }],
      error: null,
    });
    expect(detail.finishedAt).not.toBeNull();

    // Extraction terminée : plus aucune écriture possible.
    expect((await progress(job.id, { step: 'import' })).statusCode).toBe(409);
    expect((await upload(job.id, 'de_test', extractedMap())).statusCode).toBe(409);

    const audit = await h.db.auditLog.findMany({
      where: { action: { startsWith: 'admin.map.extraction' } },
      orderBy: { createdAt: 'asc' },
    });
    expect(audit.map((row) => [row.action, row.actorId])).toEqual([
      ['admin.map.extraction.request', adminId],
      ['admin.map.extraction.finish', null],
    ]);
    expect(audit[1]?.metadata).toMatchObject({ status: 'SUCCEEDED', unchanged: 1, skipped: 1 });
  });

  it('mise à jour : nom, disponibilité et callouts saisis conservés ; radar remplacé', async () => {
    const { headers } = await admin();
    await claim();
    const first = (
      await h.app.inject({
        method: 'POST',
        url: ADMIN_URL,
        headers,
        payload: { activateNew: true },
      })
    ).json();
    await claim();
    await upload(first.id, 'de_test', extractedMap());
    await finish(first.id, { status: 'SUCCEEDED' });
    const before = await h.db.gameMap.findUniqueOrThrow({ where: { slug: 'de_test' } });
    expect(before.active).toBe(true);
    const custom = [{ id: 'mid', label: { fr: 'Milieu', en: 'Mid' }, x: 512, y: 512 }];
    await h.db.gameMap.update({
      where: { id: before.id },
      data: { name: 'Mon nom', active: false, callouts: custom },
    });

    const second = (
      await h.app.inject({ method: 'POST', url: ADMIN_URL, headers, payload: {} })
    ).json();
    await claim();
    expect((await upload(second.id, 'de_test', extractedMap({ seed: 7 }))).json()).toEqual({
      outcome: 'updated',
    });
    const after = await h.db.gameMap.findUniqueOrThrow({ where: { slug: 'de_test' } });
    expect(after).toMatchObject({ name: 'Mon nom', active: false, callouts: custom });
    expect(after.backgroundKey).not.toBe(before.backgroundKey);
    const view = (
      await h.app.inject({ method: 'GET', url: `${ADMIN_URL}/${second.id}`, headers })
    ).json();
    expect(view.results).toEqual([{ slug: 'de_test', name: 'Mon nom', outcome: 'updated' }]);
  });

  it('étage inférieur : importé avec la carte, servi par ?level=lower, conservé si absent', async () => {
    const { headers } = await admin();
    await claim();
    const job = (
      await h.app.inject({
        method: 'POST',
        url: ADMIN_URL,
        headers,
        payload: { activateNew: true },
      })
    ).json();
    await claim();
    const lower = {
      sourcePath:
        'game/csgo/pak01_dir.vpk:panorama/images/overheadmaps/de_test_lower_radar_psd.vtex_c',
      image: { mime: 'image/png', data: fakePng(1024, 1024, 9).toString('base64') },
    };
    expect((await upload(job.id, 'de_test', { ...extractedMap(), lower })).json()).toEqual({
      outcome: 'created',
    });
    const detail = (
      await h.app.inject({ method: 'GET', url: '/api/v1/maps/de_test', headers })
    ).json();
    expect(detail.lower).toMatchObject({
      width: 1024,
      height: 1024,
      url: expect.stringContaining('level=lower'),
    });
    const lowerFile = await h.app.inject({ method: 'GET', url: detail.lower.url, headers });
    expect(lowerFile.statusCode).toBe(200);
    expect(lowerFile.rawPayload.readUInt8(63)).toBe(9);
    const mainFile = await h.app.inject({ method: 'GET', url: detail.background.url, headers });
    expect(mainFile.rawPayload.readUInt8(63)).toBe(0);

    // Étage invalide : refus de l'ensemble ; étage absent : l'existant est conservé.
    const invalid = {
      ...lower,
      image: { mime: 'image/png', data: fakePng(1024, 512).toString('base64') },
    };
    expect(
      (await upload(job.id, 'de_test', { ...extractedMap(), lower: invalid })).statusCode,
    ).toBe(400);
    expect((await upload(job.id, 'de_test', extractedMap())).json()).toEqual({
      outcome: 'unchanged',
    });
    const row = await h.db.gameMap.findUniqueOrThrow({ where: { slug: 'de_test' } });
    expect(row.lowerSourcePath).toBe(lower.sourcePath);

    await upload(job.id, 'de_other', extractedMap());
    const other = (
      await h.app.inject({ method: 'GET', url: '/api/v1/maps/de_other', headers })
    ).json();
    expect(other.lower).toBeNull();
    const missing = await h.app.inject({
      method: 'GET',
      url: '/api/v1/maps/de_other/background?level=lower',
      headers,
    });
    expect(missing.statusCode).toBe(404);
  });

  it('annulation : en attente → annulée ; en cours → arrêt demandé au service', async () => {
    const { headers } = await admin();
    await claim();
    const queued = (
      await h.app.inject({ method: 'POST', url: ADMIN_URL, headers, payload: {} })
    ).json();
    const cancelled = await h.app.inject({
      method: 'POST',
      url: `${ADMIN_URL}/${queued.id}/cancel`,
      headers,
    });
    expect(cancelled.json()).toMatchObject({ status: 'CANCELLED' });
    expect((await claim()).json()).toEqual({ job: null });
    expect(
      (await h.app.inject({ method: 'POST', url: `${ADMIN_URL}/${queued.id}/cancel`, headers }))
        .statusCode,
    ).toBe(409);

    const running = (
      await h.app.inject({ method: 'POST', url: ADMIN_URL, headers, payload: {} })
    ).json();
    await claim();
    const requested = await h.app.inject({
      method: 'POST',
      url: `${ADMIN_URL}/${running.id}/cancel`,
      headers,
    });
    expect(requested.json()).toMatchObject({ status: 'RUNNING', cancelRequested: true });
    expect((await progress(running.id, { step: 'decode' })).json()).toEqual({
      cancelRequested: true,
    });
    expect((await upload(running.id, 'de_test', extractedMap())).statusCode).toBe(409);
    await finish(running.id, { status: 'CANCELLED' });
    const actions = await h.db.auditLog.count({ where: { action: 'admin.map.extraction.cancel' } });
    expect(actions).toBe(2);
  });

  it('service silencieux depuis plus de 60 s : extraction déclarée interrompue', async () => {
    const { headers } = await admin();
    await claim();
    const job = (
      await h.app.inject({ method: 'POST', url: ADMIN_URL, headers, payload: {} })
    ).json();
    await claim();
    await h.db.mapExtractionJob.update({
      where: { id: job.id },
      data: { heartbeatAt: new Date(Date.now() - 61_000) },
    });
    const list = (await h.app.inject({ method: 'GET', url: ADMIN_URL, headers })).json();
    expect(list.jobs[0]).toMatchObject({ id: job.id, status: 'FAILED', error: 'INTERRUPTED' });
    // Une nouvelle extraction peut être lancée.
    expect(
      (await h.app.inject({ method: 'POST', url: ADMIN_URL, headers, payload: {} })).statusCode,
    ).toBe(202);
  });
});

describe('extraction non configurée', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness({ mapExtractorToken: null });
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  it('routes internes fermées, demande refusée avec la raison', async () => {
    expect(
      (
        await h.app.inject({
          method: 'POST',
          url: `${INTERNAL_URL}/claim`,
          headers: BEARER,
          payload: { version: 'x' },
        })
      ).statusCode,
    ).toBe(404);
    const user = await createUser(h, { role: 'ADMIN' });
    const headers = { cookie: user.cookie, ...CSRF };
    const status = (await h.app.inject({ method: 'GET', url: ADMIN_URL, headers })).json();
    expect(status.extractor).toMatchObject({ configured: false, online: false });
    const refused = await h.app.inject({ method: 'POST', url: ADMIN_URL, headers, payload: {} });
    expect(refused.statusCode).toBe(503);
    expect(refused.json().error.details).toEqual({ reason: 'NOT_CONFIGURED' });
  });
});
