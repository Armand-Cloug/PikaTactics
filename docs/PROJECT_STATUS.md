# État du projet

Dernière mise à jour : 2026-12-17 (session 1). Version : **0.1.0** (`VERSION`), non publiée, aucun
commit (tout le dépôt est non suivi : le premier commit attend la demande du propriétaire).

## Terminé et vérifié

| Domaine                                 | Contenu                                                                                                                                      | Vérification                                                                                                                     |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo                                | npm workspaces + Turborepo, TS strict, ESLint, Prettier, versions exactes                                                                    | `turbo run lint typecheck test build` : 28/28                                                                                    |
| Base de données                         | Schéma Prisma 7 (utilisateurs, préférences, sessions, audit, équipes, membres), migration initiale, contrôle de dérive                       | Migrations appliquées (dev, test), `migrate:check` testé dans les deux sens                                                      |
| API                                     | Fastify 5, validation Zod, OpenAPI 3.1, erreurs uniformes, journaux masqués, rate limit Redis, en-têtes de sécurité, santé/version/métriques | 33 tests unitaires + 24 tests d'intégration (MariaDB/Redis réels)                                                                |
| Auth Steam                              | OpenID 2.0 complet : état anti-CSRF, vérification stricte, anti-rejeu, `check_authentication`, profil public facultatif                      | Intégration contre Steam simulé ; requête acceptée par le vrai Steam (formulaire de connexion affiché)                           |
| Sessions                                | Cookie `__Host-`, HMAC en base, expiration/inactivité, révocation, liste, purge                                                              | Intégration + E2E                                                                                                                |
| RBAC                                    | Rôles plateforme/équipe, matrice de permissions, gardes API, 404 non-membre, CLI admin auditée                                               | Unitaires + intégration                                                                                                          |
| Utilisateurs                            | Profil, préférences, export JSON, suppression avec règles                                                                                    | Intégration + E2E                                                                                                                |
| Équipes (minimal)                       | Création, détail, édition, suppression, départ, liste des membres                                                                            | Intégration + E2E                                                                                                                |
| Administration                          | Vue système, utilisateurs (recherche, ban, rôle), journal d'audit ; 404 sans permission                                                      | Intégration + E2E                                                                                                                |
| Web                                     | Accueil, connexion, confidentialité (brouillon), tableau de bord, équipes, paramètres, admin, 404/erreur ; CSP à nonce                       | E2E 14/14 (desktop + mobile) ; captures 1440/820/390 px revues                                                                   |
| Design system                           | Tokens Pika-PPT, polices OFL locales, 15 composants accessibles, contraste AA vérifié                                                        | Revue visuelle + calcul de contraste                                                                                             |
| i18n                                    | FR/EN complets (mêmes clés), préfixe obligatoire, préférence persistée                                                                       | E2E                                                                                                                              |
| Collaboration                           | Hocuspocus : contrôle d'origine, cookie, autorisation API en échec fermé, limites                                                            | 4 tests unitaires ; upgrade réel 403/101                                                                                         |
| Docker local                            | `docker-compose.dev.yml` (db, redis ; profil `stack` : migrate, api, collaboration, web)                                                     | Pile construite et saine ; E2E 14/14 contre les images                                                                           |
| Images de production                    | 4 Dockerfiles multi-étapes, non root, healthchecks, `--ignore-scripts`, base par digest                                                      | Construites localement (web 318 Mo, api 392 Mo, collab 284 Mo, migrate 852 Mo) ; Trivy 0.70 : 0 faille HIGH/CRITICAL corrigeable |
| Compose de déploiement                  | `docker-compose.yml` durci (lecture seule, `cap_drop`, réseaux internes, Traefik par labels)                                                 | `config` validé ; durcissement MariaDB/Redis testé en conteneurs jetables                                                        |
| Sauvegarde                              | Dump/restauration documentés, sauvegarde automatique avant migration                                                                         | Dump + restauration testés localement (base jetable)                                                                             |
| Référentiel cartographique (début v0.2) | `packages/cs2-data` : schéma Zod (repère 1024², zones, callouts, provenance obligatoire), carte **fictive** `dev-training-grounds`           | 7 tests + `npm run data:validate`                                                                                                |
| Documentation                           | README, AGENTS, ROADMAP, architecture, données, design, sécurité, déploiement, API, 9 ADR, spec Tactical Board                               | —                                                                                                                                |

## Écrit mais non exécuté

- **Workflows GitHub** (`ci`, `build`, `_deploy`, `deploy-preprod`, `deploy-prod`, `mirror-db`,
  `codeql`, dependabot) : validés par actionlint et zizmor (aucune alerte moyenne/haute), jamais
  lancés (dépôt non poussé). Les SHA des actions ont été résolus via `git ls-remote`.
- **Scripts de déploiement** (`deploy.sh`, `remote_deploy.sh`) : ShellCheck propre, logique
  relue ; jamais exécutés contre un serveur (aucune autorisation de déploiement).

## Partiel

- **Connexion Steam réelle** : le retour signé de Steam n'a pas été testé avec un vrai compte
  (connexion humaine nécessaire). Tout le reste du flux est couvert.
