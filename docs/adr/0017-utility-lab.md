# 0017 — Utility Lab : lineups, captures, vérification et versions de carte

Date : 2026-12-18 · Statut : acceptée · Complète : 0010, 0011, 0015, 0016

## Contexte

La v0.5.0 (section 14 de la mission) demande une bibliothèque de lineups de grenades structurée
par carte et par version de carte : création, modification, recherche, filtres, favoris, ajout à
un playbook, duplication, publication, association aux stratégies et réutilisation dans le
Tactical Board. Contraintes explicites :

- ne pas présenter une trajectoire approximative comme une simulation physique de CS2 ;
- distinguer clairement les données vérifiées, les approximations et les déclarations des
  utilisateurs ;
- prévoir la validation et l'obsolescence lors des mises à jour de cartes ;
- téléversements sûrs (section 24) : type réel vérifié, taille et dimensions limitées, noms de
  stockage générés, aucun contenu exécutable, ressources privées protégées, pas de SSRF.

## Décision

### Modèle et espaces

- Une **lineup** (`lineups`) appartient, comme une stratégie, à un espace **personnel**
  (`ownerId`) ou **d'équipe** (`teamId`) — jamais aux deux. Champs : titre, description, carte et
  **version de la carte** au moment de la description, camp (T, CT ou les deux), grenade (fumigène,
  flash, explosive, molotov, incendiaire, leurre), difficulté, déplacement (immobile, accroupi,
  saut, marche, course, course puis saut), clic (gauche, droit, les deux), position de lancer et
  point d'impact (repère radar 0–1024 + étage), position de départ, repère de visée, instructions,
  commande `setpos` facultative, lien vidéo facultatif, tags, statut (brouillon / publiée), auteur,
  dernier éditeur, provenance (`sourceId` d'une copie).
- **Droits** : mêmes règles que les stratégies (ADR 0015). Dans une équipe, créer et modifier
  exige `team.strategies.edit` (propriétaire, manager, coach, analyste, IGL) ; publier, modifier
  ou supprimer une lineup publiée exige `team.strategies.publish`. Joueurs et remplaçants voient
  les lineups publiées et peuvent les mettre en favori ou les dupliquer dans leur espace
  personnel. Un non-membre reçoit 404.
- **Favoris** (`lineup_favorites`) par utilisateur (1000 au plus). **Quotas** : 1000 lineups par
  équipe, 300 par espace personnel.
- **Recherche** sans accents ni casse sur titre, description, position, visée et tags (tous les
  mots requis) ; filtres carte, camp (T et CT incluent « les deux »), grenade, difficulté, état de
  vérification, statut, favoris, tag ; tri par date ou titre. Le volume borné par les quotas
  permet un filtrage en mémoire après la requête indexée (espace, carte).

### Trajectoire : indicative, jamais simulée

Le radar affiche un **trait droit pointillé** entre le lancer et l'impact, avec la mention
« trait indicatif : ce n'est pas une simulation de la trajectoire de CS2 » sur chaque vue
(formulaire, fiche, consultation rapide). Aucune physique (rebonds, gravité, tick rate) n'est
calculée. La précision vient de ce qui est vérifiable : les **captures** de l'utilisateur et la
commande **`setpos`** (coordonnées exactes du jeu, obtenues par `getpos` sur un serveur privé).
Quand la carte possède une calibration officielle (`pos_x`, `pos_y`, `scale` extraits des fichiers
du jeu, ADR 0012), `setpos` place le lancer sur le radar (`worldToRadar`) ; sans calibration
(carte fictive), le bouton l'indique et rien n'est inventé.

### Vérification et obsolescence

- Trois statuts stockés : **déclarative** (`UNVERIFIED`, défaut : décrite par l'auteur),
  **testée en jeu** (`VERIFIED`, date, auteur et note), **ne fonctionne plus** (`BROKEN`). Un
  quatrième état est **calculé** : **à revérifier** (`OUTDATED`), quand une lineup testée l'a été
  sur une version de carte antérieure à la version actuelle.
- Vérifier exige le droit de modification (staff de l'équipe, propriétaire en personnel).
- Modifier le geste (grenade, déplacement, clic, lancer, impact, `setpos`) remet la lineup en
  déclarative et la rattache à la version actuelle de la carte ; le formulaire prévient avant
  l'enregistrement.
- **Version de carte** (`game_maps.layout_version`, `layout_changed_at`) : incrémentée
  automatiquement quand une valeur de calibration change, quand le radar (principal ou inférieur)
  d'une carte existante est remplacé (téléversement ou extraction) ; déclarable à la main par un
  administrateur après une mise à jour de la carte en jeu (confirmation par le slug, audit
  `admin.map.version`). Les cartes intégrées (fictive) restent en version 1.
- Une carte qui a des lineups ne peut pas être supprimée (409), comme pour les stratégies.

### Captures

- PNG, JPEG ou WebP, **4 Mio** au plus, **64 à 4096 px** de côté et 16,7 Mpx au plus, **6 par
  lineup** ; quota de stockage **256 Mio par équipe** et **64 Mio par espace personnel**. Types
  `POSITION`, `AIM`, `RESULT`, `OTHER`, légende, ordre.
- Le **type réel** est lu dans les octets (signature et en-têtes), le type déclaré doit
  correspondre ; l'extension n'est jamais utilisée. GIF, SVG, AVIF et images animées (APNG,
  WebP animé) sont refusés.
- **Nettoyage sans dépendance native** (`image-sanitize.ts`) : l'image est réécrite en ne gardant
  que les segments nécessaires à l'affichage (PNG : IHDR, PLTE, IDAT, IEND, transparence et
  colorimétrie ; JPEG : tables, trames, APP0 JFIF, APP2 ICC, APP14 Adobe ; WebP : VP8/VP8L/ALPH,
  VP8X sans drapeaux EXIF/XMP, ICCP). EXIF (dont la position GPS), XMP, commentaires, textes et
  données après la fin de l'image sont retirés ; le résultat est réidentifié. Les pixels ne sont
  pas recompressés (pas de bibliothèque d'image native dans l'image Docker de l'API).
- **Stockage** : `ASSETS_DIR/media` (volume existant), nom aléatoire de 256 bits + extension
  déduite du type réel, écriture exclusive, aucun chemin fourni par l'utilisateur (pas de
  traversée). Les fichiers sont supprimés avec la capture, la lineup, l'équipe ou le compte ;
  la commande `purge-media` retire les orphelins éventuels.
- **Service** : `GET /api/v1/lineups/:id/media/:mediaId` contrôle l'accès à la lineup (une
  capture d'une lineup privée n'est pas publique), avec `Content-Type` du type réel,
  `X-Content-Type-Options: nosniff`, `Content-Disposition: inline`,
  `Content-Security-Policy: default-src 'none'; sandbox` et `Cache-Control: private`.

### Liens vidéo

Lien **HTTPS** facultatif, validé sans être récupéré : pas d'identifiants dans l'URL, nom de
domaine obligatoire (pas d'adresse IP, de `localhost`, `.local`, `.internal`), 500 caractères.
Le serveur ne télécharge jamais le lien (aucune surface SSRF) ; l'interface l'affiche comme lien
externe (domaine visible, nouvel onglet, `rel="noopener noreferrer nofollow ugc"`), jamais en
intégration.

### Stratégies, Board, Briefing, playbooks

- Une grenade du document tactique peut porter `lineupId` (moteur, schéma v2 compatible). Le
  bouton **Lineups** du Tactical Board insère une grenade liée : impact au point d'impact, trajet
  depuis le lancer si même étage, étage de l'impact, calque actif. L'inspecteur affiche la lineup
  liée ou « indisponible ».
- La table `strategy_lineups` est **dérivée** du document à chaque écriture (création,
  modification, duplication, restauration de version, enregistrement collaboratif) et ne garde
  que les lineups **du même espace** : un identifiant d'un autre espace reste inerte. La fiche
  d'une lineup liste les stratégies visibles qui l'utilisent.
- Le Briefing affiche les **lineups de la phase** (grenades liées visibles) et une consultation
  rapide (visée, instructions, captures) sans quitter la présentation.
- Un playbook contient, en plus de ses stratégies, une liste ordonnée de lineups du même espace
  avec une note (`playbook_lineups`) ; l'ajout se fait depuis la fiche de la lineup.

### Duplication

Copie indépendante vers le même espace, l'espace personnel ou une équipe où l'utilisateur peut
créer : brouillon, déclarative, captures copiées (nouveaux fichiers, quotas vérifiés),
provenance conservée. Les fichiers copiés sont retirés si la transaction échoue.

### Reporté à la 0.9 (Community)

La **notation**, le **signalement** et la **visibilité publique ou par lien** relèvent du
catalogue communautaire et de la modération (section 19). En 0.5, la « publication » est le statut
brouillon / publiée **dans l'équipe**, comme pour les stratégies, et la visibilité est personnelle
ou d'équipe. Ce n'est pas une réduction du périmètre : ces fonctions sont inscrites à la 0.9 dans
la feuille de route.

**Livré en 0.9.0** ([ADR 0021](0021-community-and-academy.md)) : une lineup se publie dans la
communauté comme instantané figé (captures recopiées), public ou par lien privé, avec notes,
signalements et copie. Le dossier des captures est partagé avec les publications : `purge-media`
vérifie les deux tables avant de retirer un fichier.

## Conséquences

- Aucune nouvelle variable d'environnement ni nouveau service ; une migration additive
  (`20261218192816_utility_lab`).
- Les captures occupent le volume des ressources : quotas et `purge-media` bornent la croissance.
- Une lineup « testée en jeu » reste une déclaration de l'équipe : l'interface affiche qui l'a
  testée, quand, et sur quelle version de carte.
- Sans recompression, une image techniquement valide mais lourde reste lourde (borne : 4 Mio).
