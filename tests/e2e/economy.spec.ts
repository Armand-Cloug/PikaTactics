import { createHash } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { DOCUMENTED_KEYS, diffRules, type EconomyRules } from '@pika-tactics/economy-engine';
import { CS2_BUILD_27459479, FIXTURE_RULES } from '@pika-tactics/economy-engine/fixture';
import { closeE2eDatabase, e2eDatabase, seedSession } from './support/sessions';

/**
 * Economy Manager (v0.6). Référentiel : les règles réelles extraites du build
 * 27459479 (fixture du moteur). Le service d'extraction est joué par le test
 * via ses routes internes : aucun accès à Steam.
 */
const ADMIN = { steamId64: '76561198900000061', name: 'E2E Economy Admin', role: 'ADMIN' as const };
const PLAYER = { steamId64: '76561198900000062', name: 'E2E Economy Player' };
const SEED_MANIFEST = '9000000000000000060';
const DRAFT_MANIFEST = '9000000000000000061';
/** 2 700 $ au format français (espace fine insécable). */
const PRICE_2700 = /\$2\s?700/;

/** Fixture avec tous les paramètres documentés confirmés (référentiel actif de test). */
function confirmedFixture(): EconomyRules {
  const rules = structuredClone(FIXTURE_RULES);
  for (const key of DOCUMENTED_KEYS) {
    rules.documented[key] = { status: 'confirmed', source: 'Fixture E2E (non vérifiée)' };
  }
  return rules;
}

function signIn(
  context: import('@playwright/test').BrowserContext,
  baseURL: string,
  token: string,
) {
  const url = new URL(baseURL);
  return context.addCookies([
    {
      name: url.protocol === 'https:' ? '__Host-pika_session' : 'pika_session',
      value: token,
      domain: url.hostname,
      path: '/',
      httpOnly: true,
      secure: url.protocol === 'https:',
      sameSite: 'Lax',
    },
  ]);
}

