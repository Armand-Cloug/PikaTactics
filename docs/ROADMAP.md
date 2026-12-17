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
- [ ] CI exécutée sur GitHub (workflows écrits et validés par actionlint/zizmor, jamais lancés :
      dépôt non poussé).
- [ ] Déploiement préproduction (en attente d'autorisation et de configuration du propriétaire).

## 0.2.0 — Tactical Board

Référentiel cartographique, import de fonds de cartes autorisés, callouts, éditeur, joueurs, objets,
trajectoires, grenades, annotations, zoom, pan, calques, undo/redo, sauvegarde, chargement, première
bibliothèque de stratégies (Playbook). Spécification de départ :
[specifications/tactical-board-v0.2.md](specifications/tactical-board-v0.2.md).

Critères : éditeur utilisable au clavier et à la souris, sauvegarde/chargement fiables (tests
d'intégration), undo/redo testé, cartes réelles uniquement avec ressources dont les droits sont
vérifiés (sinon carte fictive identifiée), permissions d'équipe appliquées aux stratégies.

## 0.3.0 — Tactical Engine

Timeline complète, keyframes, animations, phases, événements, variantes, embranchements,
versionnement, Briefing Mode.

## 0.4.0 — Teams & Collaboration

Équipes (complément), roster, invitations, RBAC avancé (gestion des rôles, transfert de propriété),
édition collaborative (Yjs), présence, playbooks partagés, présentation synchronisée.

## 0.5.0 — Utility Lab

Bibliothèque de lineups, création, médias, recherche, filtres, association aux stratégies.

## 0.6.0 — Economy Manager

Référentiel économique (sources et dates de vérification), moteur économique, achats, inventaires,
drops, simulations collectives, prévisions multi-rounds, tests complets du moteur.

## 0.7.0 — Analytics

Client API Leetify, cache (≤ 8 h), quotas, profils, historique de matchs accessible via l'API,
statistiques, comparaisons autorisées, attribution conforme. Prérequis : relecture des conditions et
de la documentation Leetify (endpoints non vérifiés à ce jour).

## 0.8.0 — Training & Match Center

Calendrier, sessions, objectifs, exercices, scrims, préparation de matchs, veto, comptes rendus.

## 0.9.0 — Community & Academy

Catalogue public, publications, notes, favoris, commentaires, duplication, modération, quiz,
exercices, progression.

## 1.0.0 — Public release

Fonctionnalités stabilisées, audit de sécurité, tests complets, vérification des droits sur les
ressources, conformité aux conditions Steam et Leetify, performances, validation responsive,
accessibilité, documentation, sauvegardes et restaurations éprouvées, préparation au déploiement
public.
