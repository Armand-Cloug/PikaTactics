# 0019 — Analytics : intégration de l'API publique Leetify

Date : 2026-12-19 · Statut : acceptée · Complète : 0004, 0006

## Contexte

La v0.7.0 (section 16 de la mission) ajoute les statistiques de matchs via **l'API publique
officielle de Leetify, exclusivement**. Exigences : clé côté serveur, client centralisé, réponses
validées, délais, indisponibilités, limitation globale, cache Redis temporaire, déduplication,
gestion des 429 avec `Retry-After`, rafraîchissement maîtrisé, aucune métrique inventée, renommée,
recalculée ou remise à l'échelle, attribution conforme, aucune donnée Leetify persistée (base,
journaux, sauvegardes), état « non configuré » propre sans statistiques simulées, données
fictives des tests isolées.

### Documents relus le 2026-12-19

- Spécification OpenAPI 3.1 : `https://api-public-docs.cs-prod.leetify.com/swagger.json` (la page
  `https://api-public-docs.cs-prod.leetify.com/` n'est qu'une interface Swagger UI qui la charge).
- Conditions développeurs : `https://leetify.com/blog/leetify-api-developer-guidelines/` (billet
  du 20 juillet 2025).

Constats (sans extrapolation) :

| Point           | Documenté                                                                                                                                                                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Serveur         | `https://api-public.cs-prod.leetify.com`                                                                                                                                                                                                                         |
| Clé             | obligatoire (« It is not possible to use the API without a key »), `Authorization: Bearer <clé>` (ou en-tête `_leetify_key`), obtenue sur `https://leetify.com/app/developer`                                                                                    |
| Points d'accès  | `GET /v3/profile`, `GET /v3/profile/matches` (paramètre `steam64_id` ou `id`), `GET /v2/matches/{gameId}`, `GET /v2/matches/{dataSource}/{dataSourceId}` ; `GET /api-key/validate` cité dans la description (hors `paths`)                                       |
| Limites         | 60 requêtes/minute et 10 000/jour par clé (fenêtres fixes) ; au-delà : HTTP 429 avec `Retry-After` en secondes                                                                                                                                                   |
| Cache           | « You may temporarily cache API responses up to 8 hours […] Cached data must expire and be fetched again from the API. »                                                                                                                                         |
| Stockage        | pas de stockage au-delà du cache temporaire ; pas d'archives, d'historiques ni de jeux de données ; données devenues indisponibles supprimées des caches                                                                                                         |
| Attribution     | logo « Data Provided by Leetify » non modifié sur toute page affichant des données Leetify, relié à `https://leetify.com/` ; lien texte « View on Leetify » lisible (gras, souligné ou rose `#F84982`) ; jamais d'impression d'un produit officiel ou sponsorisé |
| Métriques       | présentées comme dans Leetify : pas de renommage, de remise à l'échelle (« Aim: 95 », pas « 95% »), ni de recalcul                                                                                                                                               |
| Confidentialité | l'API « aligns with the privacy settings » de Leetify ; champ `privacy_mode` ; règles détaillées non documentées                                                                                                                                                 |

Non documenté : comportement si `steam64_id` et `id` sont tous deux absents ou présents, corps
d'erreur hors 401/429, unités exactes de certaines métriques (les exemples de la spécification
mélangent `accuracy_head: 0.48` et `18.02`).

## Décision

### Client centralisé côté API (`apps/api/src/modules/analytics/leetify.client.ts`)

