# État du projet

Dernière mise à jour : 2026-12-18 (session 2, suite). Version : **0.4.0-alpha.1** (`VERSION`).
Préproduction vérifiée en **0.2.1** (commit `a7c4def`). 0.3.0 commitée (`9d85017`) ; son
déploiement en préproduction n'a pas été vérifié ici. 0.4.0-alpha.1 : non commitée, non déployée.

## 0.4.0-alpha.1 — gestion d'équipe et playbooks (vérifié le 18/12/2026)

Première moitié de la v0.4 ([ADR 0015](adr/0015-team-management-and-playbooks.md)) ; la
collaboration en temps réel (Yjs, présence, commentaires, présentation synchronisée) suit en
0.4.0.

- **Invitations** par lien `/{langue}/invite#jeton` : jeton de 256 bits affiché une fois (seule
  son empreinte HMAC est en base), rôle à l'arrivée borné par celui de l'auteur, validité 1 h à
  7 j, 1 à 50 utilisations, réservation facultative à un SteamID64, révocation, liste avec
  statut. Aperçu puis acceptation après connexion Steam (le lien survit à l'aller-retour de
  connexion). Toute invitation inutilisable : même 404. Limites de débit, plafonds (50 membres,
  20 équipes par compte, 20 invitations actives), consommation atomique.
- **Membres** : changement de rôle et retrait selon la hiérarchie (rang strictement supérieur,
  jamais le propriétaire ni soi-même), rôles in-game (soi-même ou encadrement).
- **Transfert de propriété** (confirmation par l'identifiant de l'équipe) ; l'ancien
  propriétaire devient manager et peut alors quitter l'équipe.
- **Rosters** : 5 par équipe, titulaires (5 au plus), remplaçants, encadrement.
- **Playbooks** : sélections ordonnées de stratégies d'un espace (personnel ou équipe), notes,
  ordre, lien direct vers le Briefing ; brouillons masqués aux rôles qui ne les voient pas.
  **Partager** une stratégie personnelle avec une équipe = copie en brouillon dans l'équipe ; un
  joueur ne peut pas copier une stratégie de son équipe hors de l'équipe.
- Migration `20261218143339_teams_rosters_playbooks` ; export RGPD complété (playbooks,
  invitations créées, jamais de jeton).
