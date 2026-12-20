# État du projet

Dernière mise à jour : 2026-12-19 (session 5). Version : **0.9.0** (`VERSION`), commitée
(`5620884`) ; la CI a échoué sur le contrôle d'OpenAPI (version 0.8.0 restée dans
`openapi.json`), corrigé par `6b05f8d` (résultat de la CI relancée non vérifié ici).
Préproduction : **0.8.0** en service (`6508faf`, déployée le 19/12/2026, conteneurs sains,
`/api/health/ready` 200) ; vérification fonctionnelle non faite. Ce qui reste :
[Reste à faire](#reste-à-faire).

## 0.9.0 — Community & Academy (vérifié le 19/12/2026)

Publications figées, interactions, modération, quiz et exercices générés
([ADR 0021](adr/0021-community-and-academy.md)).

- **Community Hub** (`/community`, lisible sans compte) : catalogue avec recherche, filtres (type,
  carte, camp, grenade, étiquette) et tris (récentes, mieux notées à partir de 3 notes, plus
  copiées, plus mises en favori) ; détail des instantanés (plateau en lecture seule avec phases et
  lecture, fiche lineup avec captures, playbook, exercice, quiz aux réponses masquées par
  défaut) ; profil public d'auteur ; « Mes publications » et favoris. Publication volontaire
  (« Publier dans la communauté », distinct du « Publier » d'équipe) avec confirmation, visibilité
  publique ou lien privé affiché une seule fois et régénérable ; mise à jour explicite depuis
  l'original, retrait ; notes 1–5 avec effectif, favoris, commentaires (une réponse), copie
  indépendante en brouillon avec provenance (plateau, lineup, playbook), signalements.
- **Modération** (onglet de l'administration) : file des signalements par cible, masquage motivé,
  rétablissement, suppression, annulation des notes d'un compte, décisions journalisées.
- **Academy** (`/academy`) : exercices générés à partir de données réelles (callouts d'une carte,
  référentiel économique actif — prix, primes, bonus de défaite, achat sous contrainte vérifié par
  le moteur —, équipement, règles, lineups de l'espace), indisponibles avec la raison quand les
  données manquent ; quiz personnels et d'équipe (éditeur : choix unique ou multiple, zones sur
  le radar, callout, associations, valeur numérique, réponse courte) ; lecteur de tentative noté
  par l'API, explications, stratégie à revoir, bilan, révision des erreurs, progression par
  thème sur 90 jours, historique, résultats d'équipe réservés à l'encadrement.
- **Ailleurs** : catalogue et radars des cartes actives lisibles sans compte ; Academy et
  Community Hub liés dans la navigation (tous les modules sont livrés) ; sections « Communauté »
  et « Academy » de la page de confidentialité ; export RGPD et suppression du compte étendus.
- API : 35 chemins (community, moderation, academy, quizzes), 18 actions d'audit, migration
  additive `20261219145054_community_academy`, permission d'équipe `team.community.publish`
  (propriétaire, manager).
- Défauts trouvés et corrigés pendant la revue : deux boutons « Publier » sur la fiche lineup
  (statut d'équipe et communauté) ; propositions d'une question callout étirées à la hauteur du
  radar ; actions et gestion d'une publication reléguées après les commentaires sur mobile ;
  texte de connexion redondant ; build web sans `.env` pointant le proxy `/api` vers l'hôte
  Docker `api` (à reconstruire avec l'environnement local pour les E2E).
- Trouvé en préproduction (0.8.0, clé Leetify réelle) : Analytics affichait « Leetify a renvoyé
  une réponse inattendue » ; le journal (chemins seulement) montrait `recent_matches.*.rank_type`
  d'un autre type que la chaîne documentée, ce qui faisait rejeter tout le profil. Corrigé :
  validation champ par champ (`parseLeetify`, champ inattendu retiré, rejet seulement si
  `steam64_id` ou la structure manque), `rank`/`rank_type` non conservés (non affichés),
  journal enrichi du type reçu et du nombre d'occurrences (toujours sans valeur) ; unitaires
  (`leetify.test.ts` 7) et intégration (`analytics.test.ts` 14). Correctif à déployer.
- Trouvé pendant la revue de la documentation : `purge-media` ne consultait que les captures des
  lineups, alors que les captures des publications partagent le même dossier ; il aurait supprimé
  ces dernières au bout d'une heure. Corrigé (`purgeOrphanMedia` vérifie les deux tables) et
  couvert par `community.test.ts` (le test échoue sans la correction).
- Tests : Prettier ; turbo lint/typecheck/test/build 38/38 ; unitaires 317/317 (validation 75
  dont 21 pour la communauté et l'Academy ; api 63 dont 9 pour les générateurs) ; intégration
  109/109 dont `community.test.ts` 8 (confirmation, catalogue sans compte, instantané figé et
  doublon, lien privé et empreinte seule, brouillons d'équipe et permission, règles anti-abus et
  compteurs, copie et captures, modération, playbook/exercice/quiz, profil, compte banni, export
  et suppression) et `academy.test.ts` 4 (droits des quiz, solutions réservées, stratégie du même
  espace, générateurs sur données réelles et notation, RGPD) ; E2E 38/38 (+1 visuel) dont
  `community-academy.spec.ts` (publication, lecture sans compte, note, favori, commentaire,
  copie, signalement, masquage par la modération, 404 ensuite ; quiz créé dans l'éditeur et joué
  puis exercice généré sur la carte fictive, en desktop et mobile) ; captures 1440/820/390 px
  revues pour les pages 0.9 ; `migrate:check` aligné ; OpenAPI régénéré (1,62 Mo).
- **Non testé** : préproduction et images Docker de la 0.9.0 ; questions d'association, de zone
  et de réponse courte jouées dans un navigateur (couvertes par les tests de validation et
  d'intégration) ; publication d'un playbook ou d'une lineup avec captures dans un navigateur
  (couverte par l'intégration) ; lecteurs d'écran.

## 0.8.0 — Training & Match Center (vérifié le 19/12/2026)

Séances, objectifs, matchs et veto configurable
([ADR 0020](adr/0020-training-and-match-center.md)).

- **Training Center** (`/training`) : calendrier mensuel et agenda 30 jours (toutes mes équipes
  ou une seule), séances et scrims (convocation équipe / roster / liste, disponibilité avec
  précision, plan ordonné à partir des stratégies, lineups, playbooks — import complet — et
  exercices de l'équipe, statut et note 1–5 par élément, checklist, discussion, compte rendu,
  export iCalendar, match préparé), évaluation des participants (présence, note, retour, visibles
  du seul joueur et de l'encadrement), bibliothèque d'exercices, objectifs collectifs et
  individuels (mesure atteint/chiffrée, points de suivi manuels, méthode de progression affichée,
  métrique Leetify de référence montrée en lecture seule au membre concerné, jamais stockée),
  progression collective et individuelle (décomptes et moyennes avec effectifs, 180 jours).
- **Match Center** (`/matches`) : création BO1/BO3/BO5 (adversaire, tag, compétition, roster),
  aperçu (notes, roster et responsabilités, séances de préparation, disponibilités, checklist,
  discussion), veto (règle éditable étape par étape, exemples marqués « Exemple » et avertissement
  permanent, pool, planification des préférences, simulation déterministe, saisie du veto réel
  et cartes déduites, contrôles bloquants), préparation par carte (stratégies, playbooks,
  lineups, scénarios d'achat), résultat (cartes jouées, scores, côté de départ, lien vers un match
  de son propre historique Leetify, statut joué), compte rendu, export iCalendar.
- **Ailleurs** : agenda 14 jours et objectifs actifs sur le tableau de bord ; agenda 30 jours sur
  la page d'équipe ; pool Active Duty dans l'administration des cartes ; fuseau horaire dans les
  paramètres (affichage et saisie) ; section « Entraînements et matchs » de la page de
  confidentialité ; export RGPD et suppression de compte étendus.
- API : 40 chemins (tags `training` et `matches`), agenda personnel (93 jours au plus), audit
  (création et suppression, évaluation, résultat, veto, lien Leetify), quotas par équipe ;
  migration additive `20261219042715_training_match_center`.
- Défauts trouvés et corrigés pendant la revue : boutons de disponibilité tronqués dans la
  colonne latérale ; compteurs à zéro colorés en rouge/ambre (désormais neutres) ; règle de veto
  illisible à côté du pool en 1440 px (empilés sous 1536 px) ; barre d'enregistrement du veto
  affichée en permanence (seulement en cas de modification) ; disponibilité reléguée après la
  discussion sur mobile (désormais en tête) ; actions du plan empilées verticalement sur mobile ;
  cartes de progression sans cadre ; chargements serveur dupliqués entre métadonnées et page
  (`cache` de React), qui déclenchaient des 429 avec la limite locale de 300/min.
- Tests : Prettier ; turbo lint/typecheck/test/build 38/38 (`--force`) ; unitaires 287/287
  (validation 54 dont 24 pour le veto, les séances et les matchs ; api 54 dont 3 pour
  l'iCalendar) ; intégration 97/97 dont `training-matches.test.ts` 18 (droits et 404, convocation
  par roster, disponibilité et agenda, plan et ressources d'autres équipes refusées, import de
  playbook, visibilité des évaluations, checklist et commentaires, iCalendar, objectifs et
  progression sans valeur Leetify, exercices, création avec Active Duty, veto et cartes déduites,
  409 de remplacement, résultat, lien Leetify et carte différente, préparation, cascade, export et
  suppression du compte) ; E2E 35/35 (+1 visuel) dont `training-matches.spec.ts` (séance planifiée
  par le coach puis disponibilité du joueur en desktop et mobile ; match BO1 sur la carte fictive,
  veto réel, cartes, score) ; captures 1440/820/390 px revues pour les pages 0.8 ;
  `migrate:check` aligné ; OpenAPI régénéré (1,27 Mo).
- **Non testé** : lien Leetify contre la vraie API (simulée dans les tests, aucune clé réelle) ;
  import du fichier iCalendar dans un vrai client d'agenda (format vérifié par tests unitaires
  seulement) ; changement d'heure d'été/hiver dans un autre fuseau que celui du serveur (logique
  couverte par les tests de validation, pas par un E2E) ; images Docker de la 0.8.0 ;
  préproduction.

## 0.7.0 — Analytics Leetify (vérifié le 19/12/2026, sans clé réelle)

Statistiques de l'API publique Leetify ([ADR 0019](adr/0019-leetify-analytics.md)).

- **Documentation relue** : spécification OpenAPI (`swagger.json`) et conditions développeurs du
  20/07/2025. Endpoints, en-tête d'authentification, limites (60/min, 10 000/jour), cache 8 h,
  attribution et règles d'affichage confirmés ; billet de la v0.6 « non vérifiés » levé.
- **Client serveur** : clé jamais exposée ni journalisée, réponses validées (Zod), délai 5 s,
  budget global 50/min et 9 000/jour (Redis, atomique), pause sur 429 selon `Retry-After`,
  coupe-circuit, déduplication, cache Redis sans persistance (30 min profils, 6 h matchs,
  **8 h maximum imposé par la validation de l'environnement**), purge du joueur sur 404 et à la
  suppression du compte. Aucune table ni journal de réponses.
- **Pages** : `/analytics` (classements, ratings, statistiques Aim/Utility/Opening/Trades avec les
  noms de champs Leetify, matchs récents, décompte par carte, rafraîchissement limité à une fois
  par 5 min), historique paginé, détail d'un match (tableau des deux équipes, ligne du joueur
  mise en avant, statistiques détaillées), coéquipier et comparaison côte à côte, analytics
  d'équipe (membres consentants, 15 au plus), carte « Performances » du tableau de bord,
  administration (`/admin/leetify` : configuration, budget, pause, coupe-circuit, dernière
  erreur, usage 7 jours, vérification de clé, purge).
- **Consentement** : « Partager mes statistiques Leetify avec mes équipes » (paramètres,
  désactivé par défaut, journalisé, exporté) ; sinon un coéquipier reçoit 404.
- **Attribution** : logo officiel « Data provided by Leetify » (variante blanche, provenance et
  SHA-256 dans l'ADR) relié à leetify.com, mention de non-affiliation, fraîcheur du cache, liens
  « View on Leetify » (gras, souligné, `#F84982`) vers le profil et les matchs.
- **Sans clé** : état « non configuré » propre (pages, tableau de bord, administration), aucun
  appel, aucune valeur simulée.
- Nouvelle permission `admin.integrations.manage` (ADMIN) ; migration additive
  `20261219011204_analytics_sharing` (une colonne) ; variables `LEETIFY_*` (`.env.example`,
  Compose, CI E2E avec clé fictive et API simulée).
- Défauts trouvés et corrigés : pages plus larges que l'écran en 412 px (grilles sans
  `grid-cols-1` autour des tableaux, et textes `sr-only` des tableaux positionnés hors du
  conteneur défilant : `Table` reçoit `relative`, correction pour toute l'application) ; fixture
  de match avec un SteamID non numérique ; détail de match rendu sans la ligne du joueur dans les
  données simulées des E2E.
- Tests : Prettier ; turbo lint/typecheck/test/build 38/38 (`--force`) ; unitaires 260/260 (api 51
  dont 5 pour Leetify : budget, `Retry-After`, compactage, validation) ; intégration 79/79 dont
  `analytics.test.ts` 14 (non configuré, cache et TTL, déduplication, 429 et pause, budget
  épuisé, délai, réponse non conforme, 404 et purge, coupe-circuit, droits et consentement,
  équipe, détail de match hors historique, rafraîchissement limité, administration et audit,
  suppression du compte) et `rate-limit.test.ts` 2 ; E2E 32/32 (+1 visuel) dont
  `analytics.spec.ts` (profil en desktop et mobile, partage d'équipe et comparaison,
  administration) contre une API Leetify simulée ; captures revues (profil, match, équipe,
  administration, tableau de bord en 1440/820/390 px) ; `migrate:check` aligné ; OpenAPI
  régénéré (997 Ko).
- CI : la suite E2E atteint la limite globale de 300 requêtes/min (toutes les requêtes viennent
  de 127.0.0.1 : 3 réponses 429 constatées localement sur des pages ordinaires, sans échec mais
  avec un risque d'instabilité ; les 2 autres sont le délai de rafraîchissement, attendu par le
  test) ; limite relevée à 3 000 **pour le job E2E uniquement**, la limite étant testée par
  `rate-limit.test.ts`.
- **Non testé** : aucune clé Leetify réelle (aucun appel à la vraie API) ; **format et unités des
  métriques à comparer avec l'application Leetify** (exemples incohérents dans la spécification :
  `accuracy_head` 0.48 ou 18.02) ; comportement réel du `privacy_mode` ; `GET /api-key/validate`
  (cité hors `paths` de la spécification) ; images Docker de la 0.7.0 ; préproduction.

## 0.6.0 — Economy Manager (vérifié le 19/12/2026)

Référentiel économique versionné, moteur et scénarios d'achat
([ADR 0018](adr/0018-economy-manager.md)).

- **Référentiel extrait du jeu** : tâche `ECONOMY` du service d'extraction (bouton dans
  Administration → Économie). Prix, primes d'élimination, camps, catégories, limites de
  grenades, argent, primes de round, rounds et Zeus lus dans `gamemode_competitive.cfg`,
  `weapons.vdata_c`, `items_game.txt` et les fichiers de traduction FR/EN. Sur les fichiers réels
  du build 27459479 : 44 objets ; combinaison lourde et pinces écartées avec leur motif.
- **Versions** : brouillon, active (une seule), archivée ; build, manifeste, fichiers sources
  (taille, CRC32), écarts avec la version active ; extraction identique sans nouvelle version ;
  activation avec ressaisie du numéro ; copie en brouillon, suppression d'un brouillon inutilisé.
- **Paramètres documentés « à confirmer »** (9) : règles absentes des fichiers du jeu (paliers de
  loss bonus, compteur après une victoire, grenades par type, argent et rounds de prolongation,
  changement de camp en prolongation, casque seul, bonus de pose, T survivants au temps). Valeurs
  pré-remplies **non vérifiées** : aucun site de référence n'était accessible (accès automatisés
  refusés). Confirmation par l'administrateur avec une source obligatoire, **activation bloquée
  tant qu'un paramètre n'est pas confirmé** ; une nouvelle extraction reprend les confirmations.
- **Moteur** `@pika-tactics/economy-engine` (indépendant de l'interface) : achats et refus
  motivés (budget, camp, déjà possédé, limites de grenades, drop d'armes seulement, Zeus),
  inventaires conservés, drops, rounds et mi-temps, prolongations, loss bonus, plafond d'argent,
  prévisions (argent minimum garanti, trois chemins), catégories Pistol/Eco/Half/Force/Full/
  Anti-eco (seuils modifiables, conventions de l'outil), achat automatique par priorités,
  estimation adverse en fourchette avec confiance, hypothèses et inconnues.
- **Interface** (`/economy`) : bibliothèque par espace (personnel, équipes), création ; éditeur :
  situation (camp, round, défaites et loss bonus, drops, pose prévue), joueurs (nom, rôle, argent,
  « tous à… », minimum à garder, inventaire, priorités), propositions A à D (menu d'achat avec
  objets impossibles grisés et motif, acheteur et destinataire du drop, achat automatique, lignes
  refusées), bilan, comparaison, prévisions, économie adverse, seuils et notes, stratégie liée,
  passage à la version active, enregistrement avec révision (conflit signalé), lecture seule
  selon les droits. « Budgets liés » dans les détails d'une stratégie du Tactical Board.
- **Administration** (`/admin/economy`) : extraction, versions, paramètres à confirmer, règles
  lues, écarts, objets, provenance, activation.
- Droits comme les stratégies (lecture `team.strategies.view`, modification
  `team.strategies.edit`, 404 hors équipe) ; quotas 200 scénarios par équipe, 100 personnels ;
  audit (import, confirmation, copie, activation, suppression, scénarios) ; export RGPD.
- Migration additive `20261218204635_economy_manager` (nouvelles tables, colonne
  `map_extraction_jobs.kind` avec valeur par défaut) ; **aucune nouvelle variable
  d'environnement**. Le paquet du moteur est embarqué dans les bundles de l'API et de
  l'extracteur et transpilé par Next (pas de modification des Dockerfiles).
- Défauts trouvés et corrigés : sections répétées de `items_game.txt` (seule la dernière était
  lue) ; classe d'animation réelle du gilet (`kevlar_vest`) ; BOM littéral refusé par ESLint ;
  éditeur mobile plus large que l'écran (piste de grille élargie par un tableau) ; panneaux sans
  nom accessible ; tableau des joueurs illisible en 390 px (remplacé par des lignes adaptatives).
- Tests : Prettier ; turbo lint/typecheck/test/build 38/38 (`--force`) ; unitaires 255/255
  (moteur économique 68, extracteur 36 dont KV3 et extraction économique, api 46, validation 30,
  moteur tactique 45, collaboration 14, types 9, cs2-data 7) ; intégration 63/63 dont
  `economy.test.ts` 7 (extraction et dédoublonnage, brouillon non public, activation et
  paramètres à confirmer, nouvelle version et copie, changement de version d'un scénario, scénario
  personnel, scénario d'équipe et droits) ; E2E 28/28 (+1 visuel) dont `economy.spec.ts`
  (administration : extraction, écarts, confirmation d'un paramètre, activation protégée,
  suppression ; scénario en desktop et mobile : budgets, achat, refus pour budget, restriction de
  camp, propositions comparées, adversaire, enregistrement, rechargement, suppression) ; captures
  revues (bibliothèque, éditeur, administration en 1440/820/390 px) ; `migrate:check` aligné ;
  OpenAPI régénéré (règles et document de scénario publiés une fois dans `components.schemas`,
  référencés par `$ref` : 908 Ko au lieu de 1,1 Mo).
- Non testé : tâche `ECONOMY` exécutée par le conteneur contre Steam (taille et durée non
  mesurées), interface d'un scénario d'équipe en lecture seule et « Budgets liés » (couverts par
  l'API seulement), images Docker de la 0.6.0, préproduction. Valeurs des paramètres documentés
  non vérifiées contre une source.

## 0.5.0 — Utility Lab (vérifié le 18/12/2026)

Bibliothèque de lineups de grenades ([ADR 0017](adr/0017-utility-lab.md)).

- **Bibliothèque** (`/utility`) par espace (personnel, chaque équipe) : recherche sans accents
  (titre, description, position, visée, tags), filtres carte, grenade, camp, difficulté,
  vérification, favoris, tri. Cartes avec capture ou mini-radar, badges grenade / camp /
  vérification.
- **Création et modification** : carte, grenade (fumigène, flash, explosive, molotov,
  incendiaire, leurre), camp, difficulté, déplacement, clic, lancer et impact placés sur le radar
  (ou saisis), étage, position de départ, repère de visée, instructions, `setpos` (place le
  lancer si la carte a une calibration officielle), lien vidéo HTTPS externe, tags. Trait
  **indicatif** signalé partout : aucune simulation de trajectoire.
- **Captures** : PNG, JPEG, WebP (4 Mo, 6 par lineup), type réel vérifié, images animées
  refusées, métadonnées (EXIF/GPS, XMP, textes) retirées sans recompression, noms aléatoires,
  quotas (256 Mio par équipe, 64 Mio personnel), accès contrôlé, CSP `sandbox` ; légende, type
  (position, visée, résultat, autre), ordre, agrandissement.
- **Vérification** : déclarative / testée en jeu (date, auteur, version de carte, note) / ne
  fonctionne plus ; « à revérifier » calculé quand la carte change de version. Version de carte
  incrémentée automatiquement (radar ou calibration modifiés, extraction) ou déclarée par un
  administrateur (confirmation par le slug) ; modifier le geste remet en déclarative.
- **Actions** : favoris, publication (dans l'équipe), duplication (même espace, personnel ou
  autre équipe, captures comprises, provenance), suppression, ajout à un playbook.
- **Stratégies** : bouton « Lineups » du Tactical Board (grenade liée posée à l'impact, trajet
  depuis le lancer), lineup liée dans l'inspecteur, « Utilisée dans » sur la fiche (liens
  recalculés à chaque écriture, même espace uniquement, y compris en collaboration) ; Briefing :
  « Lineups de la phase » et consultation rapide.
- **Playbooks** : section Lineups (ordre, note, retrait), nombre de lineups dans la liste.
- **Administration des cartes** : version, nombre de lineups, suppression refusée si des lineups
  existent ; CLI `purge-media [--dry-run]` (captures orphelines).
- RGPD : export (lineups personnelles et d'équipe écrites, favoris, métadonnées des captures) ;
  suppression du compte et de l'équipe retire aussi les fichiers.
- Reporté à la 0.9 (documenté dans la ROADMAP et l'ADR) : notation, signalement, visibilité
  publique ou par lien.
- Migration additive `20261218192816_utility_lab` ; **aucune nouvelle variable
  d'environnement** ; captures dans `ASSETS_DIR/media` (volume existant).
- Défauts trouvés et corrigés : la page d'accueil publique présentait Tactical Board et Playbook
  (livrés en 0.2) comme « prévus » ; libellé de filtre « Toutes » inadapté ; légende de capture
  écrasée en largeur réduite.
- Tests : Prettier ; turbo lint/typecheck/test/build 35/35 (`--force`) ; unitaires 173/173
  (validation 30 dont `setpos`, conversion radar, liens ; moteur 45 ; api 46 dont nettoyage
  d'images PNG/JPEG/WebP ; collaboration 14 ; extracteur 22 ; types 9 ; cs2-data 7) ;
  intégration 56/56 dont `lineups.test.ts` (droits par rôle, brouillons, isolation, favoris,
  recherche et filtres, duplication, vérification et obsolescence sur 4 versions de carte,
  captures : type réel, métadonnées retirées, limites, accès, fichiers supprimés ; playbooks,
  liens stratégie dont enregistrement collaboratif, export, suppression du compte) ; E2E 25/25
  (+1 visuel) dont `utility-lab.spec.ts` (création au radar, capture envoyée puis servie sans
  métadonnées, vérification, favori, publication, recherche et filtres, insertion dans le board,
  « Utilisée dans », Briefing, ajout au playbook, duplication) ; captures revues (bibliothèque,
  fiche, formulaire, playbook, Briefing en 1440/820/390 px) ; `migrate:check` aligné ; OpenAPI
  régénéré. La revue visuelle locale a dépassé la limite de débit de l'API (300 requêtes/min,
  toutes les pages venant de 127.0.0.1) : relancée avec une limite plus haute sur mon processus
  local uniquement ; la CI ne lance pas cette revue.
- Non testé : quotas de stockage atteints (64/256 Mio), véritables captures du jeu et JPEG issus
  d'appareils variés (les tests utilisent des images générées), `setpos` sur une carte réelle
  calibrée en jeu, `purge-media` sur un serveur, images Docker de la 0.5.0, préproduction.

## 0.4.0 — collaboration en temps réel (vérifié le 18/12/2026)

Seconde moitié de la v0.4 ([ADR 0016](adr/0016-realtime-collaboration.md)).

- **Édition à plusieurs** : document de stratégie partagé par Yjs/Hocuspocus. Le service
  collaboratif est la seule autorité sur l'état courant ; il charge et enregistre **par l'API**
  (routes internes), qui écrit le document JSON et l'état Yjs dans la même transaction : un seul
  système de sauvegarde. Époque de session (`collab_epoch`) : une restauration de version ou un
  remplacement REST du document ouvre une nouvelle session, l'ancienne ne peut rien écraser.
- Fusion des modifications concurrentes (écritures différentielles, identité stable des objets)
  et **réparation déterministe** de l'état fusionné (`repairDocument`) ; annulation limitée à ses
  propres modifications.
- **Enregistrement automatique** (2 s de pause, 10 s au plus), immédiat avec « Enregistrer » /
  Ctrl+S ; statut unique : connexion, hors ligne (modifications conservées en mémoire et
  renvoyées à la reconnexion), accès retiré, non enregistré, « Enregistré à ». Le dialogue de
  conflit 409 de l'éditeur disparaît.
- **Présence** : avatars des participants, curseurs et sélections des autres éditeurs dans leur
  couleur ; identité imposée par le serveur, champs filtrés et bornés.
- **Sécurité** : cookie de session + contrôle d'`Origin` + décision de l'API à chaque connexion ;
  lecture seule imposée par le serveur (rôle, stratégie publiée, mode Briefing) ; revérification
  toutes les 30 s et **révocation immédiate** sur signal de l'API (rôle, retrait, transfert,
  statut, suppression, déconnexion, bannissement…) ; limites de message, de connexions (globales
  et par document) et de taille de document ; compaction sans client connecté.
- **Commentaires** : rattachés à la phase affichée et à l'élément sélectionné, réponses, édition
  par l'auteur, résolution, suppression (modération journalisée), filtre « Cette phase / Tous »,
  rafraîchis en direct chez les autres participants ; un joueur commente une stratégie publiée.
- **Briefing piloté** : document en direct ; un éditeur clique « Présenter », les participants
  suivent sa phase (transition animée) ; toute navigation manuelle arrête le suivi, « Suivre » le
  reprend ; lecture seule garantie par le serveur.
- API : `PATCH /strategies/:id` n'exige plus la révision que pour remplacer le document ;
  `collabEpoch` dans le détail ; routes de commentaires ; export RGPD complété (commentaires).
- Migration additive `20261218153850_collaboration` ; nouvelle variable facultative côté API
  `COLLAB_INTERNAL_URL` (fixée par le compose, alias réseau `pika-tactics-collab`) ; variables
  facultatives du service collaboratif documentées dans `.env.example`. La CI E2E démarre
  désormais le service collaboratif.
- Défauts trouvés et corrigés pendant la session : la réparation rejetait toute variante
  (schéma strict + `pick`) — le test d'aller-retour couvre maintenant une variante ; une
  suppression seule n'était pas vue comme « non enregistrée » (elle n'avance pas l'horloge Yjs)
  — suivi exact par connexion côté serveur ; test d'intégration du nonce Steam instable (nonce
  calculé deux fois, de part et d'autre d'une seconde) — nonce figé.
- Tests : Prettier ; turbo lint/typecheck/test/build 35/35 (`--force`) ; unitaires 161/161
  (moteur 44 dont 9 de collaboration, collaboration 14, validation 24, api 41, extracteur 22,
  types 9, cs2-data 7) ; intégration 52/52 (dont `collaboration.test.ts` : autorisation par rôle,
  brouillon, non-membre, époque, membre retiré, session révoquée ; chargement, état initial,
  enregistrement, compaction, 409 ; REST qui ouvre une nouvelle époque ; commentaires : droits,
  réponses, isolation, modération journalisée, limite, export) ; E2E 24/24 (+1 visuel) dont
  `collaboration.spec.ts` (deux navigateurs : ajout et suppression croisés, présence, annulation
  locale, enregistrement en base, commentaire et réponse en direct, rechargement ; Briefing
  présenté puis suivi, reprise de la main ; membre retiré → « Accès retiré » en cours de
  session) ; captures revues (éditeur 1440/390 px, curseur distant, Briefing présentateur et
  participant) ; `migrate:check` aligné ; OpenAPI régénéré. La capture visuelle a échoué une
  fois (délai dépassé au premier passage après redémarrage du web), puis réussi.
- Non testé : redémarrage du service collaboratif pendant une session (reprise depuis l'état
  persisté couverte par l'intégration et le rechargement E2E, pas par un arrêt réel) ; coupure
  réseau réelle côté navigateur (mode hors ligne) ; compaction automatique d'un gros document
  (route testée, déclenchement non) ; tests de charge ; image Docker de la collaboration
  (`turbo prune` inclut maintenant le moteur tactique, non reconstruite ici) ; flux réel Steam.
- Déploiement : une **migration** (image `migrate`), aucune nouvelle variable dans le `.env` du
  serveur. Le service collaboratif doit rester à **une seule instance**.

## 0.4.0-alpha.1 — gestion d'équipe et playbooks (vérifié le 18/12/2026)

Première moitié de la v0.4 ([ADR 0015](adr/0015-team-management-and-playbooks.md)) ; la
collaboration en temps réel (Yjs, présence, commentaires, présentation synchronisée) suit en
0.4.0.

- **Invitations** par lien `/{langue}/invite#jeton` : jeton de 256 bits affiché une fois (seule
  son empreinte HMAC est en base), rôle à l'arrivée borné par celui de l'auteur, validité 1 h à
  7 j, 1 à 50 utilisations, réservation facultative à un SteamID64, révocation, liste avec
  statut. Aperçu puis acceptation après connexion Steam (le lien survit à l'aller-retour de
  connexion). Toute invitation inutilisable : même 404. Limites de débit, plafonds (50 membres,
  20 équipes par compte, 20 invitations actives), consommation atomique.
- **Membres** : changement de rôle et retrait selon la hiérarchie (rang strictement supérieur,
  jamais le propriétaire ni soi-même), rôles in-game (soi-même ou encadrement).
- **Transfert de propriété** (confirmation par l'identifiant de l'équipe) ; l'ancien
  propriétaire devient manager et peut alors quitter l'équipe.
- **Rosters** : 5 par équipe, titulaires (5 au plus), remplaçants, encadrement.
- **Playbooks** : sélections ordonnées de stratégies d'un espace (personnel ou équipe), notes,
  ordre, lien direct vers le Briefing ; brouillons masqués aux rôles qui ne les voient pas.
  **Partager** une stratégie personnelle avec une équipe = copie en brouillon dans l'équipe ; un
  joueur ne peut pas copier une stratégie de son équipe hors de l'équipe.
- Migration `20261218143339_teams_rosters_playbooks` ; export RGPD complété (playbooks,
  invitations créées, jamais de jeton).
- Mobile : rôle et actions des membres regroupés dans une colonne (les boutons sortaient de
  l'écran sur les captures 390 px).
- `turbo.json` : le typage du web (`next typegen && tsc`) passe avant son build, sinon il lisait
  des types de routes périmés quand une page est ajoutée.
- Tests : Prettier ; turbo lint/typecheck/test/build 35/35 ; unitaires 141/141 (validation 23,
  dont 9 nouveaux ; types 9, dont `canManageMember`) ; intégration 48/48 (dont
  `team-management.test.ts` : 6 scénarios d'accès interdits, isolation entre équipes, jeton
  jamais stocké, usage unique, réservation, expiration, révocation, transfert, rosters, playbooks,
  duplication entre espaces) ; E2E 21/21 (+1 visuel) dont `teams.spec.ts` (lien créé par le
  propriétaire, ouvert déconnecté, connexion, acceptation, lien refusé ensuite, rôle IGL, roster,
  playbook d'équipe, accès Briefing par l'invité) ; captures 1440/820/390 px revues (page
  d'équipe, invitation, playbook) ; `migrate:check` aligné ; OpenAPI régénéré.
- Non testé : flux réel avec Steam (les E2E créent les sessions en base) ; dialogues de
  transfert de propriété et de retrait de membre dans le navigateur (couverts par l'intégration
  côté API seulement).
- Déploiement : une **migration** (image `migrate`), aucune nouvelle variable dans `.env`.

## 0.3.0 — Tactical Engine complet (vérifié le 18/12/2026)

- **Briefing Mode** : page `/briefing/{id}` plein écran, lecture seule, étapes au clavier (phase
  suivante animée), notes en grand, choix de la ligne et de l'étage.
- **Versions nommées** ([ADR 0014](adr/0014-strategy-versions.md)) : copie côté serveur du
  document enregistré, liste, comparaison chiffrée, restauration avec sauvegarde automatique et
  contrôle de révision, suppression, audit, 50 par stratégie. Migration
  `20261218133715_strategy_versions`.
- **Variantes** (8 au plus, une variante part d'une phase principale) : sélecteur de ligne,
  phases communes partagées, panneau « Variante ».
- **Lasso** (`L`), **alignement** (6) et **répartition** (2), `Ctrl+A`.
- **Étages** : l'extracteur importe les radars `_lower` avec leur carte (migration
  `20261218134407_map_lower_level`), servis par `?level=lower` ; bascule d'étage, image clé
  `level`, « Passer à l'étage … ». Une nouvelle extraction est nécessaire pour remplir les étages
  des cartes déjà importées.
- Tests : Prettier ; turbo lint/typecheck/test/build 35/35 ; unitaires 131/131 (moteur 35, dont
  variantes 7 et lasso/alignement 3 ; extracteur 22) ; intégration 42/42 (versions, variantes et
  étages, étage inférieur) ; E2E 20/20 (+1 visuel ignoré) contre le build de production, dont
  `tactical-engine.spec.ts` (lasso + alignement, variante vérifiée en base, version, Briefing au
  clavier), passé 3 fois ; captures 1440/820/390 px revues (Briefing, multi-sélection, variante).
- Non testé : extraction réelle depuis Steam avec étages (testée avec un dépôt simulé
  seulement) ; rendu d'une vraie carte à deux étages dans le navigateur.
- Corrigé au passage : `Ctrl+A` sélectionnait le texte de la page (repéré sur les captures).
- Déploiement : deux **migrations** (appliquées par l'image `migrate`), aucune nouvelle variable
  dans `.env`.

## 0.3.0-alpha.1 — timeline du Tactical Engine (vérifié le 18/12/2026)

- Document v2 : phases (1–24 : nom, transition, notes) et images clés par phase (position,
  orientation, visibilité). Document v1 accepté et converti (création, enregistrement, lecture),
  sans migration de base. Spécification : [tactical-engine-v0.3.md](specifications/tactical-engine-v0.3.md).
- Éditeur : barre de timeline (lecture animée, navigation, ajout), panneau « Phase »,
  propriétés par phase, élément posé en phase k masqué avant k, raccourcis `Page ↑/↓` et `K`,
  mouvement réduit respecté.
- Tests : moteur 25/25 (dont 13 timeline), turbo 35/35, Prettier, intégration 39/39 (dont
  conversion v1 et refus des images clés invalides), E2E 18/18 contre le build de production
  (nouveau scénario timeline, 3 passages stables), captures 1440/820/390 px revues (phase 1 et
  phase 2).
- Corrigé au passage : l'E2E d'extraction n'était pas rejouable sur une base déjà utilisée
  (historique des exécutions précédentes) ; il supprime désormais ses anciens travaux.
- Suite livrée en 0.3.0 (ci-dessus).

## Profil Steam sans clé d'API (prévu 0.2.2, inclus dans 0.3.0-alpha.1)

- Symptôme : « Bonjour 76561198… » au lieu du pseudo (aucune `STEAM_WEB_API_KEY` configurée).
- Correctif : sans clé (ou si l'API officielle échoue), lecture du profil public
  `steamcommunity.com/profiles/<id>/?xml=1` (pseudo, avatar) : réponse bornée à 256 Kio, sans
  redirection, délai 4 s, SteamID vérifié, avatar limité à `*.steamstatic.com`. Profil relu à
  chaque connexion : **se déconnecter puis se reconnecter** après déploiement.
- Tests : 7 unitaires (CDATA, entités, avatar hors CDN, autre ID, erreurs, repli après 403),
  intégration (connexion complète, pseudo et avatar enregistrés) ; essai réel sur l'ID d'exemple
  de la documentation Valve.

## 0.2.1 — extraction des radars (vérifié le 17/12/2026)

- Extraction réelle depuis Steam, 3 passages en dev (conteneur durci, `/tmp` noexec) : 18 cartes,
  20,3 Mo téléchargés, 25–34 s, 2,8 Mo stockés ; 2e passage « inchangé », noms en double départagés.
- Tests : unitaires 103/103 (dont map-extractor 21), intégration 38/38, E2E 17/17 (+1 visuel)
  contre le build de production, turbo 35/35, Prettier, `migrate:check`, ShellCheck, Compose.
- `npm audit` : 0 vulnérabilité après surcharges (`adm-zip` 0.6.1 sous steam-user,
  `protobufjs` 7.6.6 sous steam-appticket). Trivy image map-extractor : 0 HIGH/CRITICAL corrigeable.
- Non exécuté : workflows GitHub (build 5 images, déploiement), script de déploiement sur serveur.
- Dette : npm 11 n'applique pas la surcharge `adm-zip` lors d'une installation incrémentale
  (bug workspaces) ; entrée ajoutée au lockfile depuis une installation neuve. Après un
  `npm install`, vérifier `npm ls adm-zip` (0.6.1). Retirer les surcharges quand steam-user
  corrigera ses dépendances. `npm ls` affiche « invalid » (affichage, sans effet sur `npm ci`).
- À faire par le propriétaire : `MAP_EXTRACTOR_TOKEN` dans le `.env` serveur avant de déployer
  ([preprod.md](deployment/preprod.md#passer-en-021-extraction-des-radars)).

## Socle 0.1–0.2 : terminé et vérifié (17/12/2026)

Les versions suivantes ont chacune leur section ci-dessus.

| Domaine                       | Contenu                                                                                                                                                                                                   | Vérification                                                                                                                            |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo                      | npm workspaces + Turborepo, TS strict, ESLint, Prettier, versions exactes                                                                                                                                 | `turbo run lint typecheck test build` : 28/28                                                                                           |
| Base de données               | Schéma Prisma 7 (utilisateurs, préférences, sessions, audit, équipes, membres), migration initiale, contrôle de dérive                                                                                    | Migrations appliquées (dev, test), `migrate:check` testé dans les deux sens                                                             |
| API                           | Fastify 5, validation Zod, OpenAPI 3.1, erreurs uniformes, journaux masqués, rate limit Redis, en-têtes de sécurité, santé/version/métriques                                                              | 33 tests unitaires + 24 tests d'intégration (MariaDB/Redis réels)                                                                       |
| Auth Steam                    | OpenID 2.0 complet : état anti-CSRF, vérification stricte, anti-rejeu, `check_authentication`, profil public facultatif                                                                                   | Intégration contre Steam simulé ; requête acceptée par le vrai Steam (formulaire de connexion affiché)                                  |
| Sessions                      | Cookie `__Host-`, HMAC en base, expiration/inactivité, révocation, liste, purge                                                                                                                           | Intégration + E2E                                                                                                                       |
| RBAC                          | Rôles plateforme/équipe, matrice de permissions, gardes API, 404 non-membre, CLI admin auditée                                                                                                            | Unitaires + intégration                                                                                                                 |
| Utilisateurs                  | Profil, préférences, export JSON, suppression avec règles                                                                                                                                                 | Intégration + E2E                                                                                                                       |
| Équipes (minimal)             | Création, détail, édition, suppression, départ, liste des membres                                                                                                                                         | Intégration + E2E                                                                                                                       |
| Administration                | Vue système, utilisateurs (recherche, ban, rôle), journal d'audit ; 404 sans permission                                                                                                                   | Intégration + E2E                                                                                                                       |
| Web                           | Accueil, connexion, confidentialité (brouillon), tableau de bord, équipes, paramètres, admin, 404/erreur ; CSP à nonce                                                                                    | E2E 14/14 (desktop + mobile) ; captures 1440/820/390 px revues                                                                          |
| Design system                 | Tokens Pika-PPT, polices OFL locales, 15 composants accessibles, contraste AA vérifié                                                                                                                     | Revue visuelle + calcul de contraste                                                                                                    |
| i18n                          | FR/EN complets (mêmes clés), préfixe obligatoire, préférence persistée                                                                                                                                    | E2E                                                                                                                                     |
| Collaboration                 | Hocuspocus : contrôle d'origine, cookie, autorisation API en échec fermé, limites                                                                                                                         | 4 tests unitaires ; upgrade réel 403/101                                                                                                |
| Docker local                  | `docker-compose.dev.yml` (db, redis ; profil `stack` : migrate, api, collaboration, web)                                                                                                                  | Pile construite et saine ; E2E 14/14 contre les images                                                                                  |
| Images de production          | 4 Dockerfiles multi-étapes, non root, healthchecks, `--ignore-scripts`, base par digest                                                                                                                   | Construites localement (web 318 Mo, api 392 Mo, collab 284 Mo, migrate 852 Mo) ; Trivy 0.70 : 0 faille HIGH/CRITICAL corrigeable        |
| Compose de déploiement        | `docker-compose.yml` durci (lecture seule, `cap_drop`, réseaux internes, Traefik par labels)                                                                                                              | `config` validé ; durcissement MariaDB/Redis testé en conteneurs jetables                                                               |
| Sauvegarde                    | Dump/restauration documentés, sauvegarde automatique avant migration                                                                                                                                      | Dump + restauration testés localement (base jetable)                                                                                    |
| Référentiel cartographique    | `packages/cs2-data` : carte **fictive** `dev-training-grounds` ; cartes réelles importées par l'administration (`game_maps`, radar dans le volume `assets`, provenance, callouts)                         | 7 tests + `data:validate` ; intégration (import, types refusés, image déguisée) ; E2E (déclarer, importer, activer, callout, recharger) |
| Tactical Board (v0.2)         | `packages/tactical-engine` (document, commandes, historique) ; éditeur Konva/Zustand : 11 outils, calques, sélection multiple, zoom/pan, undo/redo, raccourcis, liste accessible ; révision + conflit 409 | 12 unitaires ; E2E (créer, dessiner, annuler/rétablir, enregistrer, recharger, publier) ; captures 1440/820/390 px                      |
| Stratégies et Playbook (v0.2) | Modèle `Strategy` + migration `tactical_board` ; API équipe/personnel, duplication, publication ; bibliothèque filtrable ; stratégies récentes au tableau de bord ; export RGPD                           | 7 unitaires (validation) ; 5 tests d'intégration (permissions, conflits, documents invalides, suppression du compte, carte utilisée)    |
| Documentation                 | README, AGENTS, ROADMAP, architecture, données, design, sécurité, déploiement, API, 11 ADR, spec Tactical Board (implémentée, écarts)                                                                     | —                                                                                                                                       |

## Reste à faire

Synthèse au 19/12/2026. Critères détaillés : [ROADMAP](ROADMAP.md#100--public-release).

### 1. Fermer la 0.9.0 (propriétaire)

1. Commiter et pousser la correction Leetify (validation champ par champ) ; les corrections
   d'OpenAPI (`6b05f8d`) et de `purge-media` (`be6dfab`) sont déjà poussées. Laisser passer la CI
   et le build des images 0.9.0 (tag flottant : il désigne le dernier build de `main`).
2. Déployer en préproduction et suivre [« Passer en 0.9.0 »](deployment/preprod.md#passer-en-090)
   (une migration additive, aucune nouvelle variable).

### 2. Décisions et actions du propriétaire

1. **DNS production** : `pikatactics.cloug.fr` et `www.` pointent à la fois vers Utilla et Allitu ;
   retirer l'entrée Utilla avant la production.
2. **Empreinte SSH d'Allitu** à vérifier (Utilla vérifiée).
3. **Préproduction** : première connexion Steam avec un vrai compte, puis rôles par la CLI
   (`grant-role` : `ADMIN`, et `MODERATOR` pour au moins une personne de confiance).
4. **Radars réels** : « Lancer l'extraction » (`/admin/maps`), activer les cartes, pool Active
   Duty, saisir les callouts (nécessaires aux exercices de callouts de l'Academy).
5. **Leetify** : clé en place sur la préproduction. Après le déploiement du correctif 0.9.0 :
   ouvrir Analytics et l'historique, chercher `réponse Leetify partiellement ignorée` dans le
   journal de l'API (chemins et types des écarts restants), puis comparer quelques métriques avec
   les pages Leetify.
6. **Référentiel économique** : « Extraire les règles » (`/admin/economy`), vérifier les 9
   paramètres documentés dans une source fiable, les confirmer avec cette source, puis activer la
   version. Sans cela, ni scénario d'achat ni exercice d'économie.
7. **Licence** du projet : non choisie.
8. Fichier d'échange `..env.swp` à supprimer dans `/opt/pika-tactics` (sur le serveur).

### 3. Version 1.0.0 (publique)

- Audit de sécurité : revue des droits sur chaque ressource, en-têtes, dépendances, Trivy,
  Gitleaks.
- Accessibilité : tests automatisés (axe) dans les E2E, parcours clavier, lecteurs d'écran
  (jamais testés).
- Performances : tests de charge de l'API et de la collaboration (jamais faits).
- Conformité aux conditions Steam et Leetify ; page de confidentialité à valider juridiquement
  (brouillon technique).
- Sauvegarde et restauration exercées sur un serveur.
- Production (Allitu) : premier déploiement après les points 1 et 2 ci-dessus.

### 4. Dette technique

- ESLint 9 (fin de support annoncée) en attendant la compatibilité ESLint 10 de `eslint-plugin-react`.
- Override `effect@3.22.6` (vulnérabilité transitive de Prisma) à retirer dès que possible.
- CSP `style-src 'unsafe-inline'` (ADR 0008).
- Image `migrate` volumineuse (852 Mo : dépendances de développement du package database) ;
  réductible en n'installant que le CLI Prisma.
- `next.config.ts` lit `API_INTERNAL_URL`/`PUBLIC_URL`/`COLLAB_PUBLIC_URL` du `.env` racine en
  développement (Next ne lit que `apps/web/.env*`) ; la cible du proxy `/api` est figée au build :
  un `turbo run build` sans `.env` produit un web inutilisable hors Docker (E2E locaux).
- E2E du Tactical Board en desktop uniquement (le projet mobile n'exécute que les tests
  `@responsive`) ; pas de pincement tactile (zoom par boutons).
- Les radars et captures sont servis par l'API (Node) : un CDN ou un service statique sera
  préférable si le trafic augmente.
- `purge-media` est manuel (aucune tâche planifiée).

### 5. Reporté (jamais affiché comme disponible)

Notifications, récurrence des séances, synchronisation bidirectionnelle de calendrier, veto
partagé en temps réel avec l'adversaire, masquage automatique des contenus signalés, filtre de
mots, classement des auteurs, vignettes de radar dans les cartes du catalogue.

## Partiel

- **Connexion Steam réelle** : le retour signé de Steam n'a pas été testé avec un vrai compte
  (connexion humaine nécessaire). Tout le reste du flux est couvert.
- **Cartes réelles** : extraction vérifiée en développement (18 radars) ; ni extraction ni
  callouts sur la préproduction à notre connaissance.
- **Leetify** : clé réelle configurée en préproduction (appels authentifiés, réponse 200) ;
  profil rejeté en 0.8.0 à cause de `rank_type` (corrigé, non déployé) ; historique des matchs et
  métriques jamais comparés avec les pages Leetify.
- **Référentiel économique** : extraction et moteur testés ; aucune version vérifiée et activée
  sur un serveur.
- **Page de confidentialité** : brouillon technique, non validé juridiquement.
- **Tactile** : un doigt dessine ou déplace ; pas de pincement. Non testé sur un appareil réel.

## Écrit mais non exécuté

- **Déploiement 0.9.0** : procédure écrite ([preprod.md](deployment/preprod.md#passer-en-090)),
  images 0.9.0 pas encore constatées (CI en échec sur `5620884`, relancée par `6b05f8d`).
- **`purge-media` sur un serveur** : couvert par l'intégration seulement.
- **Sauvegarde et restauration** : testées en local, jamais sur un serveur.

## Derniers tests exécutés (19/12/2026, 0.9.0)

| Suite                                                                                    | Résultat                       |
| ---------------------------------------------------------------------------------------- | ------------------------------ |
| Prettier ; `turbo run lint typecheck test build`                                         | OK ; 38/38                     |
| Unitaires (Vitest, 8 packages)                                                           | 317/317                        |
| Intégration (`npm run test:integration`, MariaDB/Redis réels)                            | 109/109                        |
| Intégration après la correction de `purge-media` (`community`, `lineups`)                | 12/12                          |
| Après la correction Leetify : `leetify.test.ts`, `analytics.test.ts`                     | 7/7, 14/14                     |
| Après les deux corrections : turbo, intégration complète, E2E complets, OpenAPI régénéré | 38/38, 109/109, 38/38 (+1), OK |
| E2E Playwright contre le build de production (desktop + mobile)                          | 38/38 (+ 1 visuel optionnel)   |
| Captures 1440/820/390 px des pages 0.9                                                   | Revues                         |
| `migrate:check` (base `pika_tactics_test`) ; OpenAPI régénéré (0.9.0)                    | OK                             |
| Préproduction : `/api/version` (0.8.0) et `/api/health/ready` (200)                      | OK                             |

Non exécutés : images Docker 0.9.0, pile `--profile stack`, Trivy, Gitleaks, axe, tests de charge.

## Dernières décisions

- ADR 0021 : publications = instantanés figés publiés volontairement, lien privé dont seule
  l'empreinte HMAC est stockée, aucun masquage automatique, quiz notés par l'API avec questions
  figées dans la tentative, exercices générés uniquement à partir de données réelles.
- ADR 0020 : veto configurable (aucune règle imposée), évaluations visibles du seul joueur et de
  l'encadrement, valeurs Leetify jamais stockées dans les objectifs.
- ADR 0019 : Leetify interrogé côté serveur, cache Redis ≤ 8 h, consentement de partage par membre.
- Le dossier des captures est partagé entre lineups et publications : tout nettoyage doit
  consulter les deux tables.
- Réponses Leetify validées champ par champ : un champ d'un type inattendu est retiré, jamais
  converti ; rejet complet seulement si l'identité ou la structure manque (ADR 0019).
- Antérieures : ADR 0001 à 0018 (`docs/adr/`).

## Environnement local laissé en place

- Conteneurs `pika-tactics-dev-db-1` et `pika-tactics-dev-redis-1` (loopback 3307/6380) ; bases
  `pika_tactics`, `pika_tactics_test`, `pika_tactics_e2e`, `pika_tactics_shadow`.
- Images locales `pika-tactics-dev-{web,api,collaboration,migrate,map-extractor}` (~2,3 Go) :
  `docker image rm` si inutiles.
- Images GHCR 0.1.0 à 0.8.0 tirées par les déploiements de préproduction (cette machine est
  Utilla) : les anciennes peuvent être retirées par le propriétaire, jamais celles en service.
- Navigateur Playwright Chromium dans `~/.cache/ms-playwright`.

## Prochaine étape recommandée

1. Fermer la 0.9.0 ([Reste à faire §1](#1-fermer-la-090-propriétaire)).
2. Vérification fonctionnelle de la préproduction (§2, points 3 à 6).
3. En parallèle, travaux 1.0 sans dépendance au propriétaire : tests axe dans les E2E, revue des
   droits ressource par ressource, premiers tests de charge.
