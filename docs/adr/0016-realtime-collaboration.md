# 0016 — Collaboration en temps réel (Yjs / Hocuspocus)

Date : 2026-12-18 · Statut : acceptée · Complète : 0003, 0011, 0014, 0015

## Contexte

La v0.4.0 (section 11 de la mission) demande l'édition simultanée d'une stratégie, la présence et
les curseurs, les commentaires, la reconnexion automatique, la gestion des modifications
concurrentes et des modifications locales temporaires, une persistance durable, et un Briefing
piloté par un présentateur (section 13). Contraintes explicites : vérifier l'identité et les
permissions **au niveau du serveur collaboratif**, ne jamais considérer l'identifiant d'un
document comme une autorisation, révoquer les accès retirés, limiter tailles et connexions,
prévoir snapshots, compaction et reprise après redémarrage, garder **une seule autorité** sur
l'état courant et **un seul** système de sauvegarde.

Jusqu'à la v0.4.0-alpha.1, l'éditeur enregistrait le document par `PATCH` avec contrôle de
révision (ADR 0011) : un second éditeur recevait un conflit 409 et devait choisir entre recharger
et écraser.

## Décision

### Une autorité, un chemin d'écriture

- Le **service collaboratif** (Hocuspocus 4, `apps/collaboration`) détient l'état courant de
  chaque document ouvert (Y.Doc). Les clients n'écrivent le document que par lui.
- Il **ne parle jamais à la base** : il charge et enregistre par des routes internes de l'API
  (`GET`/`PUT /internal/collab/documents/:name`, jeton `INTERNAL_API_TOKEN`, non routées par
  Traefik). L'API valide le document (`boardDocumentSchema`), l'écrit dans `strategies.document`
  (révision +1, dernier éditeur) et conserve l'état Yjs binaire dans `strategy_collab_states`
  dans **la même transaction** : un seul système de sauvegarde.
- Le nom de document porte une **époque** : `strategy:<id>:<époque>` (`strategies.collab_epoch`).
  Toute écriture faite hors session (PATCH REST avec `document`, restauration de version,
  compaction) incrémente l'époque et efface l'état Yjs ; l'enregistrement d'une session d'une
  époque périmée est refusé (409) et abandonné sans rien écraser ; ses clients rechargent la
  page (nouvelle époque). Deux sources ne peuvent donc pas s'écraser mutuellement.
- Au premier chargement d'une époque, le service construit l'état Yjs depuis le JSON puis
  l'enregistre aussitôt (`kind: initial`, sans révision ni auteur) : tous les chargements
  suivants repartent des mêmes structures, sans doublons à la fusion. Un client ne construit
  jamais le document Yjs lui-même : il se synchronise avec le serveur.

### Représentation et fusion

- `@pika-tactics/tactical-engine/yjs` : le document est une `Y.Map` racine (`board`) ; calques,
  éléments, phases et variantes sont des `Y.Array` de `Y.Map` (identité stable par `id`), les
  images clés des `Y.Map` par élément. Les écritures sont **différentielles** (seules les valeurs
  modifiées produisent une mise à jour ; un déplacement d'élément conserve les autres objets).
- Lecture : `repairDocument` rend **valide et déterministe** n'importe quel état fusionné
  (image clé orpheline, doublon d'identifiant, élément sans calque, variante sans phase de
  départ, limites). Le même état donne le même document partout, client comme serveur.
- Annulation : `Y.UndoManager` limité aux transactions locales (n'annule jamais le travail des
  autres).

### Sécurité

- Authentification à chaque connexion : cookie de session (jamais de jeton dans l'URL), contrôle
  d'`Origin` à l'upgrade, puis décision de l'API (`/internal/collab/authorize`) avec les mêmes
  règles que l'API REST (membre, rôle, brouillon visible des seuls éditeurs, non-membre traité
  comme introuvable). Échec fermé : API injoignable = refus.
- Lecture seule imposée par le serveur (`connection.readOnly`) : rôle sans droit d'édition,
  stratégie publiée sans droit de publication, **mode Briefing** même pour un éditeur.
- Révocation : chaque connexion est revérifiée toutes les `COLLAB_REVALIDATE_SECONDS` (30 s), et
  immédiatement quand l'API signale un changement (`POST /internal/revalidate` sur
  `COLLAB_INTERNAL_URL` : rôle modifié, membre retiré ou parti, transfert, équipe supprimée,
  statut de stratégie, document remplacé, stratégie supprimée, déconnexion, sessions révoquées,
  bannissement, compte supprimé). Accès perdu = document fermé pour cette connexion ; droit
  d'édition perdu = passage en lecture seule.
