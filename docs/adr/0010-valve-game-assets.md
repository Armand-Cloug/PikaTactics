# 0010 — Ressources du jeu (Valve) autorisées

Date : 2026-12-17 · Statut : acceptée · Remplace en partie : 0001 (radars non repris)

## Contexte

La mission demandait de ne pas considérer les ressources de Valve comme redistribuables sans
vérification. Le propriétaire du projet a tranché : l'utilisation des ressources du jeu
Counter-Strike 2 (radars et images de cartes, armes, grenades, icônes, etc.) est autorisée dans
Pika Tactics, y compris sur la plateforme publique.

## Décision

- Les ressources du jeu peuvent être intégrées et affichées (Tactical Board, Utility Lab, Economy
  Manager, etc.).
- **Provenance** : extraites des fichiers officiels du jeu (ex. `pak01_dir.vpk`, overviews de
  cartes et leurs fichiers de coordonnées), jamais de `examples/` ni de sites tiers. Pour chaque
  fichier : chemin d'origine dans le jeu, build du jeu, date d'extraction (référentiel
  `packages/cs2-data`).
- **Données de carte** (coordonnées, échelles, callouts) : issues des fichiers du jeu, jamais
  inventées. La carte fictive `dev-training-grounds` reste pour les tests.
- **Mention** conservée dans le pied de page et le README : Pika Tactics n'est pas affilié à
  Valve ; Counter-Strike et ses ressources appartiennent à Valve Corporation. Aucun logo Valve ou
  Steam dans l'identité visuelle de Pika Tactics.
- **Poids** : images converties (WebP) et dimensionnées au besoin, pour éviter les gros binaires
  dans Git.

## Conséquences

Le blocage « cartes réelles » de la v0.2 est levé ; reste à extraire les fichiers du jeu. Le schéma
`packages/cs2-data` (provenance de type « licence ») sera adapté aux ressources du jeu lors de la
v0.2.
