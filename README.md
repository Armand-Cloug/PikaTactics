# Pika Tactics

Plateforme web gratuite de préparation tactique pour les équipes **Counter-Strike 2** : stratégies,
stuffs, économie, entraînements et suivi d'équipe, hors match. Aucune interaction avec le client du
jeu, aucun avantage en partie.

> **État : v0.9.0.** Socle (authentification Steam, sessions, équipes et RBAC, FR/EN, Docker,
> CI/CD), Tactical Board avec timeline, Briefing et collaboration en temps réel, Playbook, Utility
> Lab, Economy Manager, Analytics (API publique Leetify), Training & Match Center (séances,
> objectifs, matchs, veto configurable), Community Hub (publications figées, notes, copies,
> modération) et Academy (quiz, exercices générés à partir de données réelles, révisions). À venir :
> version publique 1.0. Voir [docs/ROADMAP.md](docs/ROADMAP.md) et
> [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md) (ce qui est réellement testé).
>
> Pika Tactics n'est ni affilié à Valve ni à Leetify. Données de statistiques fournies par
> [Leetify](https://leetify.com/) via son API publique.

## Stack

| Couche           | Choix                                                                       |
| ---------------- | --------------------------------------------------------------------------- |
| Monorepo         | npm workspaces + Turborepo, TypeScript strict                               |
| Web              | Next.js 16 (App Router, `proxy.ts`), React 19, Tailwind 4, Radix, next-intl |
| API              | Fastify 5, Zod 4 (validation + OpenAPI 3.1), pino                           |
| Données          | MariaDB 11.4, Prisma 7 (adaptateur MariaDB), Redis 8                        |
| Collaboration    | Hocuspocus / Yjs (édition à plusieurs, présence, Briefing piloté)           |
| Authentification | Steam OpenID 2.0 uniquement, sessions serveur                               |
| Tests            | Vitest (unitaires, intégration), Playwright (E2E)                           |
| Livraison        | Docker multi-étapes, GHCR, GitHub Actions, Traefik existant                 |

## Démarrage rapide (développement)

Prérequis : Node 22 (`.nvmrc`), npm 11, Docker avec Compose ≥ 2.24.

```bash
npm ci                                                   # installe + génère le client Prisma
cp .env.example .env                                     # puis générer les secrets (voir le fichier)
docker compose -f docker-compose.dev.yml up -d --wait    # MariaDB (127.0.0.1:3307) + Redis (127.0.0.1:6380)
npm run db:migrate:dev                                   # applique les migrations sur la base de dev
npm run dev                                              # web :3000, API :4000, collaboration :4100 (loopback)
```

Ouvrir <http://localhost:3000>. La connexion Steam fonctionne en local : Steam redirige vers
`PUBLIC_URL`. Premier administrateur : voir [docs/security/security-policy.md](docs/security/security-policy.md#administrateurs).

Guide complet : [docs/deployment/local-development.md](docs/deployment/local-development.md).

## Commandes

| Commande                                      | Rôle                                                     |
| --------------------------------------------- | -------------------------------------------------------- |
| `npm run dev`                                 | Tous les services en mode watch                          |
| `npm run build`                               | Build de production (turbo)                              |
| `npm run lint` / `typecheck` / `format:check` | Qualité                                                  |
| `npm test`                                    | Tests unitaires (Vitest, tous les packages)              |
| `npm run test:integration`                    | API réelle + MariaDB + Redis (base `pika_tactics_test`)  |
| `npm run test:e2e`                            | Playwright contre une pile démarrée (`PUBLIC_URL`)       |
| `npm run db:migrate:dev`                      | Créer/appliquer une migration (développement uniquement) |
| `npm run cli -w @pika-tactics/api -- <cmd>`   | CLI d'exploitation (rôles, purge des sessions/captures)  |

## Structure

```
apps/
  web/            Next.js : pages publiques, espace connecté, administration
  api/            Fastify : auth Steam, équipes, stratégies, lineups, économie, Leetify, séances
                  et matchs, communauté, Academy, modération, admin, CLI
  collaboration/  Hocuspocus : édition à plusieurs authentifiée (Yjs)
  map-extractor/  Extraction des radars et de l'économie depuis les fichiers de CS2 (ADR 0012)
packages/
  database/       Schéma Prisma, migrations, client, image de migration
  tactical-engine/ Document tactique, commandes, timeline, liaison Yjs
  economy-engine/ Moteur économique CS2 (achats, rounds, prévisions)
  cs2-data/       Carte fictive de test, référentiels partagés
  types/          Rôles, permissions (RBAC), constantes partagées
  validation/     Schémas Zod partagés web/API
  ui/             Design system (tokens, composants accessibles)
  eslint-config/  Configuration ESLint interne
tests/            integration/ (Vitest) et e2e/ (Playwright)
infra/            Docker (init MariaDB dev), modèle .env serveur
docs/             Architecture, sécurité, déploiement, ADR, API
.github/          CI, build d'images, déploiement, scripts
```

`examples/` contient des projets de référence en lecture seule : ignoré par Git, exclu des images
et des contextes de build. Aucune ressource n'en est redistribuée.

## Documentation

- [Architecture](docs/architecture/overview.md) · [Modèle de données](docs/architecture/data-model.md)
- [Design system](docs/design/design-system.md)
- [Modèle de menaces](docs/security/threat-model.md) · [Politique de sécurité](docs/security/security-policy.md)
- [Développement local](docs/deployment/local-development.md) · [Préproduction](docs/deployment/preprod.md) · [Production](docs/deployment/production.md) · [Sauvegardes](docs/deployment/backup-restore.md) · [Dépannage](docs/deployment/troubleshooting.md)
- [API](docs/api/README.md) · [Décisions (ADR)](docs/adr/)
- [Consignes pour agents](AGENTS.md)

## Mentions

Pika Tactics n'est pas affilié à Valve Corporation. Counter-Strike est une marque de Valve
Corporation ; les ressources du jeu (cartes, armes, icônes) appartiennent à Valve Corporation et
sont utilisées avec l'accord du propriétaire du projet ([ADR 0010](docs/adr/0010-valve-game-assets.md)).

Licence : aucune licence open source n'a été choisie à ce stade ; tous droits réservés au
propriétaire du dépôt.
