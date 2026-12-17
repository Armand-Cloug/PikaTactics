/**
 * Génère docs/api/openapi.json à partir des schémas Zod des routes, sans
 * base ni Redis réels (dépendances factices, aucune connexion ouverte).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import type { Database } from '@pika-tactics/database';
import type { Redis } from 'ioredis';
import { buildApp } from './app';
import { loadEnv } from './config/env';

// Version du dépôt (fichier VERSION) : sortie identique en local et en CI.
const version = readFileSync(new URL('../../../VERSION', import.meta.url), 'utf8').trim();
const env = loadEnv({
  NODE_ENV: 'development',
  PUBLIC_URL: 'https://pika-tactics.example',
  DATABASE_URL: 'mysql://openapi:unused@127.0.0.1:1/unused',
  REDIS_URL: 'redis://127.0.0.1:1',
  SESSION_SECRET: 'openapi-generation-only-secret-0123456789',
  INTERNAL_API_TOKEN: 'openapi-generation-only-token-0123456789',
  API_DOCS_ENABLED: 'true',
  LOG_LEVEL: 'silent',
  APP_VERSION: version,
});
// Stub minimal : le store Redis du rate-limit déclare un script au démarrage.
const redisStub = { defineCommand: () => undefined } as unknown as Redis;
const app = await buildApp({ env, db: {} as Database, redis: redisStub });
await app.ready();
const target = new URL('../../../docs/api/openapi.json', import.meta.url);
writeFileSync(target, `${JSON.stringify(app.swagger(), null, 2)}\n`);
await app.close();
console.warn(`OpenAPI écrit dans ${target.pathname}`);
