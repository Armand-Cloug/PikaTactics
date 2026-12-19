import { expect, test, type BrowserContext } from '@playwright/test';
import { closeE2eDatabase, e2eDatabase, seedSession } from './support/sessions';

// SteamID64 fictifs (format valide, comptes de test).
const PLAYER = { steamId64: '76561198900000001', name: 'E2E Player' };
const ADMIN = { steamId64: '76561198900000002', name: 'E2E Admin' };

async function signIn(context: BrowserContext, baseURL: string, token: string) {
  const url = new URL(baseURL);
  await context.addCookies([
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

test.beforeAll(async () => {
  const db = e2eDatabase();
  // Nettoyage des données E2E précédentes (comptes de test uniquement).
  await db.team.deleteMany({ where: { slug: { startsWith: 'e2e-' } } });
  await db.user.deleteMany({ where: { steamId64: { in: [PLAYER.steamId64, ADMIN.steamId64] } } });
});

test.afterAll(async () => {
  await closeE2eDatabase();
});

test.describe('espace connecté', () => {
  test('tableau de bord et navigation vers tous les modules livrés @responsive', async ({
    page,
    context,
    baseURL,
  }) => {
    const session = await seedSession(PLAYER);
    await signIn(context, baseURL!, session.token);
    await page.goto('/fr/dashboard');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Bonjour ${PLAYER.name}`);
    await expect(page.getByText('Aucune équipe')).toBeVisible();

    const isMobile = (page.viewportSize()?.width ?? 1440) < 1024;
    if (isMobile) await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
    const nav = page.getByRole('navigation', { name: 'Navigation principale' });
    await expect(nav.getByRole('link', { name: 'Équipes' })).toBeVisible();
    // Tous les modules de la feuille de route sont livrés depuis la 0.9 : liens.
    await expect(nav.getByRole('link', { name: 'Tactical Board' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Playbook' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Utility Lab' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Economy Manager' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Analytics' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Training Center' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Match Center' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Academy' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Community Hub' })).toBeVisible();
    // Pas d'administration pour un utilisateur standard.
    await expect(nav.getByText('Administration')).toHaveCount(0);
  });

  test('administration invisible (404) sans permission', async ({ page, context, baseURL }) => {
    const session = await seedSession(PLAYER);
    await signIn(context, baseURL!, session.token);
    const response = await page.goto('/fr/admin');
    expect(response?.status()).toBe(404);
  });

  test('création et suppression d’une équipe', async ({ page, context, baseURL }) => {
    const session = await seedSession(PLAYER);
    await signIn(context, baseURL!, session.token);
    await page.goto('/fr/teams');
    await page.getByRole('button', { name: 'Créer une équipe' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Nom').fill('E2E Squad');
    await expect(dialog.getByLabel('Identifiant d’URL')).toHaveValue('e2e-squad');
    await dialog.getByLabel('Tag').fill('E2E');
    await dialog.getByRole('button', { name: 'Créer une équipe' }).click();

    await expect(page).toHaveURL(/\/fr\/teams\/e2e-squad$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E Squad');
    await expect(page.getByRole('table').getByText(PLAYER.name, { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Supprimer l’équipe' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmer' }).click();
    await expect(page).toHaveURL(/\/fr\/teams$/);
    await expect(page.getByText('Vous n’appartenez à aucune équipe')).toBeVisible();
  });

  test('paramètres : profil, session courante, déconnexion', async ({ page, context, baseURL }) => {
    const session = await seedSession(PLAYER);
    await signIn(context, baseURL!, session.token);
    await page.goto('/fr/settings');
    await page.getByLabel('Pseudo').fill('Pika E2E');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('status')).toContainText('Modifications enregistrées');
    await expect(page.getByText('Session actuelle')).toBeVisible();

    await page.getByRole('button', { name: 'Compte', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/\/fr\/login$/);
    // Le jeton est révoqué côté serveur : le réutiliser ne rouvre pas la session.
    await signIn(context, baseURL!, session.token);
    await page.goto('/fr/dashboard');
    await expect(page).toHaveURL(/\/fr\/login$/);
  });

  test('administrateur : vue d’ensemble, utilisateurs, audit', async ({
    page,
    context,
    baseURL,
  }) => {
    const session = await seedSession({ ...ADMIN, role: 'ADMIN' });
    await signIn(context, baseURL!, session.token);
    await page.goto('/fr/admin');
    await expect(page.getByText('MariaDB')).toBeVisible();
    await expect(page.getByText('Opérationnel').first()).toBeVisible();
    await page.getByRole('link', { name: 'Utilisateurs' }).click();
    await expect(page.getByText(ADMIN.steamId64)).toBeVisible();
    await page.getByRole('link', { name: 'Journal d’audit' }).click();
    await expect(page).toHaveURL(/\/fr\/admin\/audit$/);
  });
});
