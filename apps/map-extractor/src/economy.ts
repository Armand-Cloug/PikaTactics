import {
  DOCUMENTED_KEYS,
  economyRulesSchema,
  type DocumentedKey,
  type EconomyItem,
  type EconomyRules,
  type EconomySide,
  type ItemCategory,
} from '@pika-tactics/economy-engine';
import { parseKeyValues, type KeyValues } from './keyvalues';
import { parseKv3, type Kv3Object, type Kv3Value } from './kv3';

/**
 * Référentiel économique tiré des fichiers officiels de CS2 (ADR 0018) :
 * - `scripts/weapons.vdata_c` (décompilé) : prix, primes de kill, types ;
 * - `scripts/items/items_game.txt` : camps autorisés, emplacements de loadout,
 *   noms localisables, armures et kit ;
 * - `cfg/gamemode_competitive.cfg` : règles de round du mode compétitif ;
 * - `resource/csgo_<langue>.txt` : noms affichés.
 * Les règles absentes de ces fichiers sont des paramètres documentés
 * (`SUGGESTED_DOCUMENTED`), marqués « non confirmés ».
 */

export const ECONOMY_FILES = {
  weapons: 'scripts/weapons.vdata_c',
  itemsGame: 'scripts/items/items_game.txt',
  competitive: 'game/csgo/cfg/gamemode_competitive.cfg',
  english: 'resource/csgo_english.txt',
  french: 'resource/csgo_french.txt',
} as const;

export interface EconomySources {
  /** Texte KV3 de `weapons.vdata` (sortie de Source2Viewer-CLI). */
  weapons: string;
  itemsGame: string;
  competitive: string;
  english: string;
  french: string | null;
}

/**
 * Valeurs proposées pour les règles absentes des fichiers du jeu. Elles ne
 * sont **pas vérifiées** par l'extraction : un administrateur doit confirmer
 * chacune (avec sa source) avant d'activer le référentiel.
 */
export const SUGGESTED_DOCUMENTED = {
  lossBonusMaxSteps: 4,
  lossBonusOnWin: 'decrement',
  grenadesPerType: 1,
  overtimeStartMoney: 12_500,
  overtimeMaxRounds: 6,
  overtimeSwitchAtStart: false,
  helmetUpgradePrice: 350,
  plantBonus: 'any-loss-after-plant',
  timeExpiredSurvivors: 'no-reward',
} as const;

export class EconomyExtractionError extends Error {
  override readonly name = 'EconomyExtractionError';
}

/** `nom valeur // commentaire` ; valeurs entre guillemets acceptées. */
export function parseCfg(text: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    const match = /^([a-z0-9_]+)\s+(?:"([^"]*)"|(\S+))/i.exec(line);
    if (match?.[1]) values.set(match[1].toLowerCase(), match[2] ?? match[3] ?? '');
  }
  return values;
}

function cfgNumber(cfg: Map<string, string>, name: string): number {
  const raw = cfg.get(name);
  const value = raw === undefined ? Number.NaN : Number(raw);
  if (!Number.isFinite(value)) {
    throw new EconomyExtractionError(`Variable absente ou invalide : ${name}`);
  }
  return value;
}

function cfgInteger(cfg: Map<string, string>, name: string): number {
  const value = cfgNumber(cfg, name);
  if (!Number.isInteger(value)) throw new EconomyExtractionError(`Entier attendu : ${name}`);
  return value;
}

/** Jetons de localisation demandés (clés insensibles à la casse). */
export function localizationTokens(text: string, wanted: Set<string>): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const match of text.matchAll(/"([^"\r\n]{1,96})"\s+"((?:[^"\\\r\n]|\\.){0,128})"/g)) {
    const key = match[1]?.toLowerCase();
    if (key && wanted.has(key) && !tokens.has(key)) {
      tokens.set(key, (match[2] ?? '').replace(/\\(.)/g, '$1').trim());
    }
  }
  return tokens;
}

type ItemDefinition = {
  name: string;
  slot: string | null;
  sides: EconomySide[];
  itemName: string | null;
  animClass: string | null;
};

function section(value: string | KeyValues | undefined): KeyValues | null {
  return value && typeof value === 'object' ? value : null;
}

