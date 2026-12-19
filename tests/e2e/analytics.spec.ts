import { expect, test, type BrowserContext } from '@playwright/test';
import { closeE2eDatabase, e2eDatabase, seedSession } from './support/sessions';

/**
 * Analytics (v0.7) contre l'API Leetify SIMULÉE (support/leetify-mock.ts) :
 * données fictives, carte fictive. Aucun appel au vrai service Leetify.
 */
const PLAYER = { steamId64: '76561198900000071', name: 'E2E Analytics Player' };
const MATE = { steamId64: '76561198900000072', name: 'E2E Analytics Mate' };
const ADMIN = {
  steamId64: '76561198900000079',
  name: 'E2E Analytics Admin',
  role: 'ADMIN' as const,
};
const TEAM = 'e2e-analytics';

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

async function cleanup() {
  const db = e2eDatabase();
  await db.team.deleteMany({ where: { slug: TEAM } });
  await db.user.deleteMany({
    where: { steamId64: { in: [PLAYER.steamId64, MATE.steamId64, ADMIN.steamId64] } },
  });
}

test.beforeAll(cleanup);
test.afterAll(async () => {
  await cleanup();
  await closeE2eDatabase();
});

test('profil, matchs récents, détail d’un match et attribution Leetify @responsive', async ({
  page,
  context,
  baseURL,
}) => {
  const session = await seedSession(PLAYER);
  await signIn(context, baseURL ?? '', session.token);

  await page.goto('/fr/analytics');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Analytics');
  await expect(page.getByText('Profil Leetify : Joueur fictif 71')).toBeVisible();

  // Attribution obligatoire : logo officiel relié à leetify.com, non-affiliation.
  const badge = page.getByRole('img', { name: 'Data provided by Leetify' });
  await expect(badge).toBeVisible();
  await expect(page.locator('a[href="https://leetify.com/"]').first()).toBeVisible();
  await expect(page.getByText(/n’est ni affilié à Leetify/)).toBeVisible();
  await expect(page.getByRole('link', { name: /View on Leetify/ }).first()).toHaveAttribute(
    'href',
    `https://leetify.com/app/profile/${PLAYER.steamId64}`,
  );

  // Métriques : nom et valeur d'origine.
  const rating = page.getByRole('region', { name: 'Ratings' });
  await expect(rating.getByText('Aim', { exact: true })).toBeVisible();
  await expect(rating.getByText('70,1')).toBeVisible();
  const aim = page.getByRole('region', { name: 'Visée' });
  await expect(aim.getByText('Reaction Time (ms)')).toBeVisible();
  await expect(aim.getByText('512')).toBeVisible();

  // Partage désactivé par défaut (donnée Pika Tactics).
  await expect(page.getByText('ne sont pas partagées avec vos équipes')).toBeVisible();

  const recent = page.getByRole('table', { name: 'Matchs récents' });
  await expect(recent.getByRole('row')).toHaveCount(4);
  await recent.getByRole('link', { name: 'Détail' }).first().click();
  await expect(page).toHaveURL(/\/fr\/analytics\/players\/me\/matches\/fff00000-/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Détail du match');
  await expect(page.getByText('Adversaire fictif')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Trades' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Data provided by Leetify' })).toBeVisible();

  await page.getByRole('link', { name: 'Retour à l’historique' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Historique des matchs');
  await expect(
    page.getByRole('table', { name: 'Historique des matchs' }).getByRole('row'),
  ).toHaveCount(4);

  // Rafraîchissement manuel, puis délai minimal.
  await page.goto('/fr/analytics');
  await page.getByRole('button', { name: 'Rafraîchir' }).click();
  await expect(page.getByRole('button', { name: 'Rafraîchir' })).toBeEnabled();
  await page.getByRole('button', { name: 'Rafraîchir' }).click();
  await expect(page.getByText(/Rafraîchissement déjà demandé récemment/)).toBeVisible();

  // Tableau de bord : résumé Leetify avec badge.
  await page.goto('/fr/dashboard');
  const card = page.getByRole('region', { name: 'Performances' });
  await expect(card.getByText('Premier')).toBeVisible();
  await expect(card.getByRole('img', { name: 'Data provided by Leetify' })).toBeVisible();
});

test('partage avec l’équipe : consentement, vue d’équipe et comparaison', async ({
  browser,
  baseURL,
}) => {
  const [player, mate] = [await seedSession(PLAYER), await seedSession(MATE)];
  await e2eDatabase().team.create({
    data: {
      slug: TEAM,
      name: 'E2E Analytics',
      members: {
        create: [
          { userId: player.userId, role: 'OWNER', inGameRoles: [] },
          { userId: mate.userId, role: 'PLAYER', inGameRoles: [] },
        ],
      },
    },
  });
  const playerContext = await browser.newContext({ locale: 'fr-FR' });
  const mateContext = await browser.newContext({ locale: 'fr-FR' });
  await signIn(playerContext, baseURL ?? '', player.token);
  await signIn(mateContext, baseURL ?? '', mate.token);
  const playerPage = await playerContext.newPage();
  const matePage = await mateContext.newPage();

  await playerPage.goto(`/fr/teams/${TEAM}`);
  await playerPage.getByRole('link', { name: 'Analytics' }).last().click();
  await expect(playerPage.getByRole('heading', { level: 1 })).toHaveText('Analytics d’équipe');
  const table = playerPage.getByRole('table', { name: 'Membres' });
  await expect(table.getByRole('row', { name: /E2E Analytics Mate/ })).toContainText('Non partagé');

  // Le coéquipier active le partage dans ses paramètres.
  await matePage.goto('/fr/settings');
  await matePage
    .getByRole('switch', { name: 'Partager mes statistiques Leetify avec mes équipes' })
    .click();
  await expect(
    matePage.getByRole('switch', { name: 'Partager mes statistiques Leetify avec mes équipes' }),
  ).toBeChecked();

  await playerPage.reload();
  const mateRow = playerPage.getByRole('table', { name: 'Membres' }).getByRole('row', {
    name: /E2E Analytics Mate/,
  });
  await expect(mateRow).toContainText('Partagé');
  await expect(mateRow).toContainText('70,1');
  await mateRow.getByRole('link', { name: 'E2E Analytics Mate' }).click();
  await expect(playerPage.getByRole('heading', { level: 1 })).toContainText('E2E Analytics Mate');
  const compare = playerPage.getByRole('table', { name: 'Comparaison' });
  await expect(compare.getByRole('columnheader', { name: 'Vous' })).toBeVisible();
  await expect(compare.getByRole('row', { name: /Reaction Time \(ms\)/ })).toContainText('512');

  await playerContext.close();
  await mateContext.close();
});

test('administration : usage, vérification de la clé, purge du cache', async ({
  page,
  context,
  baseURL,
}) => {
  const session = await seedSession(ADMIN);
  await signIn(context, baseURL ?? '', session.token);
  await page.goto('/fr/admin/leetify');
  await expect(page.getByRole('heading', { name: 'Leetify', level: 2 })).toBeVisible();
  const config = page.getByRole('region', { name: 'Configuration' });
  await expect(config.getByText('Configurée', { exact: true })).toBeVisible();
  await expect(config.getByText('127.0.0.1:4555')).toBeVisible();
  await page.getByRole('button', { name: 'Vérifier la clé' }).click();
  await expect(page.getByText('Leetify accepte la clé configurée.')).toBeVisible();
  await page.getByRole('button', { name: 'Vider le cache Leetify' }).click();
  await expect(page.getByText(/entrées? supprimées?\.|Aucune entrée supprimée\./)).toBeVisible();
  await expect(page.getByRole('table', { name: 'Usage sur 7 jours' }).getByRole('row')).toHaveCount(
    8,
  );
});
