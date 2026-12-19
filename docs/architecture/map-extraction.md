# Extraction automatique depuis le jeu (map-extractor)

Décision et alternatives : [ADR 0012](../adr/0012-map-extraction-service.md). Ce document décrit
le fonctionnement, la sécurité, l'exploitation et le dépannage.

## En bref

Dans **Administration → Cartes**, le panneau « Extraction depuis le jeu » lance la récupération
des radars officiels de CS2. Le service `map-extractor` se connecte anonymement à Steam, ne
télécharge que les fichiers utiles (environ 20 Mo), convertit les radars en PNG et les transmet à
l'API, qui les vérifie et met à jour le référentiel des cartes.

| Mesure (build 27459479, 17/12/2026) | Valeur                                        |
| ----------------------------------- | --------------------------------------------- |
| Cartes importées                    | 18 (`ar_`, `cs_`, `de_`)                      |
| Étages inférieurs signalés          | 4 (ar_baggage, de_nuke, de_train, de_vertigo) |
| Données téléchargées                | 20,3 Mo (dépôt complet : 68 Go)               |
| Durée                               | 25 à 34 s                                     |
| Espace occupé par les radars        | 2,8 Mo (PNG 1024 × 1024, 78 à 313 Ko)         |
| Image Docker du service             | environ 480 Mo (décodeur : 150 Mo)            |
| Mémoire                             | limite 768 Mo (`MAP_EXTRACTOR_MEM_LIMIT`)     |

## Composants

```
  Administrateur ──► web ──► api ◄──────────── map-extractor ──────► Steam
   (bouton)         /api/v1/admin/      POST /internal/map-extractor/*      (connexion anonyme,
                    map-extractions     jeton MAP_EXTRACTOR_TOKEN            blocs du dépôt 2347770)
                         │                     ▲
                         ▼                     │ réseau « app » (interne)
                   MariaDB : map_extraction_jobs, game_maps, audit_logs
                   Redis   : signal de vie du service (45 s)
                   Volume assets : radars (sha256.png)
```

| Élément                                                  | Rôle                                                              |
| -------------------------------------------------------- | ----------------------------------------------------------------- |
| `apps/web/src/features/admin/maps/extraction-panel.tsx`  | Bouton, suivi des étapes (toutes les 2 s), résultats, historique  |
| `apps/api/src/modules/maps/admin-extractions.routes.ts`  | Demande, annulation, état (permission `admin.referential.manage`) |
| `apps/api/src/modules/maps/extractor-internal.routes.ts` | Routes du service (jeton dédié, 404 sinon)                        |
| `apps/api/src/modules/maps/extraction.service.ts`        | Signal de vie, extractions interrompues, import d'une carte       |
| `apps/map-extractor/src/steam/depot.ts`                  | Connexion anonyme, manifeste, téléchargement des blocs utiles     |
| `apps/map-extractor/src/vpk.ts`                          | Lecture de l'index VPK, découpage en blocs                        |
| `apps/map-extractor/src/keyvalues.ts`                    | Fichiers texte du jeu (overview, langue)                          |
| `apps/map-extractor/src/selection.ts`                    | Choix des radars, noms affichés                                   |
| `apps/map-extractor/src/decoder.ts`                      | Appel de Source2Viewer-CLI                                        |
| `apps/map-extractor/src/pipeline.ts`                     | Enchaînement des étapes, progression, annulation                  |

## Déroulement

1. L'administrateur clique sur **Lancer l'extraction**. L'API refuse si le service n'est pas
   configuré (`503`, `NOT_CONFIGURED`), s'il ne s'est pas signalé depuis 45 s (`503`, `OFFLINE`)
   ou si une extraction est déjà active (`409`). Sinon elle crée une extraction `QUEUED` et l'inscrit
   au journal d'audit (`admin.map.extraction.request`).
2. Le service la prend en charge lors de son interrogation suivante (5 s au plus) : `RUNNING`.
3. Étapes, chacune visible dans l'interface :
   - `connect` : connexion anonyme à Steam (30 s au plus) ;
   - `manifest` : build public de CS2 et manifeste du dépôt (limité aux fichiers `pak01_*`) ;
   - `index` : téléchargement de `pak01_dir.vpk` et lecture de l'index ;
   - `download` : blocs des archives qui contiennent les radars, les fichiers `overview` et le
     fichier de langue ; contrôle CRC32 de chaque fichier ;
   - `decode` : conversion des textures en PNG ;
   - `import` : envoi de chaque radar à l'API (`PUT /internal/map-extractor/jobs/:id/maps/:slug`).
4. Le service clôture l'extraction (`SUCCEEDED`, `FAILED` ou `CANCELLED`) avec la liste des
   éléments non importés. L'API l'inscrit au journal d'audit (`admin.map.extraction.finish`, avec
   les comptes de cartes créées, mises à jour et inchangées).

