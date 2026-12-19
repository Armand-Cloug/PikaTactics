# Modèle de données (v0.9.0)

Source de vérité : `packages/database/prisma/schema.prisma`. Tables en `snake_case`, identifiants
`cuid`, dates en UTC, jeu de caractères `utf8mb4`.

| Modèle                 | Table                    | Rôle                                                                        |
| ---------------------- | ------------------------ | --------------------------------------------------------------------------- |
| `User`                 | `users`                  | Compte identifié par `steamId64` (chaîne unique, 17 chiffres)               |
| `UserPreference`       | `user_preferences`       | Langue, fuseau, visibilité, animations, partage Leetify                     |
| `Session`              | `sessions`               | Session serveur : **hachage** HMAC du jeton, jamais le jeton                |
| `AuditLog`             | `audit_logs`             | Actions sensibles (acteur nullable : anonymisé à la suppression)            |
| `Team`                 | `teams`                  | Équipe (`slug` unique, nom, tag, description)                               |
| `TeamMember`           | `team_members`           | Appartenance : rôle d'équipe + rôles in-game (JSON)                         |
| `GameMap`              | `game_maps`              | Carte réelle importée : radar, provenance, calibration, callouts            |
| `Strategy`             | `strategies`             | Stratégie d'équipe ou personnelle : métadonnées + document JSON             |
| `StrategyVersion`      | `strategy_versions`      | Version nommée d'une stratégie : copie du document (0.3.0)                  |
| `MapExtractionJob`     | `map_extraction_jobs`    | Extraction des radars depuis le jeu : état, étape, résultats (0.2.1)        |
| `TeamInvitation`       | `team_invitations`       | Lien d'invitation : **empreinte** du jeton, rôle, bornes (0.4)              |
| `Roster`               | `rosters`                | Lineup nommé d'une équipe (0.4)                                             |
| `RosterMember`         | `roster_members`         | Place d'un membre dans un roster : titulaire, remplaçant, staff             |
| `Playbook`             | `playbooks`              | Sélection ordonnée de stratégies d'un espace (0.4)                          |
| `PlaybookItem`         | `playbook_items`         | Stratégie d'un playbook : position et note                                  |
| `StrategyCollabState`  | `strategy_collab_states` | État Yjs persisté de la session collaborative (0.4.0)                       |
| `StrategyComment`      | `strategy_comments`      | Commentaire d'une stratégie : phase, élément, réponse (0.4.0)               |
| `Lineup`               | `lineups`                | Lineup de grenade d'un espace : geste, positions, vérification (0.5)        |
| `LineupMedia`          | `lineup_media`           | Capture d'une lineup : clé de stockage, type réel, dimensions (0.5)         |
| `LineupFavorite`       | `lineup_favorites`       | Favori d'un utilisateur (0.5)                                               |
| `PlaybookLineup`       | `playbook_lineups`       | Lineup d'un playbook : position et note (0.5)                               |
| `StrategyLineup`       | `strategy_lineups`       | Lineups utilisées par une stratégie, dérivées du document (0.5)             |
| `EconomyRuleSet`       | `economy_rule_sets`      | Version du référentiel économique extraite du jeu (0.6)                     |
| `EconomyScenario`      | `economy_scenarios`      | Scénario d'achat d'un espace : document JSON, révision (0.6)                |
| `TrainingSession`      | `training_sessions`      | Séance ou scrim d'une équipe : horaires, statut, compte rendu (0.8)         |
| `TrainingItem`         | `training_items`         | Élément ordonné du plan : ressource, durée, statut, note 1–5 (0.8)          |
| `TrainingParticipant`  | `training_participants`  | Convocation : disponibilité, présence, note et retour (0.8)                 |
| `TrainingExercise`     | `training_exercises`     | Exercice réutilisable d'une équipe (0.8)                                    |
| `TeamObjective`        | `team_objectives`        | Objectif collectif ou individuel mesurable (0.8)                            |
| `ObjectiveCheckpoint`  | `objective_checkpoints`  | Point de suivi saisi à la main (0.8)                                        |
| `Match`                | `matches`                | Match : adversaire, format, veto JSON, notes, compte rendu (0.8)            |
| `MatchMap`             | `match_maps`             | Carte jouée : origine, côté, scores, identifiant Leetify lié (0.8)          |
| `MatchParticipant`     | `match_participants`     | Roster du match : disponibilité, responsabilité (0.8)                       |
| `MatchPrepItem`        | `match_prep_items`       | Ressource de préparation, par carte ou générale (0.8)                       |
| `EventChecklistItem`   | `event_checklist_items`  | Point de checklist d'une séance ou d'un match (0.8)                         |
| `EventComment`         | `event_comments`         | Message de discussion d'une séance ou d'un match (0.8)                      |
| `CommunityPublication` | `community_publications` | Publication : instantané figé, visibilité, compteurs, modération (0.9)      |
| `CommunityMedia`       | `community_media`        | Capture copiée dans une publication de lineup ou de playbook (0.9)          |
| `CommunityRating`      | `community_ratings`      | Note 1–5, une par compte et par publication (0.9)                           |
| `CommunityFavorite`    | `community_favorites`    | Favori d'un compte (0.9)                                                    |
| `CommunityComment`     | `community_comments`     | Commentaire en texte brut, un niveau de réponse, masquable (0.9)            |
| `CommunityCopy`        | `community_copies`       | Provenance d'une copie : publication, ressource créée, titre, version (0.9) |
| `CommunityReport`      | `community_reports`      | Signalement d'une publication, d'un commentaire ou d'un compte (0.9)        |
| `Quiz`                 | `quizzes`                | Quiz personnel ou d'équipe : thème, difficulté, brouillon / publié (0.9)    |
| `QuizQuestion`         | `quiz_questions`         | Question : type, énoncé, explication, données JSON par type (0.9)           |
| `QuizAttempt`          | `quiz_attempts`          | Tentative : quiz, exercice généré ou révision ; score figé (0.9)            |
| `QuizAnswer`           | `quiz_answers`           | Question figée (solution comprise), réponse notée par l'API (0.9)           |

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
  LURKER, ANCHOR, FLEX). Un propriétaire ne peut pas quitter son équipe : il transfère d'abord la
  propriété (0.4).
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

