import { defineConfig } from 'vitest/config';

/**
 * Tests d'intégration : API réelle (Fastify inject) + MariaDB + Redis.
 * Base dédiée (pika_tactics_test) et base Redis n°1 : jamais la base de dev.
 *   docker compose -f docker-compose.dev.yml up -d --wait db redis
 *   npm run test:integration
 */
export default defineConfig({
  test: {
    include: ['tests/integration/**/*.test.ts'],
    globalSetup: ['tests/integration/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