- **Clé** : variable serveur `LEETIFY_API_KEY`, jamais renvoyée, jamais journalisée (en-tête
  sortant non tracé, journaux limités au point d'accès, au statut et à la durée). Sans clé, le
  module répond `503 SERVICE_UNAVAILABLE` avec `details.reason = LEETIFY_NOT_CONFIGURED` et
  aucun appel n'est tenté.
- **Validation** : schémas Zod des seules structures documentées (`leetify.schemas.ts`). Types
  stricts, nombres acceptés `null`/absents (une métrique manquante s'affiche « — »), champs
  inconnus retirés. Les champs `bans` (sanctions sur d'autres plateformes) et
  `recent_teammates` ne sont pas conservés : aucune fonctionnalité ne les utilise ; `rank` et
  `rank_type` des matchs récents non plus (non affichés). Réponse non conforme :
  `LEETIFY_INVALID_RESPONSE`, jamais mise en cache, chemins des écarts journalisés sans les
  valeurs.
- **Tolérance champ par champ** (ajoutée le 19/12/2026, 0.9.0) : avec la clé réelle de la
  préproduction, `recent_matches[].rank_type` n'avait pas le type documenté (chaîne) et tout le
  profil était rejeté. Désormais (`parseLeetify`), un champ d'un type inattendu est **retiré**
  (affiché « — ») et la réponse revalidée ; elle n'est rejetée que si elle reste invalide
  (structure différente, `steam64_id` ou identifiant de match absent). Aucune valeur d'un autre
  type n'est transmise, convertie ni recalculée. Chaque anomalie est journalisée une fois par
  chemin générique (`recent_matches.*.rank_type`) avec le code, le type attendu, le type reçu et
  le nombre d'occurrences, jamais la valeur : `réponse Leetify partiellement ignorée` (servie)
  ou `réponse Leetify non conforme` (rejetée, avec les écarts bloquants).
- **Délai** : `LEETIFY_TIMEOUT_MS` (5 s par défaut, sous le délai de 8 s des appels serveur du
  web), redirections refusées.
- **Budget global** (Redis, script Lua atomique) : `LEETIFY_RATE_PER_MINUTE` (50) et
  `LEETIFY_RATE_PER_DAY` (9 000, UTC), sous les limites documentées. Hors budget : refus local
  `LEETIFY_BUDGET_EXHAUSTED` avec délai de reprise, sans solliciter Leetify.
- **429** : pause globale de la durée `Retry-After` (secondes ou date HTTP, bornée à 24 h,
  60 s si absente) ; pendant la pause, aucun appel sortant (`LEETIFY_RATE_LIMITED`,
  en-tête `Retry-After` renvoyé au client).
- **Pannes** : 5 échecs (5xx, réseau, délai) en 60 s ouvrent un coupe-circuit de 30 s.
- **401/403** : `LEETIFY_UNAUTHORIZED` (clé refusée), visible dans l'administration.
- **404** : `LEETIFY_NO_DATA` (profil absent ou privé) ; les entrées en cache du joueur sont
  supprimées immédiatement (donnée devenue indisponible).
- **Déduplication** : les requêtes identiques simultanées partagent un seul appel (par processus ;
  avec plusieurs instances de l'API, le cache Redis limite les doublons).

### Cache temporaire

- Redis uniquement, déjà configuré **sans persistance** (`--save '' --appendonly no`,
  `docker-compose.yml`) : rien n'atteint le disque ni les sauvegardes, qui ne couvrent pas Redis
  (`docs/deployment/backup-restore.md`).
- TTL configurables, **bornés à 28 800 s (8 h) par la validation de l'environnement** :
  `LEETIFY_CACHE_TTL_SECONDS` (profils et historiques, 30 min par défaut) et
  `LEETIFY_MATCH_CACHE_TTL_SECONDS` (détail d'un match, 6 h). L'expiration Redis garantit
  qu'aucune donnée n'est servie au-delà ; chaque réponse indique `fetchedAt` et `expiresAt`.
- Historique compacté : chaque match ne garde que la ligne du joueur concerné ; le détail complet
  (dix joueurs) n'est demandé qu'à l'ouverture d'un match.
- **Rafraîchissement maîtrisé** : `POST /api/v1/analytics/me/refresh` (CSRF, 10/min par client)
  au plus une fois toutes les `LEETIFY_MIN_REFRESH_SECONDS` (5 min) par utilisateur ; l'historique
  en cache est alors invalidé.
- Purge : bouton d'administration (journalisé) ; suppression du compte = suppression immédiate
  des entrées du joueur.
- **Aucune table** ne reçoit de donnée Leetify. Les compteurs d'usage de l'administration
  (appels, lectures en cache, 429, échecs, par jour UTC, 7 jours) sont des données Pika Tactics
  sans identifiant de joueur.

### Accès et confidentialité

- Routes adossées à Leetify : `requireAuth`, puis résolution du joueur :
  - `me` : l'utilisateur connecté (son SteamID64 issu de la connexion Steam, jamais saisi) ;
  - un autre utilisateur : visible **seulement** s'il partage une équipe avec le demandeur **et**
    a activé `shareLeetifyWithTeams` (préférence propre à Pika Tactics, désactivée par défaut,
    changement journalisé `user.analytics.sharing`, incluse dans l'export RGPD). Sinon : 404, sans
    révéler le compte ni son choix.
- Aucune recherche par SteamID arbitraire : la plateforme n'interroge Leetify que pour ses
  propres utilisateurs (et le budget est partagé par toute l'instance).
- Détail d'un match : servi seulement si le match figure dans l'historique (ou les matchs
  récents) du joueur résolu ; identifiant validé (`^[A-Za-z0-9-]{1,64}$`) avant tout appel.
- Page d'équipe : au plus 15 profils chargés (3 en parallèle) ; statut par membre (`ok`,
  `not_shared`, `no_data`, `unavailable`).
- Administration (`admin.integrations.manage`, nouvelle permission réservée à `ADMIN`) : état,
  budget, pause, coupe-circuit, dernière erreur, usage 7 jours, vérification de clé et purge du
  cache, journalisées (`admin.leetify.validate`, `admin.leetify.purge`).

### Affichage (web)

- Métriques avec **le nom du champ Leetify** (libellé dérivé du nom du champ, identique en
  français et en anglais, ex. `reaction_time_ms` → « Reaction Time (ms) ») et **la valeur
  reçue**, au séparateur décimal de la langue près ; aucune unité ni pourcentage ajouté, aucune
  moyenne, aucun écart, aucun total. Les regroupements (Visée, Utilitaires, Duels d'ouverture,
  Trades) sont des titres de section de Pika Tactics.
- Seul calcul de Pika Tactics, signalé comme tel : le décompte par carte des matchs récents
  renvoyés (nombre de matchs, résultats tels que Leetify les nomme).
- Attribution sur chaque page affichant des données : logo officiel blanc (fond sombre) servi tel
  quel depuis `apps/web/public/brand/leetify/` et relié à `https://leetify.com/`, mention de
  non-affiliation, fraîcheur du cache ; liens « View on Leetify » en gras, soulignés, rose
  `#F84982` (jeton `--color-leetify`) vers `https://leetify.com/app/profile/<steam64>` et
  `https://leetify.com/app/match-details/<id>`. Le logo n'est jamais plus visible que celui de
  Pika Tactics ni utilisé comme icône.
- Les données Pika Tactics (consentement de partage) sont visuellement distinguées des données
  Leetify (étiquette « Donnée Pika Tactics » / « Leetify »).

### Provenance du logo

Fichier « Leetify Badge White Large.png » (1000 × 427, PNG) du dossier public lié par le billet
des conditions développeurs (`https://drive.google.com/drive/folders/1FkJf6iseD3AOFtnOhyGkRp1fea_gKima`),
SHA-256 du fichier téléchargé
`2a26ce6b3bf2750318054ba11d57fc125d529b2462ef79fe88d0c718893f99bf`, réencodé sans
métadonnées (pixels inchangés) en `data-provided-by-leetify-white.png`.

### Tests

- Données fictives isolées dans `tests/fixtures/leetify-fictive.ts` (noms « fictif », carte
  fictive `dev-training-grounds`, identifiants `fff…`), jamais chargées par l'application.
- Intégration : transport HTTP simulé (`leetifyFetch` injecté) ; cache et TTL, déduplication,
  429 et pause, budget, délai, réponse non conforme, 404 et purge, coupe-circuit, droits,
  consentement, équipe, rafraîchissement, administration, suppression de compte, mode non
  configuré.
- E2E : serveur Leetify simulé sur `127.0.0.1:4555` démarré par Playwright
  (`tests/e2e/support/leetify-mock.ts`), API lancée avec une clé fictive.

## Conséquences

- Sans clé valide, le module affiche un état de configuration ; aucune valeur n'est simulée.
- Avant la mise en service : créer une clé Leetify, la renseigner dans le `.env` du serveur
  (jamais dans le dépôt), puis vérifier dans l'administration et **comparer l'affichage aux
  pages Leetify** (format et unités des métriques, non vérifiables sans clé réelle).
- Le budget est partagé par toute l'instance ; au-delà de quelques dizaines d'utilisateurs actifs,
  demander une limite supérieure à Leetify (procédure documentée : rôle « Public API Champion »
  sur leur Discord, hors périmètre de Pika Tactics).
- Hors périmètre (endpoint inexistant) : statistiques d'équipe agrégées calculées par Leetify,
  historique au-delà de ce que renvoie l'API, alertes, comparaison à des joueurs hors équipe.
