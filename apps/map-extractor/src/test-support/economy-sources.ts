import type { EconomySources } from '../economy';

/**
 * Extraits synthétiques au format des fichiers du jeu (tests uniquement) :
 * mêmes structures que weapons.vdata, items_game.txt, gamemode_competitive.cfg
 * et les fichiers de langue, avec un jeu réduit d'objets.
 */
const weapon = (id: string, type: string, price: number, award?: number) =>
  `\t${id} =\n\t{\n\t\t_class = "weapon_cs_base"\n\t\tm_WeaponType = "${type}"\n\t\tm_nPrice = ${price}\n${
    award === undefined ? '' : `\t\tm_nKillAward = ${award}\n`
  }\t\tm_szModel = resource_name:"weapons/models/${id}.vmdl"\n\t}`;

export const WEAPONS_KV3 = `<!-- kv3 encoding:text:version{e21c7f3c-8a33-41c5-9977-a76d3a32aa0d} format:generic:version{7412167c-06e9-4698-aff2-e63eb59037e7} -->
{
\tgeneric_data_type = "CBasePlayerWeaponVData"
\tprimary =
\t{
\t\t_class = "weapon_cs_base"
\t\tm_nPrice = 0
\t}
${weapon('weapon_glock', 'WEAPONTYPE_PISTOL', 200, 300)}
${weapon('weapon_hkp2000', 'WEAPONTYPE_PISTOL', 200, 300)}
${weapon('weapon_ak47', 'WEAPONTYPE_RIFLE', 2700, 300)}
${weapon('weapon_m4a1', 'WEAPONTYPE_RIFLE', 2900, 300)}
${weapon('weapon_awp', 'WEAPONTYPE_SNIPER_RIFLE', 4750, 100)}
${weapon('weapon_mac10', 'WEAPONTYPE_SUBMACHINEGUN', 1050, 600)}
${weapon('weapon_nova', 'WEAPONTYPE_SHOTGUN', 1050, 900)}
${weapon('weapon_flashbang', 'WEAPONTYPE_GRENADE', 200, 300)}
${weapon('weapon_molotov', 'WEAPONTYPE_GRENADE', 400, 300)}
${weapon('weapon_taser', 'WEAPONTYPE_TASER', 200, 100)}
${weapon('item_kevlar', 'WEAPONTYPE_EQUIPMENT', 650)}
${weapon('item_assaultsuit', 'WEAPONTYPE_EQUIPMENT', 1000)}
${weapon('item_defuser', 'WEAPONTYPE_EQUIPMENT', 400)}
${weapon('item_cutters', 'WEAPONTYPE_EQUIPMENT', 400)}
${weapon('item_heavyassaultsuit', 'WEAPONTYPE_EQUIPMENT', 6000)}
${weapon('weapon_c4', 'WEAPONTYPE_C4', 0)}
${weapon('weapon_unlisted', 'WEAPONTYPE_RIFLE', 1000, 300)}
}
`;

const both = '"used_by_classes" { "terrorists" "1" "counter-terrorists" "1" }';
const tOnly = '"used_by_classes" { "terrorists" "1" }';
const ctOnly = '"used_by_classes" { "counter-terrorists" "1" }';
const item = (key: number, name: string, prefab: string, extra = '') =>
  `"${key}" { "name" "${name}" "prefab" "${prefab}" ${extra} }`;

