# Modèle de données (v0.1.0)

Source de vérité : `packages/database/prisma/schema.prisma`. Tables en `snake_case`, identifiants
`cuid`, dates en UTC, jeu de caractères `utf8mb4`.

| Modèle           | Table              | Rôle                                                             |
| ---------------- | ------------------ | ---------------------------------------------------------------- |
| `User`           | `users`            | Compte identifié par `steamId64` (chaîne unique, 17 chiffres)    |
| `UserPreference` | `user_preferences` | Langue, visibilité du profil, réduction des animations           |
| `Session`        | `sessions`         | Session serveur : **hachage** HMAC du jeton, jamais le jeton     |
| `AuditLog`       | `audit_logs`       | Actions sensibles (acteur nullable : anonymisé à la suppression) |
| `Team`           | `teams`            | Équipe (`slug` unique, nom, tag, description)                    |
| `TeamMember`     | `team_members`     | Appartenance : rôle d'équipe + rôles in-game (JSON)              |

## Points clés

- **SteamID64** : `VARCHAR(20)` (précision > 2^53, jamais en nombre). Validé (`isSteamId64`) :
  17 chiffres, univers public, compte individuel.
- **Rôle de plateforme** (`USER`, `MODERATOR`, `ADMIN`) : défaut `USER`. Aucun compte n'est
  administrateur par défaut ; attribution par CLI uniquement
  ([politique](../security/security-policy.md#administrateurs)).
- **Sessions** : `tokenHash` `CHAR(64)` unique, `expiresAt` (absolu, 30 j), `lastSeenAt` (inactivité
  7 j, mis à jour au plus toutes les 5 min), `revokedAt`. Purge périodique (6 h) et via CLI.
- **Bannissement** : `bannedAt`/`banReason` ; révoque toutes les sessions ; un compte banni ne
  peut plus se connecter. Un administrateur ne peut pas être banni par un autre administrateur
  via l'interface (protection contre la prise de contrôle).
- **Équipes** : unicité `(teamId, userId)`. Rôles hiérarchisés OWNER > MANAGER > COACH >
  ANALYST = IGL > PLAYER > SUBSTITUTE ; rôles in-game indépendants (IGL, ENTRY, AWPER, SUPPORT,
  LURKER, ANCHOR, FLEX). Un propriétaire ne peut pas quitter son équipe (transfert prévu v0.4).
- **Suppression de compte** : refusée tant que l'utilisateur possède une équipe ayant d'autres
  membres ; supprime ses équipes dont il est seul membre ; ses entrées d'audit restent avec un
  acteur `NULL`.
- **JSON sur MariaDB** : `JSON` est un alias de `LONGTEXT` + `CHECK json_valid`. Le contrôle de
  dérive utilise `migrate dev --create-only` (voir `packages/database/scripts/check-migrations.sh`)
  car `migrate diff --from-migrations` signale ces colonnes à tort.

## Migrations

| Migration                                  | Contenu                                                      |
| ------------------------------------------ | ------------------------------------------------------------ |
| `20261217144555_init_users_sessions_teams` | Utilisateurs, préférences, sessions, audit, équipes, membres |

Règles :

- Développement : `npm run db:migrate:dev -- --name <nom>` (jamais `db push`).
- Serveurs : image `migrate` (`prisma migrate deploy`), lancée explicitement par le déploiement,
  après une sauvegarde logique. Jamais au démarrage de l'API.
- Évolution compatible (expand/contract) : une migration doit rester compatible avec la version
  précédente de l'API, car le rollback ne défait pas une migration appliquée.

## Données à venir (non créées)

Stratégies, cartes et callouts (v0.2), timeline/versions (v0.3), invitations et rosters (v0.4),
lineups (v0.5), référentiel économique (v0.6), entraînements et matchs (v0.8), publications
communautaires (v0.9). Les données Leetify (v0.7) **ne seront jamais stockées en base**.
