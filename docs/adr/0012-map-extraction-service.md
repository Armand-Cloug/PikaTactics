# 0012 — Extraction automatique des radars : service map-extractor

Date : 2026-12-17 · Statut : acceptée · Complète : 0010, 0011

## Contexte

Depuis la v0.2.0, un administrateur importe chaque radar à la main (ADR 0011) : il faut extraire
le fichier du jeu sur son poste, le convertir, puis déclarer la carte, sa provenance et sa
calibration. C'est long, sujet aux erreurs, et à refaire à chaque mise à jour de CS2.

Tout ce qui est nécessaire se trouve dans les fichiers officiels du jeu, téléchargeables
anonymement depuis Steam (CS2 est gratuit : application 730, dépôt 2347770) :

- `game/csgo/pak01_dir.vpk` : index des archives (8 Mo, 145 000 entrées) ;
- `panorama/images/overheadmaps/<carte>_radar_psd.vtex_c` : radar (texture Source 2) ;
- `resource/overviews/<carte>.txt` : calibration (`pos_x`, `pos_y`, `scale`), positions des
  spawns et des sites de bombe ;
- `resource/csgo_english.txt` : nom affiché (`SFUI_Map_de_dust2` → « Dust II »).

Le dépôt complet pèse **68 Go** ; les fichiers utiles en représentent environ **20 Mo**.