- Présence : l'identité affichée (nom, couleur) est **imposée par le serveur** depuis la session ;
  les champs de présence sont filtrés et bornés (curseur dans le plateau, sélection ≤ 100
  identifiants, présentation réservée aux éditeurs).
- Limites : message ≤ `COLLAB_MAX_MESSAGE_BYTES`, connexions globales et par document, état Yjs
  ≤ `COLLAB_MAX_DOCUMENT_BYTES` (au-delà : document fermé puis compacté), 4 Mio côté API.

### Persistance, snapshots, compaction, reprise

- Enregistrement après 2 s de pause, au plus tard après 10 s d'édition continue ; immédiat sur
  « Enregistrer » / Ctrl+S (message `flush`) ; à l'arrêt du service (`destroy`). Échec : le
  document reste en mémoire et l'enregistrement est retenté.
- L'état Yjs persisté est le snapshot de reprise après redémarrage ; les versions nommées
  (ADR 0014) restent les snapshots choisis par l'utilisateur.
- Compaction : quand plus personne n'est connecté et que l'état dépasse
  `COLLAB_COMPACT_BYTES`, il est reconstruit depuis le document (historique Yjs effacé) sous une
  nouvelle époque.
- Suivi exact de l'enregistrement : chaque mise à jour appliquée est numérotée ; le serveur
  indique à chaque connexion si ses propres modifications sont couvertes par le dernier
  enregistrement (y compris les suppressions, qui n'avancent pas l'horloge Yjs).
- **Une seule instance** du service collaboratif : l'état vivant est en mémoire (pas de
  synchronisation entre instances). À documenter avant toute mise à l'échelle.

### Commentaires

Hors du document collaboratif (données relationnelles, droits propres) : API REST
(`/api/v1/strategies/:id/comments`). Lire et commenter = lire la stratégie (un joueur commente
une stratégie publiée) ; modifier le texte = auteur ; résoudre / rouvrir / supprimer = auteur ou
droit de modifier les stratégies de l'équipe (suppression d'autrui journalisée, sans le texte).
Réponses sur un niveau, 500 commentaires par stratégie, 60 créations par 10 min. Le service
collaboratif relaie un simple signal (`comments`) : les autres participants rechargent la liste
par l'API (aucune donnée cliente relayée). Commentaires inclus dans l'export des données
personnelles, supprimés avec le compte.

### Briefing piloté

Le Briefing ouvre le document en direct, en lecture seule. Un éditeur peut **présenter** : sa
phase, sa variante et son étage sont publiés dans la présence (`presenting`, avec l'heure de
début : le plus récent présentateur l'emporte). Les participants suivent par défaut (transition
animée vers la phase suivante, saut direct sinon) ; toute navigation manuelle arrête le suivi,
« Suivre » le reprend.

## Conséquences

- L'éditeur n'a plus de conflit 409 ni de dialogue « écraser » ; l'état affiché est celui de la
  session (« Connexion… », « Hors ligne : modifications conservées sur cet appareil »,
  « Accès retiré », « Modifications non enregistrées », « Enregistré à »).
- Hors ligne, les modifications restent **en mémoire** (pas d'IndexedDB) et partent à la
  reconnexion ; fermer l'onglet avant est signalé par le navigateur. Persistance locale
  durable : non retenue pour l'instant (données d'équipe sur un poste partagé).
- `PATCH /strategies/:id` : `revision` n'est plus exigée que pour remplacer le document ; les
  métadonnées (titre, statut, tags…) se modifient sans révision.
- Le service collaboratif devient nécessaire à l'édition (sans lui : lecture seule, avec un
  statut explicite). La CI E2E le démarre.
- Nouvelle variable facultative côté API : `COLLAB_INTERNAL_URL` (fixée par le compose ; vide =
  revérification périodique seule).
