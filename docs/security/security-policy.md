# Politique de sécurité

## Signaler une vulnérabilité

Ne pas ouvrir de ticket public. Contacter le propriétaire du dépôt en privé (GitHub Security
Advisories du dépôt, « Report a vulnerability », une fois le dépôt publié). Inclure : composant,
version (`/api/version`), étapes de reproduction, impact. Aucune donnée personnelle réelle dans le
rapport.

## Administrateurs

Aucun compte n'est administrateur par défaut, aucun mot de passe n'existe, et la présence d'un
compte en base ne confère aucun droit. L'attribution initiale se fait **uniquement** par un
opérateur ayant un accès shell au serveur, à partir d'un SteamID64 connu :

1. La personne se connecte une première fois via Steam (le compte est créé avec le rôle `USER`).
2. L'opérateur vérifie le SteamID64 (profil Steam de la personne, par un canal sûr).
3. Sur le serveur :

   ```bash
   cd /opt/pika-tactics
   docker compose exec api node dist/cli.js grant-role 7656119XXXXXXXXXX ADMIN
   docker compose exec api node dist/cli.js list-admins
   ```

   En développement : `npm run cli -w @pika-tactics/api -- grant-role <steamId64> ADMIN`.

4. L'action est journalisée (`admin.role.bootstrap`, acteur « système »).

Ensuite, un administrateur peut changer les rôles depuis l'interface (`admin.roles.manage`), sauf
le sien ; chaque changement est audité (`admin.user.role`, ancien et nouveau rôle). Retrait d'un
administrateur : `grant-role <steamId64> USER` par CLI.

Rôles : `USER` (par défaut), `MODERATOR` (accès administration + modération, sans gestion des
rôles ni bannissement), `ADMIN` (toutes les permissions de plateforme). Matrice :
`packages/types/src/permissions.ts`.

## Secrets

| Secret                            | Où                                                      | Rotation                                              |
| --------------------------------- | ------------------------------------------------------- | ----------------------------------------------------- |
| `SESSION_SECRET`                  | `.env` serveur                                          | Invalide toutes les sessions (reconnexion)            |
| `INTERNAL_API_TOKEN`              | `.env` serveur (api + collaboration)                    | Redémarrer api et collaboration ensemble              |
| `MAP_EXTRACTOR_TOKEN`             | `.env` serveur (api + map-extractor), ≠ jeton interne   | Redémarrer api et map-extractor ensemble              |
| `METRICS_TOKEN`                   | `.env` serveur (facultatif)                             | Mettre à jour le collecteur                           |
| `DB_PASSWORD`, `DB_ROOT_PASSWORD` | `.env` serveur                                          | Procédure manuelle MariaDB (`ALTER USER`) puis `.env` |
| `STEAM_WEB_API_KEY`               | `.env` serveur (facultatif)                             | Régénérer sur steamcommunity.com/dev                  |
| `LEETIFY_API_KEY`                 | `.env` serveur (v0.7, jamais côté navigateur)           | Selon Leetify                                         |
| `SSH_DEPLOY_PRIVATE_KEY`          | Secret d'environnement GitHub (`preprod`, `production`) | Nouvelle paire, mise à jour `authorized_keys`         |

Règles : `.env` serveur en `chmod 600`, jamais écrasé par la CI, jamais copié dans un chat, un
ticket ou un log ; secrets générés sur la machine cible (`openssl rand -hex 32`). `.env.example` et
`infra/deploy/.env.dist` ne contiennent aucune valeur réelle. Gitleaks bloque la CI en cas de fuite
dans l'historique.

## Fichiers téléversés

- Radars (administration) : PNG, WebP ou JPEG revalidés (signature, dimensions, taille), clés dérivées
  du contenu (ADR 0011).
- Captures de lineups (0.5.0, [ADR 0017](../adr/0017-utility-lab.md)) : PNG, JPEG ou WebP, type
  réel vérifié (l'extension et le type déclaré ne suffisent pas), 4 Mio et 64–4096 px au plus,
  images animées refusées, métadonnées retirées (EXIF dont la position GPS, XMP, commentaires),
  nom de stockage aléatoire, quotas par espace, accès contrôlé par la lineup, servies avec
  `nosniff` et une CSP `sandbox`. Aucun SVG ni HTML utilisateur n'est servi.
- Liens externes (vidéos) : validés, jamais récupérés côté serveur.

## Données personnelles

Collecte minimale (voir la page « Confidentialité », brouillon non validé juridiquement) : SteamID64
public, nom et avatar Steam publics, pseudo et présentation saisis, préférences, appartenances,
sessions, audit. Export JSON et suppression de compte en libre-service. Aucun traceur tiers.

## Leetify (v0.7.0)

Mise en œuvre détaillée dans l'[ADR 0019](../adr/0019-leetify-analytics.md) : clé uniquement
côté serveur (`LEETIFY_API_KEY`, jamais renvoyée ni journalisée) ; réponses validées ; cache
Redis sans persistance, TTL borné à 8 h par la configuration ; aucune donnée Leetify en base,
dans les journaux (point d'accès, statut et durée ; pour une réponse non conforme, chemins et
types des champs, jamais leurs valeurs) ni dans les sauvegardes ; budget
global sous les limites documentées, pause sur 429 ; attribution « Data provided by Leetify »
reliée à leetify.com et liens « View on Leetify » ; métriques ni renommées ni recalculées ;
statistiques d'un coéquipier visibles seulement avec son consentement explicite. Conditions
relues le 2026-12-19, à revérifier à chaque évolution de l'intégration.

## Dépendances et chaîne d'approvisionnement

- Versions exactes (`save-exact`), lockfile versionné, `npm ci --ignore-scripts` en CI et dans les
  images (seul script autorisé : moteur Prisma dans l'image `migrate`).
- `npm audit` bloquant sur les dépendances de production (niveau high), Dependabot hebdomadaire.
- Actions GitHub épinglées par SHA, images de base par digest, `GITHUB_TOKEN` en lecture par défaut.
- Images : utilisateur non root, système de fichiers en lecture seule, `cap_drop: ALL`,
  `no-new-privileges`, scan Trivy bloquant (CRITICAL/HIGH corrigeables), SBOM et provenance.
