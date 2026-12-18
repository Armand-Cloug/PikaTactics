import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { testRadarPng } from './support/png';
import { closeE2eDatabase, e2eDatabase, seedSession } from './support/sessions';

const PLANNER = { steamId64: '76561198900000021', name: 'E2E Planner' };
const MAPPER = { steamId64: '76561198900000022', name: 'E2E Mapper', role: 'ADMIN' as const };
const TEST_MAP = 'de_e2etest';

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

/** Clic dans le repère du tableau (0–1024), converti en pixels écran. */
async function clickBoard(page: Page, x: number, y: number) {
  const canvas = page.getByRole('img', { name: /Tableau tactique/ });
  const box = await canvas.boundingBox();
  if (!box) throw new Error('canvas introuvable');
  const side = Math.min(box.width, box.height);
  const left = box.x + (box.width - side) / 2;
  const top = box.y + (box.height - side) / 2;
  const point = { x: left + (x / 1024) * side, y: top + (y / 1024) * side };
  await page.mouse.click(point.x, point.y);
  return point;
}

async function dragBoard(page: Page, from: [number, number], to: [number, number]) {
  const canvas = page.getByRole('img', { name: /Tableau tactique/ });
  const box = await canvas.boundingBox();
  if (!box) throw new Error('canvas introuvable');
  const side = Math.min(box.width, box.height);
  const left = box.x + (box.width - side) / 2;
  const top = box.y + (box.height - side) / 2;
  const toScreen = ([x, y]: [number, number]) => [
    left + (x / 1024) * side,
    top + (y / 1024) * side,
  ];
  const [x1, y1] = toScreen(from);
  const [x2, y2] = toScreen(to);
  await page.mouse.move(x1!, y1!);
  await page.mouse.down();
  await page.mouse.move((x1! + x2!) / 2, (y1! + y2!) / 2, { steps: 4 });
  await page.mouse.move(x2!, y2!, { steps: 4 });
  await page.mouse.up();
}

test.beforeAll(async () => {
  const db = e2eDatabase();
  await db.strategy.deleteMany({ where: { mapSlug: TEST_MAP } });
  await db.gameMap.deleteMany({ where: { slug: TEST_MAP } });
  await db.user.deleteMany({
    where: { steamId64: { in: [PLANNER.steamId64, MAPPER.steamId64] } },
  });
});

test.afterAll(async () => {
  await closeE2eDatabase();
});

