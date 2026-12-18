# Modèle de données (v0.2.0)

Source de vérité : `packages/database/prisma/schema.prisma`. Tables en `snake_case`, identifiants
`cuid`, dates en UTC, jeu de caractères `utf8mb4`.

| Modèle             | Table                 | Rôle                                                                 |
| ------------------ | --------------------- | -------------------------------------------------------------------- |
| `User`             | `users`               | Compte identifié par `steamId64` (chaîne unique, 17 chiffres)        |
| `UserPreference`   | `user_preferences`    | Langue, visibilité du profil, réduction des animations               |
| `Session`          | `sessions`            | Session serveur : **hachage** HMAC du jeton, jamais le jeton         |
| `AuditLog`         | `audit_logs`          | Actions sensibles (acteur nullable : anonymisé à la suppression)     |
| `Team`             | `teams`               | Équipe (`slug` unique, nom, tag, description)                        |
| `TeamMember`       | `team_members`        | Appartenance : rôle d'équipe + rôles in-game (JSON)                  |
| `GameMap`          | `game_maps`           | Carte réelle importée : radar, provenance, calibration, callouts     |
| `Strategy`         | `strategies`          | Stratégie d'équipe ou personnelle : métadonnées + document JSON      |
| `StrategyVersion`  | `strategy_versions`   | Version nommée d'une stratégie : copie du document (0.3.0)           |
| `MapExtractionJob` | `map_extraction_jobs` | Extraction des radars depuis le jeu : état, étape, résultats (0.2.1) |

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

- **Cartes** (`game_maps`) : `slug` = nom technique du jeu (`de_mirage`), unique. Radar :
  `backgroundKey` (`sha256.ext` dans le volume `assets`), type, dimensions, taille. Provenance :
  `sourcePath`, `gameBuild`, `extractedAt`. Calibration facultative `overviewPosX/PosY/Scale`.
  `callouts` JSON (≤ 200, libellés FR/EN, coordonnées 1024²). Une carte n'est proposée aux
  utilisateurs qu'**active**, et ne peut être activée qu'avec un radar. Les cartes fictives
  (`packages/cs2-data`) ne sont pas en base.
- **Extractions** (`map_extraction_jobs`, [ADR 0012](../adr/0012-map-extraction-service.md)) :
  statut (`QUEUED`, `RUNNING`, `SUCCEEDED`, `FAILED`, `CANCELLED`), demandeur (`NULL` si le compte
  est supprimé), option `activateNew`, demande d'annulation, étape et progression, build et
  manifeste Steam, octets téléchargés, `results` JSON (carte, nom, `created`/`updated`/`unchanged`),
  `skipped` JSON (élément, raison), erreur courte, dates de début, de dernier signal et de fin.
  Aucune donnée de joueur. L'administration n'affiche que les 10 dernières.
- **Stratégies** (`strategies`) : soit `teamId` (stratégie d'équipe), soit `ownerId` (personnelle,
  privée) ; supprimées avec l'équipe ou le compte. `authorId`/`updatedById` passent à `NULL` si
  l'auteur supprime son compte. `mapSlug` (carte intégrée ou `game_maps.slug`, sans clé étrangère :
  une carte utilisée ne peut pas être supprimée par l'API), `side` (`T`/`CT`), `status`
  (`DRAFT`/`PUBLISHED`), `tags` JSON (≤ 8), `document` JSON validé par
  `@pika-tactics/tactical-engine` à l'écriture et à la lecture (v2 avec phases depuis la v0.3,
  un document v1 est converti, [ADR 0013](../adr/0013-timeline-phases-and-keyframes.md)), `revision` (concurrence
  optimiste, [ADR 0011](../adr/0011-tactical-documents-and-map-assets.md)). Index par
  équipe/propriétaire et date de modification. Variantes et étages (0.3.0) : champs facultatifs
  du même document v2.
- **Versions** (`strategy_versions`) : copie côté serveur du document enregistré, `number` unique
  par stratégie, `name`, `title` au moment de la copie, `automatic` (sauvegarde avant
  restauration), `createdById` (`NULL` si le compte est supprimé). Supprimées avec la stratégie ;
  50 au plus par stratégie ([ADR 0014](../adr/0014-strategy-versions.md)). Export personnel :
  métadonnées seulement.
- **Étage inférieur des cartes** : colonnes `lower_*` de `game_maps` (fichier, type, dimensions,
  taille, provenance), remplies par l'extraction (0.3.0) ; un fichier n'est supprimé que s'il
  n'est plus référencé ni comme radar ni comme étage.

## Migrations

| Migration                                  | Contenu                                                      |
| ------------------------------------------ | ------------------------------------------------------------ |
| `20261217144555_init_users_sessions_teams` | Utilisateurs, préférences, sessions, audit, équipes, membres |
| `20261217192454_tactical_board`            | Cartes importées (`game_maps`), stratégies (`strategies`)    |
| `20261217212827_map_extraction_jobs`       | Extractions des radars (`map_extraction_jobs`), 0.2.1        |
| `20261218133715_strategy_versions`         | Versions nommées (`strategy_versions`), 0.3.0                |
| `20261218134407_map_lower_level`           | Étage inférieur des cartes (`game_maps.lower_*`), 0.3.0      |

Règles :

- Développement : `npm run db:migrate:dev -- --name <nom>` (jamais `db push`).
- Serveurs : image `migrate` (`prisma migrate deploy`), lancée explicitement par le déploiement,
  après une sauvegarde logique. Jamais au démarrage de l'API.
- Évolution compatible (expand/contract) : une migration doit rester compatible avec la version
  précédente de l'API, car le rollback ne défait pas une migration appliquée.

## Données à venir (non créées)

Invitations et rosters (v0.4),
lineups (v0.5), référentiel économique (v0.6), entraînements et matchs (v0.8), publications
communautaires (v0.9). Les données Leetify (v0.7) **ne seront jamais stockées en base**.
