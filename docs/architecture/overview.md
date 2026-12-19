# Architecture — vue d'ensemble

## Composants

```
                 Internet (HTTPS)                                 Steam (connexion anonyme)
                       │                                                    ▲
              ┌────────▼────────┐  Traefik partagé (hors stack,             │ réseau « egress »
              │  Host(DOMAIN)   │  réseau traefik_proxy)            ┌───────┴───────┐
              └─┬──────┬──────┬─┘                                   │ map-extractor │ aucun port
     /collab    │      │ /api │   reste                             └───────┬───────┘
        ┌───────▼─┐  ┌─▼──────▼─┐  ┌────────────┐                           │
        │ collab  │  │   api    │  │    web     │  Next.js (SSR, CSP à nonce)
        │ :4100   │  │  :4000   │◄─┤   :3000    │  composants serveur → API interne
        └────┬────┘  └─┬────┬───┘  └────────────┘                           │
             │ /internal│    │◄─────────── /internal/map-extractor ─────────┘
             └──────────┘    │          réseau « app » (interne, alias pika-tactics-api,
                             │          pika-tactics-collab : /internal/revalidate)
                     ┌───────▼─────┬──────────┐  réseau « backend » (interne, sans sortie)
                     │  MariaDB    │  Redis   │
                     └─────────────┴──────────┘
```

- **web** (`apps/web`) — Next.js 16 App Router. Pages sous `/[locale]` (FR/EN). Les composants
  serveur appellent l'API via `API_INTERNAL_URL` en transmettant uniquement le cookie de session
  (`src/lib/api-server.ts`). Les composants client appellent `/api/*` en même origine avec l'en-tête
  anti-CSRF (`src/lib/api-client.ts`). `src/proxy.ts` gère la langue et la CSP par nonce. Aucune
  logique d'autorisation ne vit uniquement dans le web : il reflète ce que l'API autorise.
- **api** (`apps/api`) — Fastify 5. Seule autorité pour les données et les permissions. Modules :
  `auth` (Steam OpenID, sessions), `users`, `teams`, `admin`, `system` (santé, version, métriques),
  `maps`, `strategies`, `playbooks`, `lineups`, `economy`, `analytics`, `training`, `matches`,
  `events`, `community`, `academy`, `internal` (appels service à service, jamais routés
  publiquement). CLI : `src/cli.ts` (rôles, purge des sessions et des captures orphelines).
- **collaboration** (`apps/collaboration`, 0.4.0) — Hocuspocus/Yjs, **une seule instance**,
  autorité sur l'état courant des stratégies ouvertes (`strategy:<id>:<époque>`). Vérifie `Origin`
  lors de l'upgrade WebSocket, lit le cookie de session, puis demande à l'API
  (`POST /internal/collab/authorize`, jeton Bearer interne) si l'utilisateur peut ouvrir le
  document et s'il peut le modifier (échec fermé). Charge et enregistre par l'API
  (`/internal/collab/documents/:name`), sans accès à la base. Revérifie les droits toutes les
  30 s et sur signal de l'API (`POST /internal/revalidate`, réseau interne, alias
  `pika-tactics-collab`). Impose l'identité dans la présence (curseurs, sélections,
  présentateur du Briefing). Détails : [ADR 0016](../adr/0016-realtime-collaboration.md).
- **map-extractor** (`apps/map-extractor`, 0.2.1) — extraction des radars depuis les fichiers
  officiels de CS2, déclenchée à la main dans l'administration. Interroge l'API
  (`/internal/map-extractor/*`, jeton `MAP_EXTRACTOR_TOKEN` dédié), télécharge anonymement les
  seuls blocs utiles du dépôt Steam, décode les textures (Source2Viewer-CLI) et envoie chaque radar
  à l'API, qui le revalide et le stocke. Depuis la 0.6, il extrait aussi le référentiel économique
  (tâche `ECONOMY`, [ADR 0018](../adr/0018-economy-manager.md)). Aucun port, aucun accès à la base, à Redis ni au volume des
  radars. Détails : [map-extraction.md](map-extraction.md), [ADR 0012](../adr/0012-map-extraction-service.md).
- **MariaDB 11.4** — données persistantes (Prisma 7, adaptateur `@prisma/adapter-mariadb`).
- **Redis 8** — état éphémère : état/nonce Steam OpenID, limitation de débit, signal de vie de
  l'extracteur, cache temporaire et budget d'appels Leetify (TTL ≤ 8 h,
  [ADR 0019](../adr/0019-leetify-analytics.md)). Aucune persistance (pas de RDB/AOF).

## Requête authentifiée

1. Le navigateur envoie le cookie `__Host-pika_session` (HttpOnly, Secure, SameSite=Lax).
2. L'API hache le jeton (HMAC-SHA256 avec `SESSION_SECRET`) et cherche la session : non révoquée,
   non expirée (30 j), active (7 j), utilisateur non banni.
3. Pour une mutation : en-tête `x-pika-csrf: 1`, `Origin` égal à `PUBLIC_URL`, `Sec-Fetch-Site`
   non `cross-site`. Sinon 403.
4. Garde de route : `requireAuth`, `requirePlatformPermission(...)`, `requireTeamPermission(...)`
   (non-membre → 404 pour ne pas révéler l'existence d'une équipe).
5. Les actions sensibles écrivent un `AuditLog`.

## Connexion Steam (OpenID 2.0)

1. `GET /api/v1/auth/steam/login?returnTo=/fr/...` : état aléatoire stocké dans Redis (10 min) et
   dans un cookie ; redirection 303 vers `steamcommunity.com/openid/login`.
