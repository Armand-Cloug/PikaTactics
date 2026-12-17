# 0011 — Documents tactiques, révisions et fonds de carte importés

Date : 2026-12-17 · Statut : acceptée · Complète : 0010

## Contexte

La v0.2 introduit les stratégies (Tactical Board, Playbook) et les cartes réelles. Il faut :

- stocker un dessin qui évoluera (timeline en v0.3, collaboration Yjs en v0.4) sans migration de
  schéma à chaque nouvel outil ;
- éviter qu'un enregistrement en écrase un autre silencieusement (plusieurs membres d'une équipe,
  plusieurs onglets) ;
- afficher les radars du jeu (ADR 0010) sans gros binaires dans Git ni dans les images Docker.

## Décision

**Document tactique JSON versionné.** Une stratégie porte un `document` JSON (`schemaVersion`,
calques, éléments) défini dans `packages/tactical-engine` et validé par Zod **à chaque écriture et
à chaque lecture** côté API (schéma strict : champs inconnus refusés, identifiants uniques, calque
existant, coordonnées bornées au repère 1024 × 1024, 600 éléments, 512 Kio). Les métadonnées
interrogeables (carte, camp, statut, titre, tags) restent des colonnes. Les commandes d'édition et
l'historique annuler/rétablir sont des fonctions pures du même package, testées sans navigateur.

**Concurrence optimiste par révision.** `strategies.revision` est incrémenté à chaque
modification ; `PATCH /api/v1/strategies/:id` exige la révision lue
(`updateMany where { id, revision }`). Un écart renvoie `409 CONFLICT` avec
`details.currentRevision` ; l'éditeur propose « Recharger » ou « Écraser » (choix explicite).
L'édition simultanée en direct reste prévue avec Yjs (v0.4).

**Fonds de carte importés par l'administration, stockés par contenu.** Les radars ne sont ni dans
Git ni dans les images. Un administrateur déclare la carte (nom technique du jeu, chemin du fichier
dans le jeu, build, date d'extraction, calibration `pos_x`/`pos_y`/`scale` facultative), téléverse
le radar puis l'active. Le fichier est vérifié par sa signature binaire (PNG, WebP, JPEG ; SVG
refusé), doit être carré (512 à 4096 px), et est stocké sous `sha256.ext` (écriture atomique) dans
le volume `assets` (`ASSETS_DIR`). Il est servi par l'API, authentifiée, avec `nosniff` et un cache
immuable (la clé change avec le contenu). Une carte utilisée par des stratégies ne peut pas être
supprimée. Les callouts sont placés par l'administrateur sur le radar (libellés FR/EN).

## Conséquences

- Ajouter un outil = étendre le schéma du document ; une rupture incrémente `schemaVersion` et
  impose une fonction de migration du document (pas de migration SQL).
- Un document invalide en base (modification manuelle) est refusé à la lecture plutôt que servi.
- Les fonds de carte doivent être sauvegardés avec la base (volume `assets`,
  [backup-restore](../deployment/backup-restore.md)).
- Les cartes réelles n'existent qu'après import par un administrateur sur chaque environnement ;
  sans import, seule la carte fictive `dev-training-grounds` est disponible.
- Les coordonnées des stratégies sont dans le repère normalisé : remplacer un radar par une
  version plus récente ne casse pas les dessins existants si le cadrage du radar est identique.
