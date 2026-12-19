import {
  checkPurchase,
  receiveItem,
  type Loadout,
  type Purchase,
  type PlayerMoney,
} from './purchase';
import {
  itemIndex,
  type EconomyItem,
  type EconomyRules,
  type EconomySide,
  type ItemId,
} from './rules';

export interface PlannerPlayer extends PlayerMoney {
  /** Équipement souhaité, par ordre de priorité. */
  priorities: ItemId[];
  /** Argent à garder pour le round suivant. */
  keepMinimum: number;
}

/**
 * Achat collectif selon les priorités de chaque joueur (heuristique
 * déterministe, documentée) :
 * 1. chacun achète ses priorités dans l'ordre avec son argent disponible
 *    (argent − minimum à garder) ; une arme principale trop chère est sautée ;
 * 2. si les drops sont autorisés, l'arme principale prioritaire manquante est
 *    achetée par le coéquipier qui a le plus d'argent disponible ;
 * 3. chacun complète ensuite ses priorités restantes.
 */
export function planBuy(
  rules: EconomyRules,
  side: EconomySide,
  players: readonly PlannerPlayer[],
  options: { allowDrops: boolean },
): Purchase[] {
  const items = itemIndex(rules);
  const state = new Map(
    players.map((player) => [
      player.id,
      {
        id: player.id,
        money: Math.max(0, player.money - player.keepMinimum),
        loadout: player.loadout,
      },
    ]),
  );
  const purchases: Purchase[] = [];

  const attempt = (buyerId: string, recipientId: string, itemId: ItemId): boolean => {
    const buyer = state.get(buyerId);
    const recipient = state.get(recipientId);
    const item = items.get(itemId);
    if (!buyer || !recipient || !item) return false;
    const check = checkPurchase(rules, side, buyer, recipient, itemId, items);
    if (!check.ok) return false;
    buyer.money -= check.cost;
    recipient.loadout = receiveItem(recipient.loadout, item);
    purchases.push(
      buyerId === recipientId
        ? { playerId: buyerId, item: itemId }
        : { playerId: buyerId, item: itemId, forPlayerId: recipientId },
    );
    return true;
  };

  const owns = (loadout: Loadout, item: EconomyItem) =>
    (item.slot === 'primary' && loadout.primary === item.id) ||
    (item.slot === 'secondary' && loadout.secondary === item.id);

  const buyOwn = (player: PlannerPlayer) => {
    for (const itemId of player.priorities) {
      const item = items.get(itemId);
      const current = state.get(player.id);
      if (!item || !current) continue;
      // Ne pas remplacer une arme principale déjà obtenue (achat ou drop).
      if (
        item.slot === 'primary' &&
        current.loadout.primary &&
        current.loadout.primary !== itemId
      ) {
        continue;
      }
      if (owns(current.loadout, item)) continue;
      attempt(player.id, player.id, itemId);
    }
  };

  // 1. Arme principale prioritaire avec son propre argent.
  for (const player of players) {
    const primary = player.priorities.find((id) => items.get(id)?.slot === 'primary');
    const current = state.get(player.id);
    if (primary && current && !current.loadout.primary) attempt(player.id, player.id, primary);
  }
  // 2. Drops de l'arme principale manquante par le plus riche.
  if (options.allowDrops) {
    for (const player of players) {
      const primary = player.priorities.find((id) => items.get(id)?.slot === 'primary');
      const current = state.get(player.id);
      if (!primary || !current || current.loadout.primary) continue;
      const donors = players
        .filter((other) => other.id !== player.id)
        .map((other) => state.get(other.id))
        .filter((other): other is NonNullable<typeof other> => Boolean(other))
        .sort((a, b) => b.money - a.money);
      for (const donor of donors) {
        if (attempt(donor.id, player.id, primary)) break;
      }
    }
  }
  // 3. Reste des priorités.
  for (const player of players) buyOwn(player);
  return purchases;
}
