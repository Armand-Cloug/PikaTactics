# 0020 — Training & Match Center : séances, objectifs, matchs et veto configurable

Date : 2026-12-19 · Statut : acceptée · Complète : 0015, 0017, 0018, 0019

## Contexte

La v0.8.0 (sections 17, 18 et 21 de la mission) ajoute la préparation hors match d'une équipe :

- **Training Center** : calendrier, séances et scrims, disponibilités, participants, plan construit
  à partir des stratégies, lineups, playbooks et exercices de l'équipe, notes, checklists,
  comptes rendus, commentaires, évaluation manuelle, objectifs mesurables, progression
  individuelle et collective ;
- **Match Center** : adversaire, date, format BO1/BO3/BO5, roster, disponibilités, cartes,
  planification, simulation et saisie du veto, préparation, responsabilités, résultat saisi par
  l'équipe, compte rendu, lien vers un match Leetify ;
- **Tableau de bord** : prochains entraînements, prochains matchs, objectifs ;
- **Administration** : gestion du pool Active Duty.

Contraintes explicites de la mission :

- « Prévoir des objectifs mesurables, sans transformer les données Leetify en historique permanent
  non autorisé » ;
- « Les règles de veto doivent être configurables selon le format de compétition. Ne pas présenter
  une règle de tournoi particulière comme une règle universelle » ;
- « Ne pas fabriquer de KPI, de pourcentages de préparation, de badges ou d'indicateurs sans méthode
  de calcul définie ».

## Décision

### Modèle (migration `20261219042715_training_match_center`)

- `TrainingSession` (type `PRACTICE`/`SCRIM`, statut `PLANNED`/`DONE`/`CANCELLED`, objectifs, notes,
  compte rendu, match préparé facultatif), `TrainingItem` (élément de plan ordonné),
  `TrainingParticipant` (disponibilité, présence, note 1–5, retour), `TrainingExercise`.
- `TeamObjective` (collectif si `memberId` est nul, sinon individuel) et `ObjectiveCheckpoint`
  (points de suivi saisis à la main).
- `Match` (format, statut `SCHEDULED`/`PLAYED`/`CANCELLED`, veto en JSON versionné, notes, compte
  rendu), `MatchMap` (carte jouée : origine, côté de départ, scores, notes, identifiant du match
  Leetify lié), `MatchParticipant` (disponibilité, responsabilité), `MatchPrepItem`.
- `EventChecklistItem` et `EventComment` sont communs aux séances et aux matchs (une seule des deux
  clés renseignée).
- `GameMap.activeDuty` (pool Active Duty géré par l'administration) et `UserPreference.timeZone`.
- Tout est rattaché à l'équipe et supprimé en cascade avec elle. La suppression d'un compte
  supprime ses participations, ses objectifs individuels et ses commentaires ; les séances et
  matchs restent à l'équipe (auteur mis à `NULL`).

### Droits (vérifiés par l'API, l'interface ne fait que refléter)

- Lecture : membres de l'équipe ; non-membre : 404 (existence non divulguée).
- Création, modification, convocation, plan, évaluation, compte rendu, suppression :
  `team.training.manage` (séances, exercices, objectifs collectifs) et `team.matches.manage`
  (matchs). Les deux sont accordées au propriétaire, au manager et au coach (« encadrement »).
- Disponibilité : chaque participant convoqué, pour lui-même. Commentaires : tout membre ; modifier
  ou supprimer : l'auteur (suppression aussi par l'encadrement).
- Ressources d'un plan ou d'une préparation : **de la même équipe uniquement** ; le titre est copié
  pour rester lisible si la ressource est supprimée, et une ressource en brouillon s'affiche comme
  telle.

### Évaluations et vie privée

- Évaluation manuelle sur une **échelle fixe 1–5** (1 : à retravailler, 5 : maîtrisé), saisie par
  l'encadrement, pour un élément de plan (visible de l'équipe) ou pour un participant.
- Présence, note et retour **d'un participant** ne sont visibles que de ce participant et de
  l'encadrement (filtré côté API).
- Objectifs **individuels** : visibles et modifiables par le membre concerné et l'encadrement ;
  les autres membres ne les reçoivent pas.

### Objectifs mesurables et Leetify

- Mesure `CHECK` (atteint ou non) ou `NUMERIC` (valeur de départ, cible, unité, échéance).
- Progression d'un objectif chiffré = (dernière valeur saisie − départ) ÷ (cible − départ), bornée
  à 0–100 %. Sans départ ou sans point de suivi, la progression est « non définie » (pas de 0 %
  affiché par défaut). Méthode affichée sur la page.
- Un objectif individuel peut citer une **métrique Leetify de référence** (liste fermée des
  `rating.*` et `ranks.*` documentés). Seul le nom de la métrique est stocké. La valeur actuelle
  n'est montrée qu'au membre concerné, lue dans le cache temporaire existant (ADR 0019, ≤ 8 h),
  avec l'attribution. Aucun point de suivi automatique, aucune valeur Leetify en base : pas
  d'historique dérivé.

### Progression individuelle et collective

