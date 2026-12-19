'use client';

import type {
  BuyCategory,
  ProposalEvaluation,
  ScenarioDocument,
  ScenarioEvaluation,
} from '@pika-tactics/economy-engine';
import {
  Badge,
  Field,
  Input,
  Panel,
  PanelBody,
  PanelHeader,
  SideBadge,
  Stat,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Textarea,
} from '@pika-tactics/ui';
import { useTranslations } from 'next-intl';
import { formatMoney, type UiLocale } from './economy-meta';

type Update = (change: (current: ScenarioDocument) => ScenarioDocument) => void;

const CATEGORY_TONE: Record<BuyCategory, 'neutral' | 'accent' | 'success' | 'danger' | 'violet'> = {
  pistol: 'violet',
  eco: 'neutral',
  half: 'accent',
  force: 'danger',
  full: 'success',
  'anti-eco': 'accent',
};

export function CategoryBadge({ category }: { category: BuyCategory }) {
  const t = useTranslations('economy.category');
  return <Badge tone={CATEGORY_TONE[category]}>{t(category)}</Badge>;
}

/** Résultat de la proposition affichée : catégorie, dépenses, budget restant. */
export function SummaryPanel({
  proposal,
  locale,
}: {
  proposal: ProposalEvaluation;
  locale: UiLocale;
}) {
  const t = useTranslations('economy.summary');
  const { buy, classification } = proposal;
  return (
    <Panel aria-label={t('title', { name: proposal.name })}>
      <PanelHeader
        title={t('title', { name: proposal.name })}
        titleAs="h2"
        actions={<CategoryBadge category={classification.category} />}
      />
      <PanelBody className="grid gap-4">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Stat label={t('spent')} value={formatMoney(buy.spent, locale)} />
          <Stat label={t('remaining')} value={formatMoney(buy.remaining, locale)} />
          <Stat
            label={t('value')}
            value={formatMoney(buy.equipmentValue, locale)}
            hint={t('average', { amount: formatMoney(classification.averageValue, locale) })}
          />
        </div>
        {proposal.rejected > 0 ? (
          <p className="text-sm text-red-300">{t('rejected', { count: proposal.rejected })}</p>
        ) : (
          <p className="text-sm text-fg-2">{t('allValid')}</p>
        )}
      </PanelBody>
    </Panel>
  );
}