Pendant une extraction, le service se signale au moins toutes les 15 s. Sans nouvelle depuis 60 s,
l'API déclare l'extraction interrompue (`FAILED`, erreur `INTERRUPTED`) dès qu'on consulte la
liste ou que le service se reconnecte.

**Annulation** : une extraction en attente est annulée aussitôt ; une extraction en cours reçoit
la demande à son prochain signal et s'arrête avant d'importer d'autres cartes. Les cartes déjà
importées le restent.

## Règles d'import

- **Carte nouvelle** : créée **inactive** (invisible des joueurs), sauf si « Activer les nouvelles
  cartes » est coché. Elle reçoit le radar, la provenance, le calibrage, le nom du jeu et les
  repères officiels (spawns CT/T, sites A/B) comme premiers callouts.
- **Carte existante** : le nom, la disponibilité et les callouts saisis par l'administration sont
  **conservés**. Le radar est remplacé s'il a changé (l'ancien fichier est supprimé s'il n'est
  plus utilisé), la provenance et le calibrage sont mis à jour. Les repères officiels ne sont
  ajoutés que si la carte n'a aucun callout.
- **Résultat par carte** : `created`, `updated` (radar, calibrage ou callouts modifiés) ou
  `unchanged`.
- **Étage inférieur** (0.3.0) : le radar `<carte>_lower` est envoyé avec sa carte (champ `lower` :
  provenance et image, mêmes contrôles que le radar principal) et stocké à part (`lower_*`). Un
  envoi sans étage conserve l'étage existant ; un étage non décodé est signalé
  (`DECODE_FAILED` sur `<carte>_lower`) sans empêcher l'import de la carte.
- **Non importés** : `LOWER_LEVEL` (étage inférieur sans carte principale), `DECODE_FAILED`
  (conversion impossible), `INVALID_IMAGE`, `REJECTED` (refusé par la validation de l'API).
- La provenance enregistrée a la forme
  `game/csgo/pak01_dir.vpk:panorama/images/overheadmaps/de_dust2_radar_psd.vtex_c` ; le build est
  le `buildid` Steam de la branche publique.

## Référentiel économique (0.6.0)

Dans **Administration → Économie**, le même panneau lance une tâche de type `ECONOMY`
([ADR 0018](../adr/0018-economy-manager.md)). Les deux types partagent la file : une seule tâche à
la fois, mêmes étapes, même annulation.

- Fichiers lus : `game/csgo/cfg/gamemode_competitive.cfg` (fichier isolé du dépôt) et, dans
  `pak01_dir.vpk`, `scripts/weapons.vdata_c` (décompilé en KV3 texte par Source2Viewer-CLI),
  `scripts/items/items_game.txt`, `resource/csgo_english.txt` et `resource/csgo_french.txt`.
- Le service construit les règles (`buildEconomyRules`), les valide avec le schéma du moteur et
  les envoie par `PUT /internal/map-extractor/jobs/:id/economy` avec les fichiers sources (chemin,
  taille, CRC32) et les objets écartés.
- L'API revalide, compare l'empreinte avec la dernière version (`unchanged` si identique), sinon
  crée un **brouillon** en reprenant les paramètres documentés confirmés de la version active.
  Rien n'est activé automatiquement.
- Résultat affiché : « Nouveau brouillon vN » ou « Aucun changement ».

Vérifié : construction des règles sur les fichiers réels du build 27459479 (44 objets, noms FR/EN)
et chaîne complète avec un dépôt simulé (tests du service) et l'API réelle (tests d'intégration et
E2E). La tâche `ECONOMY` n'a pas encore été exécutée de bout en bout par le conteneur contre
Steam : taille téléchargée et durée non mesurées.

## Sécurité