function extractorApi(request: APIRequestContext) {
  const base = process.env.API_INTERNAL_URL;
  const token = process.env.MAP_EXTRACTOR_TOKEN;
  if (!base || !token)
    throw new Error('API_INTERNAL_URL et MAP_EXTRACTOR_TOKEN requis pour cet E2E');
  const call = async (method: 'POST' | 'PUT', path: string, data: object) => {
    const response = await request.fetch(`${base}/internal/map-extractor${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      data,
    });
    expect(response.status(), `${method} ${path}`).toBeLessThan(300);
    return response.status() === 204 ? null : ((await response.json()) as unknown);
  };
  return {
    claim: () =>
      call('POST', '/claim', { version: 'e2e' }) as Promise<{
        job: { id: string; kind: string } | null;
      }>,
    economy: (id: string, body: object) => call('PUT', `/jobs/${id}/economy`, body),
    finish: (id: string, body: object) => call('POST', `/jobs/${id}/finish`, body),
  };
}

async function cleanup() {
  const db = e2eDatabase();
  await db.economyScenario.deleteMany({
    where: { owner: { steamId64: { in: [ADMIN.steamId64, PLAYER.steamId64] } } },
  });
  await db.economyRuleSet.deleteMany({
    where: { manifestId: DRAFT_MANIFEST, scenarios: { none: {} } },
  });
  await db.mapExtractionJob.deleteMany({
    where: { requestedBy: { steamId64: ADMIN.steamId64 } },
  });
}

let seededId: string | null = null;

test.beforeAll(async () => {
  const db = e2eDatabase();
  await db.mapExtractionJob.updateMany({
    where: { status: { in: ['QUEUED', 'RUNNING'] } },
    data: { status: 'CANCELLED', finishedAt: new Date() },
  });
  await cleanup();
  // Un référentiel actif est nécessaire ; on n'en crée un que s'il n'y en a aucun.
  const active = await db.economyRuleSet.findFirst({ where: { status: 'ACTIVE' } });
  if (!active) {
    const latest = await db.economyRuleSet.findFirst({ orderBy: { version: 'desc' } });
    const rules = confirmedFixture();
    const created = await db.economyRuleSet.create({
      data: {
        version: (latest?.version ?? 0) + 1,
        status: 'ACTIVE',
        gameBuild: CS2_BUILD_27459479.gameBuild,
        manifestId: SEED_MANIFEST,
        extractedAt: new Date(`${CS2_BUILD_27459479.extractedAt}T00:00:00Z`),
        data: rules,
        dataHash: createHash('sha256').update(JSON.stringify(rules)).digest('hex'),
        sources: { files: [], skipped: [] },
        changes: diffRules(null, rules),
        activatedAt: new Date(),
      },
    });
    seededId = created.id;
  }
});

test.afterAll(async () => {
  await cleanup();
  if (seededId) {
    const db = e2eDatabase();
    const used = await db.economyScenario.count({ where: { ruleSetId: seededId } });
    if (used === 0) await db.economyRuleSet.delete({ where: { id: seededId } });
  }
  await closeE2eDatabase();
});

test('administration : extraction, écarts, paramètre documenté, activation protégée', async ({
  page,
  context,
  baseURL,
  request,
}) => {
  const extractor = extractorApi(request);
  const session = await seedSession(ADMIN);
  await signIn(context, baseURL!, session.token);

  expect(await extractor.claim()).toEqual({ job: null });
  await page.goto('/fr/admin/economy');
  await expect(page.getByRole('heading', { name: 'Référentiel économique' })).toBeVisible();
  const panel = page.getByRole('region', { name: 'Extraction depuis le jeu' });
  await expect(panel.getByText('Service prêt')).toBeVisible();
  // Pas d'interrupteur d'activation automatique pour l'économie.
  await expect(panel.getByRole('switch')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Extraire les règles' }).click();
  await expect(panel.getByText('En attente de prise en charge par le service…')).toBeVisible();

  const claimed = await extractor.claim();
  const jobId = claimed.job?.id;
  if (!jobId) throw new Error('extraction non prise en charge');
  expect(claimed.job?.kind).toBe('ECONOMY');
  // Nouveau build fictif : l'AK-47 coûte 100 $ de plus.
  const rules = structuredClone(FIXTURE_RULES);
  const ak = rules.items.find((item) => item.id === 'weapon_ak47');
  if (!ak) throw new Error('AK-47 absente de la fixture');
  ak.price += 100;
  const uploaded = (await extractor.economy(jobId, {
    gameBuild: '99999999',
    manifestId: DRAFT_MANIFEST,
    rules,
    sources: [{ path: 'game/csgo/cfg/gamemode_competitive.cfg', bytes: 4472, crc32: 1 }],
    skipped: [{ id: 'item_cutters', reason: 'équipement non pris en charge' }],
  })) as { outcome: string; version: number };
  expect(uploaded.outcome).toBe('created');
  await extractor.finish(jobId, { status: 'SUCCEEDED' });

  await expect(panel.getByText(`Nouveau brouillon v${uploaded.version}`).first()).toBeVisible();
  await page.reload();
  await page.getByRole('link', { name: `v${uploaded.version}`, exact: true }).click();
  await expect(page.getByRole('heading', { name: `Version ${uploaded.version}` })).toBeVisible();
  await expect(page.getByText('Brouillon', { exact: true }).first()).toBeVisible();
  // Écart avec la version active, provenance, objets.
  await expect(page.getByText('weapon_ak47.price')).toBeVisible();
  await expect(page.getByText('item_cutters')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Objets achetables \(44\)/ })).toBeVisible();

  // Les confirmations de la version active sont reprises : activation possible.
  await expect(page.getByText(/paramètres? à confirmer/)).toHaveCount(0);
  const helmet = page.getByRole('listitem').filter({ hasText: 'Prix du casque seul' });
  await helmet.getByRole('button', { name: 'Modifier' }).click();
  await helmet.getByLabel('Valeur').fill('350');
  await helmet.getByLabel('Source').fill('Notes de mise à jour (E2E)');
  await helmet.getByRole('button', { name: 'Confirmer' }).click();
  await expect(helmet.getByText('Source : Notes de mise à jour (E2E)')).toBeVisible();
  await expect(helmet.getByText('Confirmé')).toBeVisible();

  // Activation : il faut ressaisir le numéro de version (non exécutée ici).
  await page.getByRole('button', { name: 'Activer' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Activer' })).toBeDisabled();
  await dialog.getByLabel(`Saisissez ${uploaded.version} pour confirmer`).fill('0');
  await expect(dialog.getByRole('button', { name: 'Activer' })).toBeDisabled();
  await dialog
    .getByLabel(`Saisissez ${uploaded.version} pour confirmer`)
    .fill(String(uploaded.version));
  await expect(dialog.getByRole('button', { name: 'Activer' })).toBeEnabled();
  await page.keyboard.press('Escape');

  // Brouillon sans scénario : suppression.
  await page.getByRole('button', { name: 'Supprimer le brouillon' }).click();
  await expect(page).toHaveURL(/\/fr\/admin\/economy$/);
  await expect(page.getByRole('link', { name: `v${uploaded.version}`, exact: true })).toHaveCount(
    0,
  );
});

test('scénario personnel : budgets, achats, refus, enregistrement, adversaire @responsive', async ({
  page,
  context,
  baseURL,
}) => {
  const session = await seedSession(PLAYER);
  await signIn(context, baseURL!, session.token);
  await page.goto('/fr/economy');
  await expect(page.getByRole('heading', { level: 1, name: 'Économie' })).toBeVisible();
  await expect(page.getByText(/Référentiel v\d+ · build du jeu/)).toBeVisible();

  await page.getByRole('button', { name: 'Nouveau scénario' }).first().click();
  const create = page.getByRole('dialog');
  await create.getByLabel('Titre').fill('Retake B en force');
  await create.getByLabel('Camp').selectOption('T');
  await create.getByRole('button', { name: 'Créer' }).click();
  await expect(page).toHaveURL(/\/fr\/economy\/[a-z0-9]+$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Retake B en force' })).toBeVisible();

  // Round 2 (hors pistolet), tout le monde à 3000 $.
  await page.getByLabel('Round', { exact: true }).fill('2');
  await page.getByLabel('Tous à…').fill('3000');
  await page.getByRole('button', { name: 'Appliquer', exact: true }).click();
  await expect(page.getByLabel('Argent de P1')).toHaveValue('3000');

  // P1 achète une AK-47 ; l'AWP devient impossible (budget insuffisant).
  const menu = page.getByRole('tabpanel');
  await menu.getByRole('button', { name: /AK-47/ }).click();
  const lines = page.getByRole('list', { name: '1 achat' });
  await expect(lines.getByRole('listitem')).toHaveCount(1);
  await expect(lines.getByRole('listitem').first()).toContainText('AK-47');
  await expect(lines.getByRole('listitem').first()).toContainText(PRICE_2700);
  const awp = menu.getByRole('button', { name: /AWP/ });
  await expect(awp).toHaveAttribute('aria-disabled', 'true');
  await expect(awp).toContainText('Budget insuffisant');
  // Restriction de camp : le kit de désamorçage n'est pas proposé côté T.
  await expect(menu.getByRole('button', { name: /Kit de désamorçage/ })).toHaveCount(0);

  const summary = page.getByRole('region', { name: /Bilan/ });
  await expect(summary.getByText('Dépensé')).toBeVisible();

  // Une seconde proposition, comparée à la première.
  await page.getByRole('button', { name: 'Nouvelle', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Proposition B', selected: true })).toBeVisible();
  const comparison = page.getByRole('region', { name: 'Comparaison' });
  await expect(comparison.getByRole('row')).toHaveCount(3);

  // Économie adverse : toujours une fourchette, avec un avertissement.
  const opponent = page.getByRole('region', { name: 'Économie adverse' });
  await opponent.getByRole('switch').click();
  await opponent.getByRole('button', { name: 'Ajouter un round' }).click();
  await expect(opponent.getByText(/Estimation au round/)).toBeVisible();
  await expect(
    opponent.getByText(/L’argent réel de l’adversaire n’est jamais connu/),
  ).toBeVisible();
  await expect(opponent.getByText(/Confiance (faible|moyenne|élevée)/)).toBeVisible();

  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Modifications enregistrées')).toBeVisible();
  await page.reload();
  await page.getByRole('tab', { name: 'Proposition A' }).click();
  const saved = page.getByRole('list', { name: '1 achat' });
  await expect(saved.getByRole('listitem').first()).toContainText('AK-47');
  await expect(saved.getByRole('listitem').first()).toContainText(PRICE_2700);

  // Bibliothèque puis suppression.
  await page.goto('/fr/economy');
  await page.getByRole('link', { name: 'Retake B en force' }).click();
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(page).toHaveURL(/\/fr\/economy$/);
  await expect(page.getByRole('link', { name: 'Retake B en force' })).toHaveCount(0);
});
