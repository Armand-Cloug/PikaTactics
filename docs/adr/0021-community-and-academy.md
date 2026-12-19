# 0021 — Community & Academy : publications figées, modération, quiz notés côté serveur

Date : 2026-12-19 · Statut : acceptée · Complète : 0011, 0015, 0017, 0018, 0020

## Contexte

La v0.9.0 (sections 19, 20 et 22 de la mission) ajoute :

- **Community Hub** : publication volontaire et gratuite de stratégies, playbooks, lineups
  (« stuffs ») et ressources d'entraînement ; catalogue public avec recherche, filtres et tri ;
  favoris, notes, commentaires, compteurs d'utilisation, duplication, attribution, profil public,
  signalements et modération. Visibilités : privée, équipe, partagée par lien (révocable),
  publique ;
- **Academy** : exercices interactifs (callouts, cartes, équipements, grenades, économie, règles,
  communication, révision des stratégies de l'équipe), types QCM, sélection multiple, zone sur une
  carte, identification d'un callout, association, simulation, réponse libre ; explications,
  scores, historique, progression, difficulté, révision des erreurs, exercices personnels et
  d'équipe, quiz créés par les coachs ;
- **Administration** : gestion des signalements, modération des commentaires et des ressources
  publiques.

Contraintes explicites :

- « La publication doit être volontaire. Les stratégies sont privées par défaut » ;
- « La suppression ou la modification de la ressource originale ne doit pas silencieusement
  modifier les copies indépendantes » ;
- « Les informations privées d'une équipe ne doivent pas devenir publiques à cause d'une
  modification involontaire » (section 25) ;
- prévenir spam, faux votes, commentaires malveillants, contenus interdits, téléversements
  dangereux et exposition involontaire de stratégies privées ; pas de marketplace ;
- Academy : « ne pas ajouter de gamification excessive ou infantilisante », adaptée aux joueurs
  avancés ; « ne pas fabriquer de KPI » (section 21).

Pika-PPT (`examples/`) sert d'inspiration pour l'Academy : quiz à réponse unique ou multiple,
désignation de zones sur un radar, réponse libre avec réponses attendues, « quel stuff
utiliser ? », simulateur d'achat contraint par le budget et le camp, explication après chaque
réponse. Aucune question, image ni donnée n'en est reprise.

## Décision

### Publication = instantané figé, jamais la ressource vivante

Publier crée une `CommunityPublication` qui contient une **copie figée** (`snapshot`, JSON versionné
validé par `@pika-tactics/validation`) de la ressource au moment de la publication. Modifier la
ressource d'origine ne change **pas** la publication : l'auteur choisit explicitement « Mettre à
jour la publication » (nouvel instantané, `contentVersion` + 1). Conséquences :

- une annotation ajoutée plus tard à une stratégie d'équipe n'est jamais publiée à l'insu de
  l'équipe ;
- supprimer la ressource d'origine laisse la publication en ligne (signalé à l'auteur dans « Mes
  publications ») ; la retirer est une action distincte ;
- les copies faites par d'autres utilisateurs restent indépendantes des deux.

Types publiables (`PublicationKind`) : `STRATEGY`, `PLAYBOOK` (avec ses stratégies et lineups),
`LINEUP` (captures comprises), `EXERCISE` (exercice de la bibliothèque d'équipe) et `QUIZ` (quiz de
l'Academy). Les « stuffs » de la mission sont les lineups de l'Utility Lab (un ensemble de grenades
se publie comme playbook de lineups).

Contenu retiré de l'instantané : liens d'une grenade vers une lineup de l'espace d'origine
(`lineupId`), auteurs des modifications, notes de vérification nominatives, identifiants internes.
Taille bornée (4 Mio par instantané, 30 stratégies et 40 lineups par playbook).

### Visibilités

- **Privée** et **équipe** restent les espaces existants (personnel, équipe) : rien n'est visible
  hors de l'espace sans publication.
- **Lien** (`LINK`) : jeton aléatoire de 256 bits, seule son empreinte HMAC-SHA-256 (clé
  `SESSION_SECRET`, préfixe propre aux liens de partage) est stockée. Le lien complet n'est montré qu'à sa création ; « Régénérer » invalide
  l'ancien, « Retirer » supprime la publication. Le jeton circule dans la chaîne de requête
  (`?k=`), que les journaux de l'API ne conservent pas. Absent du catalogue et des profils.
- **Publique** (`PUBLIC`) : catalogue, profil de l'auteur, lisible sans compte.

Le catalogue et les pages de publication sont lisibles **sans compte** ; noter, commenter, mettre en
favori, dupliquer et signaler exigent une session. Pour afficher une stratégie ou une lineup
publiée, le détail et le radar des **cartes actives** deviennent lisibles sans session (ressources
du jeu autorisées, ADR 0010) ; les cartes inactives restent réservées aux administrateurs.

### Droits

- Ressource personnelle : son propriétaire publie, modifie, met à jour, retire.
- Ressource d'équipe : nouvelle permission `team.community.publish` (propriétaire et manager
  uniquement) et ressource **publiée dans l'équipe** (jamais un brouillon). Les mêmes rôles gèrent
  les publications de l'équipe ; l'équipe est affichée comme éditrice, la personne qui a publié
  comme auteur.
