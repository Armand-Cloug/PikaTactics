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

## Points d'accès (v0.5.0)

| Méthode et chemin                                                                                                                                                             | Accès                                             | Rôle                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------- |
| `GET /api/health/live`, `/api/health/ready`, `/api/version`                                                                                                                   | public                                            | Santé, version                                    |
| `GET /api/metrics`                                                                                                                                                            | Bearer `METRICS_TOKEN`                            | Métriques (404 sans jeton configuré)              |
| `GET /api/v1/auth/steam/login` · `/steam/callback`                                                                                                                            | public                                            | Connexion Steam OpenID 2.0                        |
| `GET /api/v1/auth/session`                                                                                                                                                    | public                                            | Utilisateur courant ou `null`                     |
| `POST /api/v1/auth/logout`                                                                                                                                                    | connecté                                          | Déconnexion                                       |
| `GET /api/v1/auth/sessions` · `DELETE /sessions/:id` · `POST /sessions/revoke-others`                                                                                         | connecté                                          | Sessions actives                                  |
| `GET/PATCH /api/v1/users/me` · `PATCH /me/preferences`                                                                                                                        | connecté                                          | Profil, préférences                               |
| `GET /api/v1/users/me/export` · `DELETE /api/v1/users/me`                                                                                                                     | connecté                                          | Export, suppression (`{"confirmation":"DELETE"}`) |
| `GET/POST /api/v1/teams`                                                                                                                                                      | connecté                                          | Mes équipes, création                             |
| `GET/PATCH/DELETE /api/v1/teams/:slug`                                                                                                                                        | membre (`team.view`/`update`/`delete`)            | Équipe                                            |
| `GET /api/v1/teams/:slug/members` · `DELETE /members/me`                                                                                                                      | membre                                            | Membres, quitter                                  |
| `PATCH/DELETE /api/v1/teams/:slug/members/:memberId`                                                                                                                          | rang supérieur + `team.members.manage`            | Rôle, rôles in-game, retrait (ADR 0015)           |
| `POST /api/v1/teams/:slug/ownership`                                                                                                                                          | propriétaire (`{memberId, confirmation: slug}`)   | Transfert de propriété                            |
| `GET/POST /api/v1/teams/:slug/invitations` · `DELETE /invitations/:invitationId`                                                                                              | `team.invitations.manage`                         | Liens d'invitation (jeton renvoyé une fois)       |
| `POST /api/v1/invitations/preview` · `/accept`                                                                                                                                | connecté (jeton dans le corps)                    | Aperçu, acceptation d'une invitation              |
| `GET/POST /api/v1/teams/:slug/rosters` · `PATCH/DELETE /rosters/:rosterId`                                                                                                    | membre · `team.rosters.manage`                    | Rosters                                           |
| `GET/POST /api/v1/users/me/playbooks` · `/teams/:slug/playbooks` · `GET/PATCH/DELETE /api/v1/playbooks/:id`                                                                   | propriétaire · `team.strategies.view`/`edit`      | Playbooks (stratégies et lineups ordonnées)       |
| `POST /api/v1/strategies/:id/duplicate` (`target: personal \| team`)                                                                                                          | droit de copie + `team.strategies.edit` cible     | Duplication, partage avec une équipe              |
| `GET /api/v1/admin/users` · `POST /users/:id/ban` · `/unban` · `PATCH /users/:id/role`                                                                                        | permissions admin                                 | Utilisateurs                                      |
| `GET /api/v1/admin/audit` · `GET /api/v1/admin/system`                                                                                                                        | permissions admin                                 | Audit, état                                       |
| `GET/POST /api/v1/strategies/:id/versions` · `GET/DELETE /versions/:versionId` · `POST /versions/:versionId/restore`                                                          | droit de modification de la stratégie             | Versions nommées (ADR 0014)                       |
| `GET/POST /api/v1/strategies/:id/comments` · `PATCH/DELETE /comments/:commentId`                                                                                              | lecteur · auteur · modération (ADR 0016)          | Commentaires (phase, élément, réponses)           |
| `GET/POST /api/v1/users/me/lineups` · `/teams/:slug/lineups` (filtres : `mapSlug`, `side`, `grenade`, `difficulty`, `verification`, `status`, `favorite`, `tag`, `q`, `sort`) | propriétaire · `team.strategies.view`/`edit`      | Bibliothèque de lineups (ADR 0017)                |
| `GET/PATCH/DELETE /api/v1/lineups/:id` · `POST /:id/verification` · `POST /:id/duplicate`                                                                                     | lecteur · `edit`/`publish` (comme les stratégies) | Lineup, vérification, duplication                 |
| `PUT/DELETE /api/v1/lineups/:id/favorite`                                                                                                                                     | lecteur                                           | Favoris                                           |
| `POST /api/v1/lineups/:id/media?kind=` (corps : l'image) · `GET/PATCH/DELETE /media/:mediaId`                                                                                 | modification · lecteur                            | Captures (type réel, métadonnées retirées)        |
| `POST /api/v1/admin/maps/:slug/version` (`{confirmation: slug}`)                                                                                                              | `admin.referential.manage`                        | Nouvelle version de carte (lineups à revérifier)  |
| `GET /api/v1/maps/:slug/background?level=main\|lower`                                                                                                                         | connecté                                          | Radar ou étage inférieur                          |
| `GET/POST /api/v1/admin/map-extractions` · `GET /:id` · `POST /:id/cancel`                                                                                                    | `admin.referential.manage`                        | Extraction des radars (ADR 0012)                  |
| `POST /internal/map-extractor/claim` · `/jobs/:id/progress` · `PUT /jobs/:id/maps/:slug` · `POST /jobs/:id/finish`                                                            | Bearer `MAP_EXTRACTOR_TOKEN`                      | Service map-extractor (masquées dans OpenAPI)     |
| `POST /internal/collab/authorize`                                                                                                                                             | Bearer interne                                    | Autorisation d'un document collaboratif           |
| `GET/PUT /internal/collab/documents/:name`                                                                                                                                    | Bearer interne                                    | Chargement / enregistrement (époque, ADR 0016)    |

Leetify (v0.7) : endpoints et limites de l'API publique **non vérifiés** à ce jour (documentation
Swagger non lisible sans navigateur) ; à confirmer avant implémentation.

Collaboration (0.4.0) : `PATCH /api/v1/strategies/:id` n'exige `revision` que pour remplacer
`document` (contrôle de concurrence, 409) ; un tel remplacement, comme une restauration de
version, ouvre une nouvelle époque collaborative (`collabEpoch` dans le détail) et recharge les
sessions ouvertes. Le service collaboratif expose `POST /internal/revalidate` (Bearer interne,
réseau interne uniquement) que l'API appelle quand des droits changent.

Utility Lab (0.5.0) : les captures sont envoyées brutes (`Content-Type: image/png`, `image/jpeg`
ou `image/webp`, 4 Mio au plus) ; la réponse donne l'URL de service. Les identifiants de lineups
présents dans un document de stratégie (`lineupId` d'une grenade) sont recopiés dans
`strategy_lineups` à chaque écriture, pour les lineups du même espace uniquement.