| Mesure                        | Détail                                                                                                                      |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Aucun port                    | Le service interroge l'API ; rien ne peut l'appeler                                                                         |
| Accès minimal                 | Réseaux `app` (API) et `egress` (Steam) ; pas de base, Redis ni volume                                                      |
| Jeton dédié                   | `MAP_EXTRACTOR_TOKEN` ≠ `INTERNAL_API_TOKEN` (vérifié par l'API et le déploiement) ; comparaison à temps constant           |
| Routes internes non publiques | `/internal/*` n'est jamais routé par Traefik ; 404 sans le bon jeton                                                        |
| Revalidation par l'API        | Zod strict, nom technique `de_`/`cs_`/`ar_`, signature PNG/WebP, image carrée 512–4096 px, 8 Mio au plus                    |
| Conteneur durci               | Lecture seule, utilisateur `node`, `cap_drop: ALL`, `no-new-privileges`, 256 processus, `/tmp` en mémoire `noexec` (256 Mo) |
| Décodeur vérifié              | Version et SHA-256 de l'archive et de la licence fixés, contrôlés au build ; exécution sans shell                           |
| Aucun identifiant Steam       | Connexion **anonyme** uniquement ; aucun compte, aucun mot de passe                                                         |
| Traçabilité                   | Demande, annulation et fin inscrites au journal d'audit                                                                     |

Le décodeur lit des fichiers venant de Steam, une source sûre, mais c'est du code natif qui analyse
des formats binaires : il est isolé dans ce conteneur et rien de ce qu'il produit n'est accepté
sans la revalidation de l'API.

## Configuration

| Variable                  | Service             | Valeur                                                                                                                   |
| ------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `MAP_EXTRACTOR_TOKEN`     | api + map-extractor | 32 caractères au moins, `openssl rand -hex 32`. **Requis en déploiement** (0.2.1+). En dev, vide = extraction désactivée |
| `API_INTERNAL_URL`        | map-extractor       | `http://pika-tactics-api:4000` (fixé par le Compose)                                                                     |
| `S2V_CLI_PATH`            | map-extractor       | `/opt/source2viewer/Source2Viewer-CLI` dans l'image                                                                      |
| `POLL_INTERVAL_MS`        | map-extractor       | 5000 par défaut                                                                                                          |
| `MAP_EXTRACTOR_MEM_LIMIT` | Compose             | 768m par défaut                                                                                                          |

## Développement local

```bash
# Option 1 : service dans Docker (comme en production)
echo "MAP_EXTRACTOR_TOKEN=$(openssl rand -hex 32)" >> .env   # une fois
docker compose -f docker-compose.dev.yml --profile stack up -d --build map-extractor

# Option 2 : service lancé avec Node (Linux x64)
npm run tools:install -w @pika-tactics/map-extractor   # Source2Viewer-CLI dans .tools/ (ignoré par Git)
set -a; . ./.env; set +a
S2V_CLI_PATH=$PWD/apps/map-extractor/.tools/source2viewer/Source2Viewer-CLI \
  API_INTERNAL_URL=http://127.0.0.1:4000 npm run dev -w @pika-tactics/map-extractor
```

L'API doit être lancée avec le même `MAP_EXTRACTOR_TOKEN`. Les tests n'utilisent jamais Steam :

- `npm test -w @pika-tactics/map-extractor` : index VPK, blocs, fichiers texte, sélection, chaîne
  complète avec un faux dépôt et de fausses archives ;
- `tests/integration/map-extraction.test.ts` : routes, permissions, import, annulation,
  interruption ;
- `tests/e2e/map-extraction.spec.ts` : interface, le service étant joué par le test.

## Mettre à jour Source2Viewer

1. Choisir une version sur
   [ValveResourceFormat/releases](https://github.com/ValveResourceFormat/ValveResourceFormat/releases).
2. Calculer les empreintes :
   ```bash
   v=21.3   # exemple
   curl -fsSL -o /tmp/cli.zip "https://github.com/ValveResourceFormat/ValveResourceFormat/releases/download/$v/cli-linux-x64.zip"
   curl -fsSL -o /tmp/LICENSE "https://raw.githubusercontent.com/ValveResourceFormat/ValveResourceFormat/$v/LICENSE"
   sha256sum /tmp/cli.zip /tmp/LICENSE
   ```
3. Vérifier que la licence est toujours MIT, puis mettre à jour
   `apps/map-extractor/tools/source2viewer.env`.
4. Construire l'image, lancer une extraction en dev et comparer les radars obtenus.

## Dépannage

| Symptôme                              | Cause probable et action                                                                                                         |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| « Non configuré »                     | `MAP_EXTRACTOR_TOKEN` absent pour l'API : l'ajouter au `.env`, redéployer                                                        |
| « Service injoignable »               | Conteneur arrêté (`docker compose ps map-extractor`) ou jetons différents : le journal du service indique « API : accès refusé » |
| Échec à l'étape `connect`             | Pas d'accès sortant (réseau `egress`, pare-feu) ou Steam indisponible : réessayer plus tard                                      |
| Échec à `manifest` ou `index`         | Format du jeu modifié (dépôt, nom de fichier) : voir les journaux, adapter `src/constants.ts`                                    |
| `Somme de contrôle invalide`          | Bloc corrompu pendant le transfert : relancer                                                                                    |
| Cartes en `DECODE_FAILED`             | Nouveau format de texture : mettre à jour Source2Viewer                                                                          |
| Extraction `INTERRUPTED` ou `STOPPED` | Service redémarré ou bloqué : relancer (déjà-importées conservées)                                                               |

Journaux : `docker compose logs --since 1h map-extractor` (JSON, sans secret).