/** Comparaison des propositions : catégorie, dépenses, budget restant, argent garanti. */
export function ComparisonPanel({
  evaluation,
  activeProposal,
  locale,
}: {
  evaluation: ScenarioEvaluation;
  activeProposal: string;
  locale: UiLocale;
}) {
  const t = useTranslations('economy.comparison');
  return (
    <Panel aria-label={t('title')}>
      <PanelHeader title={t('title')} titleAs="h2" />
      <div className="overflow-x-auto">
        <Table className="whitespace-nowrap">
          <THead>
            <tr>
              <TH>{t('proposal')}</TH>
              <TH>{t('category')}</TH>
              <TH>{t('spent')}</TH>
              <TH>{t('remaining')}</TH>
              <TH>{t('nextLoss')}</TH>
              <TH>{t('rejected')}</TH>
            </tr>
          </THead>
          <TBody>
            {evaluation.proposals.map((proposal) => {
              const nextLoss = proposal.forecast.paths[0]?.steps[0];
              return (
                <TR
                  key={proposal.id}
                  aria-current={proposal.id === activeProposal ? 'true' : undefined}
                >
                  <TD className="font-medium">{proposal.name}</TD>
                  <TD>
                    <CategoryBadge category={proposal.classification.category} />
                  </TD>
                  <TD className="font-mono text-xs">{formatMoney(proposal.buy.spent, locale)}</TD>
                  <TD className="font-mono text-xs">
                    {formatMoney(proposal.buy.remaining, locale)}
                  </TD>
                  <TD className="font-mono text-xs">
                    {nextLoss ? (
                      <>
                        {formatMoney(nextLoss.team, locale)}
                        <span className="block text-fg-3">
                          {t('fullBuys', { count: nextLoss.canFullBuy })}
                        </span>
                      </>
                    ) : (
                      '—'
                    )}
                  </TD>
                  <TD className="font-mono text-xs">{proposal.rejected}</TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </div>
      <PanelBody className="pt-2">
        <p className="text-xs text-fg-3">{t('hint')}</p>
      </PanelBody>
    </Panel>
  );
}

/** Argent minimum garanti au début des prochains rounds, avec ses hypothèses. */
export function ForecastPanel({
  proposal,
  locale,
}: {
  proposal: ProposalEvaluation;
  locale: UiLocale;
}) {
  const t = useTranslations('economy.forecast');
  const ta = useTranslations('economy.forecast.assumption');
  return (
    <Panel aria-label={t('title')}>
      <PanelHeader title={t('title')} titleAs="h2" />
      <div className="overflow-x-auto">
        <Table className="whitespace-nowrap">
          <THead>
            <tr>
              <TH>{t('path')}</TH>
              {proposal.forecast.paths[0]?.steps.map((step) => (
                <TH key={step.round}>
                  {t('round', { round: step.round })} <SideBadge side={step.side} />
                </TH>
              ))}
            </tr>
          </THead>
          <TBody>
            {proposal.forecast.paths.map((path) => (
              <TR key={path.outcomes.join('')}>
                <TD className="whitespace-nowrap font-mono text-xs">
                  {path.outcomes.map((outcome) => t(`outcome.${outcome}`)).join(' → ')}
                </TD>
                {path.steps.map((step) => (
                  <TD key={step.round} className="font-mono text-xs">
                    <span className="block text-fg">{formatMoney(step.team, locale)}</span>
                    <span className="block text-fg-3">
                      {t('perPlayerMin', {
                        amount: formatMoney(Math.min(...step.perPlayer), locale),
                      })}
                    </span>
                    <span className="block text-fg-3">
                      {t('fullBuys', { count: step.canFullBuy })}
                    </span>
                    {step.reset !== 'none' ? (
                      <Badge className="mt-1">{t(`reset.${step.reset}`)}</Badge>
                    ) : null}
                  </TD>
                ))}
              </TR>
            ))}
          </TBody>
        </Table>
      </div>
      <PanelBody className="pt-2">
        <p className="mb-1 text-xs font-medium text-fg-2">{t('assumptions')}</p>
        <ul className="list-inside list-disc space-y-0.5 text-xs text-fg-3">
          {proposal.forecast.assumptions.map((assumption) => (
            <li key={assumption}>{ta(assumption)}</li>
          ))}
        </ul>
      </PanelBody>
    </Panel>
  );
}

/** Seuils de classement (convention de l'équipe) et notes. */
export function SettingsPanel({
  document,
  readOnly,
  onChange,
}: {
  document: ScenarioDocument;
  readOnly: boolean;
  onChange: Update;
}) {
  const t = useTranslations('economy.settings');
  const fields = ['ecoMax', 'fullMin', 'forceRemainingMax', 'opponentEcoMax'] as const;
  const valid = document.thresholds.ecoMax < document.thresholds.fullMin;
  return (
    <Panel aria-label={t('title')}>
      <PanelHeader title={t('title')} titleAs="h2" />
      <PanelBody className="grid gap-3">
        <p className="text-xs text-fg-3">{t('hint')}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {fields.map((key) => (
            <Field key={key} label={t(key)}>
              {(field) => (
                <Input
                  {...field}
                  type="number"
                  min={0}
                  max={20000}
                  step={50}
                  value={document.thresholds[key]}
                  readOnly={readOnly}
                  onChange={(event) => {
                    const value = Math.min(
                      Math.max(Math.round(Number(event.target.value)) || 0, 0),
                      20000,
                    );
                    onChange((current) => ({
                      ...current,
                      thresholds: { ...current.thresholds, [key]: value },
                    }));
                  }}
                  className="font-mono"
                />
              )}
            </Field>
          ))}
        </div>
        {!valid ? (
          <p className="text-xs text-red-300" role="alert">
            {t('invalid')}
          </p>
        ) : null}
        <Field label={t('notes')}>
          {(field) => (
            <Textarea
              {...field}
              rows={4}
              maxLength={2000}
              value={document.notes}
              readOnly={readOnly}
              onChange={(event) =>
                onChange((current) => ({ ...current, notes: event.target.value }))
              }
            />
          )}
        </Field>
      </PanelBody>
    </Panel>
  );
}
