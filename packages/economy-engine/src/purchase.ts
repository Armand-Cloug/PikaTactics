import { z } from 'zod';
import {
  ARMOR_LEVELS,
  armorItem,
  itemIdSchema,
  itemIndex,
  type EconomyItem,
  type EconomyRules,
  type EconomySide,
  type ItemId,
} from './rules';

export const loadoutSchema = z
  .object({
    primary: itemIdSchema.nullable(),
    secondary: itemIdSchema.nullable(),
    armor: z.enum(ARMOR_LEVELS),
    grenades: z.array(itemIdSchema).max(10),
    kit: z.boolean(),
    taser: z.boolean(),
  })
  .strict();
export type Loadout = z.infer<typeof loadoutSchema>;

export interface PlayerMoney {
  id: string;
  money: number;
  loadout: Loadout;
}

export const purchaseSchema = z
  .object({
    /** Joueur qui paie. */
    playerId: z.string().min(1).max(16),
    item: itemIdSchema,
    /** Destinataire d'un drop (arme) ; absent : l'acheteur. */
    forPlayerId: z.string().min(1).max(16).optional(),
  })
  .strict();
export type Purchase = z.infer<typeof purchaseSchema>;

export const PURCHASE_ISSUES = [
  'UNKNOWN_ITEM',
  'UNKNOWN_PLAYER',
  'SIDE_RESTRICTED',
  'INSUFFICIENT_FUNDS',
  'GRENADE_TYPE_LIMIT',
  'GRENADE_TOTAL_LIMIT',
  'ALREADY_OWNED',
  'NOT_DROPPABLE',
  'TASER_DISABLED',
] as const;
export type PurchaseIssue = (typeof PURCHASE_ISSUES)[number];

export interface PurchaseCheck {
  ok: boolean;
  /** Prix payé (casque seul si le joueur a déjà un gilet). */
  cost: number;
  issue?: PurchaseIssue;
  /** Objet remplacé (laissé au sol) quand l'emplacement est occupé. */
  replaces?: ItemId;
}

export function emptyLoadout(rules: EconomyRules, side: EconomySide): Loadout {
  return {
    primary: null,
    secondary: rules.defaults[side].secondary,
    armor: 'none',
    grenades: [],
    kit: false,
    taser: false,
  };
}

function grenadeLimit(rules: EconomyRules, item: EconomyItem): number {
  return item.id === 'weapon_flashbang' ? rules.grenades.flashbang : rules.grenades.perType;
}

/**
 * Peut-on acheter `item` pour `recipient`, payé par `buyer` ? Vérifie le camp,
 * l'argent, les limites de grenades, l'inventaire et les drops (seules les
 * armes principales et secondaires se donnent).
 */
export function checkPurchase(
  rules: EconomyRules,
  side: EconomySide,
  buyer: PlayerMoney,
  recipient: PlayerMoney,
  itemId: ItemId,
  items: Map<string, EconomyItem> = itemIndex(rules),
): PurchaseCheck {
  const item = items.get(itemId);
  if (!item) return { ok: false, cost: 0, issue: 'UNKNOWN_ITEM' };
  const loadout = recipient.loadout;
  let cost = item.price;
  if (!item.sides.includes(side)) return { ok: false, cost, issue: 'SIDE_RESTRICTED' };
  const drop = buyer.id !== recipient.id;
  if (drop && item.slot !== 'primary' && item.slot !== 'secondary') {
    return { ok: false, cost, issue: 'NOT_DROPPABLE' };
  }
  let replaces: ItemId | undefined;
  switch (item.slot) {
    case 'primary':
    case 'secondary': {
      const current = loadout[item.slot];
      if (current === item.id) return { ok: false, cost, issue: 'ALREADY_OWNED' };
      if (current) replaces = current;
      break;
    }
    case 'grenade': {
      const same = loadout.grenades.filter((grenade) => grenade === item.id).length;
      if (same >= grenadeLimit(rules, item))
        return { ok: false, cost, issue: 'GRENADE_TYPE_LIMIT' };
      if (loadout.grenades.length >= rules.grenades.total) {
        return { ok: false, cost, issue: 'GRENADE_TOTAL_LIMIT' };
      }
      break;
    }
    case 'armor': {
      if (item.armor === 'kevlar' && loadout.armor !== 'none') {
        return { ok: false, cost, issue: 'ALREADY_OWNED' };
      }
      if (item.armor === 'helmet') {
        if (loadout.armor === 'helmet') return { ok: false, cost, issue: 'ALREADY_OWNED' };
        if (loadout.armor === 'kevlar') cost = rules.helmetUpgradePrice;
      }
      break;
    }
    case 'kit':
      if (loadout.kit) return { ok: false, cost, issue: 'ALREADY_OWNED' };
      break;
    case 'taser':
      if (!rules.taserAllowed) return { ok: false, cost, issue: 'TASER_DISABLED' };
      if (loadout.taser) return { ok: false, cost, issue: 'ALREADY_OWNED' };
      break;
  }
  if (cost > buyer.money) return { ok: false, cost, issue: 'INSUFFICIENT_FUNDS', replaces };
  return { ok: true, cost, ...(replaces ? { replaces } : {}) };
}

