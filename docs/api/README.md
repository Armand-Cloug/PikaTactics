# API

Contrat généré : [`openapi.json`](openapi.json) (OpenAPI 3.1, issu des schémas Zod des routes —
`npm run openapi -w @pika-tactics/api` ; la CI échoue s'il n'est pas à jour). Documentation
interactive : `/api/docs` (activée par défaut hors production, `API_DOCS_ENABLED`).

## Conventions

- Préfixe public `/api`, ressources versionnées `/api/v1/...`. `/internal/*` : service à service,
  jamais routé publiquement, Bearer `INTERNAL_API_TOKEN`.
- Authentification : cookie de session HttpOnly (`__Host-pika_session` en HTTPS). Aucun jeton dans
  les URL ou le stockage du navigateur.
- Mutations (`POST`, `PUT`, `PATCH`, `DELETE`) : en-tête `x-pika-csrf: 1` obligatoire, `Origin`
  égal à `PUBLIC_URL`.
- Corps JSON ≤ 256 Ko ; schémas stricts (champ inconnu → 400).
- Erreurs : `{ "error": { "code", "message", "requestId", "details?" } }`. Codes :
  `BAD_REQUEST`, `VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`,
  `PAYLOAD_TOO_LARGE`, `RATE_LIMITED`, `ACCOUNT_BANNED`, `AUTH_FAILED`, `SERVICE_UNAVAILABLE`,
  `INTERNAL_ERROR`. Le `requestId` (en-tête `x-request-id`) permet de retrouver la requête dans
  les journaux.
- Pagination par curseur : `?cursor=<id>&limit=1..100` → `{ items…, nextCursor }`.
- Ressource d'équipe inaccessible (non-membre) : 404, jamais 403.

## Points d'accès (v0.9.0)

