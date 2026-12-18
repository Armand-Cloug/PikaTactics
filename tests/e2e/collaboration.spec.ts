import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeE2eDatabase, e2eDatabase, seedSession } from './support/sessions';

/**
 * v0.4 (collaboration temps réel) : deux éditeurs sur la même stratégie
 * (document partagé, présence, commentaires en direct, enregistrement),
 * Briefing piloté par un présentateur, révocation d'un accès en cours de
 * session. Nécessite l'API, le service collaboratif et le web démarrés.
 * Carte fictive uniquement.
 */

const OWNER = { steamId64: '76561198900000051', name: 'E2E Collab Owner' };
const IGL = { steamId64: '76561198900000052', name: 'E2E Collab IGL' };
const PLAYER = { steamId64: '76561198900000053', name: 'E2E Collab Player' };
const TEAM = 'e2e-collab';

test.describe.configure({ mode: 'serial' });

let strategyId = '';
const tokens: Record<'owner' | 'igl' | 'player', string> = { owner: '', igl: '', player: '' };

async function open(browser: Browser, baseURL: string, token: string, path: string) {
  const context = await browser.newContext({ locale: 'fr-FR' });
  await context.addCookies([
    {
      name: 'pika_session',
      value: token,
      domain: new URL(baseURL).hostname,
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  const page = await context.newPage();
  await page.goto(path);
  return page;
}

async function clickBoard(page: Page, x: number, y: number) {
  const canvas = page.getByRole('img', { name: /Tableau tactique/ });
  const box = await canvas.boundingBox();
  if (!box) throw new Error('canvas introuvable');
  const side = Math.min(box.width, box.height);
  const left = box.x + (box.width - side) / 2;
  const top = box.y + (box.height - side) / 2;
  await page.mouse.click(left + (x / 1024) * side, top + (y / 1024) * side);
}

test.beforeAll(async () => {
  const db = e2eDatabase();
  await db.team.deleteMany({ where: { slug: TEAM } });
  await db.user.deleteMany({
    where: { steamId64: { in: [OWNER.steamId64, IGL.steamId64, PLAYER.steamId64] } },
  });
  const owner = await seedSession(OWNER);
  const igl = await seedSession(IGL);
  const player = await seedSession(PLAYER);
  tokens.owner = owner.token;
  tokens.igl = igl.token;
  tokens.player = player.token;
  const team = await db.team.create({
    data: {
      slug: TEAM,
      name: 'Collab Five',
      members: {
        create: [
          { userId: owner.userId, role: 'OWNER', inGameRoles: [] },
          { userId: igl.userId, role: 'IGL', inGameRoles: [] },
          { userId: player.userId, role: 'PLAYER', inGameRoles: [] },
        ],
      },
    },
  });
  const strategy = await db.strategy.create({
    data: {
      teamId: team.id,
      authorId: owner.userId,
      title: 'Exec collaborative',
      mapSlug: 'dev-training-grounds',
      side: 'T',
      status: 'PUBLISHED',
      tags: [],
      document: {
        schemaVersion: 2,
        layers: [{ id: 'players', name: 'Joueurs', visible: true, locked: false }],
        elements: [1, 2].map((n) => ({
          id: `p${n}`,
          layerId: 'players',
          type: 'player',
          side: 'T',
          label: String(n),
          x: 450 + n * 40,
          y: 850,
          rotation: null,
        })),
        phases: [
          { id: 'setup', name: 'Setup', duration: 2000, notes: '', keyframes: {} },
          {
            id: 'exec',
            name: 'Exec B',
            duration: 1500,
            notes: 'Smoke CT puis entrée.',
            keyframes: { p1: { x: 400, y: 500 } },
          },
        ],
        branches: [],
      },
    },
  });
  strategyId = strategy.id;
});

test.afterAll(async () => {
  await e2eDatabase().team.deleteMany({ where: { slug: TEAM } });
  await closeE2eDatabase();
});

test('deux éditeurs : document partagé, présence, commentaires en direct', async ({
  browser,
  baseURL,
}, testInfo) => {
  const owner = await open(browser, baseURL!, tokens.owner, `/fr/board/${strategyId}`);
  const igl = await open(browser, baseURL!, tokens.igl, `/fr/board/${strategyId}`);
  for (const page of [owner, igl]) {
    await expect(page.getByRole('status')).toHaveText('Tout est enregistré');
    // Présence : chacun voit l'autre participant.
    await expect(page.getByRole('group', { name: '1 autre participant' })).toBeVisible();
  }
  const ownerElements = owner.getByRole('heading', { name: /^Éléments/ });
  const iglElements = igl.getByRole('heading', { name: /^Éléments/ });
  await expect(iglElements).toHaveText('Éléments (2/600)');

  // Ajout chez l'un : visible chez l'autre sans rechargement.
  await owner.getByRole('button', { name: 'Joueur (P)' }).click();
  await clickBoard(owner, 600, 700);
  await expect(ownerElements).toHaveText('Éléments (3/600)');
  await expect(iglElements).toHaveText('Éléments (3/600)');

  // Suppression chez l'autre, pendant que le premier ajoute encore.
  await igl.getByRole('button', { name: /^Joueur\s*T 1/ }).click();
  await igl.keyboard.press('Delete');
  // Suppression seule (n'avance pas l'horloge Yjs) : bien suivie jusqu'en base.
  await expect(igl.getByRole('status')).toHaveText('Modifications non enregistrées');
  await expect(igl.getByRole('status')).toHaveText(/Enregistré à/, { timeout: 15_000 });
  await clickBoard(owner, 650, 700);
  await expect(ownerElements).toHaveText('Éléments (3/600)');
  await expect(iglElements).toHaveText('Éléments (3/600)');
  await expect(owner.getByRole('button', { name: /^Joueur\s*T 1$/ })).toHaveCount(0);

  // Curseur de l'autre participant (vérification visuelle).
  await owner.getByRole('button', { name: 'Sélection (V)' }).click();
  const canvas = owner.getByRole('img', { name: /Tableau tactique/ });
  const box = await canvas.boundingBox();
  if (box) await owner.mouse.move(box.x + box.width / 2, box.y + box.height / 3, { steps: 5 });
  await igl.waitForTimeout(600);
  await igl.screenshot({ path: testInfo.outputPath('remote-cursor.png') });

  // Annulation locale : n'annule que ses propres modifications.
  await igl.keyboard.press('Control+z');
  await expect(iglElements).toHaveText('Éléments (4/600)');
  await expect(ownerElements).toHaveText('Éléments (4/600)');
  await igl.keyboard.press('Control+y');
  await expect(ownerElements).toHaveText('Éléments (3/600)');

  // Enregistrement : en base, attribué au dernier éditeur.
  await igl.keyboard.press('Control+s');
  await expect(igl.getByRole('status')).toHaveText(/Enregistré à/);
  await expect(owner.getByRole('status')).toHaveText(/Enregistré à/, { timeout: 15_000 });
  const stored = await e2eDatabase().strategy.findUniqueOrThrow({ where: { id: strategyId } });
  const elements = (stored.document as { elements: { id: string }[] }).elements;
  expect(elements).toHaveLength(3);
  expect(elements.map((element) => element.id)).not.toContain('p1');

  // Commentaire : apparaît chez l'autre éditeur sans rechargement.
  await owner.getByLabel('Nouveau commentaire').fill('Smoke trop tôt ?');
  await owner.getByRole('button', { name: 'Commenter', exact: true }).click();
  const comment = igl.getByRole('article', { name: 'Commentaire de E2E Collab Owner' });
  await expect(comment).toContainText('Smoke trop tôt ?');
  await igl.getByRole('button', { name: 'Répondre', exact: true }).first().click();
  await igl.getByLabel('Répondre').last().fill('On décale à 1:40.');
  await igl.getByRole('button', { name: 'Répondre', exact: true }).last().click();
  await expect(owner.getByRole('article', { name: 'Commentaire de E2E Collab IGL' })).toContainText(
    'On décale à 1:40.',
  );
  await owner.getByRole('button', { name: 'Résoudre' }).click();
  await expect(igl.getByText('Aucun commentaire.')).toBeVisible();

  // Après rechargement : même document (état collaboratif persistant).
  await igl.reload();
  await expect(iglElements).toHaveText('Éléments (3/600)');
  await owner.context().close();
  await igl.context().close();
});

test('Briefing piloté : le joueur suit le présentateur puis reprend la main', async ({
  browser,
  baseURL,
}, testInfo) => {
  const presenter = await open(browser, baseURL!, tokens.owner, `/fr/briefing/${strategyId}`);
  const viewer = await open(browser, baseURL!, tokens.player, `/fr/briefing/${strategyId}`);
  const viewerPhase = viewer.getByRole('heading', { level: 2 });
  await expect(viewerPhase).toHaveText('Setup');
  // Un joueur ne peut pas présenter (droit de modification requis).
  await expect(viewer.getByRole('button', { name: 'Présenter' })).toHaveCount(0);

  await presenter.getByRole('button', { name: 'Présenter' }).click();
  await expect(presenter.getByRole('status').first()).toContainText(
    'Vous présentez à 1 participant.',
  );
  await expect(viewer.getByText('E2E Collab Owner présente : vous suivez sa phase.')).toBeVisible();

  await presenter.keyboard.press('ArrowRight');
  await expect(viewerPhase).toHaveText('Exec B');
  await expect(viewer.getByText('Smoke CT puis entrée.')).toBeVisible();
  await viewer.screenshot({ path: testInfo.outputPath('briefing-follow.png') });
  await presenter.screenshot({ path: testInfo.outputPath('briefing-present.png') });
  await presenter.keyboard.press('ArrowLeft');
  await expect(viewerPhase).toHaveText('Setup');

  // Navigation manuelle : le joueur cesse de suivre.
  await viewer.getByRole('button', { name: 'Suivante' }).click();
  await expect(viewerPhase).toHaveText('Exec B');
  await expect(viewer.getByText('E2E Collab Owner présente.', { exact: true })).toBeVisible();
  await presenter.keyboard.press('Home');
  await expect(presenter.getByRole('heading', { level: 2 })).toHaveText('Setup');
  await expect(viewerPhase).toHaveText('Exec B');
  // Reprise du suivi : retour sur la phase du présentateur.
  await viewer.getByRole('button', { name: 'Suivre' }).click();
  await expect(viewerPhase).toHaveText('Setup');

  await presenter.getByRole('button', { name: 'Arrêter de présenter' }).click();
  await expect(viewer.getByText(/présente/)).toHaveCount(0);
  await presenter.context().close();
  await viewer.context().close();
});

test('révocation : un membre retiré perd l’édition en cours de session', async ({
  browser,
  baseURL,
}) => {
  const igl = await open(browser, baseURL!, tokens.igl, `/fr/board/${strategyId}`);
  await expect(igl.getByRole('status')).toHaveText(/Tout est enregistré|Enregistré à/);
  const db = e2eDatabase();
  const membership = await db.teamMember.findFirstOrThrow({
    where: { team: { slug: TEAM }, user: { steamId64: IGL.steamId64 } },
  });
  const owner = await open(browser, baseURL!, tokens.owner, '/fr');
  const removed = await owner
    .context()
    .request.delete(`/api/v1/teams/${TEAM}/members/${membership.id}`, {
      headers: { 'x-pika-csrf': '1' },
    });
  expect(removed.status()).toBe(204);
  // L'API prévient le service collaboratif : session fermée immédiatement.
  await expect(igl.getByRole('status')).toHaveText('Accès retiré : modifications impossibles', {
    timeout: 10_000,
  });
  await owner.context().close();
  await igl.context().close();
});
