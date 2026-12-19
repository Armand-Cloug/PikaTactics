'use client';

import { Button, cn } from '@pika-tactics/ui';
import { Minus, Plus } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import type { Localized, QuestionView } from '@/lib/api-types';

type BuyView = Extract<QuestionView, { type: 'BUY' }>;

const CATEGORY_ORDER = [
  'pistol',
  'smg',
  'rifle',
  'heavy',
  'sniper',
  'equipment',
  'grenade',
] as const;

/**
 * Simulateur d'achat d'une question : objets du camp, total indicatif. La
 * validation (budget, limites de grenades, remplacement d'arme, inventaire
 * final) est faite par le moteur économique côté serveur.
 */
export function BuySimulator({
  view,
  items,
  onChange,
  disabled,
}: {
  view: BuyView;
  items: string[];
  onChange: (items: string[]) => void;
  disabled: boolean;
}) {
  const t = useTranslations('academy.buy');
  const format = useFormatter();
  const locale = useLocale() as keyof Localized;
  const available = view.items.filter((item) => item.sides.includes(view.side) && item.price > 0);
  const prices = new Map(view.items.map((item) => [item.id, item.price]));
  const spent = items.reduce((sum, id) => sum + (prices.get(id) ?? 0), 0);
  const money = (value: number) =>
    format.number(value, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const count = (id: string) => items.filter((item) => item === id).length;
  const remove = (id: string) => {
    const index = items.lastIndexOf(id);
    if (index >= 0) onChange(items.filter((_, position) => position !== index));
  };
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-line bg-bg px-3 py-2 font-mono text-sm">
        <span>
          {t('budget')} <strong className="text-fg">{money(view.budget)}</strong>
        </span>
        <span>
          {t('spent')}{' '}
          <strong className={cn(spent > view.budget ? 'text-red-300' : 'text-fg')}>
            {money(spent)}
          </strong>
        </span>
        <span>
          {t('remaining')} <strong className="text-fg">{money(view.budget - spent)}</strong>
        </span>
        <span className="text-xs text-fg-3">
          {t('limits', { total: view.limits.grenadesTotal, flash: view.limits.flashbang })}
        </span>
      </div>
      <p className="text-xs text-fg-3">{t('approximate', { version: view.ruleSetVersion })}</p>
      {CATEGORY_ORDER.map((category) => {
        const list = available.filter((item) => item.category === category);
        if (list.length === 0) return null;
        return (
          <fieldset key={category} className="grid gap-1.5">
            <legend className="eyebrow mb-1">{t(`categories.${category}`)}</legend>
            <ul className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((item) => {
                const owned = count(item.id);
                return (
                  <li
                    key={item.id}
                    className={cn(
                      'flex items-center gap-2 rounded-md border px-2 py-1.5 text-sm',
                      owned > 0 ? 'border-accent bg-accent/10' : 'border-line bg-bg-2',
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate text-fg">{item.name[locale]}</span>
                    <span className="font-mono text-xs text-fg-2">{money(item.price)}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 px-0"
                      aria-label={t('remove', { item: item.name[locale] })}
                      disabled={disabled || owned === 0}
                      onClick={() => remove(item.id)}
                    >
                      <Minus aria-hidden />
                    </Button>
                    <span className="w-4 text-center font-mono text-xs" aria-live="polite">
                      {owned}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 px-0"
                      aria-label={t('add', { item: item.name[locale] })}
                      disabled={disabled || items.length >= 16}
                      onClick={() => onChange([...items, item.id])}
                    >
                      <Plus aria-hidden />
                    </Button>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        );
      })}
    </div>
  );
}