- **Invitations** (`team_invitations`, [ADR 0015](../adr/0015-team-management-and-playbooks.md)) :
  `tokenHash` `CHAR(64)` unique (HMAC du jeton, jamais le jeton), `role` à l'arrivée, `steamId64`
  facultatif (réservation), `maxUses`/`uses`, `expiresAt`, `revokedAt`, `createdById` (`NULL` si
  le compte est supprimé). Supprimées avec l'équipe. Index `(teamId, expiresAt)`.
- **Rosters** (`rosters`, `roster_members`) : nom unique par équipe (≤ 40), description ;
  `roster_members` (clé `(rosterId, memberId)`) référence `team_members` : retirer un membre de
  l'équipe le retire de ses rosters. `slot` (`STARTER`, `SUBSTITUTE`, `STAFF`), `position`.
- **Playbooks** (`playbooks`, `playbook_items`) : comme les stratégies, soit `teamId`, soit
  `ownerId` ; `createdById` (`NULL` si le compte est supprimé). `playbook_items` (clé
  `(playbookId, strategyId)`) : `position`, `note` (≤ 200) ; supprimé avec la stratégie ou le
  playbook. Une stratégie d'un autre espace est refusée par l'API. Export personnel : playbooks
  personnels.
- **Collaboration** (0.4.0, [ADR 0016](../adr/0016-realtime-collaboration.md)) :
  `strategies.collab_epoch` (entier, 0) nomme la session (`strategy:<id>:<époque>`) ; toute
  écriture du document hors session l'incrémente. `strategy_collab_states` (clé `strategyId`,
  supprimé avec la stratégie) : `epoch`, `state` (`LONGBLOB`, état Yjs ≤ 4 Mio), écrit dans la
  même transaction que `strategies.document` ; ignoré s'il ne correspond pas à l'époque courante.
  Le document JSON reste la référence lisible (API, versions, export).
- **Commentaires** (`strategy_comments`) : `body` (≤ 1000), `phaseId` / `elementId` facultatifs
  (repères dans le document, sans contrainte : un repère disparu est signalé), `parentId`
  (réponse, un niveau, supprimée avec son parent), `resolvedAt` / `resolvedById` (`NULL` si le
  compte est supprimé). Supprimés avec la stratégie et **avec le compte de l'auteur**. Index
  `(strategyId, createdAt)`. Export personnel : commentaires écrits.

