import { expect, test } from '@playwright/test';

test.describe('pages publiques', () => {
  test('la racine redirige vers une langue et affiche l’accueil @responsive', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/fr$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Préparez vos rounds');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  });

  test('changement de langue FR → EN', async ({ page }) => {
    await page.goto('/fr');
    await page.getByRole('button', { name: 'Changer de langue' }).click();
    await page.getByRole('menuitem', { name: 'English' }).click();
    await expect(page).toHaveURL(/\/en$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Prepare your rounds');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('la connexion passe uniquement par Steam OpenID', async ({ page }) => {
    await page.goto('/fr/login');
    const button = page.getByRole('link', { name: 'Se connecter avec Steam' });
    await expect(button).toHaveAttribute(
      'href',
      '/api/v1/auth/steam/login?returnTo=%2Ffr%2Fdashboard',
    );
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
  });

  test('les codes d’erreur de connexion sont affichés', async ({ page }) => {
    // Hors de <main> : l'annonceur de route de Next (role="alert", vide).
    const alerts = page.getByRole('main').getByRole('alert');
    await page.goto('/en/login?error=banned');
    await expect(alerts).toContainText('suspended');
    await page.goto('/en/login?error=<script>');
    await expect(alerts).toHaveCount(0);
  });

  test('un espace protégé redirige vers la connexion', async ({ page }) => {
    await page.goto('/fr/dashboard');
    await expect(page).toHaveURL(/\/fr\/login$/);
  });

  test('page inconnue → 404 traduite', async ({ page }) => {
    const response = await page.goto('/en/does-not-exist');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  });

  test('en-têtes de sécurité et CSP à nonce', async ({ request }) => {
    const response = await request.get('/fr');
    const csp = response.headers()['content-security-policy'] ?? '';
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(response.headers()['x-content-type-options']).toBe('nosniff');
    expect(response.headers()['x-powered-by']).toBeUndefined();
  });
});
