# Roadmap

Livraison progressive : une version n'est cochée que si elle fonctionne réellement et que ses
critères sont vérifiés. Les écarts sont documentés (ADR 0009). État courant :
[PROJECT_STATUS.md](PROJECT_STATUS.md).

## 0.1.0 — Foundations · _en cours de validation_

Monorepo, stack, MariaDB + Prisma, API Fastify, frontend Next.js, design system, navigation,
internationalisation FR/EN, authentification Steam, sessions, profil, permissions initiales,
Docker local et de production, CI/CD, healthchecks, tests, documentation.

Critères de validation :

- [x] Installation reproductible (`npm ci`, lockfile, versions exactes).
- [x] Build valide (`turbo run build`, 4 images Docker construites localement).
- [x] Migrations opérationnelles (dev, test, image `migrate`, contrôle de dérive).
- [x] Docker local fonctionnel (pile complète `--profile stack`, E2E passants dessus).
- [ ] Authentification réelle : flux Steam testé de bout en bout contre un Steam **simulé**
      (intégration) ; connexion avec un vrai compte Steam **non encore réalisée** (nécessite un
      navigateur interactif et un compte).
- [x] Navigation cohérente (desktop, tablette, mobile vérifiés en captures).
- [x] Deux langues fonctionnelles (FR/EN, changement persistant).
- [x] Aucune fausse fonctionnalité présentée comme terminée.
- [x] CI exécutée sur GitHub (verte selon le propriétaire ; images construites et publiées sur
      GHCR).
- [x] Déploiement préproduction : autorisé et configuré par le propriétaire ; version 0.2.0 en
      service sur Utilla, conteneurs sains (constaté le 17/12/2026).

## 0.2.0 — Tactical Board · _implémentée, en cours de validation_

Référentiel cartographique, import de fonds de cartes autorisés, callouts, éditeur, joueurs, objets,
trajectoires, grenades, annotations, zoom, pan, calques, undo/redo, sauvegarde, chargement, première
bibliothèque de stratégies (Playbook). Spécification et écarts :
[specifications/tactical-board-v0.2.md](specifications/tactical-board-v0.2.md).

Critères de validation :

- [x] Éditeur utilisable au clavier et à la souris (raccourcis, liste textuelle des éléments ;
      E2E).
- [x] Sauvegarde/chargement fiables : intégration (révision, conflit 409, documents invalides) et
      E2E (rechargement après enregistrement et après publication).
- [x] Undo/redo testé (unitaires + E2E).
- [x] Permissions d'équipe appliquées aux stratégies (intégration : non-membre 404, brouillons,
      publication).
- [ ] Cartes réelles : import manuel avec provenance (intégration + E2E) et **extraction
      automatique depuis Steam** (0.2.1, ADR 0012) vérifiée en développement : 18 radars réels
      importés (build 27459479). Reste à lancer l'extraction en préproduction.
- [ ] Déployée et vérifiée en préproduction.

Écarts documentés dans la spécification : pas de pincement tactile, pas de brouillon local, pas
d'alignement ni de lasso (reportés en v0.3).

**0.2.1** — Extraction automatique des radars depuis les fichiers officiels du jeu : service
`map-extractor` dédié, déclenché par un bouton de l'administration
([ADR 0012](adr/0012-map-extraction-service.md)). Ajout non prévu dans la mission initiale ; il
remplace l'extraction manuelle sur un poste, qui bloquait le critère « cartes réelles ». Étages
inférieurs et callouts nommés du jeu : plus tard (v0.3).

## 0.3.0 — Tactical Engine

