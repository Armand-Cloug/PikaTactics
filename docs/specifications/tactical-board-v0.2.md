# Spécification — Tactical Board (v0.2.0)

Statut : **implémentée** (2026-12-17). Écarts avec la proposition initiale en fin de document.
Décisions : [ADR 0010](../adr/0010-valve-game-assets.md),
[ADR 0011](../adr/0011-tactical-documents-and-map-assets.md).

## Objectif

Éditeur 2D de stratégies sur fond de carte : placer joueurs CT/T, objets, trajectoires, grenades et
annotations ; organiser en calques ; sauvegarder dans une bibliothèque d'équipe ou personnelle
(Playbook).

## Cartes

- **Fictive** : `dev-training-grounds` (`packages/cs2-data`), dessin vectoriel, toujours
  disponible, signalée comme fictive dans l'éditeur. Sert aux tests.
- **Réelles** : importées par un administrateur (`/admin/maps`, permission
  `admin.referential.manage`) depuis les fichiers du jeu. Étapes : déclarer (nom technique du jeu,
  chemin du fichier dans le jeu, build, date d'extraction, calibration facultative), téléverser le
  radar (PNG/WebP/JPEG carré, 512–4096 px, 12 Mio), activer, placer les callouts (FR/EN). Une carte
  inactive n'est visible que des administrateurs. Une carte utilisée ne peut pas être supprimée.
- **Extraction automatique (0.2.1)** : le bouton « Lancer l'extraction » de `/admin/maps` récupère
  les radars, la provenance, le calibrage, le nom et les repères officiels (spawns, sites) de
  toutes les cartes `de_`/`cs_`/`ar_` du jeu, sans écraser le nom, la disponibilité ni les
  callouts saisis ([ADR 0012](../adr/0012-map-extraction-service.md),
  [fonctionnement](../architecture/map-extraction.md)). Étages inférieurs non importés (v0.3).
- Repère normalisé 1024 × 1024, indépendant de l'image.

## Document

> Depuis 0.3.0-alpha.1, le document est en `schemaVersion: 2` (phases et images clés, voir la
> [spécification v0.3](tactical-engine-v0.3.md)) ; un document v1 reste accepté et converti.

`packages/tactical-engine` (`schemaVersion: 1`) : calques ordonnés (nom, visible, verrouillé ;
12 max) et éléments (600 max) :

| Type      | Données                                                                      |
| --------- | ---------------------------------------------------------------------------- |
| `player`  | camp T/CT, libellé (≤ 4), position, orientation facultative                  |
| `object`  | bombe, kit de désamorçage, repère                                            |
| `grenade` | fumigène, flash, molotov, HE, leurre ; impact + point de lancer facultatif   |
| `path`    | points (≤ 400), couleur, épaisseur, pointillés, flèche (outils trait/flèche) |
| `text`    | texte (≤ 160), couleur, taille                                               |
| `zone`    | cercle (centre, rayon), couleur                                              |

Validation stricte côté API à l'écriture et à la lecture ; 512 Kio maximum.

## Éditeur (`/board/:id`)

- Rendu Konva (chargé côté client), état Zustand par instance, historique de 100 étapes.
- Outils (raccourci) : sélection (V), main (H), joueur (P), objet (O), grenade (G, glisser du
  lanceur vers l'impact), trait (D), flèche (A), texte (T, double-clic pour modifier), zone (Z),
  gomme (E).
- Sélection multiple (Maj + clic), déplacement groupé, flèches du clavier (Maj = 10), dupliquer
  (Ctrl+D), supprimer (Suppr), annuler/rétablir (Ctrl+Z / Ctrl+Y / Ctrl+Maj+Z), enregistrer
  (Ctrl+S), zoom (molette, + / − / 0, boutons), déplacement (Espace + glisser, bouton du milieu,
  outil main). Aide des raccourcis dans l'éditeur.
- Panneaux : propriétés de la sélection, calques (actif, renommer, masquer, verrouiller, ordre,
  supprimer), liste textuelle des éléments (accessible, sélectionnable au clavier).
- Callouts de la carte affichables/masquables.
- Enregistrement explicite avec révision ; conflit → choix Recharger / Écraser ; avertissement en
  quittant avec des modifications non enregistrées. Publier, détails (titre, camp, description,
  tags) et suppression sans perdre le dessin en cours.
- Lecture seule (stratégie publiée sans droit de publication) : sélection et déplacement de la vue
  uniquement.

## Playbook (`/playbook`) et accueil du Board (`/board`)

Espaces : personnel + chaque équipe lisible. Filtres : titre, carte, camp, statut. Création
(titre, carte, camp, espace), duplication vers son espace personnel, dates relatives. L'accueil du
Board liste les cartes disponibles (radar ou aperçu vectoriel) et les stratégies récentes ; le
tableau de bord affiche les stratégies récentes.

## Permissions

| Action                                     | Personnelle  | Équipe                    |
| ------------------------------------------ | ------------ | ------------------------- |
| Voir une stratégie publiée                 | propriétaire | `team.strategies.view`    |
| Voir un brouillon, créer, modifier         | propriétaire | `team.strategies.edit`    |
| Publier, modifier/supprimer une publiée    | propriétaire | `team.strategies.publish` |
| Non-membre, stratégie personnelle d'autrui | 404          | 404                       |

## API

`GET /api/v1/maps`, `GET /api/v1/maps/:slug`, `GET /api/v1/maps/:slug/background` ;
`GET|POST /api/v1/teams/:slug/strategies`, `GET|POST /api/v1/users/me/strategies`,
`GET|PATCH|DELETE /api/v1/strategies/:id`, `POST /api/v1/strategies/:id/duplicate` ;
`GET|POST /api/v1/admin/maps`, `GET|PATCH|DELETE /api/v1/admin/maps/:slug`,
`PUT /api/v1/admin/maps/:slug/background`. Détail : `docs/api/openapi.json`. Audit : création,
modification, import de radar et suppression de carte ; création, duplication, publication,
dépublication et suppression de stratégie.

## Tests

- Unitaires : commandes, historique, limites et validation du document (tactical-engine) ;
  schémas cartes/stratégies (validation) ; détection d'images (api).
- Intégration (MariaDB/Redis réels) : cartes et import de radar (types refusés, image déguisée,
  non carrée, type incohérent), cycle de vie des stratégies, conflit de révision, documents
  invalides, permissions d'équipe, stratégies personnelles (export RGPD, suppression du compte).
- E2E : créer → placer → annuler/rétablir → supprimer → enregistrer → recharger → publier avec
  des modifications en cours → recharger ; administration : déclarer, importer, activer, placer
  un callout, recharger. Captures 1440/820/390 px de l'éditeur, du Board, du Playbook et de
  l'administration des cartes.

## Écarts avec la proposition initiale

- **Pas de pincement ni de déplacement à deux doigts** : sur écran tactile, un doigt dessine ou
  déplace ; le zoom passe par les boutons. Non testé sur un appareil tactile réel.
- **Pas de brouillon local** (sauvegarde automatique dans le navigateur) : remplacé par
  l'avertissement en quittant et la sauvegarde explicite. À réévaluer avec Yjs (v0.4).
- **Pas d'alignement/distribution** ni de sélection au lasso : reportés (v0.3).
- **Pas de licence par fichier** pour les radars : l'ADR 0010 autorise les ressources du jeu ; la
  provenance (chemin, build, date) est enregistrée à la place.
- **Callouts en points** (libellé + position) et non en polygones pour les cartes réelles : les
  polygones restent réservés aux cartes intégrées.