test.describe('Tactical Board', () => {
  test('créer, dessiner, annuler/rétablir, enregistrer, recharger', async ({
    page,
    context,
    baseURL,
  }) => {
    const session = await seedSession(PLANNER);
    await signIn(context, baseURL!, session.token);
    await page.goto('/fr/board');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tactical Board');

    await page.getByRole('button', { name: 'Nouvelle stratégie' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Titre').fill('E2E Exec B');
    await dialog.getByLabel('Carte').selectOption({ label: 'Terrain d’entraînement (fictif)' });
    await dialog.getByLabel('Camp').selectOption('T');
    await dialog.getByRole('button', { name: 'Créer et ouvrir' }).click();

    await expect(page).toHaveURL(/\/fr\/board\/[a-z0-9]+$/, { timeout: 30_000 });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E Exec B');
    await expect(
      page
        .getByRole('img', { name: /Tableau tactique/ })
        .locator('canvas')
        .first(),
    ).toBeVisible();
    await expect(page.getByText('Carte fictive de démonstration')).toBeVisible();

    // Trois joueurs T numérotés automatiquement.
    await page.getByRole('button', { name: 'Joueur (P)' }).click();
    for (const [x, y] of [
      [480, 840],
      [520, 840],
      [560, 840],
    ] as const) {
      await clickBoard(page, x, y);
    }
    const elements = page.getByRole('heading', { name: /^Éléments/ });
    await expect(elements).toHaveText('Éléments (3/600)');
    await expect(page.getByRole('button', { name: /^Joueur\s*T 3/ })).toBeVisible();

    // Fumigène lancé (trajectoire) et flèche.
    await page.getByRole('button', { name: 'Grenade (G)' }).click();
    await dragBoard(page, [520, 800], [300, 450]);
    await page.getByRole('button', { name: 'Flèche (A)' }).click();
    await dragBoard(page, [480, 800], [250, 300]);
    await expect(elements).toHaveText('Éléments (5/600)');

    // Annuler / rétablir au clavier.
    await page.keyboard.press('Control+z');
    await expect(elements).toHaveText('Éléments (4/600)');
    await page.keyboard.press('Control+y');
    await expect(elements).toHaveText('Éléments (5/600)');
    // Enregistrement automatique par le service collaboratif (v0.4).
    await expect(page.getByRole('status')).toHaveText(/Enregistré à/, { timeout: 20_000 });

    // Sélection depuis la liste textuelle et suppression au clavier.
    await page.getByRole('button', { name: /^Joueur\s*T 1/ }).click();
    await page.keyboard.press('Delete');
    await expect(elements).toHaveText('Éléments (4/600)');

    await page.keyboard.press('Control+s');
    await expect(page.getByRole('status')).toHaveText(/Enregistré à/);

    await page.reload();
    await expect(elements).toHaveText('Éléments (4/600)');
    await expect(page.getByRole('button', { name: /^Joueur\s*T 1/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Grenade\s*Fumigène/ })).toBeVisible();

    // Publier pendant une modification : le tableau est conservé (les
    // métadonnées ne touchent pas au document collaboratif).
    await page.getByRole('button', { name: 'Joueur (P)' }).click();
    await clickBoard(page, 500, 600);
    await expect(elements).toHaveText('Éléments (5/600)');
    await page.getByRole('button', { name: 'Publier' }).click();
    await expect(page.getByText('Publiée', { exact: true })).toBeVisible();
    await expect(elements).toHaveText('Éléments (5/600)');
    await page.keyboard.press('Control+s');
    await expect(page.getByRole('status')).toHaveText(/Enregistré à/);
    await page.reload();
    await expect(elements).toHaveText('Éléments (5/600)');
    await expect(page.getByText('Publiée', { exact: true })).toBeVisible();

    // Bibliothèque : la stratégie apparaît dans l'espace personnel.
    await page.goto('/fr/playbook');
    await expect(page.getByRole('link', { name: 'E2E Exec B' })).toBeVisible();
  });

  test('timeline : phases, déplacement par phase, apparition, lecture, persistance', async ({
    page,
    context,
    baseURL,
  }) => {
    const session = await seedSession(PLANNER);
    await signIn(context, baseURL!, session.token);
    await page.goto('/fr/board');
    await page.getByRole('button', { name: 'Nouvelle stratégie' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Titre').fill('E2E Timeline');
    await dialog.getByLabel('Carte').selectOption({ label: 'Terrain d’entraînement (fictif)' });
    await dialog.getByRole('button', { name: 'Créer et ouvrir' }).click();
    await expect(page).toHaveURL(/\/fr\/board\/[a-z0-9]+$/, { timeout: 30_000 });
    const strategyId = page.url().split('/').pop()!;

    const phases = page.getByRole('list', { name: 'Phases' });
    await expect(phases.getByRole('button')).toHaveCount(1);
    await page.getByRole('button', { name: 'Joueur (P)' }).click();
    await clickBoard(page, 500, 500);

    // Phase 2 : même état de départ, le joueur y est déplacé (image clé).
    await page.getByRole('button', { name: 'Ajouter une phase' }).click();
    await expect(phases.getByRole('button', { name: /^2 Phase 2/ })).toHaveAttribute(
      'aria-current',
      'step',
    );
    await page.getByRole('button', { name: 'Sélection (V)' }).click();
    await page.getByRole('button', { name: /^Joueur\s*T 1/ }).click();
    for (let step = 0; step < 5; step += 1) await page.keyboard.press('Shift+ArrowRight');
    const clear = page.getByRole('button', { name: 'Annuler les changements ici' });
    await expect(clear).toBeVisible();
    await page.getByLabel('Nom', { exact: true }).fill('Exec');
    await page.getByLabel('Nom', { exact: true }).press('Enter');
    await expect(phases.getByRole('button', { name: /^2 Exec/ })).toBeVisible();

    // Fumigène posé en phase 2 : masqué en phase 1.
    await page.getByRole('button', { name: 'Grenade (G)' }).click();
    await clickBoard(page, 300, 300);
    await page.getByRole('button', { name: 'Phase précédente' }).click();
    await expect(phases.getByRole('button', { name: /^1 Phase 1/ })).toHaveAttribute(
      'aria-current',
      'step',
    );
    await page.getByRole('button', { name: /^Joueur\s*T 1/ }).click();
    await expect(clear).toHaveCount(0);

    // Lecture : bouton Arrêter pendant l'animation, fin sur la dernière phase.
    await page.getByRole('button', { name: 'Lire les phases' }).click();
    await expect(page.getByRole('button', { name: 'Arrêter la lecture' })).toBeVisible();
    await expect(phases.getByRole('button', { name: /^2 Exec/ })).toHaveAttribute(
      'aria-current',
      'step',
      { timeout: 10_000 },
    );
    await expect(page.getByRole('button', { name: 'Lire les phases' })).toBeVisible();

    await page.keyboard.press('Control+s');
    await expect(page.getByRole('status')).toHaveText(/Enregistré à/);
    const stored = await e2eDatabase().strategy.findUniqueOrThrow({ where: { id: strategyId } });
    const document = stored.document as {
      elements: { id: string; type: string; x: number }[];
      phases: { name: string; keyframes: Record<string, Record<string, unknown>> }[];
    };
    const player = document.elements.find((element) => element.type === 'player')!;
    const smoke = document.elements.find((element) => element.type === 'grenade')!;
    expect(document.phases.map((phase) => phase.name)).toEqual(['Phase 1', 'Exec']);
    expect(document.phases[1]!.keyframes[player.id]).toMatchObject({ x: player.x + 50 });
    expect(document.phases[0]!.keyframes[smoke.id]).toEqual({ hidden: true });
    expect(document.phases[1]!.keyframes[smoke.id]).toEqual({ hidden: false });

    await page.reload();
    await expect(phases.getByRole('button')).toHaveCount(2);
    // Canevas rendu côté client : l'éditeur est hydraté, raccourcis actifs.
    await expect(
      page
        .getByRole('img', { name: /Tableau tactique/ })
        .locator('canvas')
        .first(),
    ).toBeVisible();
    await page.keyboard.press('PageDown');
    await expect(phases.getByRole('button', { name: /^2 Exec/ })).toHaveAttribute(
      'aria-current',
      'step',
    );
  });

  test('administration : déclarer une carte, importer le radar, activer, placer un callout', async ({
    page,
    context,
    baseURL,
  }) => {
    const session = await seedSession(MAPPER);
    await signIn(context, baseURL!, session.token);
    await page.goto('/fr/admin/maps');
    await page.getByRole('button', { name: 'Déclarer une carte' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Nom technique').fill(TEST_MAP);
    await dialog.getByLabel('Nom affiché').fill('E2E Test');
    await dialog.getByLabel('Build du jeu').fill('e2e');
    await dialog.getByRole('button', { name: 'Déclarer une carte' }).click();
    await expect(page).toHaveURL(new RegExp(`/fr/admin/maps/${TEST_MAP}$`));

    await expect(page.getByRole('button', { name: 'Activer la carte' })).toBeDisabled();
    await page.getByLabel('Importer un radar').setInputFiles({
      name: 'radar.png',
      mimeType: 'image/png',
      buffer: testRadarPng(),
    });
    await expect(page.getByText('Radar importé.')).toBeVisible();
    await expect(page.getByText('image/png · 1024×1024')).toBeVisible();

    await page.getByRole('button', { name: 'Activer la carte' }).click();
    await expect(page.getByText('Active', { exact: true })).toBeVisible();

    const surface = page.locator('img[src*="/background"]').last();
    const box = await surface.boundingBox();
    if (!box) throw new Error('radar introuvable');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 4);
    await page.getByLabel('Français').fill('Milieu');
    await page.getByLabel('Anglais').fill('Mid');
    await page.getByRole('button', { name: 'Enregistrer les callouts' }).click();
    await expect(page.getByText('Modifications enregistrées')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: /^Milieu \(/ })).toBeVisible();

    await page.goto('/fr/board');
    await expect(page.getByText('E2E Test', { exact: true })).toBeVisible();
  });
});
