import { expect, test, type APIRequestContext } from '@playwright/test';
import { testRadarPng } from './support/png';
import { closeE2eDatabase, e2eDatabase, seedSession } from './support/sessions';

/**
 * Extraction des radars depuis l'administration (ADR 0012). Le service
 * map-extractor est joué par le test via ses routes internes : aucun accès à
 * Steam, radar de test généré (aucune ressource du jeu).
 */
const ADMIN = { steamId64: '76561198900000024', name: 'E2E Extract', role: 'ADMIN' as const };
const SLUG = 'de_e2eextract';

function extractorApi(request: APIRequestContext) {
  const base = process.env.API_INTERNAL_URL;
  const token = process.env.MAP_EXTRACTOR_TOKEN;
  if (!base || !token)
    throw new Error('API_INTERNAL_URL et MAP_EXTRACTOR_TOKEN requis pour cet E2E');
  const headers = { authorization: `Bearer ${token}` };
  const call = async (method: 'POST' | 'PUT', path: string, data: object) => {
    const response = await request.fetch(`${base}/internal/map-extractor${path}`, {
      method,
      headers,
      data,
    });
    expect(response.status(), `${method} ${path}`).toBeLessThan(300);
    return response.status() === 204 ? null : ((await response.json()) as unknown);
  };
  return {
    claim: () =>
      call('POST', '/claim', { version: 'e2e' }) as Promise<{ job: { id: string } | null }>,
    progress: (id: string, body: object) => call('POST', `/jobs/${id}/progress`, body),
    upload: (id: string, body: object) => call('PUT', `/jobs/${id}/maps/${SLUG}`, body),
    finish: (id: string, body: object) => call('POST', `/jobs/${id}/finish`, body),
  };
}

test.beforeAll(async () => {
  // Rejouable : aucune extraction active ni carte de test restante.
  const db = e2eDatabase();
  await db.mapExtractionJob.updateMany({
    where: { status: { in: ['QUEUED', 'RUNNING'] } },
    data: { status: 'CANCELLED', finishedAt: new Date() },
  });
  await db.gameMap.deleteMany({ where: { slug: SLUG } });
  // Historique des exécutions précédentes de ce test (résumés identiques).
  await db.mapExtractionJob.deleteMany({
    where: { requestedBy: { steamId64: ADMIN.steamId64 } },
  });
});

test.afterAll(async () => {
  await e2eDatabase().gameMap.deleteMany({ where: { slug: SLUG } });
  await closeE2eDatabase();
});

test('extraction depuis l’administration : lancement, suivi, résultat', async ({
  page,
  context,
  baseURL,
  request,
}) => {
  const extractor = extractorApi(request);
  const session = await seedSession(ADMIN);
  const url = new URL(baseURL ?? 'http://localhost:3000');
  await context.addCookies([
    {
      name: url.protocol === 'https:' ? '__Host-pika_session' : 'pika_session',
      value: session.token,
      domain: url.hostname,
      path: '/',
      httpOnly: true,
      secure: url.protocol === 'https:',
      sameSite: 'Lax',
    },
  ]);

  // Le service se signale : l'interface le montre prêt.
  expect(await extractor.claim()).toEqual({ job: null });
  await page.goto('/fr/admin/maps');
  const panel = page.getByRole('region', { name: 'Extraction depuis le jeu' });
  await expect(panel.getByText('Service prêt')).toBeVisible();

  await panel.getByRole('button', { name: 'Lancer l’extraction' }).click();
  await expect(panel.getByText('En attente de prise en charge par le service…')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Lancer l’extraction' })).toBeDisabled();

  const claimed = await extractor.claim();
  const jobId = claimed.job?.id;
  if (!jobId) throw new Error('extraction non prise en charge');
  await extractor.progress(jobId, {
    step: 'download',
    done: 2,
    total: 5,
    gameBuild: '424242',
    downloadedBytes: 3_400_000,
  });
  const currentStep = panel.locator('li[aria-current="step"]');
  await expect(currentStep).toContainText('Téléchargement des fichiers utiles');
  await expect(currentStep).toContainText('2 / 5');
  await expect(panel.getByText('3,4 Mo téléchargés')).toBeVisible();
  await expect(panel.getByText('Build 424242')).toBeVisible();

  await extractor.progress(jobId, { step: 'import', done: 0, total: 1 });
  await extractor.upload(jobId, {
    name: 'E2E Extract',
    sourcePath: 'e2e/generated-test-radar.png',
    gameBuild: '424242',
    overview: null,
    markers: [{ kind: 'bomb-a', x: 300, y: 300 }],
    image: { mime: 'image/png', data: testRadarPng().toString('base64') },
  });
  await extractor.finish(jobId, {
    status: 'SUCCEEDED',
    skipped: [{ name: 'de_e2eextract_lower', reason: 'LOWER_LEVEL' }],
  });

  await expect(panel.getByText('Terminée', { exact: true }).first()).toBeVisible();
  await expect(panel.getByText('1 créée · aucune mise à jour · aucune inchangée')).toBeVisible();
  await expect(panel.getByRole('link', { name: /E2E Extract/ })).toBeVisible();
  await expect(panel.getByText('étage inférieur sans carte principale')).toBeVisible();
  // Tableau des cartes rafraîchi : nouvelle carte inactive, avec son callout.
  const row = page.getByRole('row', { name: new RegExp(SLUG) });
  await expect(row).toBeVisible();
  await expect(row).toContainText('424242');
  await expect(panel.getByRole('button', { name: 'Lancer l’extraction' })).toBeEnabled();
});
