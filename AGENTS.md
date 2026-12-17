# Consignes pour les agents (et contributeurs)

À lire avant toute modification. Ces règles priment sur les habitudes par défaut.

## Objectif

Pika Tactics est une plateforme web **gratuite** de préparation tactique Counter-Strike 2 (hors
match) : Tactical Board, Playbook, Utility Lab, Economy Manager, Analytics (Leetify), équipes,
entraînements, matchs, communauté, académie, administration. Livraison progressive selon
[docs/ROADMAP.md](docs/ROADMAP.md) ; état réel dans [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md).
Hors périmètre définitif : Discord, analyse de démos, triche, overlay en jeu.

## Architecture et stack

Monorepo npm workspaces + Turborepo (détails : [docs/architecture/overview.md](docs/architecture/overview.md)).

- `apps/web` — Next.js 16 App Router, React 19, Tailwind 4, next-intl (FR/EN, préfixe de langue
  obligatoire), composants serveur qui appellent l'API avec le cookie de session.
- `apps/api` — Fastify 5 + Zod 4 (OpenAPI 3.1 généré dans `docs/api/openapi.json`), sessions
  serveur, RBAC, audit, CLI d'exploitation (`src/cli.ts`).
- `apps/collaboration` — Hocuspocus/Yjs, authentification par cookie lors de l'upgrade et
  autorisation déléguée à l'API (`/internal/collab/authorize`), en échec fermé.
- `packages/database` (Prisma 7 + MariaDB), `types` (rôles, permissions), `validation` (Zod
  partagé), `ui` (design system), `eslint-config`.
- Même origine en production : Traefik route `/api` → API, `/collab` → collaboration, le reste →
  web. `/internal/*` n'est jamais routé publiquement.

## Design

Direction « briefing tactique » issue de Pika-PPT : fond sombre `#0B0F14`, accent ambre, CT bleu /
T orange, Barlow Condensed (titres, capitales espacées), DM Sans (texte), JetBrains Mono (données),
biseaux, grille tactique discrète. Tokens dans `packages/ui/src/tokens.css`, règles dans
[docs/design/design-system.md](docs/design/design-system.md). Réutiliser les composants de
`@pika-tactics/ui` ; contraste AA, focus visible, `prefers-reduced-motion` respecté.

## Références dans examples/

Archives en lecture seule (ignorées par Git, exclues de Docker) : Pika-PPT (design, déploiement
strict, carte tactique de démonstration), BDE ENSAR (workflows réutilisables, image de migration),
Prancing Pika. Elles inspirent, elles ne se copient pas : aucun secret, aucune ressource ni donnée
de carte n'en est reprise. Constats détaillés : [docs/adr/0001-stack-and-references.md](docs/adr/0001-stack-and-references.md).

## Environnement

- La machine de développement **est le serveur de préproduction Utilla** (IP publique, Traefik et
  d'autres projets en production). Tout processus de développement écoute sur **127.0.0.1**
  (`HOST=127.0.0.1` par défaut dans l'API et la collaboration, `next dev -H 127.0.0.1`).
- Ne jamais toucher aux autres conteneurs, au réseau `traefik_proxy`, ni à Traefik.
- Pile de dev : `docker compose -f docker-compose.dev.yml` (projet `pika-tactics-dev`, ports
  loopback 3307/6380). Ne jamais lancer `docker system prune`, `compose down -v` ni supprimer de
  volume sans demande explicite.

## Interdits

- Modifier ou redistribuer `examples/` (lecture seule, ignoré par Git et Docker). Ne jamais en
  extraire de secret ni de ressource. Les ressources du jeu (radars, armes, icônes…) sont
  autorisées par le propriétaire, extraites des fichiers officiels du jeu avec leur provenance
  ([ADR 0010](docs/adr/0010-valve-game-assets.md)).
- Demander, stocker ou transmettre des identifiants Steam. Auth Steam OpenID 2.0 uniquement,
  vérifiée par `check_authentication`. SteamID64 toujours en chaîne.
- Créer un administrateur implicite, un compte par défaut ou une porte dérobée d'authentification
  (y compris « pour les tests »). Les E2E créent leurs sessions en base de test.
- `prisma db push` hors prototype local jetable ; migrations via `prisma migrate` uniquement.
- Construire des images sur un serveur, écraser le `.env` d'un serveur, déployer sans autorisation
  explicite du propriétaire, pousser ou publier sans demande.
- Afficher une fonctionnalité non livrée comme disponible, inventer des KPI ou des données de
  carte : coordonnées et callouts des vraies cartes viennent des fichiers du jeu ; pour les
  tests, la carte fictive `dev-training-grounds`, explicitement identifiée.
- Données Leetify (v0.7) : clé côté serveur, cache Redis ≤ 8 h, jamais en base, logs ou backups,
  attribution obligatoire, métriques non renommées ni recalculées.
- Relâcher un test, une règle de lint ou une validation pour obtenir un pipeline vert.

## Conventions

- TypeScript strict, ESM partout, `import type` pour les types. Pas de `any`.
- Validation d'entrée avec Zod (`packages/validation` si partagée web/API). Format d'erreur API
  unique `{ error: { code, message, requestId, details? } }`.
- Toute mutation `/api/*` exige l'en-tête `x-pika-csrf: 1` (client : `apps/web/src/lib/api-client.ts`).
- Autorisation **côté API** pour chaque route (`requireAuth`, `requirePlatformPermission`,
  `requireTeamPermission`) ; un non-membre reçoit 404. L'interface ne fait que refléter.
- Actions sensibles journalisées via `writeAudit` (jamais de secret dans `metadata`).
- Textes d'interface dans `apps/web/messages/{fr,en}.json` (mêmes clés) ; aucun texte en dur.
- Next.js 16 : `src/proxy.ts` remplace `middleware.ts`. Consulter `node_modules/next/dist/docs/`
  en cas de doute sur une API.
- Après modification du schéma Prisma : `npm run db:migrate:dev -- --name <nom>` puis
  vérifier `npm run migrate:check -w @pika-tactics/database` (base jetable).

## Vérifications avant de rendre la main

```bash
npm run format:check && npx turbo run lint typecheck test build
npm run test:integration        # nécessite la pile de dev (db, redis)
npm run test:e2e                # nécessite web + API démarrés
```

Ne déclarer « testé » que ce qui a été exécuté. Mettre à jour `docs/PROJECT_STATUS.md` en fin de
session.
