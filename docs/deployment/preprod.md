# Préproduction (Utilla)

> Préproduction en service : **0.8.0** (commit `6508faf`), déployée le 19/12/2026, conteneurs
> sains, `/api/version` et `/api/health/ready` vérifiés le même jour ; vérification fonctionnelle
> (connexion Steam réelle, radars, économie, Leetify) non faite. Chaque déploiement reste déclenché
> par le propriétaire. Prochaine étape : [« Passer en 0.9.0 »](#passer-en-090).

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
   collaboration, web et map-extractor, attend les healthchecks.

6. **Administrateur initial** : [politique de sécurité](../security/security-policy.md#administrateurs).

## Déployer une version

1. Un push sur `main` déclenche **Build images** : tags immuables `X.Y.Z-build.N.A` et `sha-<commit>`
   pour `web`, `api`, `collaboration`, `migrate`, `map-extractor` (Trivy, SBOM, provenance).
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

## Passer en 0.2.1 (extraction des radars)

La 0.2.1 ajoute le service `map-extractor` ([ADR 0012](../adr/0012-map-extraction-service.md)). Il
lui faut un jeton partagé avec l'API, **différent d'`INTERNAL_API_TOKEN`**. Sans lui, le
déploiement s'arrête avant toute modification avec le message « MAP_EXTRACTOR_TOKEN absent ou vide
dans .env ».

1. Sur la VM, une seule fois (la valeur n'est jamais affichée) :

   ```bash
   cd /opt/pika-tactics
   printf '\nMAP_EXTRACTOR_TOKEN=%s\n' "$(openssl rand -hex 32)" >> .env
   ```

2. Lancer **Build images** (si besoin) puis **Deploy preprod**. La migration
   `map_extraction_jobs` est appliquée automatiquement (sauvegarde préalable).
3. Dans **Administration → Cartes**, le panneau « Extraction depuis le jeu » doit afficher
   « Service prêt ». Cliquer sur **Lancer l'extraction** (environ 30 s, 20 Mo téléchargés). Les
   nouvelles cartes sont inactives : les vérifier, puis les activer (ou cocher « Activer les
   nouvelles cartes » avant de lancer).

Le service a besoin d'un accès sortant vers Steam (HTTPS) ; il n'ouvre aucun port.

## Passer en 0.7.0 (Analytics Leetify)

La migration `analytics_sharing` (une colonne, additive) est appliquée automatiquement. Sans clé,
le module Analytics s'affiche « non configuré » et n'appelle jamais Leetify.

1. Créer une clé développeur sur `https://leetify.com/app/developer` (compte du propriétaire).
2. Sur la VM, l'ajouter au `.env` sans l'afficher ni la passer en argument de commande (elle
   resterait dans l'historique du shell) : ouvrir le fichier avec un éditeur et renseigner
   `LEETIFY_API_KEY=`. Ne jamais la mettre dans le dépôt, la CI ou un ticket.
3. Relancer **Deploy preprod** (ou recréer seulement le conteneur `api`).
4. **Administration → Leetify** : « Configurée », puis **Vérifier la clé**.
5. Ouvrir **Analytics** avec un compte présent sur Leetify et comparer les valeurs affichées avec
   la page Leetify du même joueur (format et unités : non vérifiables sans clé réelle,
   [ADR 0019](../adr/0019-leetify-analytics.md)).

Accès sortant HTTPS vers `api-public.cs-prod.leetify.com` nécessaire depuis le conteneur `api`.

## Passer en 0.9.0

Depuis la 0.8.0 : aucune nouvelle variable ; une migration additive
(`20261219145054_community_academy`), appliquée automatiquement après la sauvegarde ; le rollback
vers la 0.8.0 reste possible ([modèle de données](../architecture/data-model.md#migrations)).

Après le déploiement, dans l'application (les étapes 2 et 3 seulement si elles n'ont pas déjà été
faites sur cette préproduction) :

1. Se connecter une première fois avec Steam, puis attribuer les rôles par la CLI :
   `docker compose exec api node dist/cli.js grant-role <steamId64> ADMIN` (et `MODERATOR` pour
   au moins une personne de confiance : la file des signalements n'a pas de traitement
   automatique).
2. **Administration → Cartes** : extraction des radars (0.2.1), activation, pool Active Duty
   (0.8), callouts des cartes utilisées par l'Academy.
3. **Administration → Économie** : « Extraire les règles », vérifier les 9 paramètres dans une
   source fiable, confirmer puis activer (sans version active : ni scénario d'achat ni exercice
   d'économie).
4. Contrôle fonctionnel : publier une stratégie d'essai, la signaler depuis un autre compte, la
   traiter dans **Administration → Modération** ; lancer un exercice généré.
5. `purge-media --dry-run` doit annoncer 0 capture orpheline.

## Vérifier

```bash
curl -fsS https://<domaine>/api/health/ready
curl -fsS https://<domaine>/api/version
cd /opt/pika-tactics && docker compose ps
docker compose logs --since 10m map-extractor    # « en attente de demandes »
```

## Ce que la CI ne fait jamais

Construire une image sur la VM, écraser `.env`, `docker compose down`, `docker system prune`,
supprimer un volume, désactiver la vérification de clé d'hôte, redémarrer MariaDB sans changement de
sa configuration.