/** Inventaire après réception d'un objet (achat ou drop). */
export function receiveItem(loadout: Loadout, item: EconomyItem): Loadout {
  switch (item.slot) {
    case 'primary':
      return { ...loadout, primary: item.id };
    case 'secondary':
      return { ...loadout, secondary: item.id };
    case 'grenade':
      return { ...loadout, grenades: [...loadout.grenades, item.id] };
    case 'armor':
      return { ...loadout, armor: item.armor === 'helmet' ? 'helmet' : 'kevlar' };
    case 'kit':
      return { ...loadout, kit: true };
    case 'taser':
      return { ...loadout, taser: true };
  }
}

/** Valeur de l'équipement porté (prix du jeu ; armure au prix de son niveau). */
export function equipmentValue(
  rules: EconomyRules,
  loadout: Loadout,
  items: Map<string, EconomyItem> = itemIndex(rules),
): number {
  const price = (id: ItemId | null) => (id ? (items.get(id)?.price ?? 0) : 0);
  let value = price(loadout.primary) + price(loadout.secondary);
  value += loadout.grenades.reduce((sum, id) => sum + price(id), 0);
  if (loadout.armor !== 'none') value += armorItem(rules, loadout.armor).price;
  if (loadout.kit) value += rules.items.find((item) => item.slot === 'kit')?.price ?? 0;
  if (loadout.taser) value += rules.items.find((item) => item.slot === 'taser')?.price ?? 0;
  return value;
}

export interface PurchaseLine extends PurchaseCheck {
  index: number;
  purchase: Purchase;
}

export interface PlayerBuy {
  id: string;
  moneyBefore: number;
  spent: number;
  remaining: number;
  loadout: Loadout;
  equipmentValue: number;
}

export interface BuyResult {
  players: PlayerBuy[];
  lines: PurchaseLine[];
  spent: number;
  remaining: number;
  equipmentValue: number;
}

/**
 * Applique une liste d'achats dans l'ordre. Un achat impossible est signalé et
 * n'a aucun effet ; les suivants sont évalués sur l'état sans lui.
 */
export function simulateBuy(
  rules: EconomyRules,
  side: EconomySide,
  players: readonly PlayerMoney[],
  purchases: readonly Purchase[],
): BuyResult {
  const items = itemIndex(rules);
  const state = new Map(
    players.map((player) => [player.id, { ...player, loadout: { ...player.loadout } }]),
  );
  const spent = new Map(players.map((player) => [player.id, 0]));
  const lines: PurchaseLine[] = purchases.map((purchase, index) => {
    const buyer = state.get(purchase.playerId);
    const recipient = state.get(purchase.forPlayerId ?? purchase.playerId);
    if (!buyer || !recipient) {
      return { index, purchase, ok: false, cost: 0, issue: 'UNKNOWN_PLAYER' as const };
    }
    const check = checkPurchase(rules, side, buyer, recipient, purchase.item, items);
    if (check.ok) {
      const item = items.get(purchase.item);
      if (item) {
        buyer.money -= check.cost;
        recipient.loadout = receiveItem(recipient.loadout, item);
        spent.set(buyer.id, (spent.get(buyer.id) ?? 0) + check.cost);
      }
    }
    return { index, purchase, ...check };
  });
  const result = players.map((player): PlayerBuy => {
    const current = state.get(player.id) ?? player;
    return {
      id: player.id,
      moneyBefore: player.money,
      spent: spent.get(player.id) ?? 0,
      remaining: current.money,
      loadout: current.loadout,
      equipmentValue: equipmentValue(rules, current.loadout, items),
    };
  });
  return {
    players: result,
    lines,
    spent: result.reduce((sum, player) => sum + player.spent, 0),
    remaining: result.reduce((sum, player) => sum + player.remaining, 0),
    equipmentValue: result.reduce((sum, player) => sum + player.equipmentValue, 0),
  };
}
