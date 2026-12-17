# 0002 — Versions : Prisma 7.10 stable, TypeScript 6.0, override `effect`

Date : 2026-12-17 · Statut : acceptée

## Décision

- **Prisma 7.10.1** : le tag npm `latest` pointait vers une préversion 8 (RC) ; une RC n'est pas
  retenue pour une base de production. Générateur `prisma-client` (ESM), adaptateur
  `@prisma/adapter-mariadb`.
- **TypeScript 6.0.3** : `typescript-eslint` 8.x exige `< 6.1`.
- **Override `effect@3.22.6`** : corrige GHSA-7589-6fvf-x4pw (dépendance transitive de
  `@prisma/config`, versions ≤ 3.22.0). `npm ls` le signale « invalid » : attendu. À retirer quand
  Prisma embarque une version corrigée.
- Versions exactes partout (`save-exact`), Node 22 LTS (`.nvmrc`), images de base par digest.

## Conséquences

Dependabot propose les mises à jour ; chaque saut majeur (Prisma 8, TypeScript 7) fera l'objet
d'une ADR.
