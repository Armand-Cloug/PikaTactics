'use client';

import {
  OBSERVED_BUYS,
  ROUND_END_REASONS,
  type EconomyRules,
  type OpponentEstimate,
  type OpponentObservation,
  type ScenarioDocument,
} from '@pika-tactics/economy-engine';
import {
  Badge,
  Button,
  Callout,
  Field,
  Input,
  NativeSelect,
  Panel,
  PanelBody,
  PanelHeader,
  SideBadge,
  Switch,
  Textarea,
} from '@pika-tactics/ui';
import { Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { formatMoney, type UiLocale } from './economy-meta';

type Update = (change: (current: ScenarioDocument) => ScenarioDocument) => void;

const CONFIDENCE_TONE = { high: 'success', medium: 'accent', low: 'danger' } as const;
const MAX_OBSERVATIONS = 30;

const count = (value: string) => Math.min(Math.max(Math.round(Number(value)) || 0, 0), 5);

/**
 * Estimation de l'économie adverse : toujours une fourchette, avec les
 * hypothèses et les informations inconnues affichées. Jamais présentée comme
 * une connaissance exacte.
 */
export function OpponentPanel({
  rules,
  document,
  estimate,
  readOnly,
  locale,
  onChange,
}: {
  rules: EconomyRules;
  document: ScenarioDocument;
  estimate: OpponentEstimate | null;
  readOnly: boolean;
  locale: UiLocale;
  onChange: Update;
}) {
  const t = useTranslations('economy.opponent');
  const enabledId = useId();
  const halfId = useId();
  const { opponent } = document;
  const maxRound = Math.min(rules.match.maxRounds + rules.match.overtime.maxRounds * 3, 60);

  const setOpponent = (patch: Partial<ScenarioDocument['opponent']>) =>
    onChange((current) => ({ ...current, opponent: { ...current.opponent, ...patch } }));
  const setObservation = (index: number, patch: Partial<OpponentObservation>) =>
    setOpponent({
      observations: opponent.observations.map((row, position) =>
        position === index ? { ...row, ...patch } : row,
      ),
    });

  return (
    <Panel aria-label={t('title')}>
      <PanelHeader
        title={t('title')}
        titleAs="h2"
        actions={
          <div className="flex items-center gap-2">
            <Switch
              id={enabledId}
              checked={opponent.enabled}
              disabled={readOnly}
              onCheckedChange={(enabled) => setOpponent({ enabled })}
            />
            <label htmlFor={enabledId} className="text-sm">
              {t('enable')}
            </label>
          </div>
        }
      />
      <PanelBody className="grid gap-4">
        <Callout tone="info">{t('disclaimer')}</Callout>
        {opponent.enabled ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('firstRound')} hint={t('firstRoundHint')}>
                {(field) => (
                  <Input
                    {...field}
                    type="number"
                    min={1}
                    max={maxRound}
                    value={opponent.firstRound}
                    readOnly={readOnly}
                    onChange={(event) =>
                      setOpponent({
                        firstRound: Math.min(
                          Math.max(Math.round(Number(event.target.value)) || 1, 1),
                          maxRound,
                        ),
                      })
                    }
                  />
                )}
              </Field>
              <div className="flex items-center gap-3 pt-6">
                <Switch
                  id={halfId}
                  checked={opponent.fromHalfStart}
                  disabled={readOnly}
                  onCheckedChange={(fromHalfStart) => setOpponent({ fromHalfStart })}
                />
                <label htmlFor={halfId} className="text-sm">
                  {t('fromHalfStart')}
                </label>
              </div>
            </div>

            <div className="grid gap-2">
              <h3 className="font-display text-sm font-bold uppercase tracking-wider text-fg-2">
                {t('observations', { count: opponent.observations.length })}
              </h3>
              {opponent.observations.length === 0 ? (
                <p className="text-sm text-fg-3">{t('noObservation')}</p>
              ) : null}
              <ol className="grid gap-2">
                {opponent.observations.map((row, index) => (
                  <li key={index} className="grid gap-2 rounded-sm border border-line p-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs text-fg-2">
                        {t('roundNumber', { round: opponent.firstRound + index })}
                      </span>
                      {!readOnly ? (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-7"
                          aria-label={t('removeObservation', {
                            round: opponent.firstRound + index,
                          })}
                          onClick={() =>
                            setOpponent({
                              observations: opponent.observations.filter(
                                (_, position) => position !== index,
                              ),
                            })
                          }
                        >
                          <X aria-hidden />
                        </Button>
                      ) : null}
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <label className="grid gap-1 text-xs text-fg-2">
                        {t('result')}
                        <NativeSelect
                          value={row.won ? 'won' : 'lost'}
                          disabled={readOnly}
                          onChange={(event) =>
                            setObservation(index, { won: event.target.value === 'won' })
                          }
                          className="h-9"
                        >
                          <option value="won">{t('won')}</option>
                          <option value="lost">{t('lost')}</option>
                        </NativeSelect>
                      </label>
                      <label className="grid gap-1 text-xs text-fg-2">
                        {t('reason')}
                        <NativeSelect
                          value={row.reason}
                          disabled={readOnly}
                          onChange={(event) =>
                            setObservation(index, {
                              reason:
                                ROUND_END_REASONS.find((reason) => reason === event.target.value) ??
                                'elimination',
                            })
                          }
                          className="h-9"
                        >
                          {ROUND_END_REASONS.map((reason) => (
                            <option key={reason} value={reason}>
                              {t(`reasons.${reason}`)}
                            </option>
                          ))}
                        </NativeSelect>
                      </label>
                      <label className="grid gap-1 text-xs text-fg-2">
                        {t('buy')}
                        <NativeSelect
                          value={row.buy}
                          disabled={readOnly}
                          onChange={(event) =>
                            setObservation(index, {
                              buy:
                                OBSERVED_BUYS.find((buy) => buy === event.target.value) ??
                                'unknown',
                            })
                          }
                          className="h-9"
                        >
                          {OBSERVED_BUYS.map((buy) => (
                            <option key={buy} value={buy}>
                              {t(`buys.${buy}`)}
                            </option>
                          ))}
                        </NativeSelect>
                      </label>
                      <label className="grid gap-1 text-xs text-fg-2">
                        {t('kills')}
                        <Input
                          type="number"
                          min={0}
                          max={5}
                          value={row.kills}
                          readOnly={readOnly}
                          onChange={(event) =>
                            setObservation(index, { kills: count(event.target.value) })
                          }
                          className="h-9"
                        />
                      </label>
                      <label className="grid gap-1 text-xs text-fg-2">
                        {t('survivors')}
                        <Input
                          type="number"
                          min={0}
                          max={5}
                          value={row.survivors}
                          readOnly={readOnly}
                          onChange={(event) =>
                            setObservation(index, { survivors: count(event.target.value) })
                          }
                          className="h-9"
                        />
                      </label>
                      <label className="flex items-center gap-2 pt-5 text-xs text-fg-2">
                        <input
                          type="checkbox"
                          checked={row.bombPlanted}
                          disabled={readOnly}
                          onChange={(event) =>
                            setObservation(index, { bombPlanted: event.target.checked })
                          }
                          className="size-4 accent-[var(--color-accent)]"
                        />
                        {t('planted')}
                      </label>
                    </div>
                  </li>
                ))}
              </ol>
              {!readOnly && opponent.observations.length < MAX_OBSERVATIONS ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="justify-self-start"
                  onClick={() =>
                    setOpponent({
                      observations: [
                        ...opponent.observations,
                        {
                          won: false,
                          reason: 'elimination',
                          bombPlanted: false,
                          kills: 0,
                          survivors: 0,
                          buy: 'unknown',
                        },
                      ],
                    })
                  }
                >
                  <Plus aria-hidden />
                  {t('addObservation')}
                </Button>
              ) : null}
            </div>

            {estimate ? <EstimateView estimate={estimate} locale={locale} /> : null}

            <Field label={t('notes')}>
              {(field) => (
                <Textarea
                  {...field}
                  rows={2}
                  maxLength={500}
                  value={opponent.notes}
                  readOnly={readOnly}
                  onChange={(event) => setOpponent({ notes: event.target.value })}
                />
              )}
            </Field>
          </>
        ) : (
          <p className="text-sm text-fg-3">{t('disabled')}</p>
        )}
      </PanelBody>
    </Panel>
  );
}

