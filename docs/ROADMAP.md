# Roadmap

Livraison progressive : une version n'est cochée que si elle fonctionne réellement et que ses
critères sont vérifiés. Les écarts sont documentés (ADR 0009). État courant :
[PROJECT_STATUS.md](PROJECT_STATUS.md).

Préproduction : 0.8.0 en service depuis le 19/12/2026 (conteneurs sains). Les cases « Déployée et
vérifiée en préproduction » restent décochées tant que la vérification fonctionnelle de chaque
version n'a pas été faite sur place ([preprod.md](deployment/preprod.md#passer-en-090)).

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

Reporté à la 0.9.0 (catalogue public et modération), **livré en 0.9.0** : notation, signalement
et visibilité publique ou par lien des lineups. En 0.5, « publier » signifie rendre visible dans
l'équipe.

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
statistiques, comparaisons autorisées, attribution conforme
([ADR 0019](adr/0019-leetify-analytics.md)).

- [x] Relecture de la spécification OpenAPI et des conditions développeurs Leetify
      (2026-12-19) : quatre points d'accès, 60/min et 10 000/jour, cache 8 h, attribution.
- [x] Client centralisé côté serveur : clé jamais exposée, réponses validées, délais, budget
      global (minute et jour), pause sur 429 selon `Retry-After`, coupe-circuit, déduplication,
      cache Redis temporaire sans persistance (TTL ≤ 8 h), rafraîchissement manuel limité.
- [x] Profil (classements, ratings, statistiques Aim, Utility, Opening, Trades), matchs récents,
      historique, détail d'un match, décompte par carte, liens « View on Leetify ».
- [x] Partage avec les équipes par consentement explicite (désactivé par défaut) ; vue d'équipe
      et comparaison côte à côte, sans métrique recalculée.
- [x] Résumé sur le tableau de bord ; suivi de l'utilisation de l'API dans l'administration
      (budget, 429, erreurs, vérification de clé, purge du cache).
- [x] État « non configuré » sans statistique simulée ; données fictives isolées dans les tests.
- [ ] Clé Leetify réelle configurée et affichage comparé aux pages Leetify (format et unités des
      métriques non vérifiables sans clé).
- [ ] Déployée et vérifiée en préproduction.

Non réalisable (aucun endpoint) : statistiques d'équipe calculées par Leetify, historique au-delà
de ce que renvoie l'API. Le lien vers le match Leetify depuis le Match Center est livré avec la
0.8.0.

## 0.8.0 — Training & Match Center

Calendrier, sessions, objectifs, exercices, scrims, préparation de matchs, veto, comptes rendus
([ADR 0020](adr/0020-training-and-match-center.md)).

- [x] Séances et scrims : calendrier mensuel et agenda, convocation (équipe, roster ou liste),
      disponibilités avec précision, plan construit à partir des stratégies, lineups, playbooks
      (import complet) et exercices de l'équipe, checklist, discussion, compte rendu, export
      iCalendar, séance liée au match qu'elle prépare.