Le projet [MurkyYT/cs2-map-icons](https://github.com/MurkyYT/cs2-map-icons) montre que la méthode
fonctionne. Ce dépôt n'a pas de licence : **ni son code ni ses images ne sont repris**, seule
l'approche (téléchargement anonyme, décodage des textures) a inspiré la conception.

Le propriétaire veut un déclenchement **manuel**, par un bouton dans l'administration.

## Décision

**Un service dédié, `apps/map-extractor`, dans son propre conteneur.** Il s'appuie sur
`steam-user` (MIT) pour la connexion Steam anonyme et sur Source2Viewer-CLI (ValveResourceFormat,
MIT) pour le décodage des textures. Son rôle est réduit au minimum :

- **Aucun port.** Il interroge l'API toutes les 5 s (`POST /internal/map-extractor/claim`) ; l'API
  ne l'appelle jamais. Cet appel sert aussi de signal de vie : l'administration sait si le service
  est prêt.
- **Il ne touche ni à la base, ni à Redis, ni au volume `assets`.** Il ne communique qu'avec l'API
  (réseau interne `app`) et Steam (réseau `egress`). Il envoie chaque radar à l'API, qui le
  **revalide entièrement** (Zod, signature PNG/WebP, image carrée de 512 à 4096 px, 8 Mio au plus),
  le stocke, met la carte à jour et l'inscrit au journal d'audit.
- **Jeton dédié** `MAP_EXTRACTOR_TOKEN`, distinct d'`INTERNAL_API_TOKEN` : l'extracteur n'ouvre
  pas les routes du service collaboratif, et inversement. Sans jeton, les routes internes
  répondent 404. L'API refuse de démarrer si les deux jetons sont identiques ; le script de
  déploiement aussi.
- **Téléchargement sélectif.** Le manifeste Steam décrit chaque fichier en blocs d'1 Mo au plus,
  avec leur position. Le service lit d'abord l'index VPK, puis ne télécharge que les blocs qui
  contiennent les entrées utiles. Chaque bloc et chaque fichier sont vérifiés (taille, CRC32 de
  l'index). Mesuré le 17/12/2026 : **20,3 Mo transférés, 25 à 34 s**.
- **Décodage isolé.** Source2Viewer-CLI est exécuté sans shell, avec un environnement minimal,
  dans un conteneur en lecture seule, sans privilège ni capacité, avec un `/tmp` en mémoire non
  exécutable (testé). Sa version et ses empreintes SHA-256 sont fixées dans
  `apps/map-extractor/tools/source2viewer.env` et vérifiées à la construction de l'image.
- **Format PNG conservé.** Les 18 radars pèsent **2,8 Mo en tout** (de 78 à 313 Ko chacun) : une
  conversion WebP (envisagée par l'ADR 0010) n'apporterait rien.

**Ce qui est importé**, pour chaque carte `de_`, `cs_` ou `ar_` :

| Donnée     | Source dans le jeu                    | Carte nouvelle               | Carte existante                       |
| ---------- | ------------------------------------- | ---------------------------- | ------------------------------------- |
| Radar      | `…_radar_psd.vtex_c`                  | enregistré                   | remplacé s'il a changé                |
| Provenance | chemin VPK, build Steam, date         | enregistrée                  | mise à jour                           |
| Calibrage  | `resource/overviews/<carte>.txt`      | enregistré                   | mis à jour                            |
| Nom        | `csgo_english.txt` (`SFUI_Map_…`)     | nom du jeu¹                  | **conservé**                          |
| Callouts   | spawns et sites du fichier `overview` | 2 à 4 repères officiels      | **conservés** (repères si liste vide) |
| Disponible | —                                     | **non** (sauf option cochée) | **conservé**                          |

¹ Quand deux variantes portent le même nom dans le jeu (`de_ancient` et `de_ancient_night` :
« Ancient »), le nom du jeu va au nom technique le plus court ; l'autre reçoit un nom dérivé
(« Ancient Night »).

**Ce qui n'est pas importé pour l'instant** : les callouts nommés du jeu (lieux de la navigation),
qui demandent de lire les fichiers de carte (prévu plus tard). _Mise à jour 0.3.0_ : les étages
inférieurs (`de_nuke_lower`…) sont importés avec leur carte (champ `lower` de l'envoi, colonnes
`lower_*` de `game_maps`) ; seul un étage sans carte principale reste signalé (`LOWER_LEVEL`).

**Une extraction à la fois**, demandée par un administrateur (`admin.referential.manage`), avec
au plus 10 demandes par heure. Elle peut être annulée. Si le service ne donne plus de nouvelles
pendant 60 s, l'extraction est déclarée interrompue (`INTERRUPTED`). Si le service est arrêté
pendant une extraction (déploiement, redémarrage), il la clôture en échec (`STOPPED`).

## Alternatives écartées

- **Extraction dans le processus de l'API** : il faudrait ajouter à l'image de l'API un binaire
  natif de 150 Mo et l'accès à Steam, et un décodeur qui plante ou s'emballe ferait tomber l'API.
- **Radars versionnés dans Git par une tâche de CI** : gros binaires dans Git (interdit, ADR 0011),
  et chaque mise à jour du jeu demanderait un commit.
- **Commande lancée sur le serveur** : demande un accès shell ; le propriétaire veut un bouton.
- **SteamCMD ou DepotDownloader** : ils téléchargent des fichiers entiers (archives d'environ
  100 Mo chacune, voire les 68 Go du dépôt) ; DepotDownloader est en plus sous GPL-2.0.
- **Sites ou dépôts tiers** (dont cs2-map-icons) : interdits par l'ADR 0010 (provenance), et sans
  licence.

## Conséquences

- Nouvelle image `ghcr.io/armand-cloug/pika-tactics/map-extractor` (environ 480 Mo, dont 150 Mo
  pour le décodeur), construite, scannée et déployée comme les autres (digest vérifié).
- **`MAP_EXTRACTOR_TOKEN` est obligatoire à partir de la 0.2.1** dans le `.env` des serveurs : le
  déploiement s'arrête avec un message explicite s'il manque
  ([préproduction](../deployment/preprod.md)).
- Nouveau réseau `egress` (sortie Internet) réservé à ce service.
- Le service dépend de formats que Valve peut changer (VPK v2, nommage des radars, identifiant du
  dépôt). Une rupture produit une extraction en échec avec un message, jamais une carte corrompue
  (l'API revalide tout). Mise à jour du décodeur : voir
  [map-extraction.md](../architecture/map-extraction.md#mettre-à-jour-source2viewer).
- Si Steam ne permet plus la connexion anonyme pour CS2, l'import manuel (ADR 0011) reste
  disponible.
