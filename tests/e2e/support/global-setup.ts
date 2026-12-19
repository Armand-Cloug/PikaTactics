import { startLeetifyMock } from './leetify-mock';

/**
 * Démarre l'API Leetify simulée pendant la suite E2E. L'API Pika Tactics doit
 * être lancée avec LEETIFY_API_BASE_URL=http://127.0.0.1:4555 et la clé
 * fictive LEETIFY_API_KEY=e2e-leetify-key-fictive (voir docs/testing).
 */
export default async function globalSetup() {
  const server = await startLeetifyMock();
  return async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
}
