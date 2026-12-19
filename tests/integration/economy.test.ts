import { DOCUMENTED_KEYS, documentedValue, type EconomyRules } from '@pika-tactics/economy-engine';
import { FIXTURE_RULES } from '@pika-tactics/economy-engine/fixture';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CSRF,
  MAP_EXTRACTOR_TOKEN,
  createHarness,
  createUser,
  resetData,
  type Harness,
} from './harness';

type User = Awaited<ReturnType<typeof createUser>>;

const INTERNAL_URL = '/internal/map-extractor';
const BEARER = { authorization: `Bearer ${MAP_EXTRACTOR_TOKEN}` };
const SOURCES = [
  { path: 'game/csgo/pak01_dir.vpk:scripts/weapons.vdata_c', bytes: 26903, crc32: 1 },
  { path: 'game/csgo/cfg/gamemode_competitive.cfg', bytes: 4472, crc32: 2 },
];

describe('Economy Manager (v0.6)', () => {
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

  const internal = (method: 'POST' | 'PUT', url: string, payload: object) =>
    h.app.inject({ method, url: `${INTERNAL_URL}${url}`, headers: BEARER, payload });

  /** Extraction ECONOMY complète, telle que le service la mène. */
  async function extract(admin: User, rules: EconomyRules = FIXTURE_RULES) {
    await internal('POST', '/claim', { version: 'test' });
    const requested = await call(admin, 'POST', '/api/v1/admin/map-extractions', {
      kind: 'ECONOMY',
    });
    expect(requested.statusCode).toBe(202);
    const claimed = (await internal('POST', '/claim', { version: 'test' })).json();
    expect(claimed.job).toMatchObject({ id: requested.json().id, kind: 'ECONOMY' });
    const jobId = claimed.job.id as string;
    const uploaded = await internal('PUT', `/jobs/${jobId}/economy`, {
      gameBuild: '27459479',
      manifestId: '2937179926468589707',
      rules,
      sources: SOURCES,
      skipped: [{ id: 'item_cutters', reason: 'équipement non pris en charge' }],
    });
    expect(uploaded.statusCode).toBe(200);
    const finished = await internal('POST', `/jobs/${jobId}/finish`, { status: 'SUCCEEDED' });
    expect(finished.statusCode).toBe(204);
    return { jobId, ...(uploaded.json() as { outcome: string; version: number }) };
  }

  async function ruleSetId(version: number) {
    return (await h.db.economyRuleSet.findUniqueOrThrow({ where: { version } })).id;
  }

  async function confirmAll(admin: User, id: string) {
    for (const key of DOCUMENTED_KEYS) {
      const response = await call(
        admin,
        'PATCH',
        `/api/v1/admin/economy/rule-sets/${id}/documented`,
        {
          key,
          value: documentedValue(FIXTURE_RULES, key),
          source: 'Vérifié en partie privée (test)',
        },
      );
      expect(response.statusCode).toBe(200);
    }
  }

  async function activeSetup() {
    const admin = await createUser(h, { role: 'ADMIN', name: 'Admin' });
    await extract(admin);
    const id = await ruleSetId(1);
    await confirmAll(admin, id);
    const activated = await call(admin, 'POST', `/api/v1/admin/economy/rule-sets/${id}/activate`, {
      confirmVersion: 1,
    });
    expect(activated.statusCode).toBe(200);
    return { admin, ruleSetId: id };
  }

  it('extraction : brouillon versionné, extraction identique sans nouvelle version', async () => {
    const admin = await createUser(h, { role: 'ADMIN', name: 'Admin' });
    const first = await extract(admin);
    expect(first).toMatchObject({ outcome: 'created', version: 1 });
    const again = await extract(admin);
    expect(again).toMatchObject({ outcome: 'unchanged', version: 1 });

    const list = (await call(admin, 'GET', '/api/v1/admin/economy/rule-sets')).json();
    expect(list.ruleSets).toHaveLength(1);
    expect(list.ruleSets[0]).toMatchObject({
      version: 1,
      status: 'DRAFT',
      gameBuild: '27459479',
      itemCount: FIXTURE_RULES.items.length,
    });
    expect(list.ruleSets[0].unconfirmed).toHaveLength(DOCUMENTED_KEYS.length);

    const detail = (
      await call(admin, 'GET', `/api/v1/admin/economy/rule-sets/${list.ruleSets[0].id}`)
    ).json();
    expect(detail.sources.files).toEqual(SOURCES);
    expect(detail.sources.skipped).toEqual([
      { id: 'item_cutters', reason: 'équipement non pris en charge' },
    ]);
    expect(detail.changes.added).toHaveLength(FIXTURE_RULES.items.length);

    // Historique des extractions : séparé de celui des radars.
    const economyJobs = (
      await call(admin, 'GET', '/api/v1/admin/map-extractions?kind=ECONOMY')
    ).json();
    expect(economyJobs.jobs).toHaveLength(2);
    expect(economyJobs.jobs[1].results).toEqual([
      { slug: 'economy', name: 'v1', outcome: 'created' },
    ]);
    const mapJobs = (await call(admin, 'GET', '/api/v1/admin/map-extractions')).json();
    expect(mapJobs.jobs).toEqual([]);
    expect(await h.db.auditLog.count({ where: { action: 'admin.economy.import' } })).toBe(2);
  });

  it('un brouillon n’est ni public ni utilisable', async () => {
    const admin = await createUser(h, { role: 'ADMIN' });
    const user = await createUser(h);
    await extract(admin);
    const id = await ruleSetId(1);
    expect((await call(user, 'GET', '/api/v1/economy/rules')).json()).toEqual({ ruleSet: null });
    expect((await call(user, 'GET', `/api/v1/economy/rule-sets/${id}`)).statusCode).toBe(404);
    expect((await call(user, 'GET', '/api/v1/admin/economy/rule-sets')).statusCode).toBe(403);
    const created = await call(user, 'POST', '/api/v1/users/me/economy-scenarios', {
      title: 'Eco',
      side: 'T',
    });
    expect(created.statusCode).toBe(409);
    expect(created.json().error.details).toEqual({ reason: 'NO_ACTIVE_RULESET' });
  });

  it('activation : paramètres à confirmer, version ressaisie, droits', async () => {
    const admin = await createUser(h, { role: 'ADMIN' });
    const user = await createUser(h);
    await extract(admin);
    const id = await ruleSetId(1);
    const activate = (who: User, confirmVersion: number) =>
      call(who, 'POST', `/api/v1/admin/economy/rule-sets/${id}/activate`, { confirmVersion });

    expect((await activate(user, 1)).statusCode).toBe(403);
    expect((await activate(admin, 2)).statusCode).toBe(400);
    const refused = await activate(admin, 1);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.details).toMatchObject({ reason: 'UNCONFIRMED' });

    const invalid = await call(admin, 'PATCH', `/api/v1/admin/economy/rule-sets/${id}/documented`, {
      key: 'lossBonus.onWin',
      value: 'never',
      source: 'test',
    });
    expect(invalid.statusCode).toBe(400);

    const corrected = await call(
      admin,
      'PATCH',
      `/api/v1/admin/economy/rule-sets/${id}/documented`,
      { key: 'match.overtime.startMoney', value: 10000, source: 'Annonce officielle (test)' },
    );
    expect(corrected.statusCode).toBe(200);
    expect(corrected.json().rules.match.overtime.startMoney).toBe(10000);
    expect(corrected.json().rules.documented['match.overtime.startMoney']).toEqual({
      status: 'confirmed',
      source: 'Annonce officielle (test)',
    });

    await confirmAll(admin, id);
    const ok = await activate(admin, 1);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ status: 'ACTIVE', unconfirmed: [] });

    const active = (await call(user, 'GET', '/api/v1/economy/rules')).json();
    expect(active.ruleSet).toMatchObject({ version: 1, status: 'ACTIVE' });
    expect(active.ruleSet.rules.items).toHaveLength(FIXTURE_RULES.items.length);

    // Un référentiel activé n'est plus modifiable ni supprimable.
    const locked = await call(admin, 'PATCH', `/api/v1/admin/economy/rule-sets/${id}/documented`, {
      key: 'helmetUpgradePrice',
      value: 350,
      source: 'test',
    });
    expect(locked.statusCode).toBe(409);
    expect((await call(admin, 'DELETE', `/api/v1/admin/economy/rule-sets/${id}`)).statusCode).toBe(
      409,
    );
    expect(await h.db.auditLog.count({ where: { action: 'admin.economy.activate' } })).toBe(1);
  });

  it('nouvelle version : écarts calculés, paramètres confirmés repris, ancienne archivée', async () => {
    const { admin, ruleSetId: firstId } = await activeSetup();
    const changed: EconomyRules = {
      ...FIXTURE_RULES,
      items: FIXTURE_RULES.items.map((item) =>
        item.id === 'weapon_awp' ? { ...item, price: 5000 } : item,
      ),
    };
    expect(await extract(admin, changed)).toMatchObject({ outcome: 'created', version: 2 });
    const secondId = await ruleSetId(2);
    const detail = (await call(admin, 'GET', `/api/v1/admin/economy/rule-sets/${secondId}`)).json();
    expect(detail.changes.items).toEqual([
      { id: 'weapon_awp', field: 'price', from: 4750, to: 5000 },
    ]);
    expect(detail.diffFromActive.items).toHaveLength(1);
    expect(detail.unconfirmed).toEqual([]);

    const activated = await call(
      admin,
      'POST',
      `/api/v1/admin/economy/rule-sets/${secondId}/activate`,
      { confirmVersion: 2 },
    );
    expect(activated.statusCode).toBe(200);
    expect((await h.db.economyRuleSet.findUniqueOrThrow({ where: { id: firstId } })).status).toBe(
      'ARCHIVED',
    );
    // Copie en brouillon puis suppression du brouillon.
    const copy = await call(admin, 'POST', `/api/v1/admin/economy/rule-sets/${firstId}/copy`);
    expect(copy.statusCode).toBe(201);
    expect(copy.json()).toMatchObject({ version: 3, status: 'DRAFT' });
    expect(
      (await call(admin, 'DELETE', `/api/v1/admin/economy/rule-sets/${copy.json().id}`)).statusCode,
    ).toBe(204);
  });

  it('changement de version d’un scénario : version publiée uniquement, objets retirés refusés', async () => {
    const { admin } = await activeSetup();
    const user = await createUser(h, { name: 'Switch' });
    const scenario = (
      await call(user, 'POST', '/api/v1/users/me/economy-scenarios', { title: 'Eco', side: 'T' })
    ).json();
    const document = {
      ...scenario.document,
      proposals: [
        { id: 'a', name: 'Galil', purchases: [{ playerId: 'p1', item: 'weapon_galilar' }] },
      ],
    };
    expect(
      (
        await call(user, 'PATCH', `/api/v1/economy-scenarios/${scenario.id}`, {
          revision: 1,
          document,
        })
      ).statusCode,
    ).toBe(200);

    // v2 : la Galil disparaît du jeu.
    const withoutGalil: EconomyRules = {
      ...FIXTURE_RULES,
      items: FIXTURE_RULES.items.filter((item) => item.id !== 'weapon_galilar'),
    };
    expect(await extract(admin, withoutGalil)).toMatchObject({ outcome: 'created', version: 2 });
    const secondId = await ruleSetId(2);
    // Brouillon : invisible hors administration.
    const draft = await call(user, 'PATCH', `/api/v1/economy-scenarios/${scenario.id}`, {
      revision: 2,
      ruleSetId: secondId,
    });
    expect(draft.statusCode).toBe(404);

    expect(
      (
        await call(admin, 'POST', `/api/v1/admin/economy/rule-sets/${secondId}/activate`, {
          confirmVersion: 2,
        })
      ).statusCode,
    ).toBe(200);
    // L'achat de Galil enregistré n'existe plus dans la v2 : refusé avec la liste des objets.
    const removed = await call(user, 'PATCH', `/api/v1/economy-scenarios/${scenario.id}`, {
      revision: 2,
      ruleSetId: secondId,
    });
    expect(removed.statusCode).toBe(400);
    expect(JSON.stringify(removed.json())).toContain('weapon_galilar');

    const switched = await call(user, 'PATCH', `/api/v1/economy-scenarios/${scenario.id}`, {
      revision: 2,
      ruleSetId: secondId,
      document: { ...document, proposals: [{ id: 'a', name: 'Eco', purchases: [] }] },
    });
    expect(switched.statusCode).toBe(200);
    expect(switched.json()).toMatchObject({
      revision: 3,
      ruleSet: { version: 2, status: 'ACTIVE' },
    });
    // L'ancienne version reste lisible (archivée) pour les scénarios qui l'utilisent encore.
    const first = await ruleSetId(1);
    expect((await call(user, 'GET', `/api/v1/economy/rule-sets/${first}`)).statusCode).toBe(200);
  });

  it('scénario personnel : création, enregistrement, révision, objets inconnus', async () => {
    await activeSetup();
    const user = await createUser(h, { name: 'Solo' });
    const other = await createUser(h, { name: 'Other' });
    const created = await call(user, 'POST', '/api/v1/users/me/economy-scenarios', {
      title: 'Force round 3',
      side: 'T',
    });
    expect(created.statusCode).toBe(201);
    const scenario = created.json();
    expect(scenario).toMatchObject({
      side: 'T',
      round: 1,
      revision: 1,
      scope: { type: 'personal' },
      ruleSet: { version: 1, status: 'ACTIVE' },
      permissions: { edit: true, delete: true },
    });
    expect(scenario.document.players).toHaveLength(5);
    expect(scenario.document.players[0].money).toBe(800);

    const document = {
      ...scenario.document,
      round: 3,
      proposals: [
        {
          id: 'a',
          name: 'Force',
          purchases: [{ playerId: 'p1', item: 'weapon_galilar' }],
        },
      ],
    };
    const saved = await call(user, 'PATCH', `/api/v1/economy-scenarios/${scenario.id}`, {
      revision: 1,
      document,
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ revision: 2, round: 3 });

    const stale = await call(user, 'PATCH', `/api/v1/economy-scenarios/${scenario.id}`, {
      revision: 1,
      title: 'Conflit',
    });
    expect(stale.statusCode).toBe(409);

    const unknown = await call(user, 'PATCH', `/api/v1/economy-scenarios/${scenario.id}`, {
      revision: 2,
      document: {
        ...document,
        proposals: [{ id: 'a', name: 'X', purchases: [{ playerId: 'p1', item: 'weapon_laser' }] }],
      },
    });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().error.details).toEqual({ items: ['weapon_laser'] });

    const invalid = await call(user, 'PATCH', `/api/v1/economy-scenarios/${scenario.id}`, {
      revision: 2,
      document: { ...document, players: document.players.slice(0, 4) },
    });
    expect(invalid.statusCode).toBe(400);

    expect((await call(other, 'GET', `/api/v1/economy-scenarios/${scenario.id}`)).statusCode).toBe(
      404,
    );
    // Stratégie d'un autre utilisateur : refusée.
    const foreign = (
      await call(other, 'POST', '/api/v1/users/me/strategies', {
        title: 'Autre',
        mapSlug: 'dev-training-grounds',
        side: 'T',
      })
    ).json();
    const linked = await call(user, 'PATCH', `/api/v1/economy-scenarios/${scenario.id}`, {
      revision: 2,
      strategyId: foreign.id,
    });
    expect(linked.statusCode).toBe(400);

    const exported = (await call(user, 'GET', '/api/v1/users/me/export')).json();
    expect(exported.user.personalScenarios).toHaveLength(1);
    expect(exported.user.personalScenarios[0]).toMatchObject({
      title: 'Force round 3',
      ruleSet: { version: 1 },
    });

    expect(
      (await call(user, 'DELETE', `/api/v1/economy-scenarios/${scenario.id}`)).statusCode,
    ).toBe(204);
    expect(await h.db.auditLog.count({ where: { action: 'economy.scenario.delete' } })).toBe(1);
  });

  it('scénario d’équipe : lecture pour les membres, modification réservée, stratégie liée', async () => {
    await activeSetup();
    const owner = await createUser(h, { name: 'Owner' });
    const player = await createUser(h, { name: 'Player' });
    const outsider = await createUser(h, { name: 'Outsider' });
    const team = (
      await call(owner, 'POST', '/api/v1/teams', { name: 'Alpha', slug: 'alpha' })
    ).json();
    await h.db.teamMember.create({
      data: { teamId: team.id, userId: player.id, role: 'PLAYER', inGameRoles: [] },
    });
    const strategy = (
      await call(owner, 'POST', '/api/v1/teams/alpha/strategies', {
        title: 'Exec B',
        mapSlug: 'dev-training-grounds',
        side: 'T',
      })
    ).json();
    const created = await call(owner, 'POST', '/api/v1/teams/alpha/economy-scenarios', {
      title: 'Budget exec B',
      side: 'T',
      strategyId: strategy.id,
    });
    expect(created.statusCode).toBe(201);
    const scenario = created.json();
    expect(scenario.strategy).toEqual({ id: strategy.id, title: 'Exec B' });

    // Le joueur lit le scénario, sans voir la stratégie encore en brouillon.
    const forPlayer = await call(player, 'GET', `/api/v1/economy-scenarios/${scenario.id}`);
    expect(forPlayer.statusCode).toBe(200);
    expect(forPlayer.json()).toMatchObject({
      strategy: null,
      permissions: { edit: false, delete: false },
    });
    expect(
      (
        await call(player, 'PATCH', `/api/v1/economy-scenarios/${scenario.id}`, {
          revision: 1,
          title: 'Non',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call(player, 'POST', '/api/v1/teams/alpha/economy-scenarios', {
          title: 'Interdit',
          side: 'CT',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await call(outsider, 'GET', `/api/v1/economy-scenarios/${scenario.id}`)).statusCode,
    ).toBe(404);
    expect((await call(outsider, 'GET', '/api/v1/teams/alpha/economy-scenarios')).statusCode).toBe(
      404,
    );

    const byStrategy = (
      await call(owner, 'GET', `/api/v1/teams/alpha/economy-scenarios?strategyId=${strategy.id}`)
    ).json();
    expect(byStrategy.scenarios.map((row: { id: string }) => row.id)).toEqual([scenario.id]);

    // Stratégie supprimée : le lien disparaît, le scénario reste.
    await call(owner, 'DELETE', `/api/v1/strategies/${strategy.id}`);
    const after = (await call(owner, 'GET', `/api/v1/economy-scenarios/${scenario.id}`)).json();
    expect(after.strategy).toBeNull();
  });
});
