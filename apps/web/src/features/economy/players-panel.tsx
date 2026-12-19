'use client';

import {
  emptyLoadout,
  type BuyResult,
  type EconomyRules,
  type Loadout,
  type ScenarioDocument,
  type ScenarioPlayer,
} from '@pika-tactics/economy-engine';
import { IN_GAME_ROLES, type InGameRole } from '@pika-tactics/types';
import {
  Button,
  Dialog,
  DialogContent,
  DialogTrigger,
  Input,
  NativeSelect,
  Panel,
  PanelBody,
  PanelHeader,
  cn,
} from '@pika-tactics/ui';
import { ArrowDown, ArrowUp, ListOrdered, Package, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { formatMoney, itemName, itemsByCategory, type UiLocale } from './economy-meta';

type Update = (change: (current: ScenarioDocument) => ScenarioDocument) => void;

const money = (value: string) => {
  const parsed = Math.round(Number(value));
  return Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), 100_000) : 0;
};

/** Résumé lisible d'un inventaire. */
export function loadoutSummary(
  rules: EconomyRules,
  loadout: Loadout,
  locale: UiLocale,
  labels: { kevlar: string; helmet: string; kit: string },
): string {
  const parts = [
    loadout.primary ? itemName(rules, loadout.primary, locale) : null,
    loadout.secondary ? itemName(rules, loadout.secondary, locale) : null,
    loadout.armor === 'helmet' ? labels.helmet : loadout.armor === 'kevlar' ? labels.kevlar : null,
    ...loadout.grenades.map((id) => itemName(rules, id, locale)),
    loadout.kit ? labels.kit : null,
    loadout.taser
      ? itemName(rules, rules.items.find((item) => item.slot === 'taser')?.id ?? null, locale)
      : null,
  ];
  return parts.filter(Boolean).join(' · ') || '—';
}

