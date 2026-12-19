import { z } from 'zod';

const booleanFromString = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

/**
 * Variables d'environnement de l'API. Validées au démarrage : une valeur
 * manquante ou invalide arrête le processus avec un message explicite (sans
 * jamais afficher la valeur d'un secret).
 */
const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    /** Adresse d'écoute. 127.0.0.1 par défaut (dev) ; les images Docker fixent 0.0.0.0. */
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),

    /** Origine publique unique (frontend + /api + /collab), ex. https://tactics.example.org */
    PUBLIC_URL: z.url().transform((value) => new URL(value).origin),

    DATABASE_URL: z.string().min(1),
    DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
    REDIS_URL: z
      .string()
      .regex(/^rediss?:\/\//, 'REDIS_URL doit commencer par redis:// ou rediss://'),

    /** Clé HMAC des jetons de session (≥ 32 caractères). La changer révoque toutes les sessions. */
    SESSION_SECRET: z.string().min(32, 'SESSION_SECRET : 32 caractères minimum'),
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    SESSION_IDLE_DAYS: z.coerce.number().int().min(1).max(30).default(7),

    /** Jeton partagé API ↔ service collaboratif (routes /internal, non exposées par Traefik). */
    INTERNAL_API_TOKEN: z.string().min(32, 'INTERNAL_API_TOKEN : 32 caractères minimum'),

    /**
     * Jeton dédié API ↔ service map-extractor (routes /internal/map-extractor).
     * Vide = extraction automatique désactivée (import manuel uniquement).
     */
    MAP_EXTRACTOR_TOKEN: z
      .string()
      .optional()
      .transform((value) => (value ? value : undefined))
      .refine(
        (value) => value === undefined || value.length >= 32,
        'MAP_EXTRACTOR_TOKEN : 32 caractères minimum',
      ),

    /**
     * URL interne du service collaboratif (réseau Docker interne). L'API l'avertit
     * quand des droits changent (révocation immédiate). Vide = revérification
     * périodique seulement (COLLAB_REVALIDATE_SECONDS côté collaboration).
     */
    COLLAB_INTERNAL_URL: z
      .string()
      .optional()
      .transform((value) => (value ? value : undefined))
      .pipe(z.url().optional()),

    /** Clé Steam Web API (optionnelle). Sans clé : profil public steamcommunity.com (pseudo, avatar). */
    STEAM_WEB_API_KEY: z
      .string()
      .optional()
      .transform((value) => (value ? value : undefined)),

    /**
     * Clé de l'API publique Leetify (https://leetify.com/app/developer), côté
     * serveur uniquement. Vide = module Analytics affiché « non configuré ».
     */
    LEETIFY_API_KEY: z
      .string()
      .optional()
      .transform((value) => (value ? value : undefined)),
    /** URL de l'API publique Leetify (https obligatoire en production). */
    LEETIFY_API_BASE_URL: z
      .url()
      .default('https://api-public.cs-prod.leetify.com')
      .transform((value) => value.replace(/\/+$/, '')),
    /** Sous le délai des appels serveur du web (8 s) : une page n'attend jamais Leetify plus longtemps. */
    LEETIFY_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(5000),
    /** Budget d'appels sortants, sous les limites documentées (60/min, 10 000/jour). */
    LEETIFY_RATE_PER_MINUTE: z.coerce.number().int().min(1).max(10_000).default(50),
    LEETIFY_RATE_PER_DAY: z.coerce.number().int().min(1).max(1_000_000).default(9000),
    /** Cache Redis temporaire : 8 h maximum (conditions développeurs Leetify). */
    LEETIFY_CACHE_TTL_SECONDS: z.coerce.number().int().min(60).max(28_800).default(1800),
    LEETIFY_MATCH_CACHE_TTL_SECONDS: z.coerce.number().int().min(60).max(28_800).default(21_600),
    /** Délai minimal entre deux rafraîchissements manuels d'un même utilisateur. */
    LEETIFY_MIN_REFRESH_SECONDS: z.coerce.number().int().min(10).max(3600).default(300),

    /** Jeton Bearer de l'endpoint /api/metrics (supervision Zabbix). Vide = endpoint désactivé. */
    METRICS_TOKEN: z
      .string()
      .optional()
      .transform((value) => (value ? value : undefined))
      .refine(
        (value) => value === undefined || value.length >= 32,
        'METRICS_TOKEN : 32 caractères minimum',
      ),

    /** Documentation OpenAPI interactive (/api/docs). Désactivée par défaut en production. */
    API_DOCS_ENABLED: booleanFromString.optional(),

    /** Proxys de confiance pour X-Forwarded-For (syntaxe proxy-addr). */
    TRUST_PROXY: z.string().default('loopback,linklocal,uniquelocal'),

    RATE_LIMIT_GLOBAL_PER_MINUTE: z.coerce.number().int().min(10).default(300),

    /** Fichiers téléversés (fonds de carte). Volume persistant en production (/data/assets). */
    ASSETS_DIR: z.string().min(1).default('var/assets'),

    APP_VERSION: z.string().default('0.0.0-dev'),
    APP_COMMIT: z.string().optional(),
  })
  .transform((env) => ({
    ...env,
    API_DOCS_ENABLED: env.API_DOCS_ENABLED ?? env.NODE_ENV !== 'production',
    COOKIE_SECURE: env.PUBLIC_URL.startsWith('https://'),
  }));

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(racine)'} : ${issue.message}`)
      .join('\n');
    throw new Error(`Configuration invalide :\n${problems}`);
  }
  if (parsed.data.NODE_ENV === 'production' && !parsed.data.COOKIE_SECURE) {
    throw new Error('Configuration invalide : PUBLIC_URL doit être en https:// en production.');
  }
  if (
    parsed.data.NODE_ENV === 'production' &&
    !parsed.data.LEETIFY_API_BASE_URL.startsWith('https://')
  ) {
    throw new Error(
      'Configuration invalide : LEETIFY_API_BASE_URL doit être en https:// en production.',
    );
  }
  // Droits séparés (ADR 0012) : le jeton de l'extracteur n'ouvre pas les routes
  // du service collaboratif, et inversement.
  if (parsed.data.MAP_EXTRACTOR_TOKEN === parsed.data.INTERNAL_API_TOKEN) {
    throw new Error(
      'Configuration invalide : MAP_EXTRACTOR_TOKEN doit être différent de INTERNAL_API_TOKEN.',
    );
  }
  return parsed.data;
}
