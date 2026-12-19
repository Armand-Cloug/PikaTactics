'use client';

import {
  SCENARIO_LIMITS,
  checkPurchase,
  itemIndex,
  planBuy,
  type EconomyRules,
  type Purchase,
  type ScenarioDocument,
  type ScenarioEvaluation,
} from '@pika-tactics/economy-engine';
import {
  Badge,
  Button,
  Input,
  NativeSelect,
  Panel,
  PanelBody,
  PanelHeader,
  cn,
} from '@pika-tactics/ui';
import { Copy, Plus, Trash2, Wand2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { formatMoney, itemName, itemsByCategory, type UiLocale } from './economy-meta';

type Update = (change: (current: ScenarioDocument) => ScenarioDocument) => void;

const PROPOSAL_IDS = ['a', 'b', 'c', 'd'] as const;

/** Propositions d'achat A à D : menu d'achat, drops, achat automatique, lignes refusées. */
export function ProposalsPanel({
  rules,
  document,
  evaluation,
  readOnly,
  locale,
  onChange,
}: {
  rules: EconomyRules;
  document: ScenarioDocument;
  evaluation: ScenarioEvaluation;
  readOnly: boolean;
  locale: UiLocale;
  onChange: Update;
}) {
  const t = useTranslations('economy.proposals');
  const ti = useTranslations('economy.issues');
  const tp = useTranslations('economy.players');
  const [buyerId, setBuyerId] = useState('p1');
  const [recipientId, setRecipientId] = useState('');
  const items = useMemo(() => itemIndex(rules), [rules]);
  const proposal =
    document.proposals.find((candidate) => candidate.id === document.activeProposal) ??
    document.proposals[0];
  const result = evaluation.proposals.find((candidate) => candidate.id === proposal?.id);
  if (!proposal || !result) return null;
  const shown = proposal;

  const names = new Map(document.players.map((player) => [player.id, player.name]));
  const buyer = result.buy.players.find((player) => player.id === buyerId);
  const recipient =
    result.buy.players.find((player) => player.id === (recipientId || buyerId)) ?? buyer;

  const setPurchases = (purchases: Purchase[]) =>
    onChange((current) => ({
      ...current,
      proposals: current.proposals.map((candidate) =>
        candidate.id === shown.id ? { ...candidate, purchases } : candidate,
      ),
    }));

  function addProposal(copy: boolean) {
    const id = PROPOSAL_IDS.find(
      (candidate) => !document.proposals.some((row) => row.id === candidate),
    );
    if (!id) return;
    onChange((current) => ({
      ...current,
      activeProposal: id,
      proposals: [
        ...current.proposals,
        {
          id,
          name: t('defaultName', { letter: id.toUpperCase() }),
          purchases: copy ? [...shown.purchases] : [],
        },
      ],
    }));
  }

  function removeProposal() {
    onChange((current) => {
      const proposals = current.proposals.filter((candidate) => candidate.id !== shown.id);
      return { ...current, proposals, activeProposal: proposals[0]?.id ?? current.activeProposal };
    });
  }

  function autoBuy() {
    const purchases = planBuy(
      rules,
      document.side,
      document.players.map((player) => ({
        id: player.id,
        money: player.money,
        loadout: player.loadout,
        priorities: player.priorities,
        keepMinimum: player.keepMinimum,
      })),
      { allowDrops: document.allowDrops },
    );
    setPurchases(purchases.slice(0, SCENARIO_LIMITS.purchases));
  }

  const available = rules.items.filter((item) => item.sides.includes(document.side));
  const full = proposal.purchases.length >= SCENARIO_LIMITS.purchases;
  const noPriorities = document.players.every((player) => player.priorities.length === 0);

  return (
    <Panel aria-label={t('title')}>
      <PanelHeader title={t('title')} titleAs="h2" />
      <div
        role="tablist"
        aria-label={t('title')}
        className="flex flex-wrap items-center gap-1 border-b border-line px-5 py-2"
      >
        {document.proposals.map((candidate) => {
          const selected = candidate.id === proposal.id;
          return (
            <button
              key={candidate.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onChange((current) => ({ ...current, activeProposal: candidate.id }))}
              className={cn(
                'rounded-sm px-3 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-accent',
                selected ? 'bg-raised text-fg' : 'text-fg-2 hover:text-fg',
              )}
            >
              {candidate.name}
            </button>
          );
        })}
        {!readOnly && document.proposals.length < SCENARIO_LIMITS.proposals ? (
          <>
            <Button size="sm" variant="ghost" onClick={() => addProposal(false)}>
              <Plus aria-hidden />
              {t('add')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => addProposal(true)}>
              <Copy aria-hidden />
              {t('duplicate')}
            </Button>
          </>
        ) : null}
      </div>
      <PanelBody className="grid gap-4" role="tabpanel">
        {!readOnly ? (
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-xs text-fg-2">
              {t('name')}
              <Input
                value={proposal.name}
                maxLength={40}
                onChange={(event) =>
                  onChange((current) => ({
                    ...current,
                    proposals: current.proposals.map((candidate) =>
                      candidate.id === proposal.id
                        ? { ...candidate, name: event.target.value }
                        : candidate,
                    ),
                  }))
                }
                className="h-9 w-48"
              />
            </label>
            <Button
              size="sm"
              variant="outline"
              onClick={autoBuy}
              disabled={noPriorities}
              title={noPriorities ? t('autoBuyHint') : undefined}
            >
              <Wand2 aria-hidden />
              {t('autoBuy')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setPurchases([])}
              disabled={proposal.purchases.length === 0}
            >
              {t('clear')}
            </Button>
            {document.proposals.length > 1 ? (
              <Button size="sm" variant="ghost" onClick={removeProposal}>
                <Trash2 aria-hidden />
                {t('remove')}
              </Button>
            ) : null}
          </div>
        ) : null}
        {!readOnly && noPriorities ? <p className="text-xs text-fg-3">{t('autoBuyHint')}</p> : null}

        {!readOnly ? (
          <div className="grid gap-3 rounded-md border border-line bg-bg p-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid gap-1 text-xs text-fg-2">
                {t('buyer')}
                <NativeSelect
                  value={buyerId}
                  onChange={(event) => setBuyerId(event.target.value)}
                  className="h-9 min-w-36"
                >
                  {document.players.map((player) => (
                    <option key={player.id} value={player.id}>
                      {player.name}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              {document.allowDrops ? (
                <label className="grid gap-1 text-xs text-fg-2">
                  {t('recipient')}
                  <NativeSelect
                    value={recipientId}
                    onChange={(event) => setRecipientId(event.target.value)}
                    className="h-9 min-w-36"
                  >
                    <option value="">{t('self')}</option>
                    {document.players
                      .filter((player) => player.id !== buyerId)
                      .map((player) => (
                        <option key={player.id} value={player.id}>
                          {t('dropFor', { name: player.name })}
                        </option>
                      ))}
                  </NativeSelect>
                </label>
              ) : null}
              {buyer ? (
                <p className="pb-2 font-mono text-xs text-fg-2">
                  {t('available', { amount: formatMoney(buyer.remaining, locale) })}
                </p>
              ) : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {itemsByCategory(available).map((group) => (
                <div key={group.category}>
                  <p className="eyebrow mb-1">{tp(`category.${group.category}`)}</p>
                  <ul className="grid gap-1">
                    {group.items.map((item) => {
                      const check =
                        buyer && recipient
                          ? checkPurchase(
                              rules,
                              document.side,
                              { id: buyer.id, money: buyer.remaining, loadout: buyer.loadout },
                              {
                                id: recipient.id,
                                money: recipient.remaining,
                                loadout: recipient.loadout,
                              },
                              item.id,
                              items,
                            )
                          : null;
                      const blocked = !check?.ok || full;
                      const reasonId = `reason-${proposal.id}-${item.id}`;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            aria-disabled={blocked}
                            aria-describedby={blocked && check?.issue ? reasonId : undefined}
                            onClick={() => {
                              if (blocked || !buyer || !recipient) return;
                              setPurchases([
                                ...proposal.purchases,
                                recipient.id === buyer.id
                                  ? { playerId: buyer.id, item: item.id }
                                  : {
                                      playerId: buyer.id,
                                      item: item.id,
                                      forPlayerId: recipient.id,
                                    },
                              ]);
                            }}
                            className={cn(
                              'flex w-full items-center justify-between gap-2 rounded-sm border px-2 py-1.5 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-accent',
                              blocked
                                ? 'cursor-not-allowed border-line text-fg-3'
                                : 'border-line-strong text-fg hover:border-accent hover:bg-accent/10',
                            )}
                          >
                            <span className="min-w-0">
                              <span className="block truncate">{item.name[locale]}</span>
                              {blocked && check?.issue ? (
                                <span
                                  id={reasonId}
                                  className="block truncate text-[0.6875rem] text-fg-3"
                                >
                                  {ti(check.issue)}
                                </span>
                              ) : null}
                            </span>
                            <span className="shrink-0 font-mono text-xs">
                              {formatMoney(check?.cost ?? item.price, locale)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
            {full ? (
              <p className="text-xs text-fg-3">{t('full', { max: SCENARIO_LIMITS.purchases })}</p>
            ) : null}
          </div>
        ) : null}

        <div>
          <h3
            id={`lines-${proposal.id}`}
            className="mb-2 font-display text-sm font-bold uppercase tracking-wider text-fg-2"
          >
            {t('lines', { count: proposal.purchases.length })}
          </h3>
          {result.buy.lines.length === 0 ? (
            <p className="text-sm text-fg-3">{t('empty')}</p>
          ) : (
            <ol aria-labelledby={`lines-${proposal.id}`} className="grid gap-1">
              {result.buy.lines.map((line) => (
                <li
                  key={line.index}
                  className={cn(
                    'flex flex-wrap items-center gap-2 rounded-sm border px-2 py-1 text-sm',
                    line.ok ? 'border-line' : 'border-danger/50 bg-danger/5',
                  )}
                >
                  <span className="font-medium">
                    {names.get(line.purchase.playerId) ?? line.purchase.playerId}
                  </span>
                  <span className="text-fg-2">{itemName(rules, line.purchase.item, locale)}</span>
                  {line.purchase.forPlayerId ? (
                    <Badge tone="violet">
                      {t('dropFor', {
                        name: names.get(line.purchase.forPlayerId) ?? line.purchase.forPlayerId,
                      })}
                    </Badge>
                  ) : null}
                  <span className="ml-auto font-mono text-xs">
                    {formatMoney(line.cost, locale)}
                  </span>
                  {line.ok ? (
                    line.replaces ? (
                      <span className="text-xs text-fg-3">
                        {t('replaces', { item: itemName(rules, line.replaces, locale) })}
                      </span>
                    ) : null
                  ) : (
                    <Badge tone="danger">{line.issue ? ti(line.issue) : t('refused')}</Badge>
                  )}
                  {!readOnly ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      aria-label={t('removeLine', {
                        item: itemName(rules, line.purchase.item, locale),
                      })}
                      onClick={() =>
                        setPurchases(
                          proposal.purchases.filter((_, position) => position !== line.index),
                        )
                      }
                    >
                      <X aria-hidden />
                    </Button>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </div>
      </PanelBody>
    </Panel>
  );
}
