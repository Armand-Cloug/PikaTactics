/**
 * Commandes d'exploitation, exécutées par un opérateur ayant accès au serveur :
 *
 *   node dist/cli.js grant-role <steamId64> <ADMIN|MODERATOR|USER>
 *   node dist/cli.js list-admins
 *   node dist/cli.js purge-sessions
 *   node dist/cli.js purge-media [--dry-run]
 *
 * C'est l'unique procédure d'attribution initiale d'un administrateur :
 * aucun compte n'est administrateur par défaut, aucun mot de passe n'existe.
 * L'utilisateur doit s'être connecté une première fois via Steam.
 */
import { createDatabaseClient, type PlatformRole } from '@pika-tactics/database';
import { PLATFORM_ROLES } from '@pika-tactics/types';
import { isSteamId64 } from '@pika-tactics/validation';
import { writeAudit } from './lib/audit';
import { lineupMediaStore } from './modules/lineups/lineups.service';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const url = process.env.DATABASE_URL ?? fail('DATABASE_URL requis');
  const db = createDatabaseClient({ url, connectionLimit: 1 });
  try {
    switch (command) {
      case 'grant-role': {
        const [steamId64, role] = args;
        if (!steamId64 || !isSteamId64(steamId64)) fail('SteamID64 invalide');
        if (!role || !(PLATFORM_ROLES as readonly string[]).includes(role)) {
          fail(`Rôle invalide (${PLATFORM_ROLES.join(', ')})`);
        }
        const user = await db.user.findUnique({ where: { steamId64 } });
        if (!user)
          fail(
            'Aucun compte pour ce SteamID64 : l’utilisateur doit se connecter une première fois.',
          );
        if (user.bannedAt) fail('Compte banni : lever le bannissement avant toute attribution.');
        await db.$transaction(async (tx) => {
          await tx.user.update({
            where: { id: user.id },
            data: { platformRole: role as PlatformRole },
          });
          await writeAudit(tx, {
            actorId: null,
            action: 'admin.role.bootstrap',
            targetType: 'user',
            targetId: user.id,
            metadata: { from: user.platformRole, to: role, via: 'cli' },
          });
        });
        console.warn(`Rôle ${role} attribué au compte ${steamId64}.`);
        break;
      }
      case 'list-admins': {
        const users = await db.user.findMany({
          where: { platformRole: { in: ['ADMIN', 'MODERATOR'] } },
          select: { steamId64: true, platformRole: true, displayName: true, personaName: true },
        });
        for (const user of users) {
          console.warn(
            `${user.platformRole}\t${user.steamId64}\t${user.displayName ?? user.personaName ?? ''}`,
          );
        }
        break;
      }
      case 'purge-sessions': {
        const result = await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
        console.warn(`${result.count} session(s) expirée(s) supprimée(s).`);
        break;
      }
      case 'purge-media': {
        // Captures de lineups présentes sur le disque sans ligne en base (par
        // exemple après une coupure entre l'écriture du fichier et la base).
        // Seuls les fichiers de plus d'une heure sont concernés.
        const dryRun = args.includes('--dry-run');
        const store = lineupMediaStore(process.env.ASSETS_DIR ?? 'var/assets');
        const threshold = Date.now() - 60 * 60 * 1000;
        let removed = 0;
        for await (const file of store.keys()) {
          if (file.modifiedAt.getTime() > threshold) continue;
          const used = await db.lineupMedia.count({ where: { key: file.key } });
          if (used > 0) continue;
          removed += 1;
          if (!dryRun) await store.remove(file.key);
        }
        console.warn(
          `${removed} capture(s) orpheline(s) ${dryRun ? 'à supprimer (simulation)' : 'supprimée(s)'}.`,
        );
        break;
      }
      default:
        fail(
          'Commandes : grant-role <steamId64> <rôle> | list-admins | purge-sessions | purge-media [--dry-run]',
        );
    }
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
