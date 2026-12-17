/**
 * Seed de développement — volontairement minimal.
 *
 * Aucun compte administrateur, aucun utilisateur fictif présenté comme réel :
 * les comptes proviennent uniquement de connexions Steam. L'attribution
 * initiale d'un administrateur passe par la commande dédiée de l'API
 * (voir docs/security/security-policy.md, « Administrateurs initiaux »).
 */
import { createDatabaseClient } from '../src/client';

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL requis pour le seed');
  const db = createDatabaseClient({ url, connectionLimit: 1 });
  try {
    const users = await db.user.count();
    console.warn(`[seed] base accessible — ${users} utilisateur(s). Aucune donnée insérée.`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('[seed] échec', error);
  process.exitCode = 1;
});
