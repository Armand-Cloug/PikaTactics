'use client';

import {
  evaluateScenario,
  scenarioDocumentSchema,
  type ScenarioDocument,
} from '@pika-tactics/economy-engine';
import {
  Badge,
  Button,
  Callout,
  Dialog,
  DialogContent,
  DialogTrigger,
  Field,
  Input,
  NativeSelect,
  Panel,
  PanelBody,
  SideBadge,
  Textarea,
} from '@pika-tactics/ui';
import { RefreshCw, Save, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { ApiClientError, apiFetch } from '@/lib/api-client';
import type { EconomyScenarioDetail, RuleSetDetail, StrategySummary } from '@/lib/api-types';
import { ComparisonPanel, ForecastPanel, SettingsPanel, SummaryPanel } from './analysis-panels';
import type { UiLocale } from './economy-meta';
import { OpponentPanel } from './opponent-panel';
import { PlayersPanel } from './players-panel';
import { ProposalsPanel } from './proposals-panel';
import { SituationPanel } from './situation-panel';

interface Meta {
  title: string;
  description: string;
  strategyId: string | null;
}

/**
 * Éditeur d'un scénario d'achat : budgets et inventaires, propositions
 * d'achat comparées, prévisions et estimation adverse. Tous les calculs sont
 * faits par @pika-tactics/economy-engine avec le référentiel du scénario.
 */
export function ScenarioEditor({
  scenario,
  ruleSet,
  activeRuleSet,
  strategies,
}: {
  scenario: EconomyScenarioDetail;
  ruleSet: RuleSetDetail;
  activeRuleSet: RuleSetDetail | null;
  strategies: StrategySummary[];
}) {
  const t = useTranslations('economy');
  const tc = useTranslations('common');
  const locale = useLocale() as UiLocale;
  const toMessage = useErrorMessage();
  const router = useRouter();
  const readOnly = !scenario.permissions.edit;
  const rules = ruleSet.rules;

  const initialMeta: Meta = {
    title: scenario.title,
    description: scenario.description ?? '',
    strategyId: scenario.strategy?.id ?? null,
  };
  const [document, setDocument] = useState<ScenarioDocument>(scenario.document);
  const [meta, setMeta] = useState<Meta>(initialMeta);
  const [saved, setSaved] = useState({
    revision: scenario.revision,
    document: scenario.document,
    meta: initialMeta,
  });
  const [status, setStatus] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const evaluation = useMemo(() => evaluateScenario(rules, document), [rules, document]);
  const active =
    evaluation.proposals.find((proposal) => proposal.id === document.activeProposal) ??
    evaluation.proposals[0];
  const dirty =
    document !== saved.document ||
    meta.title !== saved.meta.title ||
    meta.description !== saved.meta.description ||
    meta.strategyId !== saved.meta.strategyId;

  // Quitter la page avec des modifications non enregistrées : confirmation du navigateur.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const update = (change: (current: ScenarioDocument) => ScenarioDocument) => {
    setDocument((current) => change(current));
    setStatus(null);
  };

  function describe(error: unknown): string {
    if (error instanceof ApiClientError && error.status === 409) return t('conflict');
    return toMessage(error);
  }

  function save(extra: { ruleSetId?: string } = {}) {
    if (meta.title.trim().length < 2) {
      setStatus({ tone: 'danger', text: t('titleRequired') });
      return;
    }
    if (!scenarioDocumentSchema.safeParse(document).success) {
      setStatus({ tone: 'danger', text: t('invalidDocument') });
      return;
    }
    startTransition(async () => {
      try {
        const result = await apiFetch<EconomyScenarioDetail>(
          `/api/v1/economy-scenarios/${scenario.id}`,
          {
            method: 'PATCH',
            json: {
              revision: saved.revision,
              title: meta.title.trim(),
              description: meta.description.trim() || null,
              strategyId: meta.strategyId,
              document,
              ...extra,
            },
          },
        );
        setSaved({ revision: result.revision, document, meta });
        setStatus({ tone: 'success', text: tc('saved') });
        if (extra.ruleSetId) router.refresh();
      } catch (error) {
        setStatus({ tone: 'danger', text: describe(error) });
      }
    });
  }

  function remove() {
    startTransition(async () => {
      try {
        await apiFetch(`/api/v1/economy-scenarios/${scenario.id}`, { method: 'DELETE' });
        router.push('/economy');
      } catch (error) {
        setStatus({ tone: 'danger', text: describe(error) });
      }
    });
  }

  const outdated = activeRuleSet !== null && activeRuleSet.id !== ruleSet.id;

  return (
    <div className="space-y-4">
      <Panel>
        <PanelBody className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('fields.title')}>
              {(field) => (
                <Input
                  {...field}
                  value={meta.title}
                  onChange={(event) => setMeta({ ...meta, title: event.target.value })}
                  maxLength={80}
                  readOnly={readOnly}
                />
              )}
            </Field>
            <Field label={t('fields.strategy')} hint={t('strategyHint')}>
              {(field) =>
                readOnly ? (
                  <p id={field.id} className="flex h-10 items-center text-sm">
                    {scenario.strategy ? (
                      <Link
                        href={`/board/${scenario.strategy.id}`}
                        className="text-accent hover:underline"
                      >
                        {scenario.strategy.title}
                      </Link>
                    ) : (
                      t('noStrategy')
                    )}
                  </p>
                ) : (
                  <NativeSelect
                    {...field}
                    value={meta.strategyId ?? ''}
                    onChange={(event) =>
                      setMeta({ ...meta, strategyId: event.target.value || null })
                    }
                  >
                    <option value="">{t('noStrategy')}</option>
                    {strategies.map((strategy) => (
                      <option key={strategy.id} value={strategy.id}>
                        {strategy.title} ({strategy.side})
                      </option>
                    ))}
                  </NativeSelect>
                )
              }
            </Field>
            <Field label={t('fields.description')} className="sm:col-span-2">
              {(field) => (
                <Textarea
                  {...field}
                  rows={2}
                  value={meta.description}
                  onChange={(event) => setMeta({ ...meta, description: event.target.value })}
                  maxLength={500}
                  readOnly={readOnly}
                />
              )}
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:flex-col lg:items-end">
            <div className="flex flex-wrap items-center gap-1.5">
              <SideBadge side={document.side} />
              <Badge>{t('ruleSetVersion', { version: ruleSet.version })}</Badge>
              {ruleSet.gameBuild ? <Badge>{t('build', { build: ruleSet.gameBuild })}</Badge> : null}
            </div>
            {!readOnly ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-fg-2" aria-live="polite">
                  {dirty ? t('unsaved') : t('upToDate')}
                </span>
                <Button
                  variant="primary"
                  onClick={() => save()}
                  loading={pending}
                  disabled={!dirty}
                >
                  <Save aria-hidden />
                  {tc('save')}
                </Button>
              </div>
            ) : (
              <Badge>{t('readOnly')}</Badge>
            )}
            {scenario.permissions.delete ? (
              <Dialog>
                <DialogTrigger asChild>
                  <Button variant="ghost" size="sm">
                    <Trash2 aria-hidden />
                    {tc('delete')}
                  </Button>
                </DialogTrigger>
                <DialogContent
                  title={t('deleteTitle')}
                  description={t('deleteConfirm', { title: scenario.title })}
                  closeLabel={tc('close')}
                >
                  <div className="flex justify-end gap-2">
                    <Button variant="danger" onClick={remove} loading={pending}>
                      {tc('delete')}
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            ) : null}
          </div>
        </PanelBody>
        {status ? (
          <div className="px-5 pb-4">
            <Callout tone={status.tone} role={status.tone === 'danger' ? 'alert' : 'status'}>
              {status.text}
            </Callout>
          </div>
        ) : null}
        {outdated && activeRuleSet ? (
          <div className="px-5 pb-4">
            <Callout tone="warning" title={t('outdatedTitle', { version: activeRuleSet.version })}>
              <p>{t('outdatedText')}</p>
              {!readOnly ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  onClick={() => save({ ruleSetId: activeRuleSet.id })}
                  loading={pending}
                >
                  <RefreshCw aria-hidden />
                  {t('switchRuleSet', { version: activeRuleSet.version })}
                </Button>
              ) : null}
            </Callout>
          </div>
        ) : null}
      </Panel>

      <SituationPanel rules={rules} document={document} readOnly={readOnly} onChange={update} />
      <PlayersPanel
        rules={rules}
        document={document}
        buy={active?.buy ?? null}
        readOnly={readOnly}
        locale={locale}
        onChange={update}
      />
      <ProposalsPanel
        rules={rules}
        document={document}
        evaluation={evaluation}
        readOnly={readOnly}
        locale={locale}
        onChange={update}
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
        {active ? <SummaryPanel proposal={active} locale={locale} /> : null}
        <ComparisonPanel
          evaluation={evaluation}
          activeProposal={document.activeProposal}
          locale={locale}
        />
      </div>
      {active ? <ForecastPanel proposal={active} locale={locale} /> : null}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start">
        <OpponentPanel
          rules={rules}
          document={document}
          estimate={evaluation.opponent}
          readOnly={readOnly}
          locale={locale}
          onChange={update}
        />
        <SettingsPanel document={document} readOnly={readOnly} onChange={update} />
      </div>
    </div>
  );
}
