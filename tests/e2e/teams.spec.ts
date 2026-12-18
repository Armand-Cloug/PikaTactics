import { expect, test, type BrowserContext } from '@playwright/test';
import { closeE2eDatabase, e2eDatabase, seedSession } from './support/sessions';

/**
 * v0.4 (équipes) : invitation par lien (y compris aller-retour de connexion),
 * rôle modifié, roster, playbook partagé. Carte fictive uniquement.
 */

const OWNER = { steamId64: '76561198900000041', name: 'E2E Team Owner' };
const GUEST = { steamId64: '76561198900000042', name: 'E2E Team Guest' };
const TEAM = 'e2e-invite-squad';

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
  await db.team.deleteMany({ where: { slug: TEAM } });
  await db.user.deleteMany({
    where: { steamId64: { in: [OWNER.steamId64, GUEST.steamId64] } },
  });
});

test.afterAll(async () => {
  await e2eDatabase().team.deleteMany({ where: { slug: TEAM } });
  await closeE2eDatabase();
});

test('équipe : invitation par lien, connexion, rôle, roster, playbook partagé', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const db = e2eDatabase();
  const owner = await seedSession(OWNER);
  const team = await db.team.create({
    data: {
      slug: TEAM,
      name: 'E2E Invite Squad',
      tag: 'E2E',
      members: { create: { userId: owner.userId, role: 'OWNER', inGameRoles: [] } },
    },
  });
  const strategy = await db.strategy.create({
    data: {
      teamId: team.id,
      authorId: owner.userId,
      title: 'Exec A publiée',
      mapSlug: 'dev-training-grounds',
      side: 'T',
      status: 'PUBLISHED',
      tags: [],
      document: {
        schemaVersion: 2,
        layers: [{ id: 'players', name: 'Joueurs', visible: true, locked: false }],
        elements: [],
        phases: [{ id: 'p1', name: 'Phase 1', duration: 1000, notes: '', keyframes: {} }],
        branches: [],
      },
    },
  });

  // Propriétaire : lien d'invitation (joueur, usage unique).
  const ownerContext = await browser.newContext({ locale: 'fr-FR' });
  await signIn(ownerContext, baseURL!, owner.token);
  const ownerPage = await ownerContext.newPage();
  await ownerPage.goto(`/fr/teams/${TEAM}`);
  await ownerPage.getByRole('button', { name: 'Créer un lien d’invitation' }).click();
  const linkInput = ownerPage.getByLabel('Lien d’invitation');
  await expect(linkInput).toHaveValue(/\/fr\/invite#[A-Za-z0-9_-]{43}$/);
  const link = await linkInput.inputValue();
  const stored = await db.teamInvitation.findFirstOrThrow({ where: { teamId: team.id } });
  expect(link).not.toContain(stored.tokenHash);

  // Invité non connecté : invitation conservée pendant la connexion.
  const guestContext = await browser.newContext({ locale: 'fr-FR' });
  const guestPage = await guestContext.newPage();
  await guestPage.goto(link);
  await expect(guestPage.getByRole('link', { name: 'Se connecter avec Steam' })).toBeVisible();
  await expect(guestPage).toHaveURL(/\/fr\/invite$/);
  const guest = await seedSession(GUEST);
  await signIn(guestContext, baseURL!, guest.token);
  await guestPage.goto('/fr/invite');
  await expect(guestPage.getByText('E2E Invite Squad')).toBeVisible();
  await expect(guestPage.getByText(/Rôle : Joueur/)).toBeVisible();
  await guestPage.getByRole('button', { name: 'Rejoindre l’équipe' }).click();
  await expect(guestPage).toHaveURL(new RegExp(`/fr/teams/${TEAM}$`));
  await expect(
    guestPage.getByRole('table').getByText('E2E Team Guest', { exact: true }),
  ).toBeVisible();

  // Lien à usage unique : refusé ensuite.
  await guestPage.goto(link);
  await expect(guestPage.getByText(/invalide, expirée, déjà utilisée/)).toBeVisible();

  // Propriétaire : rôle IGL, puis roster avec l'invité titulaire.
  await ownerPage.reload();
  await ownerPage.getByLabel('Rôle de E2E Team Guest').selectOption({ label: 'IGL' });
  await expect
    .poll(async () => (await db.teamMember.findFirst({ where: { userId: guest.userId } }))?.role)
    .toBe('IGL');
  await ownerPage.getByRole('button', { name: 'Nouveau roster' }).click();
  const dialog = ownerPage.getByRole('dialog');
  await dialog.getByLabel('Nom').fill('Main');
  await dialog.getByLabel('Place de E2E Team Guest').selectOption({ label: 'Titulaires' });
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(ownerPage.getByRole('heading', { name: 'Main' })).toBeVisible();

  // Playbook d'équipe : création, ajout de la stratégie publiée.
  await ownerPage.goto(`/fr/playbook?space=team:${TEAM}`);
  await ownerPage.getByRole('button', { name: 'Nouveau playbook' }).click();
  await ownerPage.getByRole('dialog').getByLabel('Nom').fill('Match vs Bravo');
  await ownerPage.getByRole('dialog').getByRole('button', { name: 'Créer' }).click();
  await expect(ownerPage).toHaveURL(/\/fr\/playbook\/[a-z0-9]+$/);
  await ownerPage.getByLabel('Ajouter une stratégie de cet espace').selectOption({
    label: 'Exec A publiée · Terrain d’entraînement (fictif) · T',
  });
  await ownerPage.getByRole('button', { name: 'Ajouter', exact: true }).click();
  const items = ownerPage.getByRole('list', { name: 'Stratégies du playbook' });
  await expect(items.getByRole('listitem')).toHaveCount(1);
  const playbookUrl = new URL(ownerPage.url()).pathname;

  // L'invité (IGL) le voit, avec un accès direct au Briefing.
  await guestPage.goto(playbookUrl);
  await expect(
    guestPage.getByRole('list', { name: 'Stratégies du playbook' }).getByRole('link', {
      name: 'Exec A publiée',
    }),
  ).toBeVisible();
  await guestPage.getByRole('link', { name: 'Briefing' }).click();
  await expect(guestPage).toHaveURL(new RegExp(`/fr/briefing/${strategy.id}$`));

  await ownerContext.close();
  await guestContext.close();
});
