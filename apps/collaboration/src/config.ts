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