/** Budget, rôle, inventaire et priorités des cinq joueurs. */
export function PlayersPanel({
  rules,
  document,
  buy,
  readOnly,
  locale,
  onChange,
}: {
  rules: EconomyRules;
  document: ScenarioDocument;
  buy: BuyResult | null;
  readOnly: boolean;
  locale: UiLocale;
  onChange: Update;
}) {
  const t = useTranslations('economy.players');
  const tr = useTranslations('teams.inGame');
  const [everyone, setEveryone] = useState('');
  const labels = { kevlar: t('kevlar'), helmet: t('helmet'), kit: t('kit') };

  const setPlayer = (id: string, patch: Partial<ScenarioPlayer>) =>
    onChange((current) => ({
      ...current,
      players: current.players.map((player) =>
        player.id === id ? { ...player, ...patch } : player,
      ),
    }));

  const applyEveryone = (event: React.FormEvent) => {
    event.preventDefault();
    if (everyone === '') return;
    const value = money(everyone);
    onChange((current) => ({
      ...current,
      players: current.players.map((player) => ({ ...player, money: value })),
    }));
  };

  return (
    <Panel aria-label={t('title')}>
      <PanelHeader title={t('title')} titleAs="h2" />
      {!readOnly ? (
        <form
          className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3"
          onSubmit={applyEveryone}
        >
          <label className="text-sm text-fg-2" htmlFor="economy-everyone">
            {t('everyone')}
          </label>
          <Input
            id="economy-everyone"
            type="number"
            min={0}
            step={50}
            value={everyone}
            onChange={(event) => setEveryone(event.target.value)}
            className="h-9 w-32 font-mono"
          />
          <Button type="submit" size="sm" variant="outline">
            {t('applyAll')}
          </Button>
        </form>
      ) : null}
      <div aria-hidden className={cn(ROW, 'hidden border-b border-line px-5 py-2 xl:grid')}>
        {(['name', 'role', 'money', 'keep', 'inventory', 'afterBuy'] as const).map((key) => (
          <span key={key} className="eyebrow">
            {t(key)}
          </span>
        ))}
      </div>
      <ul className="divide-y divide-line">
        {document.players.map((player) => {
          const after = buy?.players.find((row) => row.id === player.id);
          return (
            <li key={player.id} className={cn(ROW, 'px-5 py-3')}>
              <CellLabel text={t('name')}>
                <Input
                  aria-label={t('nameOf', { id: player.id })}
                  value={player.name}
                  maxLength={24}
                  readOnly={readOnly}
                  onChange={(event) => setPlayer(player.id, { name: event.target.value })}
                  className="h-9"
                />
              </CellLabel>
              <CellLabel text={t('role')}>
                <NativeSelect
                  aria-label={t('roleOf', { name: player.name })}
                  value={player.role ?? ''}
                  disabled={readOnly}
                  onChange={(event) =>
                    setPlayer(player.id, {
                      role: (IN_GAME_ROLES as readonly string[]).includes(event.target.value)
                        ? (event.target.value as InGameRole)
                        : null,
                    })
                  }
                  className="h-9"
                >
                  <option value="">—</option>
                  {IN_GAME_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {tr(role)}
                    </option>
                  ))}
                </NativeSelect>
              </CellLabel>
              <CellLabel text={t('money')}>
                <Input
                  aria-label={t('moneyOf', { name: player.name })}
                  type="number"
                  min={0}
                  step={50}
                  value={player.money}
                  readOnly={readOnly}
                  onChange={(event) => setPlayer(player.id, { money: money(event.target.value) })}
                  className="h-9 font-mono"
                />
              </CellLabel>
              <CellLabel text={t('keep')}>
                <Input
                  aria-label={t('keepOf', { name: player.name })}
                  type="number"
                  min={0}
                  step={50}
                  value={player.keepMinimum}
                  readOnly={readOnly}
                  onChange={(event) =>
                    setPlayer(player.id, { keepMinimum: money(event.target.value) })
                  }
                  className="h-9 font-mono"
                />
              </CellLabel>
              <div className="col-span-2 min-w-0 md:col-span-3 xl:col-span-1">
                <p className="text-xs text-fg-2">
                  {loadoutSummary(rules, player.loadout, locale, labels)}
                </p>
                {!readOnly ? (
                  <div className="mt-1 flex flex-wrap gap-1">
                    <LoadoutDialog
                      rules={rules}
                      document={document}
                      player={player}
                      locale={locale}
                      onSave={(loadout) => setPlayer(player.id, { loadout })}
                    />
                    <PrioritiesDialog
                      rules={rules}
                      document={document}
                      player={player}
                      locale={locale}
                      onSave={(priorities) => setPlayer(player.id, { priorities })}
                    />
                  </div>
                ) : player.priorities.length > 0 ? (
                  <p className="mt-1 text-xs text-fg-3">
                    {t('prioritiesList', {
                      list: player.priorities.map((id) => itemName(rules, id, locale)).join(', '),
                    })}
                  </p>
                ) : null}
              </div>
              <div className="col-span-2 font-mono text-xs md:col-span-1">
                {after ? (
                  <>
                    <span className="block text-fg">
                      {t('remaining', { amount: formatMoney(after.remaining, locale) })}
                    </span>
                    <span className="block text-fg-3">
                      {t('spent', { amount: formatMoney(after.spent, locale) })}
                    </span>
                  </>
                ) : (
                  '—'
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <PanelBody className="border-t border-line">
        <p className="text-xs text-fg-3">{t('hint')}</p>
      </PanelBody>
    </Panel>
  );
}

/** Grille d'une ligne joueur : 2 colonnes (mobile), 4 (tablette), une ligne (large). */
const ROW =
  'grid grid-cols-2 items-start gap-x-3 gap-y-2 md:grid-cols-4 xl:grid-cols-[minmax(0,1fr)_8rem_7rem_6rem_minmax(0,1.4fr)_8rem] xl:items-center';

/** Intitulé visible au-dessus d'un champ quand l'en-tête de colonnes est masqué. */
function CellLabel({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1">
      <span aria-hidden className="text-xs text-fg-2 xl:hidden">
        {text}
      </span>
      {children}
    </div>
  );
}

/** Édition de l'inventaire conservé (équipement déjà possédé au début du round). */
function LoadoutDialog({
  rules,
  document,
  player,
  locale,
  onSave,
}: {
  rules: EconomyRules;
  document: ScenarioDocument;
  player: ScenarioPlayer;
  locale: UiLocale;
  onSave: (loadout: Loadout) => void;
}) {
  const t = useTranslations('economy.players');
  const tc = useTranslations('common');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Loadout>(player.loadout);
  const primaries = rules.items.filter((item) => item.slot === 'primary');
  const pistols = rules.items.filter((item) => item.slot === 'secondary');
  const grenades = rules.items.filter((item) => item.slot === 'grenade');
  const hasTaser = rules.items.some((item) => item.slot === 'taser');
  const limit = (id: string) =>
    id === 'weapon_flashbang' ? rules.grenades.flashbang : rules.grenades.perType;

  const setGrenade = (id: string, count: number) =>
    setDraft((current) => {
      const others = current.grenades.filter((grenade) => grenade !== id);
      const room = rules.grenades.total - others.length;
      const next = Math.max(0, Math.min(count, limit(id), room));
      return { ...current, grenades: [...others, ...Array.from({ length: next }, () => id)] };
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setDraft(player.loadout);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          <Package aria-hidden />
          {t('editInventory')}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={t('inventoryOf', { name: player.name })}
        description={t('inventoryHint')}
        closeLabel={tc('close')}
      >
        <div className="grid gap-3">
          <label className="grid gap-1 text-sm">
            {t('primary')}
            <NativeSelect
              value={draft.primary ?? ''}
              onChange={(event) => setDraft({ ...draft, primary: event.target.value || null })}
            >
              <option value="">—</option>
              {itemsByCategory(primaries).map((group) => (
                <optgroup key={group.category} label={t(`category.${group.category}`)}>
                  {group.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name[locale]}
                    </option>
                  ))}
                </optgroup>
              ))}
            </NativeSelect>
          </label>
          <label className="grid gap-1 text-sm">
            {t('secondary')}
            <NativeSelect
              value={draft.secondary ?? ''}
              onChange={(event) => setDraft({ ...draft, secondary: event.target.value || null })}
            >
              <option value="">—</option>
              {pistols.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name[locale]}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="grid gap-1 text-sm">
            {t('armor')}
            <NativeSelect
              value={draft.armor}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  armor:
                    event.target.value === 'helmet'
                      ? 'helmet'
                      : event.target.value === 'kevlar'
                        ? 'kevlar'
                        : 'none',
                })
              }
            >
              <option value="none">—</option>
              <option value="kevlar">{t('kevlar')}</option>
              <option value="helmet">{t('helmet')}</option>
            </NativeSelect>
          </label>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm">
              {t('grenades', { count: draft.grenades.length, total: rules.grenades.total })}
            </legend>
            {grenades.map((item) => {
              const count = draft.grenades.filter((id) => id === item.id).length;
              return (
                <div key={item.id} className="flex items-center justify-between gap-2 text-sm">
                  <span>{item.name[locale]}</span>
                  <span className="flex items-center gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      aria-label={t('less', { item: item.name[locale] })}
                      onClick={() => setGrenade(item.id, count - 1)}
                      disabled={count === 0}
                    >
                      −
                    </Button>
                    <span className="w-4 text-center font-mono">{count}</span>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      aria-label={t('more', { item: item.name[locale] })}
                      onClick={() => setGrenade(item.id, count + 1)}
                    >
                      +
                    </Button>
                  </span>
                </div>
              );
            })}
          </fieldset>
          {document.side === 'CT' ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.kit}
                onChange={(event) => setDraft({ ...draft, kit: event.target.checked })}
                className="size-4 accent-[var(--color-accent)]"
              />
              {t('kit')}
            </label>
          ) : null}
          {hasTaser ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.taser}
                onChange={(event) => setDraft({ ...draft, taser: event.target.checked })}
                className="size-4 accent-[var(--color-accent)]"
              />
              {t('taser')}
            </label>
          ) : null}
          <div className="flex flex-wrap justify-between gap-2">
            <Button variant="ghost" onClick={() => setDraft(emptyLoadout(rules, document.side))}>
              {t('resetInventory')}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                onSave(draft);
                setOpen(false);
              }}
            >
              {t('apply')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Équipement souhaité par ordre de priorité (utilisé par l'achat automatique). */
function PrioritiesDialog({
  rules,
  document,
  player,
  locale,
  onSave,
}: {
  rules: EconomyRules;
  document: ScenarioDocument;
  player: ScenarioPlayer;
  locale: UiLocale;
  onSave: (priorities: string[]) => void;
}) {
  const t = useTranslations('economy.players');
  const tc = useTranslations('common');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>(player.priorities);
  const [choice, setChoice] = useState('');
  const available = rules.items.filter((item) => item.sides.includes(document.side));

  const move = (index: number, delta: number) =>
    setDraft((current) => {
      const next = [...current];
      const target = index + delta;
      const value = next[index];
      const other = next[target];
      if (value === undefined || other === undefined) return current;
      next[index] = other;
      next[target] = value;
      return next;
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setDraft(player.priorities);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          <ListOrdered aria-hidden />
          {t('priorities', { count: player.priorities.length })}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={t('prioritiesOf', { name: player.name })}
        description={t('prioritiesHint')}
        closeLabel={tc('close')}
      >
        <div className="grid gap-3">
          <ol className="grid gap-1">
            {draft.map((id, index) => (
              <li
                key={`${id}-${index}`}
                className="flex items-center gap-2 rounded-sm border border-line px-2 py-1 text-sm"
              >
                <span className="w-5 font-mono text-xs text-fg-3">{index + 1}</span>
                <span className="flex-1 truncate">{itemName(rules, id, locale)}</span>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  aria-label={t('moveUp')}
                  onClick={() => move(index, -1)}
                  disabled={index === 0}
                >
                  <ArrowUp aria-hidden />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  aria-label={t('moveDown')}
                  onClick={() => move(index, 1)}
                  disabled={index === draft.length - 1}
                >
                  <ArrowDown aria-hidden />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  aria-label={t('removePriority', { item: itemName(rules, id, locale) })}
                  onClick={() => setDraft(draft.filter((_, position) => position !== index))}
                >
                  <X aria-hidden />
                </Button>
              </li>
            ))}
          </ol>
          {draft.length < 12 ? (
            <div className="flex gap-2">
              <label className="sr-only" htmlFor={`priority-${player.id}`}>
                {t('addPriority')}
              </label>
              <NativeSelect
                id={`priority-${player.id}`}
                value={choice}
                onChange={(event) => setChoice(event.target.value)}
                className="flex-1"
              >
                <option value="">{t('addPriority')}</option>
                {itemsByCategory(available).map((group) => (
                  <optgroup key={group.category} label={t(`category.${group.category}`)}>
                    {group.items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name[locale]} — {formatMoney(item.price, locale)}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </NativeSelect>
              <Button
                variant="outline"
                aria-label={t('addPriority')}
                disabled={!choice}
                onClick={() => {
                  setDraft([...draft, choice]);
                  setChoice('');
                }}
              >
                <Plus aria-hidden />
              </Button>
            </div>
          ) : null}
          <div className="flex justify-end">
            <Button
              variant="primary"
              onClick={() => {
                onSave(draft);
                setOpen(false);
              }}
            >
              {t('apply')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
