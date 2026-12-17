import { defineConfig } from 'prisma/config';

/**
 * Configuration du CLI Prisma (generate, migrate).
 * `generate` n'a pas besoin d'une base : une URL factice suffit pour le build.
 * `migrate` exige une vraie DATABASE_URL (jamais de valeur par défaut silencieuse
 * pour une base réelle : la valeur factice pointe sur un port local fermé).
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? 'mysql://generate-only:unused@127.0.0.1:1/unused',
    // Base jetable (vidée par Prisma) pour `migrate dev` et la détection de
    // dérive `migrate diff --from-migrations`. Jamais une base contenant des données.
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
