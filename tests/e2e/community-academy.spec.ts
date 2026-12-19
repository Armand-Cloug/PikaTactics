import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { closeE2eDatabase, e2eDatabase, seedSession } from './support/sessions';

/**
 * Community Hub & Academy (v0.9) : publication d'une stratégie personnelle,
 * lecture sans compte, note, favori, commentaire, copie avec provenance,
 * signalement puis masquage par la modération ; quiz personnel créé dans
 * l'éditeur et joué ; exercice généré sur la carte fictive.
 */
const AUTHOR = { steamId64: '76561198900000091', name: 'E2E Community Author' };
const VIEWER = { steamId64: '76561198900000092', name: 'E2E Community Viewer' };
const MODERATOR = { steamId64: '76561198900000093', name: 'E2E Community Mod' };
const STUDENT = { steamId64: '76561198900000094', name: 'E2E Academy Student' };
const ALL = [AUTHOR, VIEWER, MODERATOR, STUDENT].map((user) => user.steamId64);
const OLD_ACCOUNT = new Date(Date.now() - 3 * 24 * 3600_000);
const STRATEGY_TITLE = 'E2E Exec communauté';
const CSRF = { 'x-pika-csrf': '1' };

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

/** Rejouable : retire les publications, signalements et comptes des essais précédents. */
async function cleanup() {
  const db = e2eDatabase();
  const users = await db.user.findMany({ where: { steamId64: { in: ALL } }, select: { id: true } });
  const ids = users.map((user) => user.id);
  if (ids.length === 0) return;
  await db.communityReport.deleteMany({
    where: { OR: [{ reporterId: { in: ids } }, { targetUserId: { in: ids } }] },
  });
  await db.communityPublication.deleteMany({ where: { authorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

async function newPage(browser: Browser, baseURL: string, token?: string): Promise<Page> {
  const context = await browser.newContext({ locale: 'fr-FR' });
  if (token) await signIn(context, baseURL, token);
  return context.newPage();
}

test.beforeAll(cleanup);
test.afterAll(async () => {
  await cleanup();
  await closeE2eDatabase();
});

test('communauté : publier, lire sans compte, noter, copier, signaler, modérer', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(150_000);
  const db = e2eDatabase();
  const author = await seedSession({ ...AUTHOR, createdAt: OLD_ACCOUNT });
  const viewer = await seedSession({ ...VIEWER, createdAt: OLD_ACCOUNT });
  const moderator = await seedSession({ ...MODERATOR, role: 'MODERATOR' });
  await db.strategy.create({
    data: {
      ownerId: author.userId,
      authorId: author.userId,
      title: STRATEGY_TITLE,
      description: 'Fumigène puis entrée rapide.',
      mapSlug: 'dev-training-grounds',
      side: 'T',
      status: 'DRAFT',
      tags: ['e2e-hub'],
      document: {
        schemaVersion: 2,
        layers: [{ id: 'players', name: 'Joueurs', visible: true, locked: false }],
        elements: [],
        phases: [{ id: 'p1', name: 'Entrée', duration: 1000, notes: 'Go', keyframes: {} }],
        branches: [],
      },
    },
  });

  // Auteur : publication publique depuis la bibliothèque.
  const authorPage = await newPage(browser, baseURL!, author.token);
  await authorPage.goto('/fr/playbook');
  const card = authorPage.getByRole('listitem').filter({ hasText: STRATEGY_TITLE });
  await card.getByRole('button', { name: 'Publier dans la communauté' }).click();
  const publish = authorPage.getByRole('dialog', { name: 'Publier : Stratégie' });
  await publish.getByRole('radio', { name: /^Public/ }).check();
  await publish.getByLabel('Résumé').fill('Exécution de démonstration sur la carte fictive.');
  const submit = publish.getByRole('button', { name: 'Publier', exact: true });
  await expect(submit).toBeDisabled();
  await publish.getByRole('checkbox', { name: /J’ai vérifié/ }).check();
  await submit.click();
  await expect(publish.getByText('Publication en ligne.')).toBeVisible();
  await publish.getByRole('link', { name: 'Voir la publication' }).click();
  await expect(authorPage).toHaveURL(/\/fr\/community\/p\/[A-Za-z0-9_-]+$/);
  const publicationUrl = new URL(authorPage.url()).pathname;
  await expect(authorPage.getByRole('heading', { name: 'Gérer la publication' })).toBeVisible();

  // Visiteur sans compte : catalogue et détail en lecture seule.
  const guestPage = await newPage(browser, baseURL!);
  await guestPage.goto('/fr/community?q=E2E%20Exec');
  await guestPage.getByRole('link', { name: STRATEGY_TITLE }).click();
  await expect(guestPage.getByRole('heading', { name: STRATEGY_TITLE })).toBeVisible();
  await expect(guestPage.getByText('Fumigène puis entrée rapide.')).toBeVisible();
  await expect(guestPage.getByText('Pas encore noté')).toBeVisible();
  await expect(guestPage.getByText(/avec Steam pour noter/)).toBeVisible();
  await expect(guestPage.getByRole('radiogroup', { name: 'Votre note' })).toHaveCount(0);

  // Membre : note (avec effectif), favori, commentaire, copie, signalement.
  const viewerPage = await newPage(browser, baseURL!, viewer.token);
  await viewerPage.goto(publicationUrl);
  await viewerPage
    .getByRole('radiogroup', { name: 'Votre note' })
    .getByRole('radio', { name: '4 étoiles' })
    .click();
  await expect(viewerPage.getByText('(1 vote)')).toBeVisible();
  await viewerPage.getByRole('button', { name: 'Ajouter aux favoris' }).click();
  await expect(viewerPage.getByText('1 favori', { exact: true })).toBeVisible();
  await viewerPage.getByLabel('Commenter').fill('Belle exécution, merci !');
  await viewerPage.getByRole('button', { name: 'Commenter' }).click();
  await expect(viewerPage.getByText('Belle exécution, merci !')).toBeVisible();
  await expect(viewerPage.getByRole('heading', { name: '1 commentaire' })).toBeVisible();

  await viewerPage.getByRole('button', { name: 'Copier dans mon espace' }).click();
  const copy = viewerPage.getByRole('dialog', { name: 'Copier dans un espace' });
  await copy.getByRole('button', { name: 'Copier' }).click();
  await expect(viewerPage).toHaveURL(/\/fr\/board\/[A-Za-z0-9_-]+$/);
  const copied = await db.communityCopy.findFirstOrThrow({ where: { userId: viewer.userId } });
  expect(copied.kind).toBe('STRATEGY');

  await viewerPage.goto(publicationUrl);
  await expect(viewerPage.getByText('1 copie', { exact: true })).toBeVisible();
  await viewerPage.getByRole('button', { name: 'Signaler', exact: true }).first().click();
  const report = viewerPage.getByRole('dialog', { name: 'Signaler la publication' });
  await report.getByLabel('Motif').selectOption({ label: 'Spam ou publicité' });
  await report.getByRole('button', { name: 'Envoyer le signalement' }).click();
  await expect(report.getByText('Merci, le signalement a été transmis.')).toBeVisible();

  // Auteur : ne peut pas noter sa propre publication.
  await authorPage.reload();
  await expect(
    authorPage.getByText('Vous ne pouvez pas noter votre propre publication.'),
  ).toBeVisible();

  // Modération : masquage motivé, journalisé ; la publication disparaît.
  const modPage = await newPage(browser, baseURL!, moderator.token);
  await modPage.goto('/fr/admin/moderation');
  const entry = modPage.getByRole('listitem').filter({ hasText: STRATEGY_TITLE });
  await expect(entry.getByText('Spam ou publicité')).toBeVisible();
  await entry.getByRole('button', { name: 'Masquer la publication' }).click();
  const hide = modPage.getByRole('dialog', { name: 'Masquer la publication' });
  const confirm = hide.getByRole('button', { name: 'Confirmer' });
  await expect(confirm).toBeDisabled();
  await hide.getByLabel('Motif').fill('Contenu de test signalé');
  await confirm.click();
  await expect(hide).toBeHidden();
  await expect(
    modPage
      .getByRole('region', { name: 'Publications masquées' })
      .getByRole('link', { name: STRATEGY_TITLE }),
  ).toBeVisible();
  const audit = await db.auditLog.findFirst({
    where: { action: 'moderation.publication.hide', actorId: moderator.userId },
  });
  expect(audit).not.toBeNull();

  const hidden = await guestPage.goto(publicationUrl);
  expect(hidden?.status()).toBe(404);
  await authorPage.goto('/fr/community/mine');
  await expect(authorPage.getByText('Masquée : Contenu de test signalé')).toBeVisible();
});

test('academy : quiz personnel créé dans l’éditeur puis joué @responsive', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const student = await seedSession(STUDENT);
  const page = await newPage(browser, baseURL!, student.token);
  await page.goto('/fr/academy');
  await expect(page.getByRole('heading', { name: 'Exercices générés' })).toBeVisible();

  await page.getByRole('button', { name: 'Nouveau quiz' }).click();
  const create = page.getByRole('dialog', { name: 'Nouveau quiz' });
  await create.getByLabel('Titre').fill('E2E Quiz économie');
  await create.getByLabel('Thème').selectOption({ label: 'Économie' });
  await create.getByRole('button', { name: 'Créer' }).click();
  await expect(page).toHaveURL(/\/fr\/academy\/quizzes\/[A-Za-z0-9_-]+$/);

  await page.getByLabel('Type de la nouvelle question').selectOption({ label: 'Choix unique' });
  await page.getByRole('button', { name: 'Ajouter une question' }).click();
  await page.getByLabel('Énoncé').fill('Quel est le rôle d’un éco ?');
  await page.getByLabel('Choix 1', { exact: true }).fill('Économiser pour le round suivant');
  await page.getByLabel('Choix 2', { exact: true }).fill('Acheter un fusil');
  await page.getByRole('button', { name: 'Enregistrer et publier' }).click();
  await expect(page.getByText('Modifications enregistrées')).toBeVisible();
  await expect(page.getByText('Publié', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page).toHaveURL(/\/fr\/academy\/attempts\/[A-Za-z0-9_-]+$/);
  await expect(page.getByRole('heading', { name: 'Quel est le rôle d’un éco ?' })).toBeVisible();
  await page.getByRole('radio', { name: 'Économiser pour le round suivant' }).check();
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByText('Bonne réponse', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Voir le bilan' }).click();
  const summary = page.getByRole('region', { name: 'Bilan' });
  await expect(summary.getByText('100 %')).toBeVisible();

  // Exercice généré : callouts de la carte fictive, fin anticipée.
  await page.goto('/fr/academy');
  const callouts = page.getByRole('listitem').filter({
    has: page.getByRole('heading', { name: 'Callouts', exact: true }),
  });
  await callouts.getByLabel('Carte').selectOption('dev-training-grounds');
  await callouts.getByLabel('Questions').selectOption('5');
  await callouts.getByRole('button', { name: 'Commencer' }).click();
  await expect(page).toHaveURL(/\/fr\/academy\/attempts\/[A-Za-z0-9_-]+$/);
  await expect(page.getByText('Question 1 sur 5')).toBeVisible();
  const choice = page.getByRole('radio').first();
  if (await choice.isVisible()) await choice.check();
  else await page.getByRole('application', { name: 'Radar : choisissez un point' }).click();
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByText(/^(Bonne|Mauvaise) réponse$/)).toBeVisible();
  await page.getByRole('button', { name: 'Terminer maintenant' }).click();
  await expect(page.getByRole('region', { name: 'Bilan' })).toBeVisible();
  await expect(page.getByText('4 questions sans réponse seront comptées fausses.')).toBeVisible();

  // L'API refuse une réponse deux fois (corrigée une seule fois).
  const attemptId = new URL(page.url()).pathname.split('/').pop() ?? '';
  const again = await page.request.post(`/api/v1/academy/attempts/${attemptId}/answers`, {
    headers: CSRF,
    data: { position: 0, answer: { type: 'SINGLE', choice: 'a' } },
  });
  expect([400, 409]).toContain(again.status());
});
