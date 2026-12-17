import { test } from '@playwright/test';
import { closeE2eDatabase, e2eDatabase, seedSession } from './support/sessions';

/**
 * Captures de revue visuelle (non bloquantes, exécutées seulement avec
 * E2E_VISUAL=1) : pages principales en desktop, tablette et mobile.
 */
test.skip(!process.env.E2E_VISUAL, 'E2E_VISUAL=1 pour générer les captures');

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

const OWNER = { steamId64: '76561198900000011', name: 'Visual Owner', role: 'ADMIN' as const };
const MATE = { steamId64: '76561198900000012', name: 'Visual Mate' };

test('captures des pages principales', async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(240_000);
  const db = e2eDatabase();
  await db.team.deleteMany({ where: { slug: 'e2e-visual' } });
  const owner = await seedSession(OWNER);
  const mate = await seedSession(MATE);
  await db.team.create({
    data: {
      slug: 'e2e-visual',
      name: 'Visual Five',
      tag: 'VIS',
      description: 'Équipe de démonstration pour les captures.',
      members: {
        create: [
          { userId: owner.userId, role: 'OWNER', inGameRoles: ['IGL'] },
          { userId: mate.userId, role: 'PLAYER', inGameRoles: ['AWPER', 'ANCHOR'] },
        ],
      },
    },
  });
  const url = new URL(baseURL!);
  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({ viewport, locale: 'fr-FR' });
    const page = await context.newPage();
    for (const path of ['/fr', '/fr/login?error=state', '/en/privacy']) {
      await page.goto(path);
      await page.screenshot({
        path: testInfo.outputPath(`${viewport.name}${path.replace(/[/?=]/g, '_')}.png`),
        fullPage: true,
      });
    }
    await context.addCookies([
      {
        name: 'pika_session',
        value: owner.token,
        domain: url.hostname,
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    for (const path of [
      '/fr/dashboard',
      '/fr/teams',
      '/fr/teams/e2e-visual',
      '/fr/settings',
      '/fr/admin',
      '/fr/admin/users',
      '/en/dashboard',
    ]) {
      await page.goto(path);
      await page.screenshot({
        path: testInfo.outputPath(`${viewport.name}${path.replace(/[/?=]/g, '_')}.png`),
        fullPage: true,
      });
    }
    if (viewport.name === 'mobile') {
      await page.goto('/fr/dashboard');
      await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
      await page
        .locator('#app-sidebar')
        .evaluate((element) =>
          Promise.all(element.getAnimations().map((animation) => animation.finished)),
        );
      await page.screenshot({ path: testInfo.outputPath('mobile_menu.png') });
    }
    await context.close();
  }
  await closeE2eDatabase();
});
