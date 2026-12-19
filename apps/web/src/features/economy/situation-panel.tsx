'use client';

import {
  isPistolRound,
  lossBonusFor,
  roundPhase,
  type EconomyRules,
  type EconomySide,
  type ScenarioDocument,
} from '@pika-tactics/economy-engine';
import {
  Badge,
  Field,
  Input,
  NativeSelect,
  Panel,
  PanelBody,
  PanelHeader,
  Switch,
} from '@pika-tactics/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useId } from 'react';
import { formatMoney, type UiLocale } from './economy-meta';

type Update = (change: (current: ScenarioDocument) => ScenarioDocument) => void;

const clamp = (value: number, min: number, max: number) =>
  Number.isFinite(value) ? Math.min(Math.max(Math.round(value), min), max) : min;

/** Camp, round, compteur de défaites et options de simulation. */
export function SituationPanel({
  rules,
  document,
  readOnly,
  onChange,
}: {
  rules: EconomyRules;
  document: ScenarioDocument;
  readOnly: boolean;
  onChange: Update;
}) {
  const t = useTranslations('economy.situation');
  const te = useTranslations('economy');
  const locale = useLocale() as UiLocale;
  const dropsId = useId();
  const plantId = useId();
  const maxCounter = rules.lossBonus.maxSteps + 1;
  const phase = roundPhase(rules, document.round);
  const maxRound = rules.match.maxRounds + rules.match.overtime.maxRounds * 3;

  function setSide(side: EconomySide) {
    onChange((current) => {
      const previous = rules.defaults[current.side].secondary;
      const next = rules.defaults[side].secondary;
      return {
        ...current,
        side,
        plantOnLoss: side === 'T' ? current.plantOnLoss : false,
        players: current.players.map((player) => ({
          ...player,
          loadout: {
            ...player.loadout,
            secondary: player.loadout.secondary === previous ? next : player.loadout.secondary,
            kit: side === 'CT' ? player.loadout.kit : false,
          },
        })),
      };
    });
  }

  return (
    <Panel aria-label={t('title')}>
      <PanelHeader title={t('title')} titleAs="h2" />
      <PanelBody className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={te('fields.side')}>
            {(field) => (
              <NativeSelect
                {...field}
                value={document.side}
                disabled={readOnly}
                onChange={(event) => setSide(event.target.value === 'CT' ? 'CT' : 'T')}
              >
                <option value="T">{te('sideLong.T')}</option>
                <option value="CT">{te('sideLong.CT')}</option>
              </NativeSelect>
            )}
          </Field>
          <Field
            label={t('round')}
            hint={phase.overtime ? t('overtime') : t('half', { half: phase.half })}
          >
            {(field) => (
              <Input
                {...field}
                type="number"
                min={1}
                max={maxRound}
                value={document.round}
                readOnly={readOnly}
                onChange={(event) =>
                  onChange((current) => ({
                    ...current,
                    round: clamp(Number(event.target.value), 1, Math.min(maxRound, 60)),
                  }))
                }
              />
            )}
          </Field>
          <Field
            label={t('lossCounter')}
            hint={t('lossBonusHint', {
              amount: formatMoney(lossBonusFor(rules, document.lossCounter), locale),
            })}
          >
            {(field) => (
              <Input
                {...field}
                type="number"
                min={0}
                max={maxCounter}
                value={document.lossCounter}
                readOnly={readOnly}
                onChange={(event) =>
                  onChange((current) => ({
                    ...current,
                    lossCounter: clamp(Number(event.target.value), 0, maxCounter),
                  }))
                }
              />
            )}
          </Field>
        </div>
        {isPistolRound(rules, document.round) ? (
          <p>
            <Badge tone="accent">{t('pistolRound')}</Badge>
          </p>
        ) : null}
        <div className="flex flex-wrap gap-6">
          <div className="flex items-center gap-3">
            <Switch
              id={dropsId}
              checked={document.allowDrops}
              disabled={readOnly}
              onCheckedChange={(allowDrops) => onChange((current) => ({ ...current, allowDrops }))}
            />
            <label htmlFor={dropsId} className="text-sm">
              {t('allowDrops')}
            </label>
          </div>
          {document.side === 'T' ? (
            <div className="flex items-center gap-3">
              <Switch
                id={plantId}
                checked={document.plantOnLoss}
                disabled={readOnly}
                onCheckedChange={(plantOnLoss) =>
                  onChange((current) => ({ ...current, plantOnLoss }))
                }
              />
              <label htmlFor={plantId} className="text-sm">
                {t('plantOnLoss')}
              </label>
            </div>
          ) : null}
        </div>
      </PanelBody>
    </Panel>
  );
}
