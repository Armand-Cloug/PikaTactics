# Spécification — Tactical Engine (v0.3)

Statut : **livré (0.3.0)**. Timeline en 0.3.0-alpha.1, Briefing, versions, variantes, lasso,
alignement et étages en 0.3.0. Décisions : [ADR 0013](../adr/0013-timeline-phases-and-keyframes.md)
(phases, variantes, étages) et [ADR 0014](../adr/0014-strategy-versions.md) (versions). Suite de
la [spécification v0.2](tactical-board-v0.2.md).

## Périmètre v0.3 et avancement

| Fonction                                                                    | État                  |
| --------------------------------------------------------------------------- | --------------------- |
| Phases (créer, renommer, réordonner, supprimer, notes, durée)               | Livré (0.3.0-alpha.1) |
| Images clés par phase (position, orientation, visibilité)                   | Livré (0.3.0-alpha.1) |
| Animation entre phases (lecture, interpolation, mouvement réduit)           | Livré (0.3.0-alpha.1) |
| « Événements » : apparition / disparition d'éléments, notes de phase        | Livré (0.3.0-alpha.1) |
| Briefing Mode (présentation plein écran, lecture seule, navigation clavier) | Livré (0.3.0)         |
| Versionnement (instantanés nommés, comparaison, restauration)               | Livré (0.3.0)         |
| Variantes et embranchements (« si les CT poussent… »)                       | Livré (0.3.0)         |
| Sélection au lasso, alignement et distribution (reportés de la v0.2)        | Livré (0.3.0)         |
| Étages des cartes (`de_nuke_lower`, `de_vertigo_lower`…)                    | Livré (0.3.0)         |

## Document v2

Le document garde la structure de la v1 (calques, éléments, voir la spécification v0.2) et ajoute
`phases` (1 à 24) :

| Champ       | Contenu                                                                                         |
| ----------- | ----------------------------------------------------------------------------------------------- |
| `id`        | identifiant unique dans tout le document (calques, éléments et phases confondus)                |
| `name`      | 1 à 40 caractères, sans caractère de contrôle                                                   |
| `duration`  | durée de la transition **depuis la phase précédente**, 0 à 30 000 ms (ignorée pour la première) |
| `notes`     | ≤ 1 000 caractères, plusieurs lignes autorisées                                                 |
| `keyframes` | `{ [elementId]: { x?, y?, rotation?, hidden?, level? } }`                                       |

Ajouts 0.3.0, facultatifs (un document 0.3.0-alpha.1 reste valide) :

- `branches` (0 à 8) : `{ id, name (1–40), fromPhaseId, phases (1–24) }`, voir « Variantes » ;
- `level` sur un élément (`main` ou `lower`, `main` par défaut) et dans les images clés.

Règles de validation (API, à l'écriture et à la lecture) :

- une image clé vise un élément existant ;
- `x`/`y` seulement pour les joueurs, objets, textes et zones ; `rotation` seulement pour les
  joueurs ; `hidden` pour tous ;
- toute autre propriété est refusée (schéma strict) ; taille totale ≤ 512 Kio (inchangée) ;
- identifiants uniques sur l'ensemble calques, éléments, phases, variantes et phases de variantes ;
- `fromPhaseId` désigne une phase de la ligne principale (pas une phase de variante).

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

## Variantes et embranchements

Une variante est une suite de phases alternative qui **part d'une phase de la ligne principale**
(« si les CT poussent après le setup… »). La piste d'une variante = phases principales jusqu'à la
phase de départ comprise (**phases communes**), puis les phases propres à la variante.

- La résolution et l'animation suivent la piste : les images clés communes valent pour toutes les
  variantes qui en partent ; celles d'une variante ne touchent qu'elle.
- Dans l'éditeur, le sélecteur « Ligne » (barre de timeline, visible dès qu'une variante existe)
  choisit la ligne affichée ; les phases communes sont en pointillés. Une modification faite sur
  une phase commune modifie la ligne principale (et donc toutes les variantes qui en partent).
- « Variante » crée une variante à partir de la phase principale affichée (une phase vide) et
  l'affiche. Ajouter une phase sur une phase commune l'ajoute à la ligne principale, sur une phase
  de variante à la variante.
- La phase de départ d'une variante ne peut pas être supprimée (bouton désactivé, refus du
  moteur) ; supprimer la variante d'abord. Réordonner se fait dans sa propre liste.
- Panneau « Variante » : nom, phase de départ, suppression avec confirmation. Limite : 8.

## Étages des cartes

- L'extracteur rattache le radar `<carte>_lower` à sa carte (même calibration, ADR 0012) ;
  un étage inférieur sans carte principale reste signalé (`LOWER_LEVEL`).
- L'API sert le radar de l'étage par `GET /api/v1/maps/:slug/background?level=lower` et
  l'annonce dans `MapDetail.lower` (`null` sinon) ; l'administration affiche sa provenance.
- Éditeur et Briefing : bascule « Supérieur / Inférieur » au-dessus du plateau, seulement si la
  carte a un étage inférieur. Seuls les éléments de l'étage affiché sont visibles et
  sélectionnables ; un élément posé l'est sur l'étage affiché.
