import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4100),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  PUBLIC_URL: z.url().transform((value) => new URL(value).origin),
  /** URL interne de l'API (réseau Docker interne). */
  API_INTERNAL_URL: z.url().default('http://127.0.0.1:4000'),
  INTERNAL_API_TOKEN: z.string().min(32, 'INTERNAL_API_TOKEN : 32 caractères minimum'),
  COLLAB_PATH: z
    .string()
    .regex(/^\/[a-z0-9/-]*$/)
    .default('/collab'),
  COLLAB_MAX_CONNECTIONS: z.coerce.number().int().min(1).max(100_000).default(500),
  COLLAB_MAX_MESSAGE_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .max(16 * 1024 * 1024)
    .default(256 * 1024),
  /** Connexions simultanées sur un même document. */
  COLLAB_MAX_CONNECTIONS_PER_DOCUMENT: z.coerce.number().int().min(1).max(1000).default(50),
  /** Enregistrement : après une pause (ms), et au plus tard après (ms) d'édition continue. */
  COLLAB_STORE_DEBOUNCE_MS: z.coerce.number().int().min(100).max(60_000).default(2000),
  COLLAB_STORE_MAX_DEBOUNCE_MS: z.coerce.number().int().min(1000).max(300_000).default(10_000),
  /** Revérification des droits de chaque connexion auprès de l'API (s). */
  COLLAB_REVALIDATE_SECONDS: z.coerce.number().int().min(5).max(600).default(30),
  /** Taille maximale de l'état Yjs d'un document (octets) ; au-delà, compaction forcée. */
  COLLAB_MAX_DOCUMENT_BYTES: z.coerce
    .number()
    .int()
    .min(64 * 1024)
    .max(4 * 1024 * 1024)
    .default(2 * 1024 * 1024),
  /** Compaction à la fermeture du document au-delà de cette taille (octets). */
  COLLAB_COMPACT_BYTES: z.coerce
    .number()
    .int()
    .min(16 * 1024)
    .max(4 * 1024 * 1024)
    .default(512 * 1024),
  APP_VERSION: z.string().default('0.0.0-dev'),
});

export type CollabEnv = z.infer<typeof envSchema>;

export function loadCollabEnv(source: NodeJS.ProcessEnv = process.env): CollabEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')} : ${issue.message}`)
      .join('\n');
    throw new Error(`Configuration invalide :\n${problems}`);
  }
  return parsed.data;
}
