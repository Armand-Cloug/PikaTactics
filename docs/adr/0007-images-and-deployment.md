# 0007 — Images, migrations explicites et déploiement strict

Date : 2026-12-17 · Statut : acceptée

- Quatre images construites **en CI uniquement** : `web` (Next standalone), `api`, `collaboration`
  (bundles esbuild + dépendances de production), `migrate` (`prisma migrate deploy`). Base
  `node:22-bookworm-slim` par digest, `turbo prune`, `npm ci --ignore-scripts`, utilisateur `node`,
  `HEALTHCHECK`. MariaDB : miroir GHCR `pika-tactics/db:11.4` ; Redis par digest.
- Tags immuables `X.Y.Z-build.N.A` et `sha-<commit>` ; `X.Y.Z` seulement sur tag git `vX.Y.Z`.
  Trivy bloquant, SBOM et provenance attestés.
- Migrations : service `migrate` lancé par le déploiement **après sauvegarde**, jamais au
  démarrage de l'API ; règle expand/contract pour permettre le rollback applicatif.
- Déploiement (modèle Pika-PPT étendu) : hôtes fixes, `known_hosts` versionné, digests vérifiés
  sur la VM, `.env` serveur jamais écrasé (seul `IMAGE_TAG` remplacé atomiquement), restauration
  automatique, aucun `down`/`prune` global, MariaDB non recréée sans changement. Production :
  confirmation saisie + environnement GitHub protégé.
- Durcissement Compose : lecture seule, `cap_drop: ALL` (MariaDB : capacités minimales testées),
  `no-new-privileges`, limites mémoire/PIDs, réseaux internes, aucun port publié.
