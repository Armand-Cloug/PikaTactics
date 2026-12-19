import { createHmac, randomBytes } from 'node:crypto';
import { createDatabaseClient, type Database } from '@pika-tactics/database';

/**
 * Fixture E2E : crée directement en base un utilisateur et une session valide.
 * Aucun contournement n'existe dans l'application : le test écrit en base de
 * test exactement ce que le callback Steam écrirait, avec le même secret.
 * Ne jamais pointer DATABASE_URL vers une base partagée ou de production.
 */
export interface SeededSession {
  userId: string;
  steamId64: string;
  token: string;
}

let client: Database | null = null;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} doit être défini pour les tests E2E`);
  return value;
}

export function e2eDatabase(): Database {
  const url = requireEnv('DATABASE_URL');
  if (
    !/\/pika_tactics(_test|_e2e)?(\?|$)/.test(url) ||
    /@(?!127\.0\.0\.1|localhost|db\b)/.test(url)
  ) {
    throw new Error(
      'DATABASE_URL E2E refusée : base locale de développement ou de test uniquement',
    );
  }
  client ??= createDatabaseClient({ url, connectionLimit: 2 });
  return client;
}

export async function seedSession(options: {
  steamId64: string;
  name: string;
  role?: 'USER' | 'MODERATOR' | 'ADMIN';
  locale?: 'fr' | 'en';
  /** Ancienneté du compte (notes et commentaires exigent 24 h). */
  createdAt?: Date;
}): Promise<SeededSession> {
  const db = e2eDatabase();
  const user = await db.user.upsert({
    where: { steamId64: options.steamId64 },
    create: {
      steamId64: options.steamId64,
      personaName: options.name,
      platformRole: options.role ?? 'USER',
      lastLoginAt: new Date(),
      preference: { create: { locale: options.locale ?? 'fr' } },
      ...(options.createdAt ? { createdAt: options.createdAt } : {}),
    },
    update: {
      personaName: options.name,
      platformRole: options.role ?? 'USER',
      ...(options.createdAt ? { createdAt: options.createdAt } : {}),
      bannedAt: null,
      banReason: null,
    },
  });
  const token = randomBytes(32).toString('base64url');
  const tokenHash = createHmac('sha256', requireEnv('SESSION_SECRET')).update(token).digest('hex');
  await db.session.create({
    data: {
      userId: user.id,
      tokenHash,
      userAgent: 'Playwright E2E',
      expiresAt: new Date(Date.now() + 2 * 3600_000),
    },
  });
  return { userId: user.id, steamId64: user.steamId64, token };
}

export async function closeE2eDatabase(): Promise<void> {
  await client?.$disconnect();
  client = null;
}