function EstimateView({ estimate, locale }: { estimate: OpponentEstimate; locale: UiLocale }) {
  const t = useTranslations('economy.opponent');
  const range = (value: { min: number; likely: number; max: number }) =>
    t('range', {
      min: formatMoney(value.min, locale),
      likely: formatMoney(value.likely, locale),
      max: formatMoney(value.max, locale),
    });
  return (
    <div className="grid gap-3 rounded-md border border-line bg-bg p-3" aria-live="polite">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-display text-sm font-bold uppercase tracking-wider">
          {t('estimateFor', { round: estimate.round })}
        </span>
        <SideBadge side={estimate.side} />
        <Badge tone={CONFIDENCE_TONE[estimate.confidence]}>
          {t(`confidence.${estimate.confidence}`)}
        </Badge>
        <Badge>{t(`capacity.${estimate.capacity}`)}</Badge>
      </div>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-fg-2">{t('teamMoney')}</dt>
          <dd className="font-mono text-xs">{range(estimate.team)}</dd>
        </div>
        <div>
          <dt className="text-xs text-fg-2">{t('perPlayer')}</dt>
          <dd className="font-mono text-xs">{range(estimate.perPlayer)}</dd>
        </div>
        <div>
          <dt className="text-xs text-fg-2">{t('lossCounter')}</dt>
          <dd className="font-mono text-xs">
            {estimate.lossCounter.min === estimate.lossCounter.max
              ? estimate.lossCounter.min
              : t('between', { min: estimate.lossCounter.min, max: estimate.lossCounter.max })}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-fg-2">{t('nextLossBonus')}</dt>
          <dd className="font-mono text-xs">
            {estimate.nextLossBonus.min === estimate.nextLossBonus.max
              ? formatMoney(estimate.nextLossBonus.min, locale)
              : t('between', {
                  min: formatMoney(estimate.nextLossBonus.min, locale),
                  max: formatMoney(estimate.nextLossBonus.max, locale),
                })}
          </dd>
        </div>
      </dl>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-medium text-fg-2">{t('assumptionsTitle')}</p>
          <ul className="list-inside list-disc space-y-0.5 text-xs text-fg-3">
            {estimate.assumptions.map((key) => (
              <li key={key}>{t(`assumptions.${key}`)}</li>
            ))}
          </ul>
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-fg-2">{t('unknownsTitle')}</p>
          <ul className="list-inside list-disc space-y-0.5 text-xs text-fg-3">
            {estimate.unknowns.map((key) => (
              <li key={key}>{t(`unknowns.${key}`)}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
