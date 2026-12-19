# Développement local

> La machine de développement actuelle est le serveur Utilla (IP publique). Tous les services de
> développement écoutent sur **127.0.0.1** ; les ports Docker sont publiés en loopback uniquement.
> Pour y accéder depuis un poste : `ssh -L 3000:127.0.0.1:3000 -L 4000:127.0.0.1:4000 <hôte>`.

## Prérequis

- Node 22 (`nvm use`, voir `.nvmrc`), npm 11.
- Docker avec Compose ≥ 2.24.

## Installation

```bash
npm ci                       # dépendances + génération du client Prisma (postinstall)
cp .env.example .env && chmod 600 .env
```

Dans `.env`, générer les secrets (jamais réutilisés ailleurs) :

```bash
sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=$(openssl rand -hex 32)|" .env
sed -i "s|^INTERNAL_API_TOKEN=.*|INTERNAL_API_TOKEN=$(openssl rand -hex 32)|" .env
```

`STEAM_WEB_API_KEY` est facultative (sans elle, le nom affiché est le SteamID64 jusqu'à saisie d'un
pseudo). `LEETIFY_API_KEY` aussi : vide, le module Analytics affiche son état « non configuré ».

## Services de données

```bash
docker compose -f docker-compose.dev.yml up -d --wait      # MariaDB 127.0.0.1:3307, Redis 127.0.0.1:6380
npm run db:migrate:dev                                      # applique les migrations (base pika_tactics)
```

Au premier démarrage, `infra/docker/mariadb/dev-init` crée aussi `pika_tactics_test`,
`pika_tactics_e2e` et `pika_tactics_shadow` (bases jetables) et donne à l'utilisateur `pika` les
droits nécessaires à Prisma — **développement uniquement**.

Ports déjà pris ? `PIKA_DB_PORT=3317 PIKA_REDIS_PORT=6390 docker compose -f docker-compose.dev.yml up -d`
puis adapter `DATABASE_URL`/`REDIS_URL` dans `.env`.

## Lancer l'application

```bash
npm run dev        # web http://localhost:3000 · API :4000 (docs : /api/docs) · collaboration :4100
```

L'API et la collaboration lisent le `.env` racine ; le web n'en reprend que `API_INTERNAL_URL`,
`PUBLIC_URL` et `COLLAB_PUBLIC_URL` (`next.config.ts`, développement uniquement). Le web réécrit `/api/*` vers `API_INTERNAL_URL`
(`http://127.0.0.1:4000`). `PUBLIC_URL` doit correspondre à l'URL ouverte dans le navigateur
(contrôle `Origin` des mutations et `return_to` Steam).

Premier administrateur : se connecter via Steam, puis
`npm run cli -w @pika-tactics/api -- grant-role <steamId64> ADMIN`.

## Pile complète en conteneurs (images de production)

```bash
docker compose -f docker-compose.dev.yml --profile stack up -d --build --wait
```

Construit les 5 images (`web`, `api`, `collaboration`, `migrate`, `map-extractor`), applique les migrations via
l'image `migrate`, puis démarre les services (ports loopback 3000/4000/4100, modifiables via
`PIKA_WEB_PORT`, `PIKA_API_PORT`, `PIKA_COLLAB_PORT`, `PIKA_PUBLIC_URL`). Les secrets sont lus dans
`.env` ; vides, l'API refuse de démarrer. Arrêt : `docker compose -f docker-compose.dev.yml --profile stack stop`.

## Extraction des radars du jeu

Le service `map-extractor` télécharge les radars officiels depuis Steam (connexion anonyme,
environ 20 Mo) quand un administrateur clique sur **Lancer l'extraction** dans Administration →
Cartes. En local, ajouter `MAP_EXTRACTOR_TOKEN=$(openssl rand -hex 32)` au `.env`, redémarrer
l'API, puis lancer le service dans Docker ou avec Node : voir
[map-extraction.md](../architecture/map-extraction.md#développement-local).

## Tests

```bash
npm run format:check && npx turbo run lint typecheck test build   # qualité + unitaires + build
npm run test:integration       # API (Fastify inject) + MariaDB/Redis réels, base pika_tactics_test
npm run test:e2e               # Playwright contre web + API démarrés (PUBLIC_URL)
E2E_VISUAL=1 npx playwright test --config tests/e2e/playwright.config.ts visual --project desktop
                               # captures 1440/820/390 px dans test-results/e2e/
npx playwright install chromium   # une fois, si le navigateur manque
```

Les E2E créent leurs sessions directement dans la base de test (fixture
`tests/e2e/support/sessions.ts`, refus si `DATABASE_URL` n'est pas une base locale de dev/test) :
aucune porte dérobée n'existe dans l'application. `E2E_BASE_URL` permet de cibler une autre pile
(ex. `http://localhost:3001`).

E2E contre des builds lancés hors Docker : la cible du proxy `/api` de Next est figée au build
(défaut `http://api:4000`, l'hôte Docker). Reconstruire le web avec l'environnement local avant
de le démarrer, sinon tout appel du navigateur échoue (`ENOTFOUND api` dans le journal du web) :

```bash
cd apps/web && set -a && . ../../.env && set +a && npx next build && npx next start -H 127.0.0.1
```

Un `npx turbo run build` lancé ensuite écrase ce build.

Analytics (0.7) : Playwright démarre une API Leetify **simulée** sur `127.0.0.1:4555`
(`tests/e2e/support/leetify-mock.ts`, données fictives de `tests/fixtures/leetify-fictive.ts`).
Lancer l'API des E2E avec `LEETIFY_API_KEY=e2e-leetify-key-fictive` et
`LEETIFY_API_BASE_URL=http://127.0.0.1:4555` (c'est ce que fait la CI) ; jamais avec une vraie
clé. La CI lance aussi l'API des E2E avec `RATE_LIMIT_GLOBAL_PER_MINUTE=3000` : toute la suite
partage l'adresse 127.0.0.1, donc un seul compteur de la limite globale (300/min suffit à le
dépasser) ; la limite elle-même est vérifiée par `tests/integration/rate-limit.test.ts`.

## Base de données

| Action             | Commande                                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Nouvelle migration | modifier `schema.prisma` puis `npm run db:migrate:dev -- --name <nom>`                                                                           |
| Contrôle de dérive | `DATABASE_URL=…/pika_tactics_test SHADOW_DATABASE_URL=…/pika_tactics_shadow npm run migrate:check -w @pika-tactics/database`                     |
| Client Prisma      | `npm run db:generate`                                                                                                                            |
| Contrat OpenAPI    | `npm run openapi -w @pika-tactics/api` → `docs/api/openapi.json`, après tout changement de route **ou de `VERSION`** (la CI régénère et compare) |

Ne jamais utiliser `prisma db push` sur une base partagée.
