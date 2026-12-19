import { existsSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * E2E contre une pile réellement démarrée (web + api + MariaDB + Redis).
 * L'URL doit être PUBLIC_URL : l'API refuse les mutations d'une autre origine.
 * La base doit être une base locale de dev/test (vérifié par la fixture).
 */
const envFile = path.resolve(import.meta.dirname, '../../.env');
if (!process.env.CI && existsSync(envFile)) process.loadEnvFile(envFile);

const baseURL = process.env.E2E_BASE_URL ?? process.env.PUBLIC_URL ?? 'http://localhost:3000';

export default defineConfig({
  testDir: '.',
  outputDir: '../../test-results/e2e',
  // API Leetify simulée (données fictives) : voir support/leetify-mock.ts.
  globalSetup: './support/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: '../../playwright-report' }]]
    : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'fr-FR',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, grep: /@responsive/ },
  ],
});