- Mobile : rôle et actions des membres regroupés dans une colonne (les boutons sortaient de
  l'écran sur les captures 390 px).
- `turbo.json` : le typage du web (`next typegen && tsc`) passe avant son build, sinon il lisait
  des types de routes périmés quand une page est ajoutée.
- Tests : Prettier ; turbo lint/typecheck/test/build 35/35 ; unitaires 141/141 (validation 23,
  dont 9 nouveaux ; types 9, dont `canManageMember`) ; intégration 48/48 (dont
  `team-management.test.ts` : 6 scénarios d'accès interdits, isolation entre équipes, jeton
  jamais stocké, usage unique, réservation, expiration, révocation, transfert, rosters, playbooks,
  duplication entre espaces) ; E2E 21/21 (+1 visuel) dont `teams.spec.ts` (lien créé par le
  propriétaire, ouvert déconnecté, connexion, acceptation, lien refusé ensuite, rôle IGL, roster,
  playbook d'équipe, accès Briefing par l'invité) ; captures 1440/820/390 px revues (page
  d'équipe, invitation, playbook) ; `migrate:check` aligné ; OpenAPI régénéré.
- Non testé : flux réel avec Steam (les E2E créent les sessions en base) ; dialogues de
  transfert de propriété et de retrait de membre dans le navigateur (couverts par l'intégration
  côté API seulement).
- Déploiement : une **migration** (image `migrate`), aucune nouvelle variable dans `.env`.

## 0.3.0 — Tactical Engine complet (vérifié le 18/12/2026)

- **Briefing Mode** : page `/briefing/{id}` plein écran, lecture seule, étapes au clavier (phase
  suivante animée), notes en grand, choix de la ligne et de l'étage.
- **Versions nommées** ([ADR 0014](adr/0014-strategy-versions.md)) : copie côté serveur du
  document enregistré, liste, comparaison chiffrée, restauration avec sauvegarde automatique et
  contrôle de révision, suppression, audit, 50 par stratégie. Migration
  `20261218133715_strategy_versions`.
- **Variantes** (8 au plus, une variante part d'une phase principale) : sélecteur de ligne,
  phases communes partagées, panneau « Variante ».
- **Lasso** (`L`), **alignement** (6) et **répartition** (2), `Ctrl+A`.
- **Étages** : l'extracteur importe les radars `_lower` avec leur carte (migration
  `20261218134407_map_lower_level`), servis par `?level=lower` ; bascule d'étage, image clé
  `level`, « Passer à l'étage … ». Une nouvelle extraction est nécessaire pour remplir les étages
  des cartes déjà importées.
- Tests : Prettier ; turbo lint/typecheck/test/build 35/35 ; unitaires 131/131 (moteur 35, dont
  variantes 7 et lasso/alignement 3 ; extracteur 22) ; intégration 42/42 (versions, variantes et
  étages, étage inférieur) ; E2E 20/20 (+1 visuel ignoré) contre le build de production, dont
  `tactical-engine.spec.ts` (lasso + alignement, variante vérifiée en base, version, Briefing au
  clavier), passé 3 fois ; captures 1440/820/390 px revues (Briefing, multi-sélection, variante).
- Non testé : extraction réelle depuis Steam avec étages (testée avec un dépôt simulé
  seulement) ; rendu d'une vraie carte à deux étages dans le navigateur.
- Corrigé au passage : `Ctrl+A` sélectionnait le texte de la page (repéré sur les captures).
- Déploiement : deux **migrations** (appliquées par l'image `migrate`), aucune nouvelle variable
  dans `.env`.

## 0.3.0-alpha.1 — timeline du Tactical Engine (vérifié le 18/12/2026)

- Document v2 : phases (1–24 : nom, transition, notes) et images clés par phase (position,
  orientation, visibilité). Document v1 accepté et converti (création, enregistrement, lecture),
  sans migration de base. Spécification : [tactical-engine-v0.3.md](specifications/tactical-engine-v0.3.md).
- Éditeur : barre de timeline (lecture animée, navigation, ajout), panneau « Phase »,
  propriétés par phase, élément posé en phase k masqué avant k, raccourcis `Page ↑/↓` et `K`,
  mouvement réduit respecté.
- Tests : moteur 25/25 (dont 13 timeline), turbo 35/35, Prettier, intégration 39/39 (dont
  conversion v1 et refus des images clés invalides), E2E 18/18 contre le build de production
  (nouveau scénario timeline, 3 passages stables), captures 1440/820/390 px revues (phase 1 et
  phase 2).
- Corrigé au passage : l'E2E d'extraction n'était pas rejouable sur une base déjà utilisée
  (historique des exécutions précédentes) ; il supprime désormais ses anciens travaux.
- Suite livrée en 0.3.0 (ci-dessus).

## Profil Steam sans clé d'API (prévu 0.2.2, inclus dans 0.3.0-alpha.1)

- Symptôme : « Bonjour 76561198… » au lieu du pseudo (aucune `STEAM_WEB_API_KEY` configurée).
- Correctif : sans clé (ou si l'API officielle échoue), lecture du profil public
  `steamcommunity.com/profiles/<id>/?xml=1` (pseudo, avatar) : réponse bornée à 256 Kio, sans
  redirection, délai 4 s, SteamID vérifié, avatar limité à `*.steamstatic.com`. Profil relu à
  chaque connexion : **se déconnecter puis se reconnecter** après déploiement.
- Tests : 7 unitaires (CDATA, entités, avatar hors CDN, autre ID, erreurs, repli après 403),
  intégration (connexion complète, pseudo et avatar enregistrés) ; essai réel sur l'ID d'exemple
  de la documentation Valve.

## 0.2.1 — extraction des radars (vérifié le 17/12/2026)

- Extraction réelle depuis Steam, 3 passages en dev (conteneur durci, `/tmp` noexec) : 18 cartes,
  20,3 Mo téléchargés, 25–34 s, 2,8 Mo stockés ; 2e passage « inchangé », noms en double départagés.
- Tests : unitaires 103/103 (dont map-extractor 21), intégration 38/38, E2E 17/17 (+1 visuel)
  contre le build de production, turbo 35/35, Prettier, `migrate:check`, ShellCheck, Compose.
- `npm audit` : 0 vulnérabilité après surcharges (`adm-zip` 0.6.1 sous steam-user,
  `protobufjs` 7.6.6 sous steam-appticket). Trivy image map-extractor : 0 HIGH/CRITICAL corrigeable.
- Non exécuté : workflows GitHub (build 5 images, déploiement), script de déploiement sur serveur.
- Dette : npm 11 n'applique pas la surcharge `adm-zip` lors d'une installation incrémentale
  (bug workspaces) ; entrée ajoutée au lockfile depuis une installation neuve. Après un
  `npm install`, vérifier `npm ls adm-zip` (0.6.1). Retirer les surcharges quand steam-user
  corrigera ses dépendances. `npm ls` affiche « invalid » (affichage, sans effet sur `npm ci`).
- À faire par le propriétaire : `MAP_EXTRACTOR_TOKEN` dans le `.env` serveur avant de déployer
  ([preprod.md](deployment/preprod.md#passer-en-021-extraction-des-radars)).

## Terminé et vérifié

| Domaine                       | Contenu                                                                                                                                                                                                   | Vérification                                                                                                                            |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo                      | npm workspaces + Turborepo, TS strict, ESLint, Prettier, versions exactes                                                                                                                                 | `turbo run lint typecheck test build` : 28/28                                                                                           |
| Base de données               | Schéma Prisma 7 (utilisateurs, préférences, sessions, audit, équipes, membres), migration initiale, contrôle de dérive                                                                                    | Migrations appliquées (dev, test), `migrate:check` testé dans les deux sens                                                             |
| API                           | Fastify 5, validation Zod, OpenAPI 3.1, erreurs uniformes, journaux masqués, rate limit Redis, en-têtes de sécurité, santé/version/métriques                                                              | 33 tests unitaires + 24 tests d'intégration (MariaDB/Redis réels)                                                                       |
| Auth Steam                    | OpenID 2.0 complet : état anti-CSRF, vérification stricte, anti-rejeu, `check_authentication`, profil public facultatif                                                                                   | Intégration contre Steam simulé ; requête acceptée par le vrai Steam (formulaire de connexion affiché)                                  |
| Sessions                      | Cookie `__Host-`, HMAC en base, expiration/inactivité, révocation, liste, purge                                                                                                                           | Intégration + E2E                                                                                                                       |
| RBAC                          | Rôles plateforme/équipe, matrice de permissions, gardes API, 404 non-membre, CLI admin auditée                                                                                                            | Unitaires + intégration                                                                                                                 |
| Utilisateurs                  | Profil, préférences, export JSON, suppression avec règles                                                                                                                                                 | Intégration + E2E                                                                                                                       |
| Équipes (minimal)             | Création, détail, édition, suppression, départ, liste des membres                                                                                                                                         | Intégration + E2E                                                                                                                       |
| Administration                | Vue système, utilisateurs (recherche, ban, rôle), journal d'audit ; 404 sans permission                                                                                                                   | Intégration + E2E                                                                                                                       |
| Web                           | Accueil, connexion, confidentialité (brouillon), tableau de bord, équipes, paramètres, admin, 404/erreur ; CSP à nonce                                                                                    | E2E 14/14 (desktop + mobile) ; captures 1440/820/390 px revues                                                                          |
| Design system                 | Tokens Pika-PPT, polices OFL locales, 15 composants accessibles, contraste AA vérifié                                                                                                                     | Revue visuelle + calcul de contraste                                                                                                    |
| i18n                          | FR/EN complets (mêmes clés), préfixe obligatoire, préférence persistée                                                                                                                                    | E2E                                                                                                                                     |
| Collaboration                 | Hocuspocus : contrôle d'origine, cookie, autorisation API en échec fermé, limites                                                                                                                         | 4 tests unitaires ; upgrade réel 403/101                                                                                                |
| Docker local                  | `docker-compose.dev.yml` (db, redis ; profil `stack` : migrate, api, collaboration, web)                                                                                                                  | Pile construite et saine ; E2E 14/14 contre les images                                                                                  |
| Images de production          | 4 Dockerfiles multi-étapes, non root, healthchecks, `--ignore-scripts`, base par digest                                                                                                                   | Construites localement (web 318 Mo, api 392 Mo, collab 284 Mo, migrate 852 Mo) ; Trivy 0.70 : 0 faille HIGH/CRITICAL corrigeable        |
| Compose de déploiement        | `docker-compose.yml` durci (lecture seule, `cap_drop`, réseaux internes, Traefik par labels)                                                                                                              | `config` validé ; durcissement MariaDB/Redis testé en conteneurs jetables                                                               |
| Sauvegarde                    | Dump/restauration documentés, sauvegarde automatique avant migration                                                                                                                                      | Dump + restauration testés localement (base jetable)                                                                                    |
| Référentiel cartographique    | `packages/cs2-data` : carte **fictive** `dev-training-grounds` ; cartes réelles importées par l'administration (`game_maps`, radar dans le volume `assets`, provenance, callouts)                         | 7 tests + `data:validate` ; intégration (import, types refusés, image déguisée) ; E2E (déclarer, importer, activer, callout, recharger) |
| Tactical Board (v0.2)         | `packages/tactical-engine` (document, commandes, historique) ; éditeur Konva/Zustand : 11 outils, calques, sélection multiple, zoom/pan, undo/redo, raccourcis, liste accessible ; révision + conflit 409 | 12 unitaires ; E2E (créer, dessiner, annuler/rétablir, enregistrer, recharger, publier) ; captures 1440/820/390 px                      |
| Stratégies et Playbook (v0.2) | Modèle `Strategy` + migration `tactical_board` ; API équipe/personnel, duplication, publication ; bibliothèque filtrable ; stratégies récentes au tableau de bord ; export RGPD                           | 7 unitaires (validation) ; 5 tests d'intégration (permissions, conflits, documents invalides, suppression du compte, carte utilisée)    |
| Documentation                 | README, AGENTS, ROADMAP, architecture, données, design, sécurité, déploiement, API, 11 ADR, spec Tactical Board (implémentée, écarts)                                                                     | —                                                                                                                                       |

## Écrit mais non exécuté

- **Déploiement de la v0.2** : nouvelle migration (`tactical_board`, appliquée par l'image
  `migrate` après sauvegarde) et nouveau volume `pika-tactics_assets` (créé par Compose ;
  propriétaire `node` hérité de l'image). Images v0.2 non construites, pile Docker v0.2 non
  testée (E2E exécutés contre le build de production lancé hors Docker).
- **Workflows** : la CI et le build ont tourné sur GitHub ; le déploiement préproduction a été
  corrigé (secrets transmis au workflow réutilisable, tag par défaut = `VERSION`), relance réussie
  non confirmée.

## Partiel

- **Connexion Steam réelle** : le retour signé de Steam n'a pas été testé avec un vrai compte
  (connexion humaine nécessaire). Tout le reste du flux est couvert.
- **Équipes** : pas d'invitations, de rosters, de gestion des rôles ni de transfert (v0.4).
- **Page de confidentialité** : brouillon technique, non validé juridiquement.
- **Cartes réelles** : mécanisme d'import complet, **aucun radar réel importé** (extraction depuis
  `pak01_dir.vpk` puis import via `/admin/maps` sur chaque environnement). Callouts saisis à la
  main sur le radar.
- **Tactile** : un doigt dessine ou déplace ; pas de pincement (zoom par boutons). Non testé sur
  un appareil réel. Pas de brouillon local ni d'alignement (voir la spécification).

## Non commencé

Collaboration en temps réel (v0.4.0 : Yjs, présence, commentaires, présentation synchronisée), Utility Lab, Economy Manager, Analytics
Leetify, Training & Match Center, Community & Academy. Voir [ROADMAP.md](ROADMAP.md).

## Blocages (décisions du propriétaire)

1. **DNS production** : `pikatactics.cloug.fr` et `www.` pointent à la fois vers Utilla et Allitu ;
   retirer l'entrée Utilla avant la production.
2. **Empreinte SSH d'Allitu** à vérifier (Utilla vérifiée).
3. **Préproduction** : relancer « Deploy preprod » (tag vide = `VERSION`), puis première connexion
   Steam et attribution du rôle administrateur par la CLI (`grant-role`).
4. **Radars réels** : après déploiement 0.2.1, bouton « Lancer l'extraction » (`/admin/maps`).
5. **Leetify** : endpoints, quotas et conditions à confirmer avant v0.7.
6. Licence du projet : non choisie.
7. Fichier d'échange `..env.swp` à supprimer dans `/opt/pika-tactics` (sur le serveur).

## Dette technique

- ESLint 9 (fin de support annoncée) en attendant la compatibilité ESLint 10 de `eslint-plugin-react`.
- Override `effect@3.22.6` (vulnérabilité transitive de Prisma) à retirer dès que possible.
- CSP `style-src 'unsafe-inline'` (ADR 0008).
- Image `migrate` volumineuse (852 Mo : dépendances de développement du package database) ;
  réductible en n'installant que le CLI Prisma.
- `next.config.ts` lit `API_INTERNAL_URL`/`PUBLIC_URL`/`COLLAB_PUBLIC_URL` du `.env` racine en
  développement (Next ne lit que `apps/web/.env*`).
- Pas encore de tests d'accessibilité automatisés (axe) ni de tests de charge.
- E2E du Tactical Board en desktop uniquement (le projet mobile n'exécute que les tests
  `@responsive`).
- Les radars sont servis par l'API (Node) : un CDN ou un service statique sera préférable si le
  trafic augmente.

## Tests exécutés (2026-12-17, session 2)

| Suite                                                                                                   | Résultat                     |
| ------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Unitaires (api 36, tactical-engine 12, validation 14, types 8, cs2-data 7, collaboration 4)             | 81/81                        |
| Intégration (`npm run test:integration`, MariaDB/Redis réels)                                           | 31/31                        |
| E2E Playwright contre le build de production (API `NODE_ENV=test`, web standalone, comme la CI)         | 16/16 (+ 1 visuel optionnel) |
| Captures 1440/820/390 px (`E2E_VISUAL=1`) : tableau de bord, Board, éditeur, Playbook, admin des cartes | Revues                       |
| Console du navigateur (Playbook, Board, éditeur, admin carte, tableau de bord)                          | Aucune erreur                |
| `turbo run lint typecheck test build`, Prettier, OpenAPI régénéré                                       | OK                           |

Contrôle de dérive des migrations (`migrate:check`) : OK. Non exécutés cette session : images
Docker v0.2, pile `--profile stack`, Trivy, Gitleaks. `npm audit --omit=dev` : 0 vulnérabilité.

## Dernières décisions

- ADR 0010 : ressources du jeu autorisées (provenance enregistrée, carte fictive pour les tests).
- ADR 0011 : document tactique JSON versionné validé à l'écriture et à la lecture ; concurrence
  optimiste par révision (409 + choix explicite) ; radars importés par l'administration, stockés
  par contenu dans le volume `assets`, ni dans Git ni dans les images.
- Tokens de couleur `t`/`ct` renommés `side-t`/`side-ct` : `border-t` (largeur) entrait en
  collision avec la couleur T et colorait en orange les bordures supérieures de toute l'interface.
- Les éditeurs ne rafraîchissent plus la page après un enregistrement partiel (perte de saisie
  constatée sur les callouts) ; l'état local est mis à jour depuis la réponse de l'API.
- Antérieures : ADR 0001 à 0009 (`docs/adr/`).

## Environnement local laissé en place

- Conteneurs `pika-tactics-dev-db-1` et `pika-tactics-dev-redis-1` (loopback 3307/6380) ; bases
  `pika_tactics`, `pika_tactics_test`, `pika_tactics_e2e`, `pika_tactics_shadow`.
- Images locales `pika-tactics-dev-{web,api,collaboration,migrate}` (~1,7 Go) :
  `docker image rm` si inutiles.
- Navigateur Playwright Chromium dans `~/.cache/ms-playwright`.

## Prochaine étape recommandée

1. Le propriétaire relit et commite la 0.4.0-alpha.1, pousse, laisse passer la CI puis le build,
   et déploie en préproduction (une migration).
2. Sur la préproduction : créer une équipe, inviter un second compte Steam par lien, vérifier
   rôles, roster et playbook.
3. Puis 0.4.0 : édition collaborative (Hocuspocus/Yjs, une seule autorité de sauvegarde),
   présence et curseurs, commentaires, présentation synchronisée du Briefing.
