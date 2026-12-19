import { expect, test, type BrowserContext } from '@playwright/test';
import { closeE2eDatabase, e2eDatabase, seedSession } from './support/sessions';

/**
 * Training & Match Center (v0.8) : séance planifiée par le coach, réponse du
 * joueur, match BO1 sur la carte fictive, veto réel, résultat saisi.
 */
const COACH = { steamId64: '76561198900000081', name: 'E2E Training Coach' };
const PLAYER = { steamId64: '76561198900000082', name: 'E2E Training Player' };
const TEAM = 'e2e-training';
const FICTIVE = 'Terrain d’entraînement (fictif)';

function signIn(context: BrowserContext, baseURL: string, token: string) {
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

async function seedTeam() {
  const db = e2eDatabase();
  await db.team.deleteMany({ where: { slug: TEAM } });
  const coach = await seedSession(COACH);
  const player = await seedSession(PLAYER);
  await db.team.create({
    data: {
      slug: TEAM,
      name: 'E2E Training',
      tag: 'E2ET',
      members: {
        create: [
          { userId: coach.userId, role: 'OWNER', inGameRoles: [] },
          { userId: player.userId, role: 'PLAYER', inGameRoles: [] },
        ],
      },
    },
  });
  return { coach, player };
}

test.afterAll(async () => {
  await e2eDatabase().team.deleteMany({ where: { slug: TEAM } });
  await closeE2eDatabase();
});

test('séance : planification, plan, disponibilité du joueur @responsive', async ({
  browser,
  baseURL,
}) => {
  const { coach, player } = await seedTeam();
  const coachContext = await browser.newContext();
  await signIn(coachContext, baseURL!, coach.token);
  const page = await coachContext.newPage();

  await page.goto(`/fr/training/new?team=${TEAM}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Nouvelle séance' })).toBeVisible();
  await page.getByLabel('Titre').fill('Exécutions B');
  await page.getByLabel('Objectifs de la séance').fill('Timings des fumigènes');
  await page.getByRole('button', { name: 'Créer la séance' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Exécutions B' })).toBeVisible();
  await expect(page.getByText('Timings des fumigènes')).toBeVisible();

  const plan = page.getByRole('region', { name: 'Plan de séance' });
  await plan.getByRole('button', { name: 'Ajouter', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Type').selectOption('FREE');
  await dialog.getByLabel('Titre').fill('Échauffement');
  await dialog.getByLabel('Durée (minutes)').fill('15');
  await dialog.getByRole('button', { name: 'Ajouter' }).click();
  await expect(dialog).toBeHidden();
  await expect(plan.getByText('Échauffement')).toBeVisible();
  await expect(plan.getByText(/1 élément/)).toBeVisible();
  const sessionUrl = page.url();
  await coachContext.close();

  const playerContext = await browser.newContext();
  await signIn(playerContext, baseURL!, player.token);
  const playerPage = await playerContext.newPage();
  await playerPage.goto('/fr/training');
  const upcoming = playerPage.getByRole('region', { name: 'À venir (30 jours)' });
  await expect(upcoming.getByRole('link', { name: 'Exécutions B' })).toBeVisible();
  await playerPage.goto(sessionUrl);
  // Joueur : aucune action d'encadrement.
  await expect(playerPage.getByRole('link', { name: 'Modifier' })).toHaveCount(0);
  const availability = playerPage.getByRole('region', { name: 'Ma disponibilité' });
  await availability.getByRole('button', { name: 'Disponible', exact: true }).click();
  await expect(
    availability.getByRole('button', { name: 'Disponible', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(playerPage.getByText('1 disponible')).toBeVisible();
  const width = await playerPage.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(playerPage.viewportSize()!.width);
  await playerContext.close();
});

test('match : création BO1, veto réel sur la carte fictive, résultat', async ({
  browser,
  baseURL,
}) => {
  const { coach } = await seedTeam();
  const context = await browser.newContext();
  await signIn(context, baseURL!, coach.token);
  const page = await context.newPage();

  await page.goto(`/fr/matches/new?team=${TEAM}`);
  await page.getByLabel('Adversaire').fill('Adversaire fictif');
  await page.getByLabel('Format').selectOption('BO1');
  await page.getByRole('button', { name: 'Créer le match' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'E2ET contre Adversaire fictif' }),
  ).toBeVisible();

  await page.getByRole('link', { name: 'Veto' }).click();
  await expect(page.getByText('Règles de veto configurables')).toBeVisible();
  const pool = page.getByRole('region', { name: 'Pool de cartes' });
  // Pool réduit à la seule carte fictive : règle générique (carte restante jouée).
  const checked = pool.getByRole('checkbox', { checked: true });
  while ((await checked.count()) > 0) await checked.first().uncheck();
  await pool.getByRole('checkbox', { name: FICTIVE }).check();
  await page.getByLabel('Partir de').selectOption('generic');
  const result = page.getByRole('region', { name: 'Veto réel' });
  await result.getByLabel('Équipe qui a commencé').selectOption('US');
  await expect(result.getByText('Complet')).toBeHidden();
  await page.getByRole('button', { name: 'Enregistrer le veto' }).click();
  await expect(page.getByText('Modifications non enregistrées.')).toBeHidden();

  await page.getByRole('link', { name: 'Résultat' }).click();
  await expect(page.getByText('Aucune carte jouée n’est renseignée')).toBeVisible();
  const selector = page.getByRole('region', { name: 'Cartes jouées' });
  await selector.getByRole('button', { name: FICTIVE }).click();
  await selector.getByRole('button', { name: 'Enregistrer les cartes' }).click();
  const map = page.getByRole('region', { name: `Carte 1 : ${FICTIVE}` });
  await map.getByLabel('Nous').fill('13');
  await map.getByLabel('Eux').fill('7');
  await map.getByRole('button', { name: 'Enregistrer la carte' }).click();
  await expect(map.getByText('Gagnée')).toBeVisible();

  await page.getByRole('button', { name: 'Statut' }).click();
  await page.getByRole('menuitem', { name: 'Marquer comme joué' }).click();
  await expect(page.getByText('Joué', { exact: true })).toBeVisible();
  await page.goto(`/fr/matches?team=${TEAM}`);
  // Match programmé demain : listé à venir, avec le score saisi par l'équipe.
  const upcoming = page.getByRole('region', { name: 'À venir' });
  await expect(upcoming.getByRole('link', { name: 'contre Adversaire fictif' })).toBeVisible();
  await expect(upcoming.getByText('1 – 0')).toBeVisible();
  await context.close();
});