Uniquement des **décomptes et moyennes de données saisies dans Pika Tactics** sur les 180 derniers
jours, chacun affiché avec son effectif : séances réalisées et prévues, séances réalisées par mois,
éléments de plan réalisés, objectifs collectifs atteints, stratégies travaillées (nombre de séances
réalisées, moyenne des notes 1–5 et leur nombre), présences saisies ; pour un membre : séances où il
était convoqué, présences rapportées aux séances où une présence a été saisie, disponibilités
données, moyenne des notes reçues. Aucun indicateur composite, aucun « taux de préparation »,
aucune donnée Leetify.

### Veto configurable

- Une règle est une **liste d'étapes** (équipe qui commence ou l'autre, `BAN` ou `PICK`, règle de
  choix de côté pour un pick) suivie ou non d'une carte décisive (règle de côté propre). Pool de
  0 à 12 cartes, 11 étapes au plus.
- Trois **exemples** préremplis (BO1 bans alternés, BO3 2 bans / 2 picks / 2 bans / décisive,
  BO5 2 bans / 4 picks / décisive, pool de 7), marqués « Exemple », et une règle générique adaptée
  à la taille du pool. Un avertissement permanent rappelle de vérifier le règlement de la
  compétition. Aucune règle n'est présentée comme universelle ; tout reste modifiable.
- Contrôles (`matchVetoIssues`, partagés web/API) : nombre de cartes jouées conforme au format,
  taille du pool attendue par la règle, cartes classées hors pool, veto réel valide, complet et
  avec l'équipe qui a commencé. L'API refuse (400, `details.issues`) un veto incohérent.
- Pool par défaut d'un nouveau match : les cartes Active Duty définies par l'administration ; si
  aucune, pool vide signalé, à composer.
- **Planification** : préférences de l'équipe et préférences supposées de l'adversaire (classements).
  **Simulation** : déroulé déterministe (chaque équipe bannit sa carte la moins souhaitée et choisit
  la plus souhaitée) présenté comme une aide à la réflexion, sans probabilité.
- **Veto réel** : saisi étape par étape ; les cartes jouées en sont déduites (origine
  nous / adversaire / décisive). Remplacer des cartes qui portent déjà des scores ou un lien
  Leetify exige une confirmation explicite (409 `MAPS_HAVE_RESULTS` sinon). Changer de format sans
  veto réel remplace la règle par l'exemple du nouveau format et conserve la planification.

### Résultat et lien Leetify

- Scores, côté de départ et notes saisis par l'équipe, présentés comme tels (« aucune source
  officielle »).
- Un membre peut lier à une carte jouée **un match de son propre historique Leetify** :
  l'API vérifie que le match figure dans `/v3/profile/matches` du demandeur et que la carte
  correspond. Seuls l'identifiant du match et l'auteur du lien sont stockés ; les statistiques
  s'ouvrent dans Analytics selon le partage choisi par l'auteur du lien (ADR 0019). Retrait : auteur
  du lien ou encadrement. Limite : 30 liens par 10 minutes et par utilisateur.

### Fuseaux horaires et calendrier

- Instants stockés en UTC. Préférence `timeZone` (IANA, `Europe/Paris` par défaut), choisie dans
  les paramètres ; next-intl affiche les heures dans ce fuseau, rappelé sous chaque calendrier ;
  les formulaires convertissent l'heure murale saisie dans ce fuseau.
- Export iCalendar (`calendar.ics`) par séance ou match, en UTC, réservé aux membres : titre,
  horaires, lieu, objectifs de la séance ou compétition du match, lien vers la page. Aucun
  participant, aucune évaluation.
- Agenda personnel `/api/v1/users/me/agenda` (93 jours au plus) : séances et matchs de toutes les
  équipes du demandeur, avec sa disponibilité. Utilisé par le tableau de bord, la page d'équipe et
  le Training Center.

### Audit et limites

- Journalisés : création et suppression de séance et de match, évaluation, résultat de match,
  enregistrement du veto, lien Leetify. Jamais de contenu libre ni de donnée Leetify dans
  `metadata`.
- Quotas par équipe (`TRAINING_LIMITS`) : 2 000 séances, 1 000 matchs, 300 exercices,
  300 objectifs, 40 éléments de plan, 60 éléments de préparation, 40 points de checklist,
  300 commentaires par événement, 200 points de suivi par objectif.

## Conséquences

- Un coach prépare une séance complète à partir des stratégies, lineups, playbooks et exercices
  existants (import d'un playbook entier possible) et la relie au match qu'elle prépare.
- Les données d'entraînement et d'évaluation sont incluses dans l'export RGPD et supprimées avec
  le compte (participations, objectifs individuels, commentaires).
- Les règles de veto restent la responsabilité de l'équipe : l'outil vérifie la cohérence interne,
  pas la conformité à un règlement particulier.
- Hors périmètre de la 0.8 : notifications (e-mail, push), synchronisation bidirectionnelle de
  calendrier, récurrence des séances, vote des disponibilités par créneau, veto en temps réel
  partagé avec l'adversaire. Aucun n'est affiché comme disponible.
