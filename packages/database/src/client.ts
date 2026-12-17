import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from './generated/prisma/client';

export interface DatabaseOptions {
  /** URL mysql://… ou mariadb://… ; jamais journalisée. */
  url: string;
  /** Taille du pool de connexions (défaut 10). */
  connectionLimit?: number;
}

/**
 * Crée un client Prisma relié à MariaDB via l'adaptateur officiel.
 * Chaque service crée **un seul** client au démarrage et le ferme à l'arrêt.
 */
export function createDatabaseClient(options: DatabaseOptions): PrismaClient {
  const url = new URL(options.url);
  if (url.protocol !== 'mysql:' && url.protocol !== 'mariadb:') {
    throw new Error('DATABASE_URL doit utiliser le protocole mysql:// ou mariadb://');
  }
  const adapter = new PrismaMariaDb({
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ''),
    connectionLimit: options.connectionLimit ?? 10,
    // Toutes les dates sont manipulées en UTC.
    timezone: 'Z',
  });
  return new PrismaClient({ adapter });
}

export type Database = PrismaClient;
