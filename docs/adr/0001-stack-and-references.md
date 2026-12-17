# 0001 — Stack et usage des projets de référence

Date : 2026-12-17 · Statut : acceptée

## Contexte

La mission impose une stack (Next.js App Router, Fastify, Prisma + MariaDB, Redis, Yjs/Hocuspocus,
next-intl, Tailwind, Radix/shadcn, Konva, Zustand, Turborepo, Vitest, Playwright, Docker, GitHub
Actions, GHCR, Traefik). `examples/` contient trois projets du même propriétaire.

## Décision

- Monorepo npm workspaces + Turborepo ; `apps/{web,api,collaboration}`, `packages/{database,types,validation,ui,eslint-config}`.
  Les packages `tactical-engine`, `cs2-data`, `economy-engine` seront créés avec leurs modules
  (v0.2, v0.6) plutôt que vides.
- Composants inspirés de shadcn/ui mais écrits dans `packages/ui` sur `radix-ui` (paquet unifié),
  sans générateur : un seul design system partagé.
- Références (`examples/`, lecture seule, ignoré par Git, exclu de Docker) :
  - **Pika-PPT** : direction visuelle (palette, polices OFL, biseaux), modèle de déploiement strict
    (hôtes fixes, `StrictHostKeyChecking=yes`, digest vérifié, `.env` jamais écrasé, verrou,
    restauration d'`IMAGE_TAG`), métadonnées de tags immuables. Sa carte Dust2 de démonstration et
    les radars Valve **ne sont pas repris** (droits non établis pour une diffusion publique ;
    depuis, les ressources du jeu sont autorisées, extraites du jeu : ADR 0010).
  - **BDE ENSAR** : workflows réutilisables, image de migration dédiée, miroir GHCR de MariaDB. Son
    repli `StrictHostKeyChecking=accept-new` n'est pas reproduit.
  - **Prancing Pika** : migrations au démarrage du conteneur — anti-modèle évité (migrations
    explicites, voir 0007).
- Aucune licence open source n'est ajoutée (décision réservée au propriétaire).

## Conséquences

Le dépôt ne redistribue aucune ressource issue des références. Les cartes réelles (v0.2) viennent
des fichiers du jeu (ADR 0010) ; pour les tests, une carte fictive explicitement
identifiée servira au développement.
