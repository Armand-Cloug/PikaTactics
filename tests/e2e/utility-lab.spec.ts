import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { testScreenshotPng } from './support/png';
import { closeE2eDatabase, e2eDatabase, seedSession } from './support/sessions';

const AUTHOR = { steamId64: '76561198900000031', name: 'E2E Utility' };
const MAP_LABEL = 'Terrain d’entraînement (fictif)';
const CSRF = { 'x-pika-csrf': '1' };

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

/** Clic sur le radar de la lineup, en coordonnées 0–1024. */
async function clickRadar(page: Page, x: number, y: number) {
  const radar = page.getByRole('img', { name: 'Lancer → Impact' });
  const box = await radar.boundingBox();
  if (!box) throw new Error('radar introuvable');
  await page.mouse.click(box.x + (x / 1024) * box.width, box.y + (y / 1024) * box.height);
}

test.beforeAll(async () => {
  // Suppression de l'utilisateur : lineups, stratégies et playbooks personnels en cascade.
  await e2eDatabase().user.deleteMany({ where: { steamId64: AUTHOR.steamId64 } });
});

test.afterAll(async () => {
  await closeE2eDatabase();
});

test.describe('Utility Lab', () => {
  test('créer une lineup, captures, vérification, bibliothèque, board, briefing, playbook', async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    test.setTimeout(120_000);
    const session = await seedSession(AUTHOR);
    await signIn(context, baseURL!, session.token);

    // Bibliothèque vide puis création.
    await page.goto('/fr/utility');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bibliothèque de lineups');
    await page.getByRole('link', { name: 'Nouvelle lineup' }).first().click();
    await expect(page).toHaveURL(/\/fr\/utility\/new/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nouvelle lineup');

    await page.getByLabel('Carte').selectOption({ label: MAP_LABEL });
    await page.getByLabel('Titre').fill('E2E Smoke fenêtre');
    await page.getByLabel('Camp').selectOption('T');
    // Placement sur le radar : lancer, puis impact.
    await expect(page.getByText('Cliquez sur le radar à l’endroit du lancer.')).toBeVisible();
    await clickRadar(page, 500, 860);
    await expect(page.getByText('Cliquez sur le radar à l’endroit de l’impact.')).toBeVisible();
    await clickRadar(page, 300, 420);
    const landing = page.getByRole('group', { name: 'Impact' });
    await expect(landing.getByLabel('X')).toHaveValue(/^(29[0-9]|30[0-9]|310)(\.\d)?$/);
    await page.getByLabel('Déplacement').selectOption('JUMP');
    await page.getByLabel('Position de départ').fill('Coin de la caisse, spawn T');
    await page.getByLabel('Repère de visée').fill('Réticule sur le coin gauche de l’antenne');
    await page.getByLabel('Tags').fill('fenêtre, exec');
    await page.getByLabel('Lien vidéo (facultatif)').fill('https://www.youtube.com/watch?v=e2e');
    if (process.env.E2E_VISUAL) {
      await page.screenshot({ path: testInfo.outputPath('lineup-form.png'), fullPage: true });
    }
    await page.getByRole('button', { name: 'Créer la lineup' }).click();

    await expect(page).toHaveURL(/\/fr\/utility\/[a-z0-9]+\?created=1$/, { timeout: 30_000 });
    const lineupId = new URL(page.url()).pathname.split('/').pop()!;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E Smoke fenêtre');
    await expect(page.getByText('Lineup créée.')).toBeVisible();
    await expect(page.getByText('Déclarative').first()).toBeVisible();
    await expect(page.getByText('En sautant (jump throw)')).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Lien externe : www.youtube.com' }),
    ).toHaveAttribute('rel', 'noopener noreferrer nofollow ugc');

    // Capture : envoyée, métadonnées retirées côté serveur, servie en image.
    await page.getByLabel('Ajouter une capture').setInputFiles({
      name: 'position.png',
      mimeType: 'image/png',
      buffer: testScreenshotPng(640, 360, { Author: 'E2E secret' }),
    });
    await expect(page.getByRole('button', { name: 'Agrandir la capture 1' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Captures · 1/6' })).toBeVisible();
    const media = await page.request.get(
      (await page
        .getByRole('button', { name: 'Agrandir la capture 1' })
        .locator('img')
        .getAttribute('src'))!,
    );
    expect(media.status()).toBe(200);
    expect(media.headers()['content-type']).toBe('image/png');
    expect(media.headers()['content-security-policy']).toContain('sandbox');
    expect((await media.body()).includes(Buffer.from('E2E secret'))).toBe(false);

    // Vérification, favori, publication.
    await page.getByRole('button', { name: 'Testée en jeu' }).click();
    await expect(page.getByText(/Testée en jeu le .* par E2E Utility/)).toBeVisible();
    await page.getByRole('button', { name: 'Ajouter aux favoris' }).click();
    await expect(page.getByRole('button', { name: 'Retirer des favoris' })).toBeVisible();
    await page.getByRole('button', { name: 'Publier', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Repasser en brouillon' })).toBeVisible();
    if (process.env.E2E_VISUAL) {
      await page.screenshot({ path: testInfo.outputPath('lineup-detail.png'), fullPage: true });
    }

    // Bibliothèque : recherche (sans accents) et filtres.
    await page.goto('/fr/utility');
    await expect(page.getByText('1 lineup', { exact: true })).toBeVisible();
    const search = page.getByRole('searchbox', {
      name: 'Rechercher (titre, position, visée, tag)',
    });
    await search.fill('fenetre antenne');
    await expect(page.getByRole('link', { name: /E2E Smoke fenêtre/ })).toBeVisible();
    await search.fill('introuvable');
    await expect(page.getByText('Aucune lineup ne correspond aux filtres.')).toBeVisible();
    await search.fill('');
    await page.getByLabel('Grenade').selectOption('FLASH');
    await expect(page.getByText('Aucune lineup ne correspond aux filtres.')).toBeVisible();
    await page.getByLabel('Grenade').selectOption('');
    await page.getByRole('button', { name: 'Favoris' }).click();
    await expect(page.getByRole('link', { name: /E2E Smoke fenêtre/ })).toBeVisible();
    if (process.env.E2E_VISUAL) {
      await page.screenshot({ path: testInfo.outputPath('lineup-library.png'), fullPage: true });
    }

    // Tactical Board : insertion d'une grenade liée à la lineup.
    await page.goto('/fr/board');
    await page.getByRole('button', { name: 'Nouvelle stratégie' }).first().click();
    const create = page.getByRole('dialog');
    await create.getByLabel('Titre').fill('E2E Exec utilitaire');
    await create.getByLabel('Carte').selectOption({ label: MAP_LABEL });
    await create.getByRole('button', { name: 'Créer et ouvrir' }).click();
    await expect(page).toHaveURL(/\/fr\/board\/[a-z0-9]+$/, { timeout: 30_000 });
    const strategyId = page.url().split('/').pop()!;
    await page.getByRole('button', { name: 'Lineups' }).click();
    const picker = page.getByRole('dialog', { name: 'Insérer une lineup' });
    await picker.getByRole('button', { name: 'Insérer' }).click();
    await expect(page.getByRole('heading', { name: /^Éléments/ })).toHaveText('Éléments (1/600)');
    await expect(page.getByRole('link', { name: 'E2E Smoke fenêtre' })).toBeVisible();
    await page.keyboard.press('Control+s');
    await expect(page.getByRole('status')).toHaveText(/Enregistré à/, { timeout: 20_000 });

    // La fiche liste la stratégie qui l'utilise.
    await page.goto(`/fr/utility/${lineupId}`);
    await expect(page.getByRole('link', { name: 'E2E Exec utilitaire' })).toBeVisible();

    // Briefing : lineups de la phase, consultation rapide.
    await page.goto(`/fr/briefing/${strategyId}`);
    const phaseLineups = page.getByRole('region', { name: 'Lineups de la phase' });
    await phaseLineups.getByRole('button', { name: /E2E Smoke fenêtre/ }).click();
    const quick = page.getByRole('dialog', { name: 'E2E Smoke fenêtre' });
    await expect(quick.getByText('Réticule sur le coin gauche de l’antenne')).toBeVisible();
    await expect(quick.getByRole('link', { name: 'Ouvrir la fiche' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Playbook : ajout depuis la fiche, affichage dans le playbook.
    const created = await page.request.post('/api/v1/users/me/playbooks', {
      headers: CSRF,
      data: { name: 'E2E Prépa utilitaires' },
    });
    expect(created.status()).toBe(201);
    const playbook = (await created.json()) as { id: string };
    await page.goto(`/fr/utility/${lineupId}`);
    await page.getByRole('button', { name: 'Ajouter à un playbook' }).click();
    const add = page.getByRole('dialog', { name: 'Ajouter à un playbook' });
    await add.getByLabel('Note (facultative)').fill('Avant l’exec');
    await add.getByRole('button', { name: 'Ajouter' }).click();
    await expect(add.getByText('Ajoutée à « E2E Prépa utilitaires ».')).toBeVisible();
    await page.goto(`/fr/playbook/${playbook.id}`);
    const section = page.getByRole('region', { name: 'Lineups' });
    await expect(section.getByRole('link', { name: 'E2E Smoke fenêtre' })).toBeVisible();
    await expect(section.getByLabel('Note pour E2E Smoke fenêtre')).toHaveValue('Avant l’exec');

    // Duplication : copie en brouillon, déclarative, captures comprises.
    await page.goto(`/fr/utility/${lineupId}`);
    await page.getByRole('button', { name: 'Dupliquer' }).click();
    const duplicate = page.getByRole('dialog', { name: 'Dupliquer la lineup' });
    await duplicate.getByRole('button', { name: 'Dupliquer' }).click();
    await page.waitForURL(
      (url) => /^\/fr\/utility\/[a-z0-9]+$/.test(url.pathname) && !url.pathname.endsWith(lineupId),
      { timeout: 30_000 },
    );
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E Smoke fenêtre (copie)');
    await expect(page.getByText('Brouillon', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Captures · 1/6' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'E2E Smoke fenêtre', exact: true })).toBeVisible();
  });
});
