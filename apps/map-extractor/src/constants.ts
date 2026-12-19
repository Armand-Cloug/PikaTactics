/**
 * Fichiers lus dans Counter-Strike 2 (application Steam 730). Le dépôt
 * 2347770 contient les archives du jeu ; il est accessible en connexion
 * anonyme (jeu gratuit) : aucun identifiant Steam n'est utilisé.
 */
export const CS2_APP_ID = 730;
export const CS2_DEPOT_ID = 2347770;
export const CS2_BRANCH = 'public';

/** Index des archives VPK du jeu (quelques Mo) et préfixe des archives de données. */
export const VPK_DIRECTORY_FILE = 'game/csgo/pak01_dir.vpk';
export const VPK_ARCHIVE_PREFIX = 'game/csgo/pak01_';

/** Chemins internes aux archives. */
export const RADAR_PATTERN = /^panorama\/images\/overheadmaps\/([a-z0-9_]+)_radar_psd\.vtex_c$/;
export const OVERVIEW_DIR = 'resource/overviews/';
export const LOCALIZATION_FILE = 'resource/csgo_english.txt';

/** Référentiel économique (ADR 0018). Le fichier .cfg est hors des archives VPK. */
export const COMPETITIVE_CFG_FILE = 'game/csgo/cfg/gamemode_competitive.cfg';
export const WEAPONS_VDATA_FILE = 'scripts/weapons.vdata_c';
export const ITEMS_GAME_FILE = 'scripts/items/items_game.txt';
export const FRENCH_LOCALIZATION_FILE = 'resource/csgo_french.txt';