| Méthode et chemin                                                                                                                                                                    | Accès                                                   | Rôle                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- | ------------------------------------------------------------- |
| `GET /api/health/live`, `/api/health/ready`, `/api/version`                                                                                                                          | public                                                  | Santé, version                                                |
| `GET /api/metrics`                                                                                                                                                                   | Bearer `METRICS_TOKEN`                                  | Métriques (404 sans jeton configuré)                          |
| `GET /api/v1/auth/steam/login` · `/steam/callback`                                                                                                                                   | public                                                  | Connexion Steam OpenID 2.0                                    |
| `GET /api/v1/auth/session`                                                                                                                                                           | public                                                  | Utilisateur courant ou `null`                                 |
| `POST /api/v1/auth/logout`                                                                                                                                                           | connecté                                                | Déconnexion                                                   |
| `GET /api/v1/auth/sessions` · `DELETE /sessions/:id` · `POST /sessions/revoke-others`                                                                                                | connecté                                                | Sessions actives                                              |
| `GET/PATCH /api/v1/users/me` · `PATCH /me/preferences`                                                                                                                               | connecté                                                | Profil, préférences                                           |
| `GET /api/v1/users/me/export` · `DELETE /api/v1/users/me`                                                                                                                            | connecté                                                | Export, suppression (`{"confirmation":"DELETE"}`)             |
| `GET/POST /api/v1/teams`                                                                                                                                                             | connecté                                                | Mes équipes, création                                         |
| `GET/PATCH/DELETE /api/v1/teams/:slug`                                                                                                                                               | membre (`team.view`/`update`/`delete`)                  | Équipe                                                        |
| `GET /api/v1/teams/:slug/members` · `DELETE /members/me`                                                                                                                             | membre                                                  | Membres, quitter                                              |
| `PATCH/DELETE /api/v1/teams/:slug/members/:memberId`                                                                                                                                 | rang supérieur + `team.members.manage`                  | Rôle, rôles in-game, retrait (ADR 0015)                       |
| `POST /api/v1/teams/:slug/ownership`                                                                                                                                                 | propriétaire (`{memberId, confirmation: slug}`)         | Transfert de propriété                                        |
| `GET/POST /api/v1/teams/:slug/invitations` · `DELETE /invitations/:invitationId`                                                                                                     | `team.invitations.manage`                               | Liens d'invitation (jeton renvoyé une fois)                   |
| `POST /api/v1/invitations/preview` · `/accept`                                                                                                                                       | connecté (jeton dans le corps)                          | Aperçu, acceptation d'une invitation                          |
| `GET/POST /api/v1/teams/:slug/rosters` · `PATCH/DELETE /rosters/:rosterId`                                                                                                           | membre · `team.rosters.manage`                          | Rosters                                                       |
| `GET/POST /api/v1/users/me/playbooks` · `/teams/:slug/playbooks` · `GET/PATCH/DELETE /api/v1/playbooks/:id`                                                                          | propriétaire · `team.strategies.view`/`edit`            | Playbooks (stratégies et lineups ordonnées)                   |
| `POST /api/v1/strategies/:id/duplicate` (`target: personal \| team`)                                                                                                                 | droit de copie + `team.strategies.edit` cible           | Duplication, partage avec une équipe                          |
| `GET /api/v1/admin/users` · `POST /users/:id/ban` · `/unban` · `PATCH /users/:id/role`                                                                                               | permissions admin                                       | Utilisateurs                                                  |
| `GET /api/v1/admin/audit` · `GET /api/v1/admin/system`                                                                                                                               | permissions admin                                       | Audit, état                                                   |
| `GET/POST /api/v1/strategies/:id/versions` · `GET/DELETE /versions/:versionId` · `POST /versions/:versionId/restore`                                                                 | droit de modification de la stratégie                   | Versions nommées (ADR 0014)                                   |
| `GET/POST /api/v1/strategies/:id/comments` · `PATCH/DELETE /comments/:commentId`                                                                                                     | lecteur · auteur · modération (ADR 0016)                | Commentaires (phase, élément, réponses)                       |
| `GET/POST /api/v1/users/me/lineups` · `/teams/:slug/lineups` (filtres : `mapSlug`, `side`, `grenade`, `difficulty`, `verification`, `status`, `favorite`, `tag`, `q`, `sort`)        | propriétaire · `team.strategies.view`/`edit`            | Bibliothèque de lineups (ADR 0017)                            |
| `GET/PATCH/DELETE /api/v1/lineups/:id` · `POST /:id/verification` · `POST /:id/duplicate`                                                                                            | lecteur · `edit`/`publish` (comme les stratégies)       | Lineup, vérification, duplication                             |
| `PUT/DELETE /api/v1/lineups/:id/favorite`                                                                                                                                            | lecteur                                                 | Favoris                                                       |
| `POST /api/v1/lineups/:id/media?kind=` (corps : l'image) · `GET/PATCH/DELETE /media/:mediaId`                                                                                        | modification · lecteur                                  | Captures (type réel, métadonnées retirées)                    |
| `POST /api/v1/admin/maps/:slug/version` (`{confirmation: slug}`)                                                                                                                     | `admin.referential.manage`                              | Nouvelle version de carte (lineups à revérifier)              |
| `GET /api/v1/maps` · `/maps/:slug` · `/maps/:slug/background?level=main\|lower`                                                                                                      | public (cartes actives) · admin (inactives)             | Catalogue, détail, radar ou étage inférieur (0.9)             |
| `GET/POST /api/v1/admin/map-extractions` (`?kind=`, `{kind}`) · `GET /:id` · `POST /:id/cancel`                                                                                      | `admin.referential.manage`                              | Extraction des radars ou de l'économie (ADR 0012)             |
| `GET /api/v1/economy/rules` · `GET /economy/rule-sets` · `GET /economy/rule-sets/:id`                                                                                                | connecté                                                | Référentiel actif, versions publiées (ADR 0018)               |
| `GET/POST /api/v1/users/me/economy-scenarios` · `/teams/:slug/economy-scenarios` (`?strategyId=`)                                                                                    | propriétaire · `team.strategies.view`/`edit`            | Scénarios d'achat                                             |
| `GET/PATCH/DELETE /api/v1/economy-scenarios/:id`                                                                                                                                     | lecteur · `team.strategies.edit`                        | Scénario (révision, changement de version)                    |
| `GET /api/v1/admin/economy/rule-sets` · `GET /:id` · `PATCH /:id/documented` · `POST /:id/copy` · `POST /:id/activate` · `DELETE /:id`                                               | `admin.referential.manage`                              | Versions, paramètres à confirmer, activation                  |
| `GET /api/v1/analytics/status`                                                                                                                                                       | connecté                                                | Leetify configuré, consentement de partage                    |
| `GET /api/v1/analytics/players/:userId` · `/matches` · `/matches/:gameId` (`userId` = `me` ou identifiant)                                                                           | soi · coéquipier ayant activé le partage                | Profil, historique, détail d'un match (ADR 0019)              |
| `POST /api/v1/analytics/me/refresh`                                                                                                                                                  | connecté (délai minimal)                                | Rafraîchir son profil Leetify                                 |
| `GET /api/v1/teams/:slug/analytics`                                                                                                                                                  | membre (`team.members.view`)                            | Statistiques des membres consentants                          |
| `GET /api/v1/users/me/agenda?from&to&team`                                                                                                                                           | connecté                                                | Séances et matchs de mes équipes (93 j max)                   |
| `GET/POST /api/v1/teams/:slug/training-sessions`                                                                                                                                     | membre · `team.training.manage`                         | Lister, créer une séance (ADR 0020)                           |
| `GET/PATCH/DELETE /api/v1/training-sessions/:id`                                                                                                                                     | membre · `team.training.manage`                         | Détail, modification, suppression                             |
| `POST /api/v1/training-sessions/:id/items` · `/items/from-playbook` · `PATCH/DELETE /items/:itemId` · `PUT /items/order`                                                             | `team.training.manage`                                  | Plan de séance, évaluation des éléments                       |
| `PATCH /api/v1/training-sessions/:id/participants/:memberId`                                                                                                                         | `team.training.manage`                                  | Présence, note 1–5, retour (privés)                           |
| `PUT /api/v1/{training-sessions,matches}/:id/participants`                                                                                                                           | encadrement                                             | Convocation                                                   |
| `PUT /api/v1/{training-sessions,matches}/:id/availability`                                                                                                                           | participant convoqué                                    | Ma disponibilité et sa précision                              |
| `POST /api/v1/{training-sessions,matches}/:id/checklist` · `PATCH/DELETE /checklist/:itemId`                                                                                         | membre (création et retrait : encadrement)              | Checklist                                                     |
| `POST /api/v1/{training-sessions,matches}/:id/comments` · `PATCH/DELETE /comments/:commentId`                                                                                        | membre · auteur (suppression : aussi encadrement)       | Discussion                                                    |
| `GET /api/v1/{training-sessions,matches}/:id/calendar.ics`                                                                                                                           | membre                                                  | Export iCalendar (UTC)                                        |
| `GET/POST /api/v1/teams/:slug/exercises` · `PATCH/DELETE /:exerciseId`                                                                                                               | membre · `team.training.manage`                         | Bibliothèque d'exercices                                      |
| `GET/POST /api/v1/teams/:slug/objectives` · `GET/PATCH/DELETE /:objectiveId` · `POST/DELETE /:objectiveId/checkpoints[/:checkpointId]`                                               | membre (individuel : concerné ou encadrement)           | Objectifs et points de suivi                                  |
| `GET /api/v1/teams/:slug/progress` · `/members/:memberId`                                                                                                                            | membre (membre : soi ou encadrement)                    | Décomptes et moyennes sur 180 jours                           |
| `GET/POST /api/v1/teams/:slug/matches`                                                                                                                                               | membre · `team.matches.manage`                          | Lister, créer un match                                        |
| `GET/PATCH/DELETE /api/v1/matches/:id` · `PATCH /participants/:memberId`                                                                                                             | membre · `team.matches.manage`                          | Détail, résultat, responsabilités                             |
| `PUT /api/v1/matches/:id/veto` · `PUT /maps` · `PATCH /maps/:mapId`                                                                                                                  | `team.matches.manage`                                   | Veto, cartes jouées, scores                                   |
| `PUT/DELETE /api/v1/matches/:id/maps/:mapId/leetify`                                                                                                                                 | membre (son historique) · auteur ou encadrement         | Lier un match Leetify (30 / 10 min)                           |
| `POST /api/v1/matches/:id/prep` · `PATCH/DELETE /prep/:itemId` · `PUT /prep/order`                                                                                                   | `team.matches.manage`                                   | Préparation par carte                                         |
| `GET /api/v1/admin/leetify` · `POST /validate` · `POST /cache/purge`                                                                                                                 | `admin.integrations.manage`                             | Usage, vérification de clé, purge du cache                    |
| `GET /api/v1/community/publications` (`q`, `kind`, `mapSlug`, `side`, `grenade`, `tag`, `sort`, `page`)                                                                              | public                                                  | Catalogue (publications publiques actives)                    |
| `GET /api/v1/community/publications/:id` (`?k=` jeton de lien) · `/media/:mediaId` · `/comments`                                                                                     | public (lien valide) · gestion · modération             | Détail, captures, commentaires ; sinon 404                    |
| `POST /api/v1/community/publications` (`{kind, sourceId, visibility, confirm: true}`)                                                                                                | propriétaire · `team.community.publish`                 | Publier un instantané (30 / jour, 100 au plus)                |
| `PATCH/DELETE /api/v1/community/publications/:id` · `POST /share-link` · `POST /refresh`                                                                                             | auteur · `team.community.publish`                       | Gérer, régénérer le lien, mettre à jour, retirer              |
| `PUT/DELETE /api/v1/community/publications/:id/rating` · `/favorite`                                                                                                                 | connecté (compte de 24 h pour noter)                    | Note 1–5, favori                                              |
| `POST /api/v1/community/publications/:id/comments` · `PATCH/DELETE /api/v1/community/comments/:id`                                                                                   | connecté (24 h) · auteur · gestion                      | Commenter (20 / h), modifier, supprimer                       |
| `POST /api/v1/community/publications/:id/duplicate` · `GET /api/v1/community/provenance`                                                                                             | connecté (droit de création de l'espace)                | Copie indépendante en brouillon, provenance                   |
| `POST /api/v1/community/reports`                                                                                                                                                     | connecté                                                | Signaler (20 / jour, un ouvert par cible)                     |
| `GET /api/v1/community/authors/:id` · `/mine` · `/favorites`                                                                                                                         | public · connecté                                       | Profil public, mes publications, mes favoris                  |
| `GET /api/v1/admin/moderation/summary` · `/reports` · `POST /reports/:id/resolve`                                                                                                    | `moderation.reports.manage`                             | File des signalements, décision                               |
| `GET /api/v1/admin/moderation/publications` · `POST /publications/:id/hide\|restore` · `DELETE /publications/:id` · `POST /comments/:id/hide\|restore` · `DELETE /users/:id/ratings` | `moderation.content.manage`                             | Masquer (motif), rétablir, supprimer, annuler des notes       |
| `GET/POST /api/v1/users/me/quizzes` · `GET/POST /api/v1/teams/:slug/quizzes`                                                                                                         | propriétaire · membre / `team.training.manage`          | Quiz personnels et d'équipe (50 / 200)                        |
| `GET/PATCH/DELETE /api/v1/quizzes/:id` · `GET /results`                                                                                                                              | propriétaire · membre (publié) · `team.training.manage` | Quiz, questions, résultats d'équipe                           |
| `GET /api/v1/academy/overview` · `/progress` · `GET/POST /attempts` · `GET /attempts/:id`                                                                                            | connecté                                                | Générateurs disponibles, progression, tentatives (100 / jour) |
| `POST /api/v1/academy/attempts/:id/answers` · `/finish`                                                                                                                              | auteur de la tentative                                  | Réponse notée par l'API (une fois), fin                       |
| `POST /internal/map-extractor/claim` · `/jobs/:id/progress` · `PUT /jobs/:id/maps/:slug` · `PUT /jobs/:id/economy` · `POST /jobs/:id/finish`                                         | Bearer `MAP_EXTRACTOR_TOKEN`                            | Service map-extractor (masquées dans OpenAPI)                 |
| `POST /internal/collab/authorize`                                                                                                                                                    | Bearer interne                                          | Autorisation d'un document collaboratif                       |
| `GET/PUT /internal/collab/documents/:name`                                                                                                                                           | Bearer interne                                          | Chargement / enregistrement (époque, ADR 0016)                |

Analytics (0.7.0) : les données viennent de l'API publique Leetify, côté serveur uniquement
(clé jamais exposée). Les échecs liés à Leetify renvoient `503` (ou `404` sans donnée) avec
`details.reason` : `LEETIFY_NOT_CONFIGURED`, `LEETIFY_NO_DATA`, `LEETIFY_RATE_LIMITED`,
`LEETIFY_BUDGET_EXHAUSTED`, `LEETIFY_UNAUTHORIZED`, `LEETIFY_UNAVAILABLE`,
`LEETIFY_INVALID_RESPONSE`, et `details.retryAfterSeconds` (plus l'en-tête `Retry-After`) quand
une reprise est prévisible. Chaque réponse porte `source.fetchedAt` et `source.expiresAt`
(cache ≤ 8 h). Les métriques gardent les noms et valeurs de Leetify (schémas `LeetifyProfile`,
`LeetifyMatch`, `LeetifyCompactMatch`, `LeetifyPlayerStats`). Un joueur non visible (pas
d'équipe commune ou partage désactivé) renvoie 404.

Training & Match Center (0.8.0) : un non-membre reçoit 404. Les dates sont des instants ISO
UTC ; l'affichage suit `preferences.timeZone`. `PUT /api/v1/matches/:id/veto` renvoie 400 avec
`details.issues` (codes `PLAYED_COUNT`, `POOL_SIZE`, `PLAN_OUTSIDE_POOL`, `RESULT_INVALID`,
`RESULT_INCOMPLETE`, `RESULT_WITHOUT_STARTER`) pour un veto incohérent, et 409
(`details.reason: MAPS_HAVE_RESULTS`) quand les cartes à remplacer portent des scores ou un lien
Leetify, sauf `confirmReplace: true` (même règle pour `PUT /maps`). Le lien Leetify renvoie 404
`LEETIFY_MATCH_NOT_IN_HISTORY` si le match n'est pas dans l'historique du demandeur et 400
`LEETIFY_MAP_MISMATCH` si la carte diffère ; seul l'identifiant est stocké. La création d'un match
sans `pool` utilise le pool Active Duty (`PATCH /api/v1/admin/maps/:slug` `{activeDuty}`).

Community & Academy (0.9.0) : une publication illisible (lien sans jeton valide, masquée, auteur
banni) renvoie 404. `POST /publications` renvoie 409 avec `details.publicationId` si la ressource
est déjà publiée, `details.drafts` (titres) si un playbook contient des brouillons, 409 pour une
ressource d'équipe non publiée dans l'équipe ou un quiz sans question, et 403 sans
`team.community.publish`. Les notes et
commentaires renvoient 403 à l'auteur, à l'équipe éditrice et aux comptes de moins de 24 heures ;
un commentaire identique dans les 10 minutes renvoie 409. `POST /academy/attempts` renvoie 409
(`details.reason`) quand un générateur manque de données (callouts, lineups, référentiel actif) ;
une tentative n'envoie que les énoncés, la solution n'arrive qu'avec la réponse notée ; répondre
deux fois renvoie 409.

Collaboration (0.4.0) : `PATCH /api/v1/strategies/:id` n'exige `revision` que pour remplacer
`document` (contrôle de concurrence, 409) ; un tel remplacement, comme une restauration de
version, ouvre une nouvelle époque collaborative (`collabEpoch` dans le détail) et recharge les
sessions ouvertes. Le service collaboratif expose `POST /internal/revalidate` (Bearer interne,
réseau interne uniquement) que l'API appelle quand des droits changent.

Utility Lab (0.5.0) : les captures sont envoyées brutes (`Content-Type: image/png`, `image/jpeg`
ou `image/webp`, 4 Mio au plus) ; la réponse donne l'URL de service. Les identifiants de lineups
présents dans un document de stratégie (`lineupId` d'une grenade) sont recopiés dans
`strategy_lineups` à chaque écriture, pour les lineups du même espace uniquement.

Economy Manager (0.6.0) : la création d'un scénario renvoie 409 (`details.reason:
NO_ACTIVE_RULESET`) tant qu'aucune version du référentiel n'est active. `PATCH
/api/v1/economy-scenarios/:id` exige `revision` (409 si périmée) ; les objets absents du
référentiel du scénario sont refusés (400, `details.items`) ; `ruleSetId` ne peut désigner qu'une
version publiée. L'activation d'une version exige `{confirmVersion}` égal à son numéro et renvoie
409 (`details.reason: UNCONFIRMED`, `details.keys`) si un paramètre documenté n'est pas confirmé.
`PUT /internal/map-extractor/jobs/:id/economy` (2 Mo au plus) crée un brouillon, ou rien si les
règles sont identiques à la dernière version.
