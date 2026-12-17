# Préproduction (Utilla)

> **Aucun déploiement n'a encore été effectué.** Il requiert l'autorisation et la configuration
> explicites du propriétaire (étapes 1 à 4 ci-dessous). Rien n'est installé sur le serveur à ce jour.

Hôte : `utilla.cloug.fr` (fixe dans `.github/scripts/deploy.sh`). Répertoire : `/opt/pika-tactics`.
Projet Compose : `pika-tactics`. Traefik existant (réseau externe `traefik_proxy`, entrypoint
`websecure`, résolveur `letsencrypt`) : la stack n'en démarre pas d'autre.

## Mise en place (une fois, par le propriétaire)

1. **Domaine** : `preprod.pikatactics.cloug.fr` et `www.preprod.pikatactics.cloug.fr`, enregistrements
   A vers Utilla (51.75.18.143). `www.` est redirigé de façon permanente vers le domaine nu (routeur
   Traefik `pika-tactics-www`, certificat dédié). `DOMAIN=preprod.pikatactics.cloug.fr` dans le `.env`.
2. **Utilisateur de déploiement** sur la VM (sans sudo, membre du groupe `docker`) :

   ```bash
   sudo useradd --create-home --shell /bin/bash deploy        # si absent
   sudo usermod -aG docker deploy
   sudo install -d -o deploy -g deploy -m 700 /opt/pika-tactics
   sudo apt-get install -y rsync                                # prérequis
   ```

   Créer une paire de clés dédiée (`ssh-keygen -t ed25519 -N '' -f pika-tactics-preprod`), ajouter la
   clé publique à `~deploy/.ssh/authorized_keys`. Note : l'appartenance au groupe `docker` équivaut à
   un accès root sur la VM ; restreindre la clé (`restrict` dans `authorized_keys` si compatible).

3. **Empreinte SSH** : `.github/known_hosts` contient la clé d'Utilla, vérifiée le 2026-12-17
   (`SHA256:Sp5MjMXGTmHPNdNXtGzjUTeW0l1+7m2NQWHf7oYCZjY`). Toute différence bloque le déploiement.
4. **GitHub** : environnement `preprod` avec le seul secret `SSH_DEPLOY_PRIVATE_KEY` (clé privée,
   sans passphrase). Aucune variable : l'utilisateur SSH `deploy` est fixé dans
   `.github/scripts/deploy.sh`, le domaine servi est `DOMAIN` dans le `.env` du serveur et le lien
   affiché par GitHub (`https://preprod.pikatactics.cloug.fr`) est écrit dans `_deploy.yml`. Exécuter une fois le workflow **Mirror MariaDB** (image
   `ghcr.io/armand-cloug/pika-tactics/db:11.4`).
5. **Premier déploiement** (workflow **Deploy preprod**) : il copie `docker-compose.yml` et
   `.env.dist`, crée `/opt/pika-tactics/.env` à partir du modèle puis **s'arrête**. Sur la VM :

   ```bash
   cd /opt/pika-tactics && chmod 600 .env && nano .env    # DOMAIN + secrets (openssl rand -hex 32)
   ```

   Relancer le workflow : il démarre MariaDB et Redis, sauvegarde, migre, démarre api,
   collaboration et web, attend les healthchecks.

6. **Administrateur initial** : [politique de sécurité](../security/security-policy.md#administrateurs).

## Déployer une version

1. Un push sur `main` déclenche **Build images** : tags immuables `X.Y.Z-build.N.A` et `sha-<commit>`
   pour `web`, `api`, `collaboration`, `migrate` (Trivy, SBOM, provenance).
2. Lancer **Deploy preprod** : tag vide = `VERSION` (tag flottant, dernier build de `main`), ou un
   tag immuable `X.Y.Z-build.N.A`. Limite du tag flottant : si deux déploiements successifs
   utilisent `0.1.0`, la restauration automatique relance la nouvelle image (même tag). Pour un
   retour arrière fiable, redéployer le tag `-build` précédent.
3. Le script distant (`.github/scripts/remote_deploy.sh`) : verrou, contrôle du `.env` (format des
   valeurs, permissions), pull, **vérification des digests**, MariaDB/Redis démarrés sans
   recréation inutile, **sauvegarde** `backups/pre-deploy-*.sql.gz` (10 conservées), migrations
   (`prisma migrate deploy`), bascule atomique d'`IMAGE_TAG`, `up --wait`.
4. Échec après la bascule : l'ancien `IMAGE_TAG` est restauré et les anciens conteneurs relancés.
   Une migration déjà appliquée n'est pas annulée (d'où la règle expand/contract).

## Vérifier

```bash
curl -fsS https://<domaine>/api/health/ready
curl -fsS https://<domaine>/api/version
cd /opt/pika-tactics && docker compose ps
```

## Ce que la CI ne fait jamais

Construire une image sur la VM, écraser `.env`, `docker compose down`, `docker system prune`,
supprimer un volume, désactiver la vérification de clé d'hôte, redémarrer MariaDB sans changement de
sa configuration.