- Lecture : publique (`PUBLIC` et `ACTIVE`), lien valide, auteur ou gestionnaire, modération.
  Toute autre demande reçoit 404.
- Publication masquée par la modération : 404 pour le public, visible de l'auteur avec le motif.

### Interactions et prévention des abus

- **Notes** 1 à 5, une par compte et par publication, modifiables. Refusées à l'auteur, aux membres
  de l'équipe éditrice et aux comptes de moins de 24 heures. Affichage : moyenne **et** nombre de
  notes ; tri « mieux notées » limité aux publications ayant au moins 3 notes (méthode affichée).
  La modération peut annuler toutes les notes d'un compte (faux votes).
- **Favoris** : un par compte.
- **Compteurs** (dénormalisés, mis à jour dans la même transaction) : notes, favoris, copies
  (comptes distincts) et commentaires. Pas de compteur de vues (facile à gonfler, sans usage).
- **Commentaires** : texte brut (jamais interprété), 1 000 caractères, un niveau de réponse,
  désactivables par l'auteur ; 24 heures d'ancienneté du compte, 20 par heure, deux liens au plus,
  doublon identique refusé pendant 10 minutes.
- **Duplication** : copie indépendante en brouillon dans l'espace personnel ou une équipe où
  l'utilisateur peut créer (quotas existants appliqués, captures recopiées avec de nouvelles
  clés). Provenance conservée dans `CommunityCopy` (publication, compte, ressource créée, titre et
  version copiés) et affichée sur la copie : avec un lien tant que la publication est lisible,
  sinon par son seul titre et sa version. Destinations : espace personnel ou équipe avec
  `team.strategies.edit` (stratégies, lineups, playbooks), équipe avec `team.training.manage`
  (exercices), espace personnel ou équipe avec `team.training.manage` (quiz).
- **Signalements** : publication, commentaire ou compte ; motif (`SPAM`, `ABUSE`, `ILLEGAL`,
  `PRIVATE_DATA`, `CHEATING`, `COPYRIGHT`, `OTHER`) et précision facultative ; un signalement
  ouvert par compte et par cible, 20 par jour. **Aucun masquage automatique** (un groupe pourrait
  faire disparaître un contenu légitime) : la file de modération est triée par nombre de
  signalements.
- **Téléversements** : aucun nouveau point de téléversement. Les captures publiées sont des copies
  de captures déjà nettoyées par l'Utility Lab (type réel, métadonnées retirées), servies avec
  `nosniff` et une CSP `sandbox`. Quota de 200 Mo de captures publiées par compte.
- Limites : 100 publications par compte, 30 publications par jour.

### Modération (`moderation.reports.manage`, `moderation.content.manage`)