- **Équipes** : pas d'invitations, de rosters, de gestion des rôles ni de transfert (v0.4).
- **Page de confidentialité** : brouillon technique, non validé juridiquement.

## Non commencé

Tactical Board (éditeur, stratégies), Tactical Engine, collaboration documentaire, Utility Lab,
Economy Manager, Analytics Leetify, Training & Match Center, Community & Academy. Voir
[ROADMAP.md](ROADMAP.md).

## Blocages (décisions du propriétaire)

1. **DNS** : `preprod.pikatactics` et `www.preprod.pikatactics` (A → Utilla) déclarés par le
   propriétaire mais **pas encore publiés** par les serveurs faisant autorité (`meridian`/`dns.cloug.fr`,
   série SOA `2026060904` au 2026-12-17). `pikatactics.cloug.fr` et `www.` pointent à la fois vers
   Utilla et Allitu : la production (Allitu) exige de retirer l'entrée Utilla.
2. **Autorisation de déploiement**, utilisateur SSH `deploy`, environnements GitHub (`preprod`,
   `production`) et leurs secrets, exécution du miroir MariaDB.
3. **Empreinte SSH d'Allitu** à vérifier (Utilla vérifiée).
4. **Dépôt GitHub** : premier commit et push non effectués (attente de demande explicite).
5. **Cartes réelles** : ressources du jeu autorisées par le propriétaire (ADR 0010) ; reste à
   extraire radars et coordonnées des fichiers du jeu.
6. **Leetify** : documentation de l'API publique non lisible sans navigateur ; endpoints, quotas et
   conditions à confirmer avant v0.7.
7. Licence du projet : non choisie.

## Dette technique

- ESLint 9 (fin de support annoncée) en attendant la compatibilité ESLint 10 de `eslint-plugin-react`.
- Override `effect@3.22.6` (vulnérabilité transitive de Prisma) à retirer dès que possible.
- CSP `style-src 'unsafe-inline'` (ADR 0008).
- Image `migrate` volumineuse (852 Mo : dépendances de développement du package database) ;
  réductible en n'installant que le CLI Prisma.
- `next.config.ts` lit `API_INTERNAL_URL`/`PUBLIC_URL`/`COLLAB_PUBLIC_URL` du `.env` racine en
  développement (Next ne lit que `apps/web/.env*`).
- Pas encore de tests d'accessibilité automatisés (axe) ni de tests de charge.

## Tests exécutés (2026-12-17)

| Suite                                                                  | Résultat                       |
| ---------------------------------------------------------------------- | ------------------------------ |
| Unitaires (api 33, types 8, validation 7, collaboration 4, cs2-data 7) | 59/59                          |
| Intégration (`npm run test:integration`)                               | 24/24                          |
| E2E Playwright contre `npm run dev`                                    | 14/14 (+ 1 visuel optionnel)   |
| E2E Playwright contre la pile Docker (images de production)            | 14/14                          |
| Lint, typecheck, build, Prettier, OpenAPI à jour, `data:validate`      | OK                             |
| Gitleaks (fichiers à versionner), npm audit                            | Aucune fuite ; 0 vulnérabilité |

## Dernières décisions

ADR 0001 à 0009 (`docs/adr/`). Notables : Prisma 7.10 stable plutôt que RC 8 ; sessions serveur
HMAC ; routage même origine ; contrôle de dérive via `migrate dev --create-only` (faux positifs JSON
MariaDB) ; `style-src 'unsafe-inline'` ; plugins ESLint hors images ; alias réseau préfixés sur
`traefik_proxy`. Comme les autres projets : utilisateur SSH `deploy` fixé dans `deploy.sh`, lien
d'environnement GitHub écrit dans `_deploy.yml`, aucune variable GitHub (seul le secret
`SSH_DEPLOY_PRIVATE_KEY`). Correctif : `infra/deploy/.env.dist` était exclu par `.env.*` dans
`.gitignore`, donc absent du commit `INIT` (le déploiement aurait échoué).

## Environnement local laissé en place

- Conteneurs `pika-tactics-dev-db-1` et `pika-tactics-dev-redis-1` (loopback 3307/6380) ; bases
  `pika_tactics`, `pika_tactics_test`, `pika_tactics_e2e`, `pika_tactics_shadow`.
- Images locales `pika-tactics-dev-{web,api,collaboration,migrate}` (~1,7 Go) :
  `docker image rm` si inutiles.
- Navigateur Playwright Chromium dans `~/.cache/ms-playwright`.

## Prochaine étape recommandée

1. Le propriétaire relit le dépôt, demande le premier commit/push, configure GitHub (environnements,
   variables, secrets) et observe un premier passage de CI.
2. Tester une connexion Steam réelle en local (`npm run dev`, navigateur, vrai compte).
3. Démarrer le Tactical Board v0.2 à partir de `docs/specifications/tactical-board-v0.2.md` :
   modèle `Strategy` + migration, API CRUD avec permissions d'équipe, éditeur Konva/Zustand sur la
   carte fictive, undo/redo, sauvegarde/chargement, tests.