Timeline complète, keyframes, animations, phases, événements, variantes, embranchements,
versionnement, Briefing Mode. Reportés de la v0.2 : alignement/distribution, sélection au lasso,
étages des cartes (`de_nuke_lower`…, déjà repérés par l'extraction). Spécification :
[tactical-engine-v0.3.md](specifications/tactical-engine-v0.3.md).

- [x] Phases, images clés (position, orientation, visibilité), animation entre phases, notes de
      phase — **0.3.0-alpha.1** ([ADR 0013](adr/0013-timeline-phases-and-keyframes.md)) :
      unitaires, intégration, E2E.
- [x] Briefing Mode (présentation plein écran, lecture seule, clavier) — **0.3.0**.
- [x] Versionnement (versions nommées, comparaison, restauration avec sauvegarde automatique)
      — **0.3.0** ([ADR 0014](adr/0014-strategy-versions.md)).
- [x] Variantes et embranchements (une variante part d'une phase principale) — **0.3.0**.
- [x] Lasso, alignement et distribution — **0.3.0**.
- [x] Étages des cartes (radar `_lower` extrait, bascule d'étage, image clé `level`) — **0.3.0**.
- [ ] Déployée et vérifiée en préproduction.

Interprétation documentée : les « événements » sont les apparitions / disparitions d'éléments
à une phase et les notes de phase (pas d'événement minuté à l'intérieur d'une phase).

## 0.4.0 — Teams & Collaboration

Équipes (complément), roster, invitations, RBAC avancé (gestion des rôles, transfert de propriété),
édition collaborative (Yjs), présence, playbooks partagés, présentation synchronisée. Livrée en
deux temps : gestion d'équipe d'abord (**0.4.0-alpha.1**), collaboration en temps réel ensuite
(**0.4.0**).

- [x] Invitations par lien secret (durée, utilisations, réservation à un SteamID, révocation)
      — **0.4.0-alpha.1** ([ADR 0015](adr/0015-team-management-and-playbooks.md)).
- [x] Gestion des membres : rôle d'équipe, rôles in-game, retrait, selon la hiérarchie
      — **0.4.0-alpha.1**.
- [x] Transfert de propriété — **0.4.0-alpha.1**.
- [x] Rosters (titulaires, remplaçants, encadrement) — **0.4.0-alpha.1**.
- [x] Playbooks partagés (sélections ordonnées de stratégies, notes) et partage d'une stratégie
      personnelle avec une équipe — **0.4.0-alpha.1**.
- [x] Édition collaborative (Yjs/Hocuspocus), présence, curseurs, sélections, reconnexion,
      modifications hors ligne conservées en mémoire, révocation en cours de session — **0.4.0**
      ([ADR 0016](adr/0016-realtime-collaboration.md)).
- [x] Commentaires sur les stratégies (phase, élément, réponses, résolution, modération)
      — **0.4.0**.
- [x] Présentation synchronisée (le présentateur pilote le Briefing, suivi désactivable)
      — **0.4.0**.
- [ ] Déployée et vérifiée en préproduction.

## 0.5.0 — Utility Lab

Bibliothèque de lineups, création, médias, recherche, filtres, association aux stratégies
([ADR 0017](adr/0017-utility-lab.md)).

- [x] Bibliothèque par carte et version de carte, espaces personnel et d'équipe, droits des
      stratégies, brouillon / publiée.
- [x] Création et modification : placement sur le radar, étage, geste (déplacement, clic),
      position de départ, visée, instructions, `setpos` (placement exact si la carte est
      calibrée), lien vidéo externe, tags, difficulté.
- [x] Captures (PNG, JPEG, WebP) : type réel vérifié, métadonnées retirées, quotas, accès
      contrôlé.
- [x] Recherche (sans accents) et filtres, favoris, duplication (vers un autre espace).
- [x] Vérification (déclarative, testée en jeu, ne fonctionne plus) et obsolescence « à
      revérifier » aux changements de version de carte (automatiques ou déclarés par un
      administrateur).
- [x] Association aux stratégies : insertion dans le Tactical Board, lien dans l'inspecteur,
      « lineups de la phase » dans le Briefing ; lineups dans les playbooks.
- [ ] Déployée et vérifiée en préproduction.

Reporté à la 0.9.0 (catalogue public et modération) : notation, signalement et visibilité
publique ou par lien des lineups. En 0.5, « publier » signifie rendre visible dans l'équipe.

## 0.6.0 — Economy Manager

Référentiel économique (sources et dates de vérification), moteur économique, achats, inventaires,
drops, simulations collectives, prévisions multi-rounds, tests complets du moteur
([ADR 0018](adr/0018-economy-manager.md)).

- [x] Référentiel versionné extrait des fichiers officiels du jeu (prix, primes, camps, limites,
      noms FR/EN) par le service d'extraction, avec build, manifeste, fichiers sources et écarts
      entre versions.
- [x] Paramètres absents des fichiers (loss bonus, prolongations, casque seul…) : valeurs
      « à confirmer » avec source obligatoire avant toute activation.
- [x] Moteur `@pika-tactics/economy-engine` indépendant de l'interface : achats, inventaires,
      drops, limites, restrictions de camp, rounds, loss bonus, plafond, prévisions, catégories,
      achat automatique par priorités, estimation adverse ; tests du moteur.
- [x] Scénarios d'achat (personnels et d'équipe) : budgets, inventaires conservés, rôles,
      priorités, jusqu'à quatre propositions comparées, achats impossibles signalés, prévisions,
      économie adverse avec hypothèses, inconnues et niveau de confiance, liaison à une stratégie.
- [ ] Paramètres documentés confirmés avec une source par l'administrateur et version activée
      en préproduction (aucune vérification web n'a été possible pendant le développement).
- [ ] Déployée et vérifiée en préproduction.

## 0.7.0 — Analytics

Client API Leetify, cache (≤ 8 h), quotas, profils, historique de matchs accessible via l'API,
statistiques, comparaisons autorisées, attribution conforme. Prérequis : relecture des conditions et
de la documentation Leetify (endpoints non vérifiés à ce jour).

## 0.8.0 — Training & Match Center

Calendrier, sessions, objectifs, exercices, scrims, préparation de matchs, veto, comptes rendus.

## 0.9.0 — Community & Academy

Catalogue public, publications, notes, favoris, commentaires, duplication, modération, quiz,
exercices, progression. Inclut, venus de la 0.5.0 : notation, signalement et visibilité publique
ou par lien des lineups de l'Utility Lab.

## 1.0.0 — Public release

Fonctionnalités stabilisées, audit de sécurité, tests complets, vérification des droits sur les
ressources, conformité aux conditions Steam et Leetify, performances, validation responsive,
accessibilité, documentation, sauvegardes et restaurations éprouvées, préparation au déploiement
public.