2. `GET /api/v1/auth/steam/callback` : vérification de l'état (cookie = Redis, usage unique),
   contrôle strict de l'assertion (`ns`, `mode`, `op_endpoint`, `return_to` exact, `claimed_id` =
   `identity` au format Steam, champs signés, âge du nonce ≤ 5 min), anti-rejeu du nonce (Redis),
   puis **vérification directe** `check_authentication` auprès de Steam.
3. Pseudo et avatar Steam, relus à chaque connexion : API officielle si `STEAM_WEB_API_KEY` est
   définie, sinon (ou en cas d'échec) profil public `steamcommunity.com/profiles/<id>?xml=1`.
   Avatar limité à `*.steamstatic.com` ; en cas d'échec, le SteamID64 est affiché.
4. Création/mise à jour de l'utilisateur, session, audit `auth.login`, redirection vers `returnTo`
   (chemin local validé uniquement).

Steam OpenID 2.0 n'est **pas** OAuth 2.0 / OIDC : aucun jeton d'accès, aucune donnée privée,
aucun mot de passe ne transite par Pika Tactics.

## Organisation du code

| Chemin                               | Contenu                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| `apps/api/src/config`                | Lecture et validation de l'environnement (Zod, échec au démarrage)               |
| `apps/api/src/plugins`               | Contexte, erreurs, sécurité (session, CSRF, en-têtes), docs, métriques           |
| `apps/api/src/middleware`            | Gardes d'autorisation                                                            |
| `apps/api/src/modules/*`             | Routes + services par domaine                                                    |
| `apps/web/src/app/[locale]`          | Routes publiques, `(app)` = espace connecté                                      |
| `apps/web/src/features/*`            | Composants client par domaine (formulaires, dialogues)                           |
| `apps/web/src/lib`                   | Clients API serveur/client, registre des modules, config                         |
| `apps/web/src/features/collab`       | Session collaborative (provider, présence, état de connexion)                    |
| `apps/web/src/features/lineups`      | Utility Lab : bibliothèque, formulaire, radar, captures, fiche (0.5)             |
| `apps/api/src/modules/lineups`       | Lineups, captures, favoris, liens avec les stratégies (0.5)                      |
| `apps/api/src/lib/image-sanitize.ts` | Vérification du type réel et retrait des métadonnées des images                  |
| `apps/web/src/features/economy`      | Economy Manager : bibliothèque, éditeur de scénario, analyses (0.6)              |
| `apps/api/src/modules/economy`       | Référentiel économique (versions, activation), scénarios d'achat (0.6)           |
| `apps/web/src/features/analytics`    | Analytics : profil, matchs, équipe, attribution Leetify (0.7)                    |
| `apps/api/src/modules/analytics`     | Client Leetify (cache, budget, 429), accès et consentement (0.7)                 |
| `apps/web/src/features/training`     | Training Center : plan, participants, objectifs, exercices (0.8)                 |
| `apps/web/src/features/matches`      | Match Center : veto, préparation, résultat, roster (0.8)                         |
| `apps/web/src/features/events`       | Commun séances/matchs : calendrier, disponibilités, checklist (0.8)              |
| `apps/api/src/modules/training`      | Séances, exercices, objectifs, progression (0.8)                                 |
| `apps/api/src/modules/matches`       | Matchs, veto, cartes jouées, lien Leetify, préparation (0.8)                     |
| `apps/api/src/modules/events`        | Socle commun, agenda personnel, export iCalendar (0.8)                           |
| `apps/api/src/modules/community`     | Publications, instantanés, interactions, copies, signalements, modération (0.9)  |
| `apps/api/src/modules/academy`       | Quiz, générateurs d'exercices (fonctions pures), tentatives notées (0.9)         |
| `apps/web/src/features/community`    | Catalogue, détail des instantanés, publication, commentaires (0.9)               |
| `apps/web/src/features/academy`      | Lecteur de tentative, éditeur de quiz, radar cliquable, simulateur d'achat (0.9) |
| `apps/collaboration/src`             | Serveur Hocuspocus : authentification, documents, présence                       |
| `packages/tactical-engine`           | Modèle de document, commandes, timeline, réparation, liaison Yjs                 |
| `packages/economy-engine`            | Moteur économique CS2 : règles, achats, rounds, prévisions (0.6)                 |
| `packages/types`                     | Rôles, matrice de permissions, constantes partagées                              |
| `packages/validation`                | Schémas Zod partagés                                                             |
| `packages/ui`                        | Tokens et composants du design system                                            |

## Modules et disponibilité

La navigation (`apps/web/src/lib/modules.ts`) liste les douze modules, tous livrés depuis la 0.9.
Un module non livré serait affiché avec sa version prévue, sans lien ni page : aucune
fonctionnalité fictive. Voir [ROADMAP](../ROADMAP.md).

Le Community Hub (`/[locale]/community`) et le catalogue des cartes actives sont lisibles sans
compte ; toute action (noter, commenter, copier, signaler) exige une session.

## Observabilité

- Journaux JSON (pino) avec `requestId` propagé (`x-request-id`), données sensibles masquées
  (cookies, en-têtes d'autorisation, jetons, query strings).
- `GET /api/health/live`, `GET /api/health/ready` (MariaDB + Redis), `GET /api/version`,
  `GET /api/metrics` (Bearer `METRICS_TOKEN`, sinon 404), `/healthz` (web), `/health/live` et `/health/ready` (collab, nombre de connexions).
- Healthchecks Docker sur chaque image ; `docker compose up --wait` les attend.
