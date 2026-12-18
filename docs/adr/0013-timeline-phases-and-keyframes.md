# 0013 — Timeline : phases et images clés différentielles

Date : 2026-12-18 · Statut : acceptée · Complète : 0011

## Contexte

La v0.3 (Tactical Engine) ajoute une timeline au Tactical Board : une stratégie CS2 se raconte en
étapes (placement, prise d'information, exécution, post-plant), et l'on veut voir les joueurs se
déplacer d'une étape à l'autre, en édition comme en briefing.

Le document v1 ne décrit qu'un état. Il est stocké en JSON dans `strategies.document`, validé par
`@pika-tactics/tactical-engine` à l'écriture et à la lecture, et sera édité à plusieurs en v0.4
(Yjs).

## Options étudiées

1. **Instantané complet par phase** (un tableau d'éléments par phase). Simple à afficher, mais
   chaque modification de libellé, de couleur ou de camp doit être répétée dans toutes les
   phases ; la taille est multipliée par le nombre de phases (24 × 600 éléments) ; les fusions
   collaboratives deviennent conflictuelles.
2. **Timeline continue** (images clés horodatées en millisecondes, comme un logiciel de montage).
   Très souple, mais lourde à éditer (surtout sur mobile), sans correspondance directe avec la
   façon dont les équipes décrivent une stratégie.
3. **Phases discrètes et images clés différentielles** : les éléments restent l'état de base ;
   chaque phase porte seulement ce qui change (`x`, `y`, `rotation`, `hidden`) pour les éléments
   concernés.

## Décision

Option 3, en document **v2** :

- `phases` (1 à 24) : `id`, `name`, `duration` (transition depuis la phase précédente),
  `notes`, `keyframes` (`{ [elementId]: { x?, y?, rotation?, hidden? } }`) ;
- état à la phase k = état de base + images clés des phases 0 à k (la plus récente l'emporte) ;
- seules la position (joueurs, objets, textes, zones), l'orientation (joueurs) et la visibilité
  (tous) varient par phase ; le reste vaut pour toutes les phases ;
- un document v1 est converti à la lecture en une phase unique (`z.preprocess`) : pas de
  migration de base, conversion au prochain enregistrement ;
- toute la logique est faite de fonctions pures dans `packages/tactical-engine/src/timeline.ts`
  (résolution, interpolation, commandes) ; l'éditeur ne fait qu'afficher l'état résolu.

## Conséquences

- Les propriétés communes ne sont saisies qu'une fois ; le document reste compact (une image clé
  ne pèse que les champs modifiés).
- En v0.4, chaque couple (phase, élément) pourra être une entrée Yjs indépendante : deux personnes
  qui modifient des phases ou des éléments différents ne se gênent pas.
- Supprimer une phase reporte ses images clés sur la suivante pour ne pas changer les états
  suivants ; supprimer un élément nettoie ses images clés (le schéma refuse les orphelines).
- Limites assumées : pas d'animation des tracés et trajectoires, transitions simultanées pour
  tous les éléments. Une évolution (décalage par élément, chemins animés) pourra ajouter des
  champs facultatifs aux images clés sans changer de version de document.
- Les variantes et embranchements s'appuient sur les phases (voir le complément ci-dessous).

## Complément 0.3.0 : variantes et étages

**Variantes.** `branches` (0 à 8) : `{ id, name, fromPhaseId, phases }`. Une variante part d'une
phase de la **ligne principale** ; sa piste = phases principales jusqu'à `fromPhaseId` comprise,
puis ses propres phases. Les fonctions du moteur prennent un `branchId` facultatif et travaillent
sur la piste ; les index de phase sont des index dans la piste. Options écartées : copier la
stratégie (les modifications communes ne suivent plus), variantes imbriquées (arbre difficile à
présenter et à éditer, pas de besoin exprimé). La phase de départ d'une variante ne peut pas être
supprimée tant que la variante existe ; le schéma refuse une origine qui n'est pas une phase
principale.

**Étages.** `level` (`main` | `lower`) facultatif sur l'élément et dans les images clés : un
joueur peut changer d'étage à une phase donnée, comme pour la visibilité. Les étages sont ceux
que fournit le jeu (radar `_lower` dans le même repère que le principal, ADR 0012) ; un document
sans `level` reste valide (étage principal). Ces deux ajouts sont facultatifs : pas de nouvelle
version de document (`schemaVersion` reste 2).