export const ITEMS_GAME = `"items_game"
{
\t"prefabs"
\t{
\t\t"weapon_base" { ${both} }
\t\t"equipment" { "prefab" "weapon_base" }
\t\t"weapon_glock_prefab" { "prefab" "weapon_base" "item_name" "#SFUI_WPNHUD_Glock18" ${tOnly} }
\t\t"weapon_hkp2000_prefab" { "prefab" "weapon_base" "item_name" "#SFUI_WPNHUD_HKP2000" ${ctOnly} }
\t\t"weapon_ak47_prefab" { "prefab" "weapon_base" "item_name" "#SFUI_WPNHUD_AK47" ${tOnly} }
\t\t"weapon_m4a1_prefab" { "prefab" "weapon_base" "item_name" "#SFUI_WPNHUD_M4A1" ${ctOnly} }
\t\t"weapon_awp_prefab" { "prefab" "weapon_base" "item_name" "#SFUI_WPNHUD_AWP" }
\t\t"weapon_mac10_prefab" { "prefab" "weapon_base" "item_name" "#SFUI_WPNHUD_MAC10" ${tOnly} }
\t\t"weapon_nova_prefab" { "prefab" "weapon_base" "item_name" "#SFUI_WPNHUD_Nova" }
\t\t"weapon_flashbang_prefab" { "prefab" "weapon_base" "item_name" "#SFUI_WPNHUD_FLASHBANG" }
\t\t"weapon_molotov_prefab" { "prefab" "weapon_base" "item_name" "#SFUI_WPNHUD_MOLOTOV" ${tOnly} }
\t\t"weapon_taser_prefab" { "prefab" "weapon_base" "item_name" "#SFUI_WPNHUD_TASER" }
\t}
\t"items"
\t{
\t\t${item(1, 'weapon_deagle_missing', 'weapon_base', '"flexible_loadout_slot" "secondary4"')}
\t\t${item(4, 'weapon_glock', 'weapon_glock_prefab', '"flexible_loadout_slot" "secondary0"')}
\t\t${item(7, 'weapon_ak47', 'weapon_ak47_prefab', '"flexible_loadout_slot" "rifle1"')}
\t\t${item(9, 'weapon_awp', 'weapon_awp_prefab', '"flexible_loadout_slot" "rifle4"')}
\t\t${item(16, 'weapon_m4a1', 'weapon_m4a1_prefab', '"flexible_loadout_slot" "rifle1"')}
\t\t${item(17, 'weapon_mac10', 'weapon_mac10_prefab', '"flexible_loadout_slot" "smg4"')}
\t\t${item(31, 'weapon_taser', 'weapon_taser_prefab', '"flexible_loadout_slot" "equipment2"')}
\t\t${item(32, 'weapon_hkp2000', 'weapon_hkp2000_prefab', '"flexible_loadout_slot" "secondary0"')}
\t\t${item(35, 'weapon_nova', 'weapon_nova_prefab', '"flexible_loadout_slot" "smg0"')}
\t\t${item(43, 'weapon_flashbang', 'weapon_flashbang_prefab', '"flexible_loadout_slot" "grenade0"')}
\t\t${item(46, 'weapon_molotov', 'weapon_molotov_prefab', '"flexible_loadout_slot" "grenade3"')}
\t\t${item(49, 'weapon_c4', 'weapon_base', '"flexible_loadout_slot" "c4"')}
\t}
\t"items"
\t{
\t\t${item(50, 'item_kevlar', 'equipment', `"item_name" "#SFUI_WPNHUD_KEVLAR" "anim_class" "kevlar_vest" "flexible_loadout_slot" "equipment0" ${both}`)}
\t\t${item(51, 'item_assaultsuit', 'equipment', `"item_name" "#SFUI_WPNHUD_ASSAULTSUIT" "anim_class" "kevlar_and_helmet" "flexible_loadout_slot" "equipment1" ${both}`)}
\t\t${item(52, 'item_heavyassaultsuit', 'equipment', both)}
\t\t${item(55, 'item_defuser', 'equipment', `"item_name" "#SFUI_WPNHUD_DEFUSER" "anim_class" "defuse_kit" "flexible_loadout_slot" "equipment3" ${ctOnly}`)}
\t\t${item(56, 'item_cutters', 'equipment', `"anim_class" "rescue_kit" "flexible_loadout_slot" "equipment3" ${ctOnly}`)}
\t}
}
`;

export const COMPETITIVE_CFG = `// Valeurs du mode compétitif (extrait synthétique)
ammo_grenade_limit_flashbang\t\t\t2
ammo_grenade_limit_total\t\t\t4
cash_player_bomb_defused\t\t\t300
cash_player_bomb_planted\t\t\t300
cash_player_killed_enemy_default\t300
cash_player_killed_enemy_factor\t\t1
cash_player_killed_teammate\t\t\t-300
cash_team_elimination_bomb_map\t\t3250
cash_team_loser_bonus\t\t\t\t1400
cash_team_loser_bonus_consecutive_rounds\t500
cash_team_planted_bomb_but_defused\t600
cash_team_terrorist_win_bomb\t\t3500
cash_team_win_by_defusing_bomb\t\t3500
cash_team_win_by_time_running_out_bomb\t3250
mp_afterroundmoney\t\t\t\t\t0
mp_ct_default_secondary\t\t\t\t"weapon_hkp2000"
mp_halftime\t\t\t\t\t\t\t1
mp_maxmoney\t\t\t\t\t\t\t16000
mp_maxrounds\t\t\t\t\t\t24 // MR12
mp_starting_losses\t\t\t\t\t1
mp_startmoney\t\t\t\t\t\t800
mp_t_default_secondary\t\t\t\t"weapon_glock"
mp_weapons_allow_zeus\t\t\t\t5
`;

const tokens = (entries: Record<string, string>) =>
  `"lang"\n{\n\t"Language" "x"\n\t"Tokens"\n\t{\n${Object.entries(entries)
    .map(([key, value]) => `\t\t"${key}"\t\t"${value}"`)
    .join('\n')}\n\t}\n}\n`;

export const ENGLISH = tokens({
  SFUI_WPNHUD_Glock18: 'Glock-18',
  SFUI_WPNHUD_HKP2000: 'P2000',
  SFUI_WPNHUD_AK47: 'AK-47',
  SFUI_WPNHUD_M4A1: 'M4A4',
  SFUI_WPNHUD_AWP: 'AWP',
  SFUI_WPNHUD_MAC10: 'MAC-10',
  SFUI_WPNHUD_Nova: 'Nova',
  SFUI_WPNHUD_FLASHBANG: 'Flashbang',
  SFUI_WPNHUD_MOLOTOV: 'Molotov',
  SFUI_WPNHUD_TASER: 'Zeus x27',
  SFUI_WPNHUD_KEVLAR: 'Kevlar Vest',
  SFUI_WPNHUD_ASSAULTSUIT: 'Kevlar \\"&\\" Helmet',
  SFUI_WPNHUD_DEFUSER: 'Defuse Kit',
});

export const FRENCH = tokens({
  SFUI_WPNHUD_FLASHBANG: 'GSS',
  SFUI_WPNHUD_KEVLAR: 'Gilet en Kevlar',
  SFUI_WPNHUD_DEFUSER: 'Kit de désamorçage',
});

export function economySources(overrides: Partial<EconomySources> = {}): EconomySources {
  return {
    weapons: WEAPONS_KV3,
    itemsGame: ITEMS_GAME,
    competitive: COMPETITIVE_CFG,
    english: ENGLISH,
    french: FRENCH,
    ...overrides,
  };
}
