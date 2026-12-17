# Spécification — Tactical Board (v0.2.0)

Statut : **brouillon de départ** (rien n'est implémenté). À compléter avant développement.

## Objectif

Éditeur 2D de stratégies sur fond de carte : placer joueurs CT/T, objets, trajectoires, grenades et
annotations ; organiser en calques ; sauvegarder dans une bibliothèque d'équipe ou personnelle.

## Contraintes non négociables

- **Droits sur les cartes** : aucune image radar Valve ni donnée extraite d'une ressource non
  vérifiée. En l'absence de ressource autorisée, développer et tester avec la carte fictive
  `dev-training-grounds`, explicitement identifiée comme fictive dans l'interface. L'import de
  fonds de cartes (administration) exige la saisie de la source et de la licence.
- Coordonnées dans un repère normalisé indépendant de l'image (ex. 1024 × 1024), pour changer de
  fond sans casser les stratégies.
- Les permissions d'équipe s'appliquent : `strategies.view`, `strategies.edit`, `strategies.publish`.

## Modèle (proposition)

- `MapDefinition` (référentiel, `packages/cs2-data`) : `id`, `name`, `kind` (`fictional` |
  `licensed`), `coordinateSpace`, `background` (fichier, source, licence, date de vérification),
  `callouts` (polygones + libellés FR/EN), `zones` (sites, spawns).
- `Strategy` (base) : équipe ou propriétaire, carte, camp, titre, description, tags, statut
  (brouillon/publiée), document JSON versionné (`schemaVersion`), dates, auteur.
- Document : calques → éléments (`player`, `object`, `path`, `grenade`, `text`, `arrow`, `zone`),
  chacun avec `id`, position(s), style, calque, verrouillage.

## Éditeur

- Rendu Konva (canvas) ; état Zustand ; historique undo/redo par commandes (≥ 100 étapes).
- Zoom (molette, pincement), pan (espace + glisser, deux doigts), sélection multiple, alignement.
- Raccourcis clavier documentés (`Kbd`), alternatives clavier pour toutes les actions principales.
- Sauvegarde explicite + brouillon local ; validation Zod du document côté API ; taille maximale.
- Accessibilité : liste textuelle des éléments synchronisée avec le canvas.

## API (proposition)

`GET/POST /api/v1/teams/:slug/strategies`, `GET/PATCH/DELETE /api/v1/strategies/:id`,
`GET /api/v1/maps`. Toutes les routes vérifient la permission d'équipe ; non-membre → 404.

## Tests attendus

Unitaires (commandes undo/redo, validation de document), intégration (CRUD + permissions),
E2E (créer, placer, annuler/rétablir, sauvegarder, recharger), captures multi-résolutions.
