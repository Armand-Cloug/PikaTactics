# 0018 — Economy Manager : référentiel versionné, moteur et scénarios d'achat

Date : 2026-12-18 · Statut : acceptée · Complète : 0010, 0012

## Contexte

La v0.6.0 (section 15 de la mission) demande un vrai moteur économique CS2 en TypeScript,
indépendant de l'interface et testé : cinq joueurs, budgets individuels et collectifs, équipement
conservé, achats (armes, armures, grenades, kit), restrictions de camp, limites d'inventaire,
drops, récompenses, loss bonus, résultat des rounds, plafond d'argent, prévisions multi-rounds,
catégories d'achat (Pistol, Eco, Half buy, Force buy, Full buy, Anti-eco) et économie adverse
présentée avec ses hypothèses et son incertitude. La section 9 impose un référentiel **versionné**
(date de vérification, version du jeu, provenance, historique) et interdit de coder ces données
dans les composants.

Contrainte constatée : Liquipedia, Fandom et le wiki de Valve refusent les accès automatisés
depuis cet environnement. Aucune règle n'a pu être vérifiée sur le web pendant le développement.

## Décision

### Sources : les fichiers officiels du jeu

L'extraction réutilise le service `map-extractor` (ADR 0012), avec une tâche de type `ECONOMY`
déclenchée à la main depuis l'administration. Connexion anonyme au dépôt Steam de CS2, aucun site
tiers. Fichiers lus :

| Fichier                                                      | Contenu utilisé                                                                                        |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `game/csgo/cfg/gamemode_competitive.cfg`                     | argent (`mp_startmoney`, `mp_maxmoney`…), primes `cash_*`, limites de grenades, rounds, mi-temps, Zeus |
| `pak01_dir.vpk:scripts/weapons.vdata_c`                      | prix et prime d'élimination de chaque arme (KV3 décompilé par Source2Viewer-CLI)                       |
| `pak01_dir.vpk:scripts/items/items_game.txt`                 | catégories, emplacements, camps autorisés (`used_by_classes`)                                          |
| `pak01_dir.vpk:resource/csgo_english.txt`, `csgo_french.txt` | noms affichés en anglais et en français                                                                |

Les objets hors menu d'achat (combinaison lourde) ou non pris en charge (pinces) sont écartés et
listés avec leur motif. La provenance (chemin, taille, CRC32), le build et le manifeste sont
conservés avec chaque version.

### Paramètres documentés « à confirmer »

Certaines règles sont appliquées par le code du jeu sans figurer dans ses fichiers : paliers de
loss bonus, effet d'une victoire sur le compteur, grenades par type, argent et rounds de
prolongation, changement de camp en début de prolongation, prix du casque seul, versement du bonus
de pose, primes des T survivants au temps. Elles sont des **paramètres documentés** : valeur
pré-remplie (suggestion issue de la connaissance générale du jeu), statut `unconfirmed`, source
vide.

- Un administrateur confirme chaque paramètre sur un **brouillon** en saisissant la valeur et sa
  **source** (obligatoire, 3 à 300 caractères), action journalisée.
- **Une version ne peut pas être activée tant qu'un paramètre n'est pas confirmé** (409
  `UNCONFIRMED` avec la liste des clés).
- Une nouvelle extraction reprend les valeurs, statuts et sources de la version active ; les
  valeurs lues dans les fichiers restent celles de l'extraction.

### Versions

`economy_rule_sets` : version entière croissante, statut `DRAFT` → `ACTIVE` → `ARCHIVED`, build,
manifeste, date d'extraction, règles validées par Zod, empreinte SHA-256 (une extraction identique
à la dernière version ne crée rien), sources, écarts calculés avec la version active. Une seule
version active ; l'activation exige de ressaisir le numéro de version et archive la précédente.
Copie en brouillon possible ; un brouillon sans scénario peut être supprimé. Seules les versions
publiées (active ou archivées) sont lisibles hors administration.

### Moteur (`@pika-tactics/economy-engine`)

Paquet TypeScript pur (Zod seulement), sans dépendance à l'interface ni à la base, partagé par
l'API, le web et l'extracteur :

- `rules` : schéma du référentiel, paramètres documentés, héritage des confirmations ;
- `purchase` : vérification d'un achat (budget, camp, déjà possédé, limites de grenades par type,
  flashbangs et total, Zeus, drop d'armes seulement), simulation ordonnée d'une liste d'achats —
  un achat impossible est signalé et sans effet ;
- `round` : phases (mi-temps, prolongations), changement de camp, loss bonus, compteur de
  défaites (plafond `maxSteps + 1`, décrément ou remise à zéro à la victoire), primes de fin de
  round, plafond d'argent, remises à zéro ;
- `analysis` : catégories d'achat, prévisions, estimation adverse ;
- `planner` : achat automatique déterministe à partir des priorités de chaque joueur ;
- `scenario` : document de scénario versionné (`schemaVersion: 1`) et évaluation complète ;
- `diff` : écarts entre deux versions du référentiel.

Les tests couvrent les cas demandés par la mission : budget insuffisant, restrictions T/CT,
limites de grenades, conservation d'équipement, drops, plafond d'argent, transitions entre rounds
et mi-temps, évolution du loss bonus, et des régressions de prix et de règles sur la fixture réelle
(build 27459479).

### Heuristiques (conventions de l'outil, pas des règles du jeu)

- **Catégories** : valeur moyenne équipée par joueur (pistolet par défaut compris) et argent
  restant. Seuils par défaut — eco < 1 000 $, full buy ≥ 4 000 $, force si le reste moyen
  ≤ 1 000 $, adversaire « en eco » sous 2 000 $ — modifiables dans chaque scénario.
- **Prévisions** : argent **minimum garanti** sur trois rounds pour trois chemins (défaites,
  victoire puis défaites, victoires), sans primes d'élimination, sans équipement conservé, sans
  dépense intermédiaire, avec la plus petite prime de victoire du camp. Les hypothèses sont
  affichées.
- **Adversaire** : à partir des rounds observés (résultat, fin, pose, éliminations, survivants,
  type d'achat), une **fourchette** minimum / probable / maximum, le compteur de défaites possible,
  la capacité d'achat et un niveau de confiance. Hypothèses et inconnues toujours affichées ; aucune
  valeur exacte n'est présentée comme connue.

### Scénarios

`economy_scenarios` : espace personnel ou d'équipe (mêmes droits que les stratégies : lecture
`team.strategies.view`, modification et suppression `team.strategies.edit`, 404 pour un
non-membre), titre, description, stratégie liée facultative (même espace), version du référentiel
utilisée, document validé par Zod, révision (409 si périmée). Les objets inconnus du référentiel
sont refusés (400 avec la liste). Un scénario garde sa version jusqu'à ce que son auteur passe à la
version active. Quotas : 200 par équipe, 100 par utilisateur. Inclus dans l'export RGPD.

## Conséquences

- Les prix et primes suivent le jeu sans saisie manuelle ; chaque version est traçable jusqu'aux
  fichiers lus.
- Tant qu'aucune version n'est activée, la création de scénarios est bloquée (l'interface
  l'indique) : l'administrateur doit vérifier les paramètres documentés avec une source fiable.
- Les primes d'élimination par arme sont connues, mais les prévisions ne les comptent pas
  (minimum garanti) ; l'estimation adverse les encadre par les primes minimale et maximale.
- Limites connues : pas de primes d'élimination dans la simulation d'un round, pas de modes autres
  que le compétitif, pas de saisie de l'économie réelle d'un match en direct (hors périmètre).