/** Définitions d'objets de `items_game.txt` (chaîne de prefabs résolue). */
export function itemDefinitions(text: string): Map<string, ItemDefinition> {
  const root = section(parseKeyValues(text, { merge: true }).items_game);
  if (!root) throw new EconomyExtractionError('items_game : section racine absente');
  const prefabs = section(root.prefabs) ?? {};
  const items = section(root.items) ?? {};

  // Champ hérité : l'objet, puis ses prefabs (plusieurs possibles, séparés par des espaces).
  const lookup = (entry: KeyValues, field: string, depth = 0): string | KeyValues | undefined => {
    const own = entry[field];
    if (own !== undefined) return own;
    if (depth >= 8 || typeof entry.prefab !== 'string') return undefined;
    for (const name of entry.prefab.split(/\s+/)) {
      const parent = section(prefabs[name.toLowerCase()]);
      const found = parent ? lookup(parent, field, depth + 1) : undefined;
      if (found !== undefined) return found;
    }
    return undefined;
  };

  const definitions = new Map<string, ItemDefinition>();
  for (const value of Object.values(items)) {
    const entry = section(value);
    if (!entry || typeof entry.name !== 'string') continue;
    if (!/^(weapon|item)_[a-z0-9_]+$/.test(entry.name)) continue;
    const classes = section(lookup(entry, 'used_by_classes'));
    const sides: EconomySide[] = [];
    if (classes?.terrorists === '1') sides.push('T');
    if (classes?.['counter-terrorists'] === '1') sides.push('CT');
    const slot = lookup(entry, 'flexible_loadout_slot');
    const itemName = lookup(entry, 'item_name');
    const animClass = lookup(entry, 'anim_class');
    definitions.set(entry.name, {
      name: entry.name,
      slot: typeof slot === 'string' ? slot : null,
      sides,
      itemName: typeof itemName === 'string' ? itemName.replace(/^#/, '') : null,
      animClass: typeof animClass === 'string' ? animClass : null,
    });
  }
  return definitions;
}

function kv3Object(value: Kv3Value | undefined): Kv3Object | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

function kv3Number(entry: Kv3Object, field: string): number | null {
  const value = entry[field];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function kv3String(entry: Kv3Object, field: string): string | null {
  const value = entry[field];
  return typeof value === 'string' ? value : null;
}

const WEAPON_TYPES: Record<string, { category: ItemCategory; slot: EconomyItem['slot'] }> = {
  WEAPONTYPE_PISTOL: { category: 'pistol', slot: 'secondary' },
  WEAPONTYPE_SUBMACHINEGUN: { category: 'smg', slot: 'primary' },
  WEAPONTYPE_RIFLE: { category: 'rifle', slot: 'primary' },
  WEAPONTYPE_SNIPER_RIFLE: { category: 'sniper', slot: 'primary' },
  WEAPONTYPE_SHOTGUN: { category: 'heavy', slot: 'primary' },
  WEAPONTYPE_MACHINEGUN: { category: 'heavy', slot: 'primary' },
  WEAPONTYPE_GRENADE: { category: 'grenade', slot: 'grenade' },
  WEAPONTYPE_TASER: { category: 'equipment', slot: 'taser' },
};

/** Équipement identifié par sa classe d'animation dans `items_game.txt`. */
const EQUIPMENT_ANIM: Record<string, Pick<EconomyItem, 'slot' | 'armor'>> = {
  kevlar_vest: { slot: 'armor', armor: 'kevlar' },
  kevlar_and_helmet: { slot: 'armor', armor: 'helmet' },
  defuse_kit: { slot: 'kit' },
};

export interface EconomyExtraction {
  rules: EconomyRules;
  /** Objets écartés et raison (journal de l'extraction). */
  skipped: { id: string; reason: string }[];
}

/** Assemble et valide le référentiel. Lève une erreur si un fichier est incohérent. */
export function buildEconomyRules(sources: EconomySources): EconomyExtraction {
  const cfg = parseCfg(sources.competitive);
  const vdata = parseKv3(sources.weapons);
  const definitions = itemDefinitions(sources.itemsGame);
  const skipped: EconomyExtraction['skipped'] = [];

  const candidates: { id: string; entry: Kv3Object; definition: ItemDefinition }[] = [];
  for (const [id, value] of Object.entries(vdata)) {
    const entry = kv3Object(value);
    if (!entry || !/^(weapon|item)_[a-z0-9_]+$/.test(id)) continue;
    const price = kv3Number(entry, 'm_nPrice');
    if (price === null || price <= 0) continue;
    const definition = definitions.get(id);
    if (!definition) {
      skipped.push({ id, reason: 'absent de items_game' });
      continue;
    }
    // Achetable = emplacement de loadout (menu d'achat) ; sinon mode spécial.
    if (!definition.slot || definition.slot === 'none' || definition.slot === 'c4') {
      skipped.push({ id, reason: 'hors menu d’achat' });
      continue;
    }
    if (definition.sides.length === 0) {
      skipped.push({ id, reason: 'aucun camp' });
      continue;
    }
    candidates.push({ id, entry, definition });
  }

  const wanted = new Set(
    candidates.flatMap(({ definition }) =>
      definition.itemName ? [definition.itemName.toLowerCase()] : [],
    ),
  );
  const english = localizationTokens(sources.english, wanted);
  const french = sources.french ? localizationTokens(sources.french, wanted) : new Map();

  const items: EconomyItem[] = [];
  for (const { id, entry, definition } of candidates) {
    const type = kv3String(entry, 'm_WeaponType') ?? '';
    let category: ItemCategory;
    let slot: EconomyItem['slot'];
    let armor: EconomyItem['armor'];
    const weapon = WEAPON_TYPES[type];
    if (weapon) {
      ({ category, slot } = weapon);
    } else if (type === 'WEAPONTYPE_EQUIPMENT') {
      const equipment = definition.animClass ? EQUIPMENT_ANIM[definition.animClass] : undefined;
      if (!equipment) {
        skipped.push({ id, reason: 'équipement non pris en charge' });
        continue;
      }
      category = 'equipment';
      slot = equipment.slot;
      armor = equipment.armor;
    } else {
      skipped.push({ id, reason: `type ${type || 'inconnu'}` });
      continue;
    }
    const token = definition.itemName?.toLowerCase();
    const en = (token && english.get(token)) || id;
    const fr = (token && french.get(token)) || en;
    items.push({
      id,
      name: { fr: fr.slice(0, 48), en: en.slice(0, 48) },
      category,
      slot,
      ...(armor ? { armor } : {}),
      price: kv3Number(entry, 'm_nPrice') ?? 0,
      killAward:
        kv3Number(entry, 'm_nKillAward') ?? cfgInteger(cfg, 'cash_player_killed_enemy_default'),
      sides: definition.sides,
    });
  }
  items.sort(
    (a, b) => a.category.localeCompare(b.category) || a.price - b.price || a.id.localeCompare(b.id),
  );

  const defaultSecondary = (name: string) => {
    const value = cfg.get(name);
    return value && items.some((item) => item.id === value) ? value : null;
  };
  const unconfirmed = Object.fromEntries(
    DOCUMENTED_KEYS.map((key) => [key, { status: 'unconfirmed', source: null }]),
  ) as Record<DocumentedKey, { status: 'unconfirmed'; source: null }>;

  const candidate = {
    schemaVersion: 1,
    items,
    defaults: {
      T: { secondary: defaultSecondary('mp_t_default_secondary') },
      CT: { secondary: defaultSecondary('mp_ct_default_secondary') },
    },
    money: {
      start: cfgInteger(cfg, 'mp_startmoney'),
      max: cfgInteger(cfg, 'mp_maxmoney'),
      afterRound: cfgInteger(cfg, 'mp_afterroundmoney'),
    },
    rewards: {
      killDefault: cfgInteger(cfg, 'cash_player_killed_enemy_default'),
      killFactor: cfgNumber(cfg, 'cash_player_killed_enemy_factor'),
      killTeammate: cfgInteger(cfg, 'cash_player_killed_teammate'),
      bombPlanted: cfgInteger(cfg, 'cash_player_bomb_planted'),
      bombDefused: cfgInteger(cfg, 'cash_player_bomb_defused'),
      winElimination: cfgInteger(cfg, 'cash_team_elimination_bomb_map'),
      winBombExploded: cfgInteger(cfg, 'cash_team_terrorist_win_bomb'),
      winDefuse: cfgInteger(cfg, 'cash_team_win_by_defusing_bomb'),
      winTime: cfgInteger(cfg, 'cash_team_win_by_time_running_out_bomb'),
      lossBase: cfgInteger(cfg, 'cash_team_loser_bonus'),
      lossStep: cfgInteger(cfg, 'cash_team_loser_bonus_consecutive_rounds'),
      plantedLoss: cfgInteger(cfg, 'cash_team_planted_bomb_but_defused'),
    },
    lossBonus: {
      startingLosses: cfgInteger(cfg, 'mp_starting_losses'),
      maxSteps: SUGGESTED_DOCUMENTED.lossBonusMaxSteps,
      onWin: SUGGESTED_DOCUMENTED.lossBonusOnWin,
    },
    grenades: {
      perType: SUGGESTED_DOCUMENTED.grenadesPerType,
      flashbang: cfgInteger(cfg, 'ammo_grenade_limit_flashbang'),
      total: cfgInteger(cfg, 'ammo_grenade_limit_total'),
    },
    match: {
      maxRounds: cfgInteger(cfg, 'mp_maxrounds'),
      halftime: cfgInteger(cfg, 'mp_halftime') === 1,
      overtime: {
        startMoney: SUGGESTED_DOCUMENTED.overtimeStartMoney,
        maxRounds: SUGGESTED_DOCUMENTED.overtimeMaxRounds,
        switchAtStart: SUGGESTED_DOCUMENTED.overtimeSwitchAtStart,
      },
    },
    taserAllowed: cfgInteger(cfg, 'mp_weapons_allow_zeus') !== 0,
    helmetUpgradePrice: SUGGESTED_DOCUMENTED.helmetUpgradePrice,
    behaviors: {
      plantBonus: SUGGESTED_DOCUMENTED.plantBonus,
      timeExpiredSurvivors: SUGGESTED_DOCUMENTED.timeExpiredSurvivors,
    },
    documented: unconfirmed,
  };
  const parsed = economyRulesSchema.safeParse(candidate);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new EconomyExtractionError(
      `Référentiel invalide : ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`.trim(),
    );
  }
  return { rules: parsed.data, skipped };
}
