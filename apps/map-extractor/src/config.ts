import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** URL interne de l'API (réseau Docker interne « app »). */
  API_INTERNAL_URL: z.url().default('http://127.0.0.1:4000'),
  /** Jeton dédié des routes /internal/map-extractor (identique côté API). */
  MAP_EXTRACTOR_TOKEN: z.string().min(32, 'MAP_EXTRACTOR_TOKEN : 32 caractères minimum'),
  /** Binaire Source2Viewer-CLI (décodage des textures du jeu). */
  S2V_CLI_PATH: z.string().min(1).default('/opt/source2viewer/Source2Viewer-CLI'),
  /** Répertoire de travail temporaire (tmpfs en production). */
  WORK_DIR: z.string().min(1).default('/tmp'),
  /** Fichier touché à chaque cycle : contrôle de santé Docker. */
  HEALTH_FILE: z.string().min(1).default('/tmp/map-extractor.alive'),
  POLL_INTERVAL_MS: z.coerce.number().int().min(1000).max(300_000).default(5000),
  APP_VERSION: z.string().default('0.0.0-dev'),
});

export type ExtractorEnv = z.infer<typeof envSchema>;

export function loadExtractorEnv(source: NodeJS.ProcessEnv = process.env): ExtractorEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')} : ${issue.message}`)
      .join('\n');
    throw new Error(`Configuration invalide :\n${problems}`);
  }
  return parsed.data;
}