- « Passer à l'étage … » (Propriétés) change l'étage de la sélection à partir de la phase
  affichée (image clé `level`, base en phase 1) : un joueur peut descendre en cours de stratégie.
  En animation, le changement d'étage se fait en fondu à mi-transition.

## Lasso, alignement, distribution

- Outil **Lasso** (`L`) : tracé libre ; à la fin du tracé, sélection des éléments (calques
  visibles, étage affiché) dont le point d'ancrage est dans le polygone (centre de l'emprise pour
  un tracé) ; `Maj` ajoute à la sélection. L'outil Sélection reprend la main si quelque chose a
  été sélectionné.
- `Ctrl+A` : sélectionne les éléments affichés (phase, ligne, étage) des calques modifiables.
- Multi-sélection : 6 alignements (gauche, centre horizontal, droite, haut, centre vertical, bas,
  dès 2 éléments) et 2 répartitions régulières (horizontale, verticale, dès 3 éléments). Les
  déplacements suivent les règles de phase (état de base en phase 1, images clés ensuite).

## Briefing Mode

Page dédiée `/{langue}/briefing/{id}` (hors du cadre de l'application, connecté obligatoire,
mêmes droits de lecture que l'éditeur), ouverte par le bouton « Briefing » de l'éditeur (qui
enregistre d'abord les modifications en cours).

- Plateau en lecture seule, plein écran (`F` ou bouton), choix de la ligne et de l'étage.
- Panneau : « Phase n / N », nom de la phase en grand (annoncé aux lecteurs d'écran), notes,
  déroulé cliquable.
- Navigation : `→`, `Espace`, `Page ↓`, `↓` = phase suivante **animée** (un second appui termine
  la transition) ; `←`, `Page ↑`, `↑` = précédente ; `Début` / `Fin` ; `K` ou `P` = tout lire.
  Mouvement réduit respecté (préférence système ou profil).

## Versions nommées

Voir [ADR 0014](../adr/0014-strategy-versions.md).

- Bouton « Versions » de l'éditeur (rôles qui peuvent modifier). Créer une version enregistre
  d'abord les modifications en cours, puis le serveur copie le document **enregistré** (nom
  1–80 caractères, 50 versions au plus par stratégie).
- Liste (de la plus récente à la plus ancienne) : numéro, nom, date, auteur, titre à ce moment.
  « Comparer » : nombres d'éléments, de phases et de variantes, identique ou non au document.
- « Restaurer » (avec confirmation) : le serveur crée une version automatique de l'état actuel
  (« Sauvegarde automatique avant restauration de la version #n »), puis remplace le document
  (contrôle de révision, 409 si modifiée entre-temps). L'historique d'annulation local repart de
  zéro. « Supprimer » retire une version.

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
- Raccourcis : `Page ↑` / `Page ↓` (phase précédente / suivante), `K` (lire / arrêter), `L`
  (lasso), `Ctrl+A` (tout sélectionner).
- Un lecteur (droits en lecture seule) peut naviguer entre les phases et lancer la lecture.

## Tests

- Unitaires `branches.test.ts` (7) : piste, déplacements indépendants par ligne, ajout de phases,
  élément posé dans une variante, phase de départ protégée, renommage et suppression avec
  nettoyage, limite de 8, étages (image clé `level`). `arrange.test.ts` (3) : alignements,
  répartition, lasso (point dans le polygone).
- Unitaires extracteur (`selection.test.ts`, `pipeline.test.ts`) : étage rattaché à sa carte,
  étage orphelin signalé, étage non décodé signalé sans bloquer la carte.
- Intégration : versions (création, lecture, restauration avec sauvegarde automatique, 409 sans
  rien conserver, droits joueur 403 / non-membre 404 / suppression réservée, audit, limite de 50,
  nom vide 400) ; document avec variantes et étages accepté, origine invalide et étage inconnu
  refusés ; étage inférieur importé, servi par `?level=lower`, invalide refusé, conservé si absent.
- E2E (`tests/e2e/tactical-engine.spec.ts`) : lasso puis « Aligner en haut », variante créée et
  modifiée sans toucher la ligne principale (vérifié en base), version nommée et comparaison ;
  Briefing au clavier (suivante, `Début`, notes, ligne de variante) et retour à l'éditeur.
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

## Écarts et limites (0.3.0)

- Le mot « événements » de la mission est interprété comme : apparition / disparition
  d'éléments à une phase et notes de phase. Pas d'événement minuté à l'intérieur d'une phase.
- Tous les mouvements d'une transition sont simultanés (pas de décalage par élément).
- Les trajectoires de grenade et les tracés ne sont pas animés (affichés ou masqués par phase).
- L'édition collaborative (v0.4) devra traiter les images clés comme des entrées indépendantes
  par phase et par élément (modèle choisi pour cela, voir ADR 0013).
- Variantes : un seul niveau (une variante part de la ligne principale, pas d'une autre variante).
- Comparaison de versions : résumé chiffré, pas de différence visuelle superposée.
- Étages : deux niveaux (`main`, `lower`), ceux que fournit le jeu ; pas d'étage pour les cartes
  importées à la main (radar principal seulement).
- Le Briefing n'a pas de pointeur laser ni d'annotation en direct (prévu avec la collaboration).