- [x] Évaluation manuelle 1–5 des éléments de plan et des participants (présence, note, retour
      visibles du seul joueur concerné et de l'encadrement).
- [x] Bibliothèque d'exercices par équipe.
- [x] Objectifs collectifs et individuels mesurables, points de suivi saisis à la main, méthode de
      progression affichée ; métrique Leetify de référence montrée en lecture seule au membre
      concerné, jamais stockée.
- [x] Progression collective et individuelle : décomptes et moyennes de données saisies, avec leur
      effectif, sur 180 jours ; aucun indicateur composite.
- [x] Matchs BO1/BO3/BO5 : adversaire, compétition, roster, disponibilités, responsabilités,
      notes, checklist, discussion, compte rendu, export iCalendar.
- [x] Veto configurable : étapes, côtés et carte décisive modifiables, exemples marqués comme tels,
      contrôles de cohérence, planification, simulation, saisie du veto réel et cartes déduites.
- [x] Préparation par carte (stratégies, playbooks, lineups, scénarios d'achat de l'équipe),
      résultat saisi par l'équipe, lien vers un match de son propre historique Leetify.
- [x] Pool Active Duty géré dans l'administration ; fuseau horaire dans les paramètres.
- [x] Tableau de bord (14 prochains jours, objectifs actifs) et page d'équipe (30 jours).
- [ ] Déployée et vérifiée en préproduction.

Reporté (non affiché comme disponible) : notifications, récurrence des séances,
synchronisation bidirectionnelle de calendrier, veto partagé en temps réel avec l'adversaire.

## 0.9.0 — Community & Academy

Catalogue public, publications, notes, favoris, commentaires, duplication, modération, quiz,
exercices, progression ([ADR 0021](adr/0021-community-and-academy.md)). Inclut, venus de la
0.5.0 : notation, signalement et visibilité publique ou par lien des lineups de l'Utility Lab.

- [x] Publication volontaire d'un instantané figé (stratégie, lineup avec captures, playbook,
      exercice d'équipe, quiz), confirmation explicite, visibilité publique ou par lien privé
      révocable ; ressources d'équipe publiées dans l'équipe uniquement, par le propriétaire ou un
      manager ; mise à jour explicite, retrait.
- [x] Catalogue lisible sans compte : recherche, filtres (type, carte, camp, grenade, étiquette),
      tris (récentes, mieux notées à partir de 3 notes, plus copiées, plus mises en favori),
      profils publics d'auteur, « Mes publications » et favoris.
- [x] Notes 1–5 avec effectif affiché, favoris, commentaires à un niveau de réponse, copie
      indépendante en brouillon avec provenance, compteurs de copies.
- [x] Prévention des abus : comptes de 24 h pour noter et commenter, limites de débit, doublons
      refusés, liens limités, signalements (un ouvert par cible), aucun masquage automatique.
- [x] Modération : file des signalements triée par cible, masquage motivé, rétablissement,
      suppression, annulation des notes d'un compte, décisions journalisées.
- [x] Academy : quiz personnels et d'équipe (7 types de questions dans l'éditeur, zones et
      callouts sur le radar), exercices générés à partir de données réelles (callouts, économie,
      équipement, règles, lineups de l'espace) avec simulateur d'achat vérifié par le moteur
      économique, notation par l'API, explications, révision des erreurs, progression par thème
      sur 90 jours, historique, résultats d'équipe réservés à l'encadrement.
- [x] Export et suppression du compte étendus aux publications, interactions, quiz et tentatives.
- [ ] Déployée et vérifiée en préproduction.

Reporté (non affiché comme disponible) : notifications, masquage automatique, filtre de mots,
classement des auteurs, vignettes de radar dans les cartes du catalogue.

## 1.0.0 — Public release

Fonctionnalités stabilisées, audit de sécurité, tests complets, vérification des droits sur les
ressources, conformité aux conditions Steam et Leetify, performances, validation responsive,
accessibilité, documentation, sauvegardes et restaurations éprouvées, préparation au déploiement
public.

- [ ] 0.1.0 à 0.9.0 déployées et vérifiées en préproduction, dont une connexion Steam réelle.
- [ ] Données réelles en place : radars extraits et callouts saisis, référentiel économique
      vérifié et activé, clé Leetify vérifiée (métriques comparées avec Leetify).
- [ ] Audit de sécurité (revue des droits sur chaque ressource, en-têtes, dépendances, Trivy,
      Gitleaks).
- [ ] Accessibilité : tests automatisés (axe) dans les E2E, parcours clavier, lecteurs d'écran.
- [ ] Performances : tests de charge (API, collaboration), budgets de pages web.
- [ ] Conformité : conditions Steam et Leetify, page de confidentialité validée juridiquement,
      licence du projet choisie.
- [ ] Sauvegarde et restauration exercées sur un serveur.
- [ ] Production (Allitu) : DNS corrigé, empreinte SSH vérifiée, premier déploiement.

Reporté au-delà de la 1.0 (non planifié, jamais affiché comme disponible) : notifications,
récurrence des séances, synchronisation bidirectionnelle de calendrier, veto partagé en temps réel
avec l'adversaire, masquage automatique des contenus signalés, filtre de mots, classement des
auteurs, vignettes de radar dans le catalogue, pincement tactile sur le plateau.
