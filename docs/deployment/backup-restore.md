# Sauvegarde et restauration

> Dump et restauration testés en local le 2026-12-17 (base de dev restaurée dans une base jetable :
> tables, données et historique Prisma identiques). **Non exercés sur un serveur** : à valider en
> préproduction avant la mise en production.

## Ce qui est sauvegardé

| Donnée         | Sauvegarde                                                                                                                                |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| MariaDB        | Dump logique `mariadb-dump` (volume `pika-tactics_dbdata`)                                                                                |
| Fichiers       | Archive du volume `pika-tactics_assets` : radars importés (v0.2), captures des lineups (v0.5) et des publications de la communauté (v0.9) |
| Redis          | Rien : cache et état éphémère (et données Leetify, jamais sauvegardées)                                                                   |
| `.env` serveur | Par le propriétaire, hors du serveur, chiffré (contient les secrets)                                                                      |
| Images         | GHCR (tags immuables)                                                                                                                     |

## Automatique : avant chaque déploiement

`remote_deploy.sh` écrit `/opt/pika-tactics/backups/pre-deploy-<horodatage UTC>-<tag>.sql.gz`
(répertoire `700`, fichiers `600`) avant toute migration, et conserve les 10 plus récents. Un dump
en échec annule le déploiement.

## Manuel / planifié

```bash
cd /opt/pika-tactics
docker compose exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb-dump -uroot \
  --single-transaction --routines --triggers --events --databases pika_tactics' \
  | gzip -9 > "backups/manual-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
```

Fonds de carte (fichiers adressés par contenu, jamais modifiés une fois écrits) :

```bash
docker run --rm -v pika-tactics_assets:/data:ro -v "$PWD/backups:/backup" \
  debian:bookworm-slim tar -czf "/backup/assets-$(date -u +%Y%m%dT%H%M%SZ).tar.gz" -C /data .
```

Ils peuvent aussi être réimportés depuis les fichiers du jeu (provenance enregistrée en base).

Recommandé : tâche cron quotidienne (utilisateur `deploy`) + copie hors serveur chiffrée
(ex. `age`/`gpg` vers un stockage distinct). Rétention suggérée : 7 quotidiennes, 4 hebdomadaires.
Vérifier régulièrement qu'un dump se restaure (voir ci-dessous) : une sauvegarde non testée n'en est
pas une.

## Restauration

> Opération destructrice : écrase la base. Décision du propriétaire uniquement.

```bash
cd /opt/pika-tactics
docker compose stop api collaboration web                       # couper les écritures
gunzip -c backups/<fichier>.sql.gz | docker compose exec -T db sh -c \
  'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb -uroot'       # le dump contient CREATE DATABASE/USE
docker compose --profile migrate run --rm --no-deps migrate migrate status   # cohérence
docker compose up -d --wait api collaboration web
```

Si la sauvegarde précède une migration appliquée ensuite, redéployer le tag correspondant à la
sauvegarde (le déploiement ré-appliquera les migrations ultérieures si l'on redéploie une version
plus récente).

## Test de restauration (préproduction)

1. Dump de la préproduction.
2. Restauration dans une base jetable (`CREATE DATABASE pika_restore_test`, adapter le dump).
3. `prisma migrate status` sur cette base, comptage des tables principales.
4. Suppression de la base jetable.
