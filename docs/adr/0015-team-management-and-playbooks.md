# 0015 — Gestion d'équipe, invitations, rosters et playbooks

Date : 2026-12-18 · Statut : acceptée · Complète : 0004, 0006

## Contexte

La v0.4 (section 8 de la mission) demande des invitations sécurisées, la gestion des membres et
de leurs rôles, le transfert de propriété, des rosters, des playbooks partagés, avec permissions
côté serveur, isolation stricte entre équipes et tests systématiques des accès interdits.
Jusqu'ici, une équipe ne comptait que son créateur : aucune manière d'y faire entrer quelqu'un.

## Options étudiées pour les invitations

1. **Invitation nominative par SteamID** (le membre voit l'invitation dans l'application). Sûr,
   mais oblige à connaître le SteamID64 de chacun et ne fonctionne pas avant la première connexion.
2. **Lien secret** à partager (par message privé). Simple pour les équipes, mais un lien qui fuit
   donne l'accès : il faut le borner (durée, nombre d'utilisations, révocation, rôle).
3. **Code court** à saisir. Facile à dicter, mais trop court pour résister à l'énumération sans
   mécanismes supplémentaires.

## Décision

### Invitations

Option 2, avec la réservation de l'option 1 en complément :

- jeton aléatoire de 256 bits (base64url, 43 caractères) affiché **une seule fois** ; la base ne
  garde que son empreinte HMAC-SHA-256 (`SESSION_SECRET`, préfixe `invitation:`), comme les
  sessions (ADR 0004) ;
- le lien est `/{langue}/invite#jeton` : le jeton reste dans le fragment (jamais envoyé au
  serveur web, jamais dans un journal ni un en-tête `Referer`) ; la page le garde dans
  `sessionStorage` le temps d'une connexion Steam, puis le retire de l'URL ;
- l'API reçoit le jeton dans le **corps** des requêtes (`POST /api/v1/invitations/preview` et
  `/accept`), car les journaux de l'API gardent le chemin ;
- bornes : rôle à l'arrivée (jamais propriétaire, et jamais au-dessus de ce que l'auteur peut
  attribuer), validité de 1 à 168 h, 1 à 50 utilisations, SteamID64 facultatif qui réserve le
  lien à un compte, révocation ; 20 invitations actives au plus par équipe ;
- toute invitation inconnue, expirée, révoquée, épuisée ou réservée à un autre compte reçoit la
  **même** 404 : un lien n'apprend rien sur l'équipe tant qu'il n'est pas valable ;
- l'aperçu exige d'être connecté (nom, tag, nombre de membres, rôle proposé) ; limites de débit
  (30 aperçus et 20 acceptations par 10 minutes) ;
- l'acceptation est transactionnelle : consommation atomique (`uses < max_uses` dans la clause
  de mise à jour), plafonds de 50 membres par équipe et de 20 équipes par compte, membre déjà
  présent → 409 ;
- audit : `team.invitation.create`, `.revoke`, `.accept` (sans jeton ni empreinte).

### Membres, rôles et propriété

- Un rôle n'agit que sur un rôle **strictement inférieur** (`canManageMember`), jamais sur le
  propriétaire ni sur soi-même ; il ne peut attribuer que les rôles qu'il domine
  (`canAssignTeamRole`). Manager : gère membres, invitations, rosters ; coach : rosters.
- Les rôles in-game (IGL, AWPer…) sont informatifs : chacun modifie les siens ; l'encadrement
  qui gère les rosters modifie ceux des autres. Ils ne donnent aucune permission.
- Transfert de propriété : réservé au propriétaire, confirmation par saisie de l'identifiant de
  l'équipe, transaction qui fait du propriétaire un manager (garde : il doit encore être
  propriétaire au moment de l'écriture). Une seule personne est propriétaire à tout instant.
- Audit : `team.member.update`, `team.member.remove`, `team.ownership.transfer`.

### Rosters

Lineups nommés d'une équipe (5 au plus, 12 membres chacun dont 5 titulaires au plus) ; chaque
membre y occupe une place : titulaire, remplaçant, encadrement. Lecture : tout membre ; gestion :
`team.rosters.manage`. Un membre retiré de l'équipe disparaît de ses rosters (cascade). Un
identifiant de membre d'une autre équipe est refusé (400).

### Playbooks

Sélection **ordonnée** de stratégies d'un même espace (personnel ou équipe), avec une note par
stratégie (préparation d'un entraînement ou d'un match). La bibliothèque existante garde le nom
« Playbook » ; un « playbook » en est un sous-ensemble ordonné.

- Pas de nouvelle permission : lire = `team.strategies.view`, modifier = `team.strategies.edit`
  (personnel : propriétaire seul). Non-membre : 404.
- Une stratégie d'un autre espace ne peut pas y entrer (400) ; supprimer une stratégie la retire
  des playbooks (cascade).
- Les brouillons restent invisibles pour les rôles qui ne les voient pas déjà : ils sont retirés
  de la réponse et seulement comptés (`hiddenCount`).
- 30 playbooks par espace, 100 stratégies par playbook ; la liste est remplacée en entier à
  chaque modification (pas d'édition concurrente fine avant la v0.4.0).

### Partage d'une stratégie avec une équipe

Le partage est une **copie** (brouillon) dans l'espace de l'équipe (`target` de la route de
duplication), qui exige le droit de modifier les stratégies de l'équipe cible. Copier une
stratégie d'équipe vers un autre espace exige le droit de la modifier dans l'équipe source : un
joueur ne peut pas sortir le playbook de son équipe.

## Conséquences

- Nouvelles tables : `team_invitations`, `rosters`, `roster_members`, `playbooks`,
  `playbook_items` (migration `20261218143339_teams_rosters_playbooks`).
- L'export des données personnelles inclut les playbooks personnels et les invitations créées
  (jamais le jeton ni son empreinte).
- Changer `SESSION_SECRET` invalide aussi les liens d'invitation en cours (comme les sessions).
- La collaboration en temps réel (v0.4.0) s'appuiera sur ces mêmes permissions.
