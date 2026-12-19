import { ApiClientError } from '@/lib/api-client';
import type { EconomyItem, EconomyRules, ItemCategory } from '@pika-tactics/economy-engine';

/** Ordre du menu d'achat. */
export const CATEGORY_ORDER: readonly ItemCategory[] = [
  'pistol',
  'smg',
  'heavy',
  'rifle',
  'sniper',
  'equipment',
  'grenade',
];

export type UiLocale = 'fr' | 'en';

export function itemName(rules: EconomyRules, id: string | null, locale: UiLocale): string {
  if (!id) return '—';
  return rules.items.find((item) => item.id === id)?.name[locale] ?? id;
}

export function itemsByCategory(items: readonly EconomyItem[]) {
  return CATEGORY_ORDER.map((category) => ({
    category,
    items: items.filter((item) => item.category === category),
  })).filter((group) => group.items.length > 0);
}

/** Montant en dollars du jeu (sans conversion monétaire). */
export function formatMoney(value: number, locale: UiLocale): string {
  return `$${new Intl.NumberFormat(locale === 'fr' ? 'fr-FR' : 'en-US').format(value)}`;
}

/** Motif d'un conflit renvoyé par l'API (`details.reason`), s'il existe. */
export function conflictReason(error: unknown): string | null {
  if (!(error instanceof ApiClientError) || error.status !== 409) return null;
  const details = error.payload?.details;
  if (typeof details === 'object' && details !== null && 'reason' in details) {
    const { reason } = details as { reason: unknown };
    return typeof reason === 'string' ? reason : null;
  }
  return null;
}