- **Utility Lab** (0.5.0, [ADR 0017](../adr/0017-utility-lab.md)) : `lineups` comme les
  stratégies (`teamId` ou `ownerId`), `authorId` / `updatedById` / `verifiedById` (`NULL` si le
  compte est supprimé), `mapSlug` + `mapVersion` (version de la carte à la description),
  positions `throw_x/y/floor` et `land_x/y/floor` (repère radar 0–1024, `MAIN` / `LOWER`), textes
  bornés, `tags` (JSON), `verification` (`UNVERIFIED`, `VERIFIED`, `BROKEN`) ; « à revérifier »
  est calculé (`mapVersion` < `game_maps.layout_version`). `sourceId` : lineup copiée (`NULL` si
  l'original est supprimé). Index `(teamId, mapSlug)` et `(ownerId, mapSlug)`. `lineup_media` :
  `key` unique (nom aléatoire dans `ASSETS_DIR/media`), `mime`, `width`, `height`, `bytes`,
  `kind`, `caption`, `position` ; supprimé avec la lineup (fichiers retirés par l'API).
  `strategy_lineups` est recalculée à chaque écriture du document (même espace uniquement).
  `game_maps.layout_version` (entier, 1) et `layout_changed_at` : version de la disposition.
  Export personnel : lineups personnelles (métadonnées des captures, sans fichier), lineups
  d'équipe écrites, favoris, lineups des playbooks.

- **Economy Manager** (0.6.0, [ADR 0018](../adr/0018-economy-manager.md)) :
  `map_extraction_jobs.kind` (`MAPS` par défaut, `ECONOMY`). `economy_rule_sets` : `version`
  unique, `status` (`DRAFT`, `ACTIVE`, `ARCHIVED` ; une seule active, garanti par l'API),
  `game_build`, `manifest_id`, `extracted_at`, `data` (règles validées par le moteur), `data_hash`
  (SHA-256), `sources` (fichiers lus et objets écartés), `changes` (écarts avec la version active à
  l'import), `extraction_id` et `activated_by_id` (`NULL` si supprimés). `economy_scenarios` :
  `teamId` ou `ownerId` (supprimé avec l'espace), `authorId` / `updatedById` (`NULL` si le compte
  est supprimé), `rule_set_id` (**suppression refusée** tant qu'un scénario l'utilise),
  `strategy_id` (`NULL` si la stratégie est supprimée), titre, description, `document` (JSON
  versionné), `revision`. Export personnel : scénarios personnels et scénarios d'équipe écrits.

- **Analytics** (0.7.0, [ADR 0019](../adr/0019-leetify-analytics.md)) :
  `user_preferences.share_leetify_with_teams` (booléen, `false` par défaut) : consentement, donnée
  Pika Tactics, changement journalisé (`user.analytics.sharing`), inclus dans l'export. **Aucune
  donnée Leetify en base** : profils, matchs et statistiques ne vivent que dans le cache Redis
  temporaire (≤ 8 h, sans persistance) ; aucune table d'historique ni de copie.

- **Training & Match Center** (0.8.0, [ADR 0020](../adr/0020-training-and-match-center.md)) :
  tout est rattaché à `teamId` et supprimé avec l'équipe ; `createdById` / `updatedById` /
  `evaluatedById` / `recordedById` passent à `NULL` si le compte est supprimé. Instants en UTC ;
  `user_preferences.time_zone` (IANA, `Europe/Paris` par défaut) ne sert qu'à l'affichage et à la
  saisie. `training_sessions.match_id` : match préparé (`NULL` s'il est supprimé). Les éléments de
  plan et de préparation référencent une stratégie, une lineup, un playbook, un exercice ou un
  scénario **de la même équipe** (vérifié par l'API, `NULL` si la ressource est supprimée) et
  copient son titre. Participants : clé `(sessionId|matchId, memberId)`, supprimés avec le membre
  d'équipe ; présence, note (1–5) et retour ne sont renvoyés qu'au joueur concerné et à
  l'encadrement. `team_objectives.member_id` (`NULL` : collectif) ; `leetify_metric` ne contient
  que le **nom** d'une métrique de référence, jamais de valeur. `matches.veto` : JSON versionné
  (`rule`, `pool`, `starter`, `plan`, `result`) validé par `@pika-tactics/validation`.
  `match_maps.leetify_game_id` : identifiant du match Leetify lié par `leetify_linked_by_id`
  (aucune statistique copiée). `event_checklist_items` et `event_comments` portent soit
  `training_session_id`, soit `match_id`. `game_maps.active_duty` (booléen) : pool Active Duty
  défini par l'administration. Export personnel : participations (séances et matchs), objectifs
  individuels et leurs points, commentaires.

- **Community & Academy** (0.9.0, [ADR 0021](../adr/0021-community-and-academy.md)) :
  `community_publications` porte `kind` (`STRATEGY`, `PLAYBOOK`, `LINEUP`, `EXERCISE`, `QUIZ`), une
  clé vers la ressource d'origine **unique par type** (`strategy_id`, `playbook_id`, `lineup_id`,
  `exercise_id`, `quiz_id`, `NULL` si elle est supprimée : la publication reste en ligne),
  `team_id` (supprimée avec l'équipe), `author_id` (`NULL` si le compte est supprimé), `snapshot`
  (JSON versionné validé par `@pika-tactics/validation`, 4 Mio au plus) et `snapshot_bytes`,
  `content_version`, `visibility` (`LINK` ou `PUBLIC`), `share_token_hash` (empreinte HMAC du
  jeton de lien, jamais le jeton), `status` (`ACTIVE`, `HIDDEN`) avec motif et modérateur,
  compteurs dénormalisés (`rating_sum`, `rating_count`, `rating_average`, `favorite_count`,
  `copy_count`, `comment_count`, `open_report_count`) mis à jour dans la même transaction.
  `community_media` : copies des captures (nouvelles clés, fichiers supprimés avec la
  publication, quota de 200 Mo par compte). Notes, favoris et commentaires sont supprimés avec la
  publication ou le compte ; une réponse est supprimée avec son commentaire parent.
  `community_copies` : `publication_id` à `NULL` si la publication est retirée (titre et version
  conservés), supprimée avec le compte ou l'équipe de destination. `community_reports` : cible
  (publication, commentaire ou compte, supprimé avec elle), `reporter_id` à `NULL` si le compte
  est supprimé, motif, précision, statut (`OPEN`, `RESOLVED`, `DISMISSED`) et décision.
  `quizzes` : `team_id` ou `owner_id` (supprimé avec l'espace). `quiz_questions.data` : contenu
  JSON validé par type (`SINGLE`, `MULTIPLE`, `MAP_POINT`, `CALLOUT`, `MATCHING`, `NUMERIC`,
  `FREE_TEXT`, `BUY`), `strategy_id` à `NULL` si la stratégie est supprimée. `quiz_attempts` :
  mode (`QUIZ`, `GENERATED`, `REVIEW`), `generator` (paramètres de l’exercice généré), score ; supprimée avec
  le compte, `quiz_id` / `team_id` à `NULL` si le quiz ou l'équipe disparaît. `quiz_answers` :
  question figée (`content` avec la solution, `view` envoyée au navigateur), réponse et note,
  `reviewed_at` (erreur revue). Export personnel : publications, notes, favoris, commentaires,
  copies, signalements envoyés, quiz personnels, quiz d'équipe écrits, tentatives et réponses.

## Migrations

| Migration                                  | Contenu                                                                      |
| ------------------------------------------ | ---------------------------------------------------------------------------- |
| `20261217144555_init_users_sessions_teams` | Utilisateurs, préférences, sessions, audit, équipes, membres                 |
| `20261217192454_tactical_board`            | Cartes importées (`game_maps`), stratégies (`strategies`)                    |
| `20261217212827_map_extraction_jobs`       | Extractions des radars (`map_extraction_jobs`), 0.2.1                        |
| `20261218133715_strategy_versions`         | Versions nommées (`strategy_versions`), 0.3.0                                |
| `20261218134407_map_lower_level`           | Étage inférieur des cartes (`game_maps.lower_*`), 0.3.0                      |
| `20261218143339_teams_rosters_playbooks`   | Invitations, rosters, playbooks, 0.4.0-alpha.1                               |
| `20261218153850_collaboration`             | Époque, état collaboratif, commentaires, 0.4.0 (additive)                    |
| `20261218192816_utility_lab`               | Lineups, captures, favoris, liens, version des cartes, 0.5.0                 |
| `20261218204635_economy_manager`           | Référentiel économique, scénarios, type d'extraction, 0.6.0                  |
| `20261219011204_analytics_sharing`         | Consentement de partage Leetify (`user_preferences`), 0.7.0                  |
| `20261219042715_training_match_center`     | Séances, objectifs, matchs, checklists, Active Duty, fuseau, 0.8.0           |
| `20261219145054_community_academy`         | Publications, interactions, signalements, quiz, tentatives, 0.9.0 (additive) |

Règles :

- Développement : `npm run db:migrate:dev -- --name <nom>` (jamais `db push`).
- Serveurs : image `migrate` (`prisma migrate deploy`), lancée explicitement par le déploiement,
  après une sauvegarde logique. Jamais au démarrage de l'API.
- Évolution compatible (expand/contract) : une migration doit rester compatible avec la version
  précédente de l'API, car le rollback ne défait pas une migration appliquée.

## Données jamais stockées

Les données Leetify (v0.7) **ne sont jamais stockées en base** ; seul l'identifiant d'un match lié
par un membre l'est (v0.8). Aucune table n'est prévue pour les fonctions reportées
(notifications, récurrence des séances) tant qu'elles ne sont pas conçues.
