# Spécification — Tactical Engine (v0.3)

Statut : **en cours**. Livré en 0.3.0-alpha.1 : timeline (phases, images clés, animation).
Décision de modèle : [ADR 0013](../adr/0013-timeline-phases-and-keyframes.md). Suite de la
[spécification v0.2](tactical-board-v0.2.md).

## Périmètre v0.3 et avancement

| Fonction                                                                    | État                     |
| --------------------------------------------------------------------------- | ------------------------ |
| Phases (créer, renommer, réordonner, supprimer, notes, durée)               | Livré (0.3.0-alpha.1)    |
| Images clés par phase (position, orientation, visibilité)                   | Livré (0.3.0-alpha.1)    |
| Animation entre phases (lecture, interpolation, mouvement réduit)           | Livré (0.3.0-alpha.1)    |
| « Événements » : apparition / disparition d'éléments, notes de phase        | Livré (0.3.0-alpha.1)    |
| Briefing Mode (présentation plein écran, lecture seule, navigation clavier) | À faire                  |
| Versionnement (instantanés nommés, comparaison, restauration)               | À faire (migration base) |
| Variantes et embranchements (« si les CT poussent… »)                       | À faire                  |
| Sélection au lasso, alignement et distribution (reportés de la v0.2)        | À faire                  |
| Étages des cartes (`de_nuke_lower`, `de_vertigo_lower`…)                    | À faire (extracteur)     |

## Document v2

Le document garde la structure de la v1 (calques, éléments, voir la spécification v0.2) et ajoute
`phases` (1 à 24) :

| Champ       | Contenu                                                                                         |
| ----------- | ----------------------------------------------------------------------------------------------- |
| `id`        | identifiant unique dans tout le document (calques, éléments et phases confondus)                |
| `name`      | 1 à 40 caractères, sans caractère de contrôle                                                   |
| `duration`  | durée de la transition **depuis la phase précédente**, 0 à 30 000 ms (ignorée pour la première) |
| `notes`     | ≤ 1 000 caractères, plusieurs lignes autorisées                                                 |
| `keyframes` | `{ [elementId]: { x?, y?, rotation?, hidden? } }`                                               |

Règles de validation (API, à l'écriture et à la lecture) :

- une image clé vise un élément existant ;
- `x`/`y` seulement pour les joueurs, objets, textes et zones ; `rotation` seulement pour les
  joueurs ; `hidden` pour tous ;
- toute autre propriété est refusée (schéma strict) ; taille totale ≤ 512 Kio (inchangée).

**Compatibilité.** Un document v1 (sans `phases`) est accepté partout et converti en v2 avec une
seule phase « Phase 1 » sans image clé : à la création, à l'enregistrement et à la lecture. Aucune
migration de base : les stratégies existantes passent en v2 à leur prochain enregistrement.

## Résolution d'une phase

État à la phase k = éléments (état de base) complétés par les images clés des phases 0 à k ; la
valeur la plus récente l'emporte. Une phase sans image clé reprend donc l'état de la précédente.

| Action dans l'éditeur                    | Phase 1 (index 0)                | Phases suivantes                                  |
| ---------------------------------------- | -------------------------------- | ------------------------------------------------- |
| Déplacer (souris, flèches)               | état de base                     | image clé `x`/`y` à cette phase                   |
| Déplacer un tracé ou une grenade         | état de base (toutes les phases) | état de base (toutes les phases)                  |
| Orientation d'un joueur                  | état de base                     | image clé `rotation`                              |
| Masquer / afficher à partir d'ici        | image clé `hidden`               | image clé `hidden` (rien si identique à l'hérité) |
| Poser un élément                         | visible partout                  | masqué avant cette phase, visible à partir d'ici  |
| Autres propriétés (camp, couleur, texte) | toutes les phases                | toutes les phases                                 |
| « Annuler les changements ici »          | —                                | retire les images clés de la sélection            |

Gestion des phases :

- **ajouter** : nouvelle phase après la phase affichée, sans image clé (même état de départ) ;
- **supprimer** : les images clés de la phase supprimée sont reportées sur la suivante (dont les
  valeurs l'emportent), si bien que les états des phases suivantes ne changent pas ; la dernière
  phase ne peut pas être supprimée ;
- **réordonner** : les images clés restent attachées à leur phase ;
- supprimer un élément ou un calque retire ses images clés ; dupliquer un élément copie ses
  images clés (avec le même décalage).

## Animation

- Transition vers la phase k : durée de la phase k, courbe accélération/décélération.
- Positions interpolées ; orientation par le plus court chemin (350° → 10° passe par 0°).
- Apparition / disparition : fondu.
- Tracés et grenades ne se déplacent pas d'une phase à l'autre (seule leur visibilité change).
- **Mouvement réduit** (`prefers-reduced-motion`) : pas d'interpolation ; la phase suivante
  s'affiche quand sa durée est écoulée.
- Pendant la lecture, le plateau n'est pas modifiable ; toute modification, annulation ou choix
  d'une phase interrompt la lecture.

## Interface

- **Barre de timeline** sous le plateau : lire / arrêter, phase précédente / suivante, position
  (« Phase 2 / 3 »), liste des phases (bouton par phase, `aria-current="step"`, défilement
  horizontal sur mobile), ajout d'une phase. Barre de progression dans la phase en cours de
  lecture.
- **Panneau « Phase »** (colonne latérale) : nom, transition, notes, déplacer avant / après,
  supprimer.
- **Propriétés** : rappel des règles à partir de la phase 2, orientation de la phase affichée,
  « Masquer / Afficher à partir d'ici », « Annuler les changements ici ».
- Les éléments masqués à la phase affichée restent visibles en filigrane (25 %) dans l'éditeur,
  pour pouvoir les sélectionner ; ils sont absents en lecture et pour les lecteurs.
- Raccourcis : `Page ↑` / `Page ↓` (phase précédente / suivante), `K` (lire / arrêter).
- Un lecteur (droits en lecture seule) peut naviguer entre les phases et lancer la lecture.

## Tests

- Unitaires (`packages/tactical-engine/src/timeline.test.ts`, 13) : conversion v1, refus
  (image clé orpheline, propriété non animable, doublon), notes, résolution, héritage, phase 0,
  tracés, orientation, visibilité, apparition à la pose, interpolation (positions, angle, opacité),
  courbe, durée, suppression avec report, réordonnancement, limites, nettoyage et copie des images
  clés.
- Intégration (`tests/integration/strategies-maps.test.ts`) : document v1 accepté et relu en v2,
  phases enregistrées, images clés invalides et 25 phases refusées (400).
- E2E (`tests/e2e/board.spec.ts`) : ajout d'une phase, déplacement par phase, renommage, fumigène
  posé en phase 2 masqué en phase 1, lecture jusqu'au bout, enregistrement vérifié en base,
  rechargement et navigation au clavier.

## Écarts et limites (0.3.0-alpha.1)

- Le mot « événements » de la mission est interprété comme : apparition / disparition
  d'éléments à une phase et notes de phase. Pas d'événement minuté à l'intérieur d'une phase.
- Tous les mouvements d'une transition sont simultanés (pas de décalage par élément).
- Les trajectoires de grenade et les tracés ne sont pas animés (affichés ou masqués par phase).
- L'édition collaborative (v0.4) devra traiter les images clés comme des entrées indépendantes
  par phase et par élément (modèle choisi pour cela, voir ADR 0013).