Rôles `MODERATOR` et `ADMIN`. Onglet « Modération » de l'administration : file des signalements
(ouverts, traités, rejetés), aperçu de la cible, masquer ou rétablir une publication ou un
commentaire (motif obligatoire, montré à l'auteur), supprimer une publication, annuler les notes
d'un compte, traiter ou rejeter un signalement avec une note ; traiter une cible clôt ses autres
signalements ouverts. Chaque action est journalisée (`writeAudit`), sans contenu de signalement
dans les métadonnées.

### Academy : questions notées côté serveur

- `Quiz` personnel ou d'équipe (thème, difficulté, brouillon / publié) et `QuizQuestion` (type,
  énoncé, explication, données JSON validées par type, stratégie de l'équipe à revoir
  facultative). Types : `SINGLE`, `MULTIPLE`, `MAP_POINT` (zones circulaires sur le radar),
  `CALLOUT` (repère sur le radar, choisir son nom), `MATCHING` (associations), `NUMERIC`
  (tolérance), `FREE_TEXT` (réponses acceptées, comparaison normalisée) et `BUY` (simulation
  d'achat vérifiée par `@pika-tactics/economy-engine`).
- **Exercices générés** à partir de données réelles uniquement : callouts d'une carte (au moins
  4), référentiel économique **actif** (prix, primes, camps, loss bonus, règles de match, achat
  sous contrainte), lineups de l'espace de l'utilisateur (point d'impact, type de grenade). Sans
  donnée suffisante, l'exercice est affiché comme indisponible avec la raison. La difficulté règle
  le nombre de propositions, le rayon des zones et la tolérance.
- **Tentative** : le serveur fige les questions (solutions comprises) dans `QuizAttempt` /
  `QuizAnswer` et n'envoie au navigateur que les énoncés ; chaque réponse est notée par l'API, qui
  renvoie alors la solution et l'explication. Une question ne se répond qu'une fois.
- **Quiz publié** : l'instantané contient les réponses (c'est une ressource de référence, comme
  une stratégie) ; elles sont masquées par défaut sur la page et affichées à la demande. Pour
  s'entraîner et suivre ses scores, on copie le quiz dans son espace.
- **Score** : 1 point par question (associations : part des paires correctes) ; affiché « 7 / 10 ».
  Pas d'expérience, de niveau, de série ni de badge.
- **Progression** : par thème, nombre de tentatives terminées (et de questions) avec la réussite
  moyenne et celle des 5 dernières, sur 90 jours, révisions exclues ; historique paginé.
- **Révision des erreurs** : tentative composée des 20 dernières questions manquées non encore
  revues ; une bonne réponse en révision marque l'erreur d'origine comme revue.
- **Quiz d'équipe** : créés par l'encadrement (`team.training.manage`), visibles des membres une
  fois publiés. Les résultats d'un membre à un quiz d'équipe sont visibles de lui et de
  l'encadrement (comme les évaluations de la 0.8) ; les exercices personnels et générés restent
  privés.

### Données personnelles

- Export RGPD : publications, commentaires, notes, favoris, copies, signalements envoyés, quiz et
  tentatives.
- Suppression du compte : publications personnelles (et leurs fichiers), commentaires, notes,
  favoris, tentatives et quiz personnels supprimés ; publications d'équipe conservées (auteur mis à
  `NULL`) ; signalements conservés sans auteur.
- Le contenu d'un signalement n'est visible que de la modération.

## Mise en œuvre (0.9.0)

- API : `/api/v1/community` (catalogue, publications, notes, favoris, commentaires, copies,
  provenance, signalements, profils), `/api/v1/admin/moderation`, `/api/v1/users/me/quizzes`,
  `/api/v1/teams/:slug/quizzes`, `/api/v1/quizzes/:id`, `/api/v1/academy` (aperçu, tentatives,
  réponses, progression).
- Web : `/community` (catalogue, détail `/community/p/:id`, profils `/community/authors/:id`,
  « Mes publications » `/community/mine`), `/academy` (accueil, quiz, tentatives, historique),
  onglet « Modération » de l'administration. Le bouton « Publier dans la communauté » est
  distinct du bouton « Publier » d'une lineup ou d'une stratégie (statut dans l'équipe) ; il est
  présent sur les cartes de la bibliothèque de stratégies, les fiches lineup, les playbooks, les
  exercices d'équipe et les quiz, et n'apparaît qu'aux rôles autorisés (l'API vérifie à nouveau).
- Lecture sans compte : `GET /api/v1/maps`, `/maps/:slug` et `/maps/:slug/background` pour les
  cartes actives, nécessaires au rendu des instantanés.

## Conséquences

- Une migration additive (`community_academy`), une permission d'équipe, aucune variable
  d'environnement ni nouveau service.
- Le catalogue est lisible sans compte : la limite globale par adresse IP s'applique, et les
  routes publiques ne renvoient jamais de donnée privée (tests d'intégration dédiés).
- Un instantané peut devenir obsolète (carte mise à jour) : une lineup publiée sur une version
  antérieure de la carte est affichée « à revérifier », comme dans l'Utility Lab.

## Hors périmètre

Marketplace ou contenu payant, notifications (le tableau de bord n'affiche que des données
existantes), masquage automatique, filtre de mots, classement des auteurs.
