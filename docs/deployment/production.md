# Production (Allitu)

> **Non déployé.** Prérequis bloquants : autorisation explicite du propriétaire, domaine public,
> vérification de l'empreinte SSH d'Allitu, environnement GitHub `production` protégé.

Hôte : `allitu.cloug.fr` (fixe dans `.github/scripts/deploy.sh`). Même structure que la
préproduction : `/opt/pika-tactics`, projet `pika-tactics`, Traefik existant (`traefik_proxy`).

## Mise en place

Reprendre les étapes de [preprod.md](preprod.md) avec ces différences :

1. **Empreinte SSH** : la clé `allitu.cloug.fr` de `.github/known_hosts` provient du dépôt Pika-PPT
   et **n'a pas été revérifiée**. Sur Allitu, par un canal sûr :
   `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` doit afficher
   `SHA256:gG/PnXYCADLEa6P1WkaH2cv1cqHOZHXeCwQ8OXh2TAg`. Sinon, corriger `known_hosts` par une
   revue de code avant tout déploiement.
2. **Environnement GitHub `production`** : relecteurs requis, branche `main` uniquement, secret
   `SSH_DEPLOY_PRIVATE_KEY` (clé distincte de la préproduction). Utilisateur SSH `deploy` fixé
   dans `deploy.sh` ; domaine dans le `.env` du serveur (`DOMAIN`), lien GitHub
   `https://pikatactics.cloug.fr` écrit dans `_deploy.yml`.
3. **Secrets** distincts de la préproduction (jamais copiés d'un environnement à l'autre).
4. `API_DOCS_ENABLED` reste `false` (défaut).

## Déployer

Promouvoir **le tag exact validé en préproduction** : workflow **Deploy production**, champ
`image_tag`, et saisir `deploy-prod` dans le champ de confirmation. Le job de garde refuse toute
autre saisie et toute branche autre que `main`. Les relecteurs de l'environnement approuvent
ensuite.

Release versionnée : mettre à jour `VERSION`, créer le tag git `vX.Y.Z` (après accord du
propriétaire) ; **Build images** publie alors aussi le tag `X.Y.Z` (refusé s'il existe déjà).

## Rollback

Relancer **Deploy production** avec le tag précédent. Les migrations étant additives
(expand/contract), l'ancienne version reste compatible avec le schéma. Si une migration doit être
annulée : restauration de la sauvegarde pré-déploiement ([backup-restore.md](backup-restore.md)),
décision du propriétaire uniquement.

## Exploitation

- Santé : `/api/health/ready`, `docker compose ps` (healthchecks).
- Journaux : `docker compose logs --since 1h api` (JSON, sans secret ni cookie).
- Métriques : `GET /api/metrics` avec `Authorization: Bearer $METRICS_TOKEN` (si défini).
- Sessions : `docker compose exec api node dist/cli.js purge-sessions` (automatique toutes les 6 h).
- Captures orphelines (lineups et publications) : `docker compose exec api node dist/cli.js purge-media --dry-run`
  (liste), puis sans `--dry-run` (supprime les fichiers de `ASSETS_DIR/media` absents de la base
  et vieux de plus d'une heure). À lancer après une restauration ou un incident de stockage.
- Nettoyage d'images : option `prune_images` du workflow (images Pika Tactics inutilisées depuis
  7 jours uniquement, jamais `system prune`).
