import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { closeE2eDatabase, e2eDatabase, seedSession } from './support/sessions';

/**
 * Moteur tactique v0.3 : lasso et alignement, variantes, versions nommées,
 * mode Briefing. Carte fictive `dev-training-grounds` uniquement.
 */

const COACH = { steamId64: '76561198900000031', name: 'E2E Coach' };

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

/** Tracé continu dans le repère du tableau (0–1024). */
async function traceBoard(page: Page, points: [number, number][]) {
  const canvas = page.getByRole('img', { name: /Tableau tactique/ });
  const box = await canvas.boundingBox();
  if (!box) throw new Error('canvas introuvable');
  const side = Math.min(box.width, box.height);
  const left = box.x + (box.width - side) / 2;
  const top = box.y + (box.height - side) / 2;
  const screen = points.map(([x, y]) => [left + (x / 1024) * side, top + (y / 1024) * side]);
  const [first, ...rest] = screen;
  await page.mouse.move(first![0]!, first![1]!);
  await page.mouse.down();
  for (const [x, y] of rest) await page.mouse.move(x!, y!, { steps: 4 });
  await page.mouse.up();
}

interface StoredDocument {
  elements: { id: string; x: number; y: number }[];
  phases: { id: string; keyframes: Record<string, { x?: number; y?: number }> }[];
  branches: { name: string; fromPhaseId: string; phases: { name: string }[] }[];
}

let strategyId = '';

test.beforeAll(async () => {
  const db = e2eDatabase();
  await db.user.deleteMany({ where: { steamId64: COACH.steamId64 } });
});

test.afterAll(async () => {
  await closeE2eDatabase();
});

test.describe('Moteur tactique v0.3', () => {
  // Le Briefing relit la variante créée par le premier test.
  test.describe.configure({ mode: 'serial' });
  test.beforeEach(async ({ context, baseURL }) => {
    const session = await seedSession(COACH);
    await signIn(context, baseURL!, session.token);
    if (strategyId) return;
    const strategy = await e2eDatabase().strategy.create({
      data: {
        ownerId: session.userId,
        authorId: session.userId,
        title: 'E2E Moteur',
        mapSlug: 'dev-training-grounds',
        side: 'T',
        tags: [],
        document: {
          schemaVersion: 2,
          layers: [{ id: 'players', name: 'Joueurs', visible: true, locked: false }],
          elements: [
            [300, 300],
            [500, 420],
            [700, 360],
          ].map(([x, y], index) => ({
            id: `p${index + 1}`,
            layerId: 'players',
            type: 'player',
            side: 'T',
            label: String(index + 1),
            x,
            y,
            rotation: null,
          })),
          phases: [
            {
              id: 'setup',
              name: 'Setup',
              duration: 600,
              notes: 'Default lent, info mid.',
              keyframes: {},
            },
            { id: 'exec', name: 'Exec A', duration: 600, notes: '', keyframes: {} },
          ],
          branches: [],
        },
      },
    });
    strategyId = strategy.id;
  });

  test('lasso, alignement, variante, version nommée', async ({ page }) => {
    await page.goto(`/fr/board/${strategyId}`);
    await expect(
      page
        .getByRole('img', { name: /Tableau tactique/ })
        .locator('canvas')
        .first(),
    ).toBeVisible();

    // Lasso autour des trois joueurs, puis alignement en haut.
    await page.getByRole('button', { name: 'Lasso (L)' }).click();
    await traceBoard(page, [
      [200, 200],
      [820, 200],
      [820, 520],
      [200, 520],
    ]);
    await expect(page.getByRole('button', { name: 'Sélection (V)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: 'Aligner en haut' }).click();

    // Variante depuis « Setup » : un joueur déplacé dans la variante seulement.
    await page.keyboard.press('Escape');
    await page
      .getByRole('button', { name: 'Créer une variante à partir de la phase affichée' })
      .click();
    await expect(page.getByLabel('Ligne')).toHaveValue(/.+/);
    await page.getByRole('button', { name: /^Joueur\s*T 1/ }).click();
    for (let step = 0; step < 4; step += 1) await page.keyboard.press('Shift+ArrowDown');
    await page.getByLabel('Ligne').selectOption({ label: 'Ligne principale' });

    await page.keyboard.press('Control+s');
    await expect(page.getByRole('status')).toHaveText(/Enregistré à/);
    const stored = (await e2eDatabase().strategy.findUniqueOrThrow({ where: { id: strategyId } }))
      .document as unknown as StoredDocument;
    expect(new Set(stored.elements.map((element) => element.y))).toEqual(new Set([300]));
    expect(stored.branches).toHaveLength(1);
    expect(stored.branches[0]).toMatchObject({ fromPhaseId: 'setup' });
    const branchPhase = stored.branches[0]!.phases[0] as unknown as StoredDocument['phases'][0];
    expect(branchPhase.keyframes.p1).toMatchObject({ y: 340 });
    expect(stored.phases[1]!.keyframes.p1).toBeUndefined();

    // Version nommée, liste, comparaison.
    await page.getByRole('button', { name: 'Versions', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Versions' });
    await dialog.getByLabel('Nom de la version').fill('Avant scrim');
    await dialog.getByRole('button', { name: 'Créer', exact: true }).click();
    await expect(dialog.getByRole('status')).toHaveText('Version « Avant scrim » créée.');
    const list = dialog.getByRole('list', { name: 'Versions' });
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await list.getByRole('button', { name: 'Comparer' }).click();
    await expect(list).toContainText('Identique au document actuel.');
    await page.keyboard.press('Escape');
  });

  test('Briefing : étapes au clavier, notes, sortie vers l’éditeur', async ({ page }) => {
    await page.goto(`/fr/briefing/${strategyId}`);
    const notes = page.getByRole('complementary', { name: 'Notes de la phase' });
    await expect(notes).toContainText('Phase 1 / 2');
    await expect(notes).toContainText('Setup');
    await expect(notes).toContainText('Default lent, info mid.');
    await expect(
      page
        .getByRole('img', { name: /Tableau tactique/ })
        .locator('canvas')
        .first(),
    ).toBeVisible();

    await page.keyboard.press('ArrowRight');
    await expect(notes).toContainText('Phase 2 / 2');
    await expect(notes).toContainText('Exec A');
    await expect(notes).toContainText('Aucune note pour cette phase.');
    await page.keyboard.press('Home');
    await expect(notes).toContainText('Phase 1 / 2');

    // Ligne de la variante : phases communes puis propres.
    await page.getByLabel('Ligne').selectOption({ index: 1 });
    await expect(notes).toContainText('Phase 2 / 2');
    await expect(notes).toContainText('Variante');

    await page.getByRole('link', { name: 'Quitter le briefing' }).click();
    await expect(page).toHaveURL(new RegExp(`/fr/board/${strategyId}$`));
  });
});
